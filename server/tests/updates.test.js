const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { FileUpdateStore } = require('../src/storage/updateStore');
const { FileUserStore } = require('../src/storage/userStore');
const { seedTestUsers } = require('./helpers/fixtures');
const { FileInviteStore } = require('../src/storage/inviteStore');
const { createApp } = require('../src/app');

async function startTestServer({ preSeedLegacyUpdate = false } = {}) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'intern-tracker-'));
  const dataFile = path.join(tempDir, 'updates.json');
  const usersFile = path.join(tempDir, 'users.json');
  const invitesFile = path.join(tempDir, 'invites.json');

  if (preSeedLegacyUpdate) {
    // Simulate a legacy update saved before status/comments/userId existed
    await fs.writeFile(
      dataFile,
      JSON.stringify(
        [
          {
            id: 'legacy-1',
            internName: 'Legacy Intern',
            didToday: 'Initial setup',
            planTomorrow: 'Continue tests',
            blockers: '',
            createdAt: '2026-12-10T09:00:00.000Z',
            updatedAt: '2026-12-10T09:00:00.000Z',
          },
        ],
        null,
        2
      )
    );
  }

  const updateStore = new FileUpdateStore(dataFile);
  const userStore = new FileUserStore(usersFile);
  const inviteStore = new FileInviteStore(invitesFile);
  await seedTestUsers(userStore);

  const app = createApp({ updateStore, userStore, inviteStore });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    invitesFile,
    inviteStore,
    userStore,
    cleanup: async () => {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tempDir, { recursive: true, force: true });
    },
  };
}

async function login(baseUrl, email, password, portalRole) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, portalRole }),
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('GET /api/health returns ok and storageMode', async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.storageMode, 'file');
  } finally {
    await cleanup();
  }
});

test('Authentication enforces JWT, separate Intern/Admin portals, and intern registration', async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    // Unauthenticated access rejected
    const unauthRes = await fetch(`${baseUrl}/api/updates`);
    assert.equal(unauthRes.status, 401);

    // Intern cannot log in through Admin portal
    const wrongPortal = await login(baseUrl, 'aarav@company.com', 'Intern@123', 'admin');
    assert.equal(wrongPortal.status, 403);

    // Admin cannot log in through Intern portal
    const wrongAdminPortal = await login(baseUrl, 'admin@company.com', 'Admin@123', 'intern');
    assert.equal(wrongAdminPortal.status, 403);

    // Valid Intern login
    const internLogin = await login(baseUrl, 'aarav@company.com', 'Intern@123', 'intern');
    assert.equal(internLogin.status, 200);
    assert.ok(internLogin.body.token);
    assert.equal(internLogin.body.user.role, 'intern');

    // Valid Admin login
    const adminLogin = await login(baseUrl, 'admin@company.com', 'Admin@123', 'admin');
    assert.equal(adminLogin.status, 200);
    assert.ok(adminLogin.body.token);
    assert.equal(adminLogin.body.user.role, 'admin');

    // Public self-registration without an invitation must be rejected
    const publicRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Priya Sharma',
        email: 'priya@company.com',
        password: 'Password123',
        department: 'Mobile',
      }),
    });
    assert.equal(publicRegRes.status, 403);
    const publicRegBody = await publicRegRes.json();
    assert.match(publicRegBody.error, /invitation/i);
  } finally {
    await cleanup();
  }
});

test('POST /api/updates validates fields and supports statuses', async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    const { body: auth } = await login(baseUrl, 'aarav@company.com', 'Intern@123', 'intern');

    const badRes = await fetch(`${baseUrl}/api/updates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.token}`,
      },
      body: JSON.stringify({
        internName: 'Aarav Patel',
        didToday: '',
        planTomorrow: 'Review PRs',
        status: 'InvalidStatus',
      }),
    });

    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.ok(badBody.fields.didToday);
    assert.ok(badBody.fields.status);
  } finally {
    await cleanup();
  }
});

test('Updates preserve legacy records, sort newest first, filter by name/date/status, and enforce RBAC for admin feedback & stats', async () => {
  const { baseUrl, cleanup } = await startTestServer({ preSeedLegacyUpdate: true });
  try {
    const { body: internAuth } = await login(baseUrl, 'aarav@company.com', 'Intern@123', 'intern');
    const { body: mayaAuth } = await login(baseUrl, 'maya@company.com', 'Intern@123', 'intern');
    const { body: adminAuth } = await login(baseUrl, 'admin@company.com', 'Admin@123', 'admin');

    const firstRes = await fetch(`${baseUrl}/api/updates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internAuth.token}`,
      },
      body: JSON.stringify({
        internName: 'Aarav Patel',
        status: 'Completed',
        didToday: 'Implemented login validation',
        planTomorrow: 'Write unit tests',
        blockers: '',
      }),
    });
    assert.equal(firstRes.status, 201);
    const firstBody = await firstRes.json();

    await new Promise((r) => setTimeout(r, 15));

    const secondRes = await fetch(`${baseUrl}/api/updates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mayaAuth.token}`,
      },
      body: JSON.stringify({
        internName: 'Maya Lin',
        status: 'Blocked',
        didToday: 'Built dashboard table',
        planTomorrow: 'Hook up filters',
        blockers: 'Waiting for staging credentials',
      }),
    });
    assert.equal(secondRes.status, 201);
    const secondBody = await secondRes.json();

    // Admin sees all updates newest first, including normalized legacy record
    const listRes = await fetch(`${baseUrl}/api/updates`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.updates.length, 3);
    assert.equal(listBody.updates[0].id, secondBody.update.id);
    assert.equal(listBody.updates[1].id, firstBody.update.id);
    assert.equal(listBody.updates[2].id, 'legacy-1');
    assert.equal(listBody.updates[2].status, 'In Progress');

    // Filter by status
    const blockedRes = await fetch(`${baseUrl}/api/updates?status=Blocked`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    const blockedBody = await blockedRes.json();
    assert.equal(blockedBody.updates.length, 1);
    assert.equal(blockedBody.updates[0].internName, 'Maya Lin');

    // Filter by legacy date (legacy record without userId is visible to admin only)
    const legacyDateRes = await fetch(`${baseUrl}/api/updates?date=2026-12-10&tzOffset=0`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    const legacyDateBody = await legacyDateRes.json();
    assert.equal(legacyDateBody.updates.length, 1);
    assert.equal(legacyDateBody.updates[0].id, 'legacy-1');

    // An intern only ever sees their own updates (no more cross-intern visibility)
    const internOwnRes = await fetch(`${baseUrl}/api/updates`, {
      headers: { Authorization: `Bearer ${internAuth.token}` },
    });
    const internOwnBody = await internOwnRes.json();
    assert.equal(internOwnBody.updates.length, 1);
    assert.equal(internOwnBody.updates[0].id, firstBody.update.id);

    // Intern cannot post admin feedback
    const internFeedbackRes = await fetch(`${baseUrl}/api/updates/${secondBody.update.id}/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internAuth.token}`,
      },
      body: JSON.stringify({ text: 'Unauthorized comment' }),
    });
    assert.equal(internFeedbackRes.status, 403);

    // Admin can post feedback
    const adminFeedbackRes = await fetch(`${baseUrl}/api/updates/${secondBody.update.id}/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ text: 'Credentials sent via 1Password!' }),
    });
    assert.equal(adminFeedbackRes.status, 200);
    const feedbackBody = await adminFeedbackRes.json();
    assert.equal(feedbackBody.update.comments.length, 1);
    assert.equal(feedbackBody.update.comments[0].authorName, 'Sarah Jenkins');

    // Intern cannot access admin stats
    const internStatsRes = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: { Authorization: `Bearer ${internAuth.token}` },
    });
    assert.equal(internStatsRes.status, 403);

    // Admin gets accurate stats (3 seeded interns, 2 submitted today, 1 pending: Liam Chen)
    const adminStatsRes = await fetch(`${baseUrl}/api/admin/stats?tzOffset=0`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(adminStatsRes.status, 200);
    const stats = await adminStatsRes.json();
    assert.equal(stats.totalInterns, 3);
    assert.equal(stats.dailySubmissions, 2);
    assert.equal(stats.pendingUpdates, 1);
    assert.equal(stats.pendingInterns[0].name, 'Liam Chen');
    assert.equal(stats.weeklyActivity.length, 7);

    // CSV export for admin returns all weekly updates with feedback
    const csvRes = await fetch(`${baseUrl}/api/reports/export?range=weekly&tzOffset=0`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type'), /text\/csv/i);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Intern Name'));
    assert.ok(csvText.includes('Maya Lin'));
    assert.ok(csvText.includes('Credentials sent via 1Password!'));
  } finally {
    await cleanup();
  }
});

test('POST /api/auth/change-password validates fields, enforces admin RBAC, verifies current password, and updates hash', async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    const { body: internAuth } = await login(baseUrl, 'aarav@company.com', 'Intern@123', 'intern');
    const { body: adminAuth } = await login(baseUrl, 'admin@company.com', 'Admin@123', 'admin');

    // Unauthenticated rejected
    const unauthRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: 'Admin@123',
        newPassword: 'NewPassword@123',
        confirmPassword: 'NewPassword@123',
      }),
    });
    assert.equal(unauthRes.status, 401);

    // Intern cannot change password via admin endpoint
    const internRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internAuth.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'Intern@123',
        newPassword: 'NewPassword@123',
        confirmPassword: 'NewPassword@123',
      }),
    });
    assert.equal(internRes.status, 403);

    // Rejects short new password (< 8 chars) and mismatch
    const invalidRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'Admin@123',
        newPassword: 'short',
        confirmPassword: 'different',
      }),
    });
    assert.equal(invalidRes.status, 400);
    const invalidBody = await invalidRes.json();
    assert.ok(invalidBody.fields.newPassword);
    assert.ok(invalidBody.fields.confirmPassword);

    // Rejects wrong current password
    const wrongCurrRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'WrongPassword',
        newPassword: 'NewAdmin@123',
        confirmPassword: 'NewAdmin@123',
      }),
    });
    assert.equal(wrongCurrRes.status, 400);
    const wrongCurrBody = await wrongCurrRes.json();
    assert.ok(wrongCurrBody.fields.currentPassword);

    // Successful password change
    const okRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'Admin@123',
        newPassword: 'NewAdmin@123',
        confirmPassword: 'NewAdmin@123',
      }),
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.match(okBody.message, /success/i);

    // Old password no longer works; new password works
    const oldLogin = await login(baseUrl, 'admin@company.com', 'Admin@123', 'admin');
    assert.equal(oldLogin.status, 401);

    const newLogin = await login(baseUrl, 'admin@company.com', 'NewAdmin@123', 'admin');
    assert.equal(newLogin.status, 200);
    assert.ok(newLogin.body.token);
  } finally {
    await cleanup();
  }
});

test('Invite-only registration enforces admin RBAC, hashed token storage, email binding, expiry, revocation, single-use, and safe failure rollback', async () => {
  const { baseUrl, invitesFile, inviteStore, userStore, cleanup } = await startTestServer();
  try {
    const { body: internAuth } = await login(baseUrl, 'aarav@company.com', 'Intern@123', 'intern');
    const { body: adminAuth } = await login(baseUrl, 'admin@company.com', 'Admin@123', 'admin');

    // Non-admins and unauthenticated users cannot manage invites
    const unauthInviteRes = await fetch(`${baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'priya@company.com' }),
    });
    assert.equal(unauthInviteRes.status, 401);

    const internInviteRes = await fetch(`${baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internAuth.token}`,
      },
      body: JSON.stringify({ email: 'priya@company.com' }),
    });
    assert.equal(internInviteRes.status, 403);

    // Inviting an already registered user returns 409
    const dupUserInvite = await fetch(`${baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ email: 'aarav@company.com' }),
    });
    assert.equal(dupUserInvite.status, 409);

    // Admin creates an invitation for Priya
    const createRes = await fetch(`${baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        email: 'priya@company.com',
        name: 'Priya Sharma',
        department: 'Mobile',
        expiresInHours: 48,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.ok(created.inviteToken);
    assert.equal(created.invite.email, 'priya@company.com');
    assert.equal(created.invite.status, 'pending');
    assert.equal(created.invite.tokenHash, undefined);

    // Raw token must never be stored in plaintext on disk
    const storedInvitesRaw = await fs.readFile(invitesFile, 'utf8');
    assert.equal(storedInvitesRaw.includes(created.inviteToken), false);

    // Admin listing omits tokenHash
    const listInvitesRes = await fetch(`${baseUrl}/api/admin/invites`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(listInvitesRes.status, 200);
    const listInvitesBody = await listInvitesRes.json();
    assert.equal(listInvitesBody.invites.length, 1);
    assert.equal(listInvitesBody.invites[0].tokenHash, undefined);

    // Public verification succeeds for valid token and fails for bogus token
    const checkValid = await fetch(
      `${baseUrl}/api/auth/invite?token=${encodeURIComponent(created.inviteToken)}`
    );
    assert.equal(checkValid.status, 200);
    const checkValidBody = await checkValid.json();
    assert.equal(checkValidBody.invite.email, 'priya@company.com');

    const checkBogus = await fetch(`${baseUrl}/api/auth/invite?token=invalid-token-value`);
    assert.equal(checkBogus.status, 404);

    // Email mismatch rejected without consuming invite
    const wrongEmailRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteToken: created.inviteToken,
        name: 'Mallory',
        email: 'mallory@company.com',
        password: 'Password123',
      }),
    });
    assert.equal(wrongEmailRes.status, 403);

    // If user creation fails transiently, invite consumption must be rolled back safely
    const originalCreate = userStore.create.bind(userStore);
    userStore.create = async () => {
      throw new Error('Simulated transient DB error');
    };
    const failedCreateRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteToken: created.inviteToken,
        name: 'Priya Sharma',
        email: 'priya@company.com',
        password: 'Password123',
        department: 'Mobile',
      }),
    });
    assert.equal(failedCreateRes.status, 500);
    userStore.create = originalCreate;

    // Invitation must still be usable after failed account creation
    const verifyAfterRollback = await fetch(
      `${baseUrl}/api/auth/invite?token=${encodeURIComponent(created.inviteToken)}`
    );
    assert.equal(verifyAfterRollback.status, 200);

    // Concurrent registration attempts with the same invite must allow only ONE account
    const [raceA, raceB] = await Promise.all([
      fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inviteToken: created.inviteToken,
          name: 'Priya Sharma',
          email: 'priya@company.com',
          password: 'Password123',
          department: 'Mobile',
        }),
      }),
      fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inviteToken: created.inviteToken,
          name: 'Priya Duplicate',
          email: 'priya@company.com',
          password: 'Password123',
          department: 'Mobile',
        }),
      }),
    ]);

    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.equal(raceStatuses[0], 201);
    assert.ok([409, 410].includes(raceStatuses[1]));

    // Reusing the consumed invite afterwards is rejected (410)
    const reuseRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteToken: created.inviteToken,
        name: 'Priya Again',
        email: 'priya@company.com',
        password: 'Password123',
      }),
    });
    assert.equal(reuseRes.status, 410);

    // Newly invited intern can log in normally
    const priyaLogin = await login(baseUrl, 'priya@company.com', 'Password123', 'intern');
    assert.equal(priyaLogin.status, 200);
    assert.equal(priyaLogin.body.user.role, 'intern');
    assert.equal(priyaLogin.body.user.department, 'Mobile');

    // Expired invite is rejected
    const { rawToken: expiredToken } = await inviteStore.create({
      email: 'expired@company.com',
      name: 'Expired User',
      role: 'intern',
      expiresAt: new Date(Date.now() - 60 * 1000),
    });
    const expiredVerify = await fetch(
      `${baseUrl}/api/auth/invite?token=${encodeURIComponent(expiredToken)}`
    );
    assert.equal(expiredVerify.status, 410);

    const expiredRegister = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteToken: expiredToken,
        name: 'Expired User',
        email: 'expired@company.com',
        password: 'Password123',
      }),
    });
    assert.equal(expiredRegister.status, 410);

    // Revoked invite is rejected
    const revokeTargetRes = await fetch(`${baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ email: 'revoked@company.com' }),
    });
    assert.equal(revokeTargetRes.status, 201);
    const revokeTargetBody = await revokeTargetRes.json();

    const revokeAction = await fetch(
      `${baseUrl}/api/admin/invites/${encodeURIComponent(revokeTargetBody.invite.id)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminAuth.token}` },
      }
    );
    assert.equal(revokeAction.status, 200);

    const revokedRegister = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteToken: revokeTargetBody.inviteToken,
        name: 'Revoked User',
        email: 'revoked@company.com',
        password: 'Password123',
      }),
    });
    assert.equal(revokedRegister.status, 410);
  } finally {
    await cleanup();
  }
});

test('Re-inviting preserves expired invite status and duplicate-key error (11000) does not release invite', async () => {
  const { baseUrl, inviteStore, userStore, cleanup } = await startTestServer();
  try {
    const { body: adminAuth } = await login(baseUrl, 'admin@company.com', 'Admin@123', 'admin');

    // Create an already-expired invite for alex@company.com
    const { invite: expiredInvite } = await inviteStore.create({
      email: 'alex@company.com',
      name: 'Alex Old',
      role: 'intern',
      expiresAt: new Date(Date.now() - 60 * 1000),
    });

    await new Promise((r) => setTimeout(r, 15));

    // Create an unexpired pending invite for alex@company.com
    const firstPendingRes = await fetch(`${baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ email: 'alex@company.com', name: 'Alex Pending 1' }),
    });
    assert.equal(firstPendingRes.status, 201);
    const firstPendingBody = await firstPendingRes.json();

    await new Promise((r) => setTimeout(r, 15));

    // Re-inviting alex@company.com should revoke only the pending unexpired invite, leaving the expired one expired
    const secondPendingRes = await fetch(`${baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ email: 'alex@company.com', name: 'Alex Pending 2' }),
    });
    assert.equal(secondPendingRes.status, 201);
    const secondPendingBody = await secondPendingRes.json();

    const listRes = await fetch(`${baseUrl}/api/admin/invites`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(listRes.status, 200);
    const { invites } = await listRes.json();

    const expiredAfter = invites.find((i) => i.id === expiredInvite.id);
    const firstPendingAfter = invites.find((i) => i.id === firstPendingBody.invite.id);
    const secondPendingAfter = invites.find((i) => i.id === secondPendingBody.invite.id);

    assert.equal(expiredAfter.status, 'expired');
    assert.equal(expiredAfter.revokedAt, null);
    assert.equal(firstPendingAfter.status, 'revoked');
    assert.ok(firstPendingAfter.revokedAt);
    assert.equal(secondPendingAfter.status, 'pending');

    // Duplicate-key error (code 11000) during userStore.create must NOT release the invite
    const originalCreate = userStore.create.bind(userStore);
    userStore.create = async () => {
      const dupErr = new Error('E11000 duplicate key error');
      dupErr.code = 11000;
      throw dupErr;
    };

    const dupRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteToken: secondPendingBody.inviteToken,
        name: 'Alex Pending 2',
        email: 'alex@company.com',
        password: 'Password123',
      }),
    });
    assert.equal(dupRegRes.status, 409);
    userStore.create = originalCreate;

    // Invite must remain consumed (used) and rejected on subsequent verification/use
    const verifyAfterDup = await fetch(
      `${baseUrl}/api/auth/invite?token=${encodeURIComponent(secondPendingBody.inviteToken)}`
    );
    assert.equal(verifyAfterDup.status, 410);

    const listAfterDup = await fetch(`${baseUrl}/api/admin/invites`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    const { invites: invitesAfterDup } = await listAfterDup.json();
    const consumedInvite = invitesAfterDup.find((i) => i.id === secondPendingBody.invite.id);
    assert.equal(consumedInvite.status, 'used');
    assert.ok(consumedInvite.usedAt);
  } finally {
    await cleanup();
  }
});
