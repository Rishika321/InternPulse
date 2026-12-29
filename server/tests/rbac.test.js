const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { FileUpdateStore } = require('../src/storage/updateStore');
const { FileUserStore, provisionAdminFromEnv } = require('../src/storage/userStore');
const { FileInviteStore } = require('../src/storage/inviteStore');
const { createApp } = require('../src/app');
const {
  seedTestUsers,
  createTestMentor,
  TEST_ADMIN_PASSWORD,
  TEST_INTERN_PASSWORD,
  TEST_MENTOR_PASSWORD,
} = require('./helpers/fixtures');

async function startServer({ legacy = false } = {}) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'internpulse-rbac-'));
  const dataFile = path.join(tempDir, 'updates.json');
  if (legacy) {
    await fs.writeFile(
      dataFile,
      JSON.stringify([
        {
          id: 'legacy-1',
          internName: 'Aarav Patel', // same name as a real intern, but no userId
          didToday: 'Legacy work',
          planTomorrow: 'More legacy',
          blockers: '',
          createdAt: '2026-12-10T09:00:00.000Z',
          updatedAt: '2026-12-10T09:00:00.000Z',
        },
      ])
    );
  }
  const updateStore = new FileUpdateStore(dataFile);
  const userStore = new FileUserStore(path.join(tempDir, 'users.json'));
  const inviteStore = new FileInviteStore(path.join(tempDir, 'invites.json'));
  await seedTestUsers(userStore);
  const mentorA = await createTestMentor(userStore, { name: 'Mentor Alpha', email: 'alpha@company.com' });
  const mentorB = await createTestMentor(userStore, { name: 'Mentor Beta', email: 'beta@company.com' });

  const server = http.createServer(createApp({ updateStore, userStore, inviteStore }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function request(token, method, url, body, raw = false) {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (raw) return { status: res.status, text: await res.text(), headers: res.headers };
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
  }

  async function login(email, password) {
    const r = await request(null, 'POST', '/api/auth/login', { email, password });
    assert.equal(r.status, 200, `login failed for ${email}`);
    return { token: r.body.token, user: r.body.user };
  }

  const admin = await login('admin@company.com', TEST_ADMIN_PASSWORD);
  const aarav = await login('aarav@company.com', TEST_INTERN_PASSWORD);
  const maya = await login('maya@company.com', TEST_INTERN_PASSWORD);
  const liam = await login('liam@company.com', TEST_INTERN_PASSWORD);
  const alpha = await login('alpha@company.com', TEST_MENTOR_PASSWORD);
  const beta = await login('beta@company.com', TEST_MENTOR_PASSWORD);

  // Aarav -> Alpha, Maya -> Beta, Liam unassigned (through the real admin API).
  assert.equal((await request(admin.token, 'PUT', `/api/admin/interns/${aarav.user.id}/mentor`, { mentorId: mentorA.id })).status, 200);
  assert.equal((await request(admin.token, 'PUT', `/api/admin/interns/${maya.user.id}/mentor`, { mentorId: mentorB.id })).status, 200);

  async function post(who, text, extra = {}) {
    const r = await request(who.token, 'POST', '/api/updates', {
      didToday: text,
      planTomorrow: 'plan',
      ...extra,
    });
    assert.equal(r.status, 201);
    return r.body.update;
  }

  return {
    baseUrl, request, login, userStore, inviteStore, updateStore,
    admin, aarav, maya, liam, alpha, beta, mentorA, mentorB, post,
    cleanup: async () => {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tempDir, { recursive: true, force: true });
    },
  };
}

async function inviteAndRegister(ctx, { email, role, name = 'New Person', bodyRole }) {
  const inv = await ctx.request(ctx.admin.token, 'POST', '/api/admin/invites', { email, role });
  assert.equal(inv.status, 201, JSON.stringify(inv.body));
  const reg = await ctx.request(null, 'POST', '/api/auth/register', {
    inviteToken: inv.body.inviteToken,
    name,
    email,
    password: 'Password123',
    ...(bodyRole ? { role: bodyRole } : {}),
  });
  return { inv, reg };
}

// ---------------------------------------------------------------- invitations (1-7)

test('Admin can invite Mentors and Interns; invitation role is explicit and validated', async () => {
  const ctx = await startServer();
  try {
    const m = await ctx.request(ctx.admin.token, 'POST', '/api/admin/invites', { email: 'newmentor@company.com', role: 'mentor' });
    assert.equal(m.status, 201);
    assert.equal(m.body.invite.role, 'mentor');
    assert.ok(m.body.inviteToken);

    const i = await ctx.request(ctx.admin.token, 'POST', '/api/admin/invites', { email: 'newintern@company.com', role: 'intern' });
    assert.equal(i.status, 201);
    assert.equal(i.body.invite.role, 'intern');

    // Omitting the role keeps the existing intern-invite behaviour working.
    const legacy = await ctx.request(ctx.admin.token, 'POST', '/api/admin/invites', { email: 'oldstyle@company.com' });
    assert.equal(legacy.status, 201);
    assert.equal(legacy.body.invite.role, 'intern');

    // Stored token is hashed, never listed.
    const list = await ctx.request(ctx.admin.token, 'GET', '/api/admin/invites');
    assert.ok(!JSON.stringify(list.body).includes(m.body.inviteToken));
  } finally {
    await ctx.cleanup();
  }
});

test('Mentor invitation creates only a Mentor; intern invitation creates only an Intern; body role is ignored', async () => {
  const ctx = await startServer();
  try {
    const mentor = await inviteAndRegister(ctx, { email: 'm1@company.com', role: 'mentor', bodyRole: 'admin' });
    assert.equal(mentor.reg.status, 201);
    assert.equal(mentor.reg.body.user.role, 'mentor');
    assert.equal(mentor.reg.body.user.mentorId, null);

    const intern = await inviteAndRegister(ctx, { email: 'i1@company.com', role: 'intern', bodyRole: 'mentor' });
    assert.equal(intern.reg.status, 201);
    assert.equal(intern.reg.body.user.role, 'intern');

    const stored = await ctx.userStore.findByEmail('m1@company.com');
    assert.equal(stored.role, 'mentor');
    assert.notEqual(stored.passwordHash, 'Password123');
    assert.ok(await bcrypt.compare('Password123', stored.passwordHash));
  } finally {
    await ctx.cleanup();
  }
});

test('Mentors and interns cannot invite users', async () => {
  const ctx = await startServer();
  try {
    for (const who of [ctx.alpha, ctx.aarav]) {
      for (const role of ['intern', 'mentor']) {
        const r = await ctx.request(who.token, 'POST', '/api/admin/invites', { email: `x-${role}@company.com`, role });
        assert.equal(r.status, 403);
      }
      assert.equal((await ctx.request(who.token, 'GET', '/api/admin/invites')).status, 403);
    }
  } finally {
    await ctx.cleanup();
  }
});

test('No invitation can create an Admin account', async () => {
  const ctx = await startServer();
  try {
    const r = await ctx.request(ctx.admin.token, 'POST', '/api/admin/invites', { email: 'evil@company.com', role: 'admin' });
    assert.equal(r.status, 400);
    assert.ok(r.body.fields.role);

    // Even a forged invite record with role=admin must not produce an admin.
    const { rawToken } = await ctx.inviteStore.create({
      email: 'forged@company.com',
      role: 'admin',
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const reg = await ctx.request(null, 'POST', '/api/auth/register', {
      inviteToken: rawToken, name: 'Forged', email: 'forged@company.com', password: 'Password123',
    });
    assert.equal(reg.status, 403);
    assert.equal(await ctx.userStore.findByEmail('forged@company.com'), null);
    assert.equal((await ctx.userStore.listByRole('admin')).length, 1);

    // Public registration stays disabled.
    const pub = await ctx.request(null, 'POST', '/api/auth/register', {
      name: 'Pub', email: 'pub@company.com', password: 'Password123', role: 'admin',
    });
    assert.equal(pub.status, 403);
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- assignment (8-9)

test('Admin can assign, reassign and unassign; intern has at most one mentor; only mentors are valid targets', async () => {
  const ctx = await startServer();
  try {
    const url = `/api/admin/interns/${ctx.liam.user.id}/mentor`;

    const a = await ctx.request(ctx.admin.token, 'PUT', url, { mentorId: ctx.mentorA.id });
    assert.equal(a.status, 200);
    assert.equal(a.body.intern.mentorId, ctx.mentorA.id);

    // Reassign: moves (never duplicates) the intern.
    const b = await ctx.request(ctx.admin.token, 'PUT', url, { mentorId: ctx.mentorB.id });
    assert.equal(b.status, 200);
    assert.equal(b.body.intern.mentorId, ctx.mentorB.id);
    assert.ok(!(await ctx.userStore.listByMentor(ctx.mentorA.id)).some((u) => u.id === ctx.liam.user.id));
    assert.ok((await ctx.userStore.listByMentor(ctx.mentorB.id)).some((u) => u.id === ctx.liam.user.id));

    // Target must be an existing mentor.
    assert.equal((await ctx.request(ctx.admin.token, 'PUT', url, { mentorId: ctx.maya.user.id })).status, 400);
    assert.equal((await ctx.request(ctx.admin.token, 'PUT', url, { mentorId: ctx.admin.user.id })).status, 400);
    assert.equal((await ctx.request(ctx.admin.token, 'PUT', url, { mentorId: 'does-not-exist' })).status, 400);
    assert.equal((await ctx.request(ctx.admin.token, 'PUT', url, {})).status, 400);
    // Only interns can be assigned.
    assert.equal(
      (await ctx.request(ctx.admin.token, 'PUT', `/api/admin/interns/${ctx.mentorB.id}/mentor`, { mentorId: ctx.mentorA.id })).status,
      404
    );

    // Unassign.
    const u = await ctx.request(ctx.admin.token, 'DELETE', url);
    assert.equal(u.status, 200);
    assert.equal(u.body.intern.mentorId, null);

    // Mentors and interns cannot change assignments (including their own).
    for (const who of [ctx.alpha, ctx.liam, ctx.aarav]) {
      assert.equal((await ctx.request(who.token, 'PUT', url, { mentorId: ctx.mentorA.id })).status, 403);
      assert.equal((await ctx.request(who.token, 'DELETE', url)).status, 403);
    }
    assert.equal((await ctx.request(ctx.aarav.token, 'PATCH', '/api/auth/me', { mentorId: ctx.mentorB.id })).status, 404);
    const me = await ctx.request(ctx.aarav.token, 'GET', '/api/auth/me');
    assert.equal(me.body.user.mentorId, ctx.mentorA.id);
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- visibility (10-14)

test('Interns see only their own updates; mentors see only assigned interns; unassigned interns are hidden; admin sees all', async () => {
  const ctx = await startServer({ legacy: true });
  try {
    const ua = await ctx.post(ctx.aarav, 'aarav work');
    const um = await ctx.post(ctx.maya, 'maya work');
    const ul = await ctx.post(ctx.liam, 'liam work');
    const ids = (r) => r.body.updates.map((u) => u.id).sort();

    // Intern A sees only their own (legacy record with the same name is NOT theirs).
    assert.deepEqual(ids(await ctx.request(ctx.aarav.token, 'GET', '/api/updates')), [ua.id]);
    assert.deepEqual(ids(await ctx.request(ctx.maya.token, 'GET', '/api/updates')), [um.id]);

    // Mentor A sees only Aarav; Mentor B sees only Maya; neither sees Liam (unassigned) or legacy.
    assert.deepEqual(ids(await ctx.request(ctx.alpha.token, 'GET', '/api/updates')), [ua.id]);
    assert.deepEqual(ids(await ctx.request(ctx.beta.token, 'GET', '/api/updates')), [um.id]);

    // Names list is scoped too (no leaking of other interns' names).
    const alphaList = await ctx.request(ctx.alpha.token, 'GET', '/api/updates');
    assert.deepEqual(alphaList.body.names, ['Aarav Patel']);
    const mayaList = await ctx.request(ctx.maya.token, 'GET', '/api/updates');
    assert.deepEqual(mayaList.body.names, ['Maya Lin']);

    // Admin sees everything, including legacy.
    assert.deepEqual(ids(await ctx.request(ctx.admin.token, 'GET', '/api/updates')), [ua.id, um.id, ul.id, 'legacy-1'].sort());

    // Reassigning Liam to Mentor A makes Liam visible to A and no one else.
    await ctx.request(ctx.admin.token, 'PUT', `/api/admin/interns/${ctx.liam.user.id}/mentor`, { mentorId: ctx.mentorA.id });
    assert.deepEqual(ids(await ctx.request(ctx.alpha.token, 'GET', '/api/updates')), [ua.id, ul.id].sort());
    assert.deepEqual(ids(await ctx.request(ctx.beta.token, 'GET', '/api/updates')), [um.id]);

    // Unassigning hides them from the mentor again, immediately.
    await ctx.request(ctx.admin.token, 'DELETE', `/api/admin/interns/${ctx.liam.user.id}/mentor`);
    assert.deepEqual(ids(await ctx.request(ctx.alpha.token, 'GET', '/api/updates')), [ua.id]);
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- spoofing & query tampering (15-16)

test('Interns cannot spoof update ownership or name', async () => {
  const ctx = await startServer();
  try {
    const r = await ctx.request(ctx.aarav.token, 'POST', '/api/updates', {
      userId: ctx.maya.user.id,
      internName: 'Maya Lin',
      didToday: 'spoof attempt',
      planTomorrow: 'x',
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.update.userId, ctx.aarav.user.id);
    assert.equal(r.body.update.internName, 'Aarav Patel');

    // Maya never sees it; Aarav does.
    assert.equal((await ctx.request(ctx.maya.token, 'GET', '/api/updates')).body.updates.length, 0);
    assert.equal((await ctx.request(ctx.aarav.token, 'GET', '/api/updates')).body.updates.length, 1);

    // Mentors and admins do not create intern updates.
    assert.equal((await ctx.request(ctx.alpha.token, 'POST', '/api/updates', { didToday: 'a', planTomorrow: 'b' })).status, 403);
    assert.equal((await ctx.request(ctx.admin.token, 'POST', '/api/updates', { didToday: 'a', planTomorrow: 'b' })).status, 403);
  } finally {
    await ctx.cleanup();
  }
});

test('Query-parameter manipulation cannot widen access', async () => {
  const ctx = await startServer({ legacy: true });
  try {
    await ctx.post(ctx.aarav, 'aarav work');
    const um = await ctx.post(ctx.maya, 'maya work');
    await ctx.post(ctx.liam, 'liam work');

    const attempts = [
      `?userId=${ctx.maya.user.id}`,
      `?internId=${ctx.maya.user.id}`,
      `?mentorId=${ctx.mentorB.id}`,
      '?mine=false',
      '?name=Maya',
      '?name=',
      '?role=admin',
      '?all=true',
      `?userId[$ne]=x`,
      '?name=.*',
    ];
    for (const q of attempts) {
      const r = await ctx.request(ctx.aarav.token, 'GET', `/api/updates${q}`);
      assert.equal(r.status, 200);
      assert.ok(r.body.updates.every((u) => u.userId === ctx.aarav.user.id), `intern leaked via ${q}`);
      const m = await ctx.request(ctx.alpha.token, 'GET', `/api/updates${q}`);
      assert.ok(m.body.updates.every((u) => u.userId === ctx.aarav.user.id), `mentor leaked via ${q}`);
      assert.ok(!m.body.updates.some((u) => u.id === um.id));
    }

    // Export and stats endpoints ignore the same parameters.
    const csv = await ctx.request(ctx.aarav.token, 'GET', `/api/reports/export?range=weekly&name=Maya&userId=${ctx.maya.user.id}&date=2026-12-19`, undefined, true);
    assert.ok(!csv.text.includes('Maya Lin'));

    // Forged / malformed tokens and header tricks are rejected.
    assert.equal((await ctx.request('not.a.jwt', 'GET', '/api/updates')).status, 401);
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- individual endpoints (17)

test('Individual update endpoints (GET/PUT/PATCH/DELETE/feedback) enforce ownership', async () => {
  const ctx = await startServer();
  try {
    const ua = await ctx.post(ctx.aarav, 'aarav work');
    const um = await ctx.post(ctx.maya, 'maya work');
    const ul = await ctx.post(ctx.liam, 'liam work');
    const body = { didToday: 'changed', planTomorrow: 'changed', status: 'Completed' };

    // Cross-intern access is indistinguishable from "not found".
    assert.equal((await ctx.request(ctx.aarav.token, 'GET', `/api/updates/${um.id}`)).status, 404);
    assert.equal((await ctx.request(ctx.aarav.token, 'PUT', `/api/updates/${um.id}`, body)).status, 404);
    assert.equal((await ctx.request(ctx.aarav.token, 'PATCH', `/api/updates/${um.id}`, { status: 'Blocked' })).status, 404);
    assert.equal((await ctx.request(ctx.aarav.token, 'DELETE', `/api/updates/${um.id}`)).status, 404);

    // Mentor A: can read their intern's update, not others' (incl. unassigned Liam).
    assert.equal((await ctx.request(ctx.alpha.token, 'GET', `/api/updates/${ua.id}`)).status, 200);
    assert.equal((await ctx.request(ctx.alpha.token, 'GET', `/api/updates/${um.id}`)).status, 404);
    assert.equal((await ctx.request(ctx.alpha.token, 'GET', `/api/updates/${ul.id}`)).status, 404);
    // Mentors are read/comment-only.
    assert.equal((await ctx.request(ctx.alpha.token, 'PATCH', `/api/updates/${ua.id}`, { status: 'Blocked' })).status, 403);
    assert.equal((await ctx.request(ctx.alpha.token, 'PUT', `/api/updates/${ua.id}`, body)).status, 403);
    assert.equal((await ctx.request(ctx.alpha.token, 'DELETE', `/api/updates/${ua.id}`)).status, 403);

    // Feedback: assigned mentor yes, other mentor / unassigned no, intern no.
    const fb = await ctx.request(ctx.alpha.token, 'POST', `/api/updates/${ua.id}/feedback`, { text: 'Nice work' });
    assert.equal(fb.status, 200);
    assert.equal(fb.body.update.comments[0].authorRole, 'mentor');
    assert.equal((await ctx.request(ctx.alpha.token, 'POST', `/api/updates/${um.id}/feedback`, { text: 'x' })).status, 404);
    assert.equal((await ctx.request(ctx.alpha.token, 'POST', `/api/updates/${ul.id}/feedback`, { text: 'x' })).status, 404);
    assert.equal((await ctx.request(ctx.aarav.token, 'POST', `/api/updates/${ua.id}/feedback`, { text: 'x' })).status, 403);
    assert.equal((await ctx.request(ctx.admin.token, 'POST', `/api/updates/${um.id}/feedback`, { text: 'ok' })).status, 200);

    // A mentor comment now locks `ua` for its owner, so the owner checks use a fresh update.
    // One update per day, so move `ua` to an earlier day first.
    const records = await ctx.updateStore.readAllRaw();
    const earlier = records.find((r) => r.id === ua.id);
    earlier.createdAt = new Date(Date.now() - 3 * 86400000).toISOString();
    delete earlier.dayKey;
    await ctx.updateStore.writeAll(records);
    const own = await ctx.post(ctx.aarav, 'aarav second');
    // Owner can edit; ownership fields in the body are ignored.
    const put = await ctx.request(ctx.aarav.token, 'PUT', `/api/updates/${own.id}`, { ...body, userId: ctx.maya.user.id, internName: 'Maya Lin' });
    assert.equal(put.status, 200);
    assert.equal(put.body.update.didToday, 'changed');
    assert.equal(put.body.update.userId, ctx.aarav.user.id);
    assert.equal(put.body.update.internName, 'Aarav Patel');
    const patch = await ctx.request(ctx.aarav.token, 'PATCH', `/api/updates/${own.id}`, { status: 'Blocked', userId: ctx.liam.user.id });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.update.status, 'Blocked');
    assert.equal(patch.body.update.didToday, 'changed');
    assert.equal(patch.body.update.userId, ctx.aarav.user.id);
    assert.equal((await ctx.request(ctx.aarav.token, 'PATCH', `/api/updates/${own.id}`, { status: 'Nope' })).status, 400);

    // Owner can delete; admin can delete anyone's.
    assert.equal((await ctx.request(ctx.aarav.token, 'DELETE', `/api/updates/${own.id}`)).status, 200);
    assert.equal((await ctx.request(ctx.aarav.token, 'GET', `/api/updates/${own.id}`)).status, 404);
    assert.equal((await ctx.request(ctx.admin.token, 'DELETE', `/api/updates/${um.id}`)).status, 200);
    assert.equal((await ctx.request(ctx.admin.token, 'GET', `/api/updates/${ul.id}`)).status, 200);
    assert.equal((await ctx.request(ctx.admin.token, 'GET', '/api/updates/missing-id')).status, 404);
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- stats / exports (18)

test('Dashboard stats, analytics and CSV exports apply the same permissions', async () => {
  const ctx = await startServer({ legacy: true });
  try {
    await ctx.post(ctx.aarav, 'aarav work');
    await ctx.post(ctx.maya, 'maya work');
    await ctx.post(ctx.liam, 'liam work');
    const stats = (who) => ctx.request(who.token, 'GET', '/api/stats?tzOffset=0');

    const sAlpha = (await stats(ctx.alpha)).body;
    assert.equal(sAlpha.totalInterns, 1);
    assert.equal(sAlpha.totalUpdates, 1);
    assert.deepEqual(sAlpha.interns.map((i) => i.name), ['Aarav Patel']);

    const sAarav = (await stats(ctx.aarav)).body;
    assert.equal(sAarav.totalInterns, 1);
    assert.equal(sAarav.totalUpdates, 1);
    assert.deepEqual(sAarav.interns.map((i) => i.name), ['Aarav Patel']);

    const sAdmin = (await stats(ctx.admin)).body;
    assert.equal(sAdmin.totalInterns, 3);
    assert.equal(sAdmin.totalUpdates, 4); // 3 + legacy

    // Name collision with a legacy record must not inflate an intern's own numbers.
    assert.equal(sAarav.interns[0].totalUpdates, 1);

    // Admin-only stats endpoint stays admin-only.
    for (const who of [ctx.alpha, ctx.aarav]) {
      assert.equal((await ctx.request(who.token, 'GET', '/api/admin/stats')).status, 403);
      assert.equal((await ctx.request(who.token, 'GET', '/api/admin/mentors')).status, 403);
      assert.equal((await ctx.request(who.token, 'GET', '/api/admin/interns')).status, 403);
    }

    // CSV exports
    const exp = (who) =>
      ctx.request(who.token, 'GET', '/api/reports/export?range=weekly&tzOffset=0', undefined, true);
    const day = new Date().toISOString().slice(0, 10);
    const q = (who) =>
      ctx.request(who.token, 'GET', `/api/reports/export?range=weekly&tzOffset=0&date=${day}`, undefined, true);
    const csvAlpha = (await q(ctx.alpha)).text;
    assert.ok(csvAlpha.includes('Aarav Patel'));
    assert.ok(!csvAlpha.includes('Maya Lin'));
    assert.ok(!csvAlpha.includes('Liam Chen'));
    const csvAarav = (await q(ctx.aarav)).text;
    assert.ok(csvAarav.includes('aarav work') && !csvAarav.includes('maya work') && !csvAarav.includes('liam work'));
    const csvBeta = (await q(ctx.beta)).text;
    assert.ok(csvBeta.includes('Maya Lin') && !csvBeta.includes('Aarav Patel'));
    const csvAdmin = (await q(ctx.admin)).text;
    assert.ok(csvAdmin.includes('Aarav Patel') && csvAdmin.includes('Maya Lin') && csvAdmin.includes('Liam Chen'));
    assert.equal((await exp(ctx.admin)).status, 200);
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- authentication (19)

test('Unauthenticated requests are rejected on every protected endpoint', async () => {
  const ctx = await startServer();
  try {
    const ua = await ctx.post(ctx.aarav, 'work');
    const calls = [
      ['GET', '/api/updates'],
      ['POST', '/api/updates', { didToday: 'a', planTomorrow: 'b' }],
      ['GET', `/api/updates/${ua.id}`],
      ['PUT', `/api/updates/${ua.id}`, { didToday: 'a', planTomorrow: 'b' }],
      ['PATCH', `/api/updates/${ua.id}`, { status: 'Completed' }],
      ['DELETE', `/api/updates/${ua.id}`],
      ['POST', `/api/updates/${ua.id}/feedback`, { text: 'x' }],
      ['GET', '/api/stats'],
      ['GET', '/api/admin/stats'],
      ['GET', '/api/admin/invites'],
      ['POST', '/api/admin/invites', { email: 'a@b.co', role: 'mentor' }],
      ['GET', '/api/admin/mentors'],
      ['GET', '/api/admin/interns'],
      ['PUT', `/api/admin/interns/${ctx.aarav.user.id}/mentor`, { mentorId: ctx.mentorA.id }],
      ['DELETE', `/api/admin/interns/${ctx.aarav.user.id}/mentor`],
      ['GET', '/api/reports/export'],
      ['GET', '/api/auth/me'],
    ];
    for (const [method, url, body] of calls) {
      const r = await ctx.request(null, method, url, body);
      assert.equal(r.status, 401, `${method} ${url} should be 401`);
    }
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- accounts & portals

test('Mentor portal login works, wrong portals are refused, and disabled accounts are locked out', async () => {
  const ctx = await startServer();
  try {
    const ok = await ctx.request(null, 'POST', '/api/auth/login', { email: 'alpha@company.com', password: TEST_MENTOR_PASSWORD, portalRole: 'mentor' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.role, 'mentor');
    assert.equal(ok.body.user.passwordHash, undefined);

    for (const portalRole of ['intern', 'admin']) {
      const r = await ctx.request(null, 'POST', '/api/auth/login', { email: 'alpha@company.com', password: TEST_MENTOR_PASSWORD, portalRole });
      assert.equal(r.status, 403);
    }
    const internAsMentor = await ctx.request(null, 'POST', '/api/auth/login', { email: 'aarav@company.com', password: TEST_INTERN_PASSWORD, portalRole: 'mentor' });
    assert.equal(internAsMentor.status, 403);

    // Admin disables a mentor: existing token and new logins both stop working.
    const dis = await ctx.request(ctx.admin.token, 'PATCH', `/api/admin/users/${ctx.mentorA.id}`, { disabled: true });
    assert.equal(dis.status, 200);
    assert.equal((await ctx.request(ctx.alpha.token, 'GET', '/api/updates')).status, 401);
    const relog = await ctx.request(null, 'POST', '/api/auth/login', { email: 'alpha@company.com', password: TEST_MENTOR_PASSWORD });
    assert.equal(relog.status, 403);
    // Admin accounts cannot be disabled through this route.
    assert.equal((await ctx.request(ctx.admin.token, 'PATCH', `/api/admin/users/${ctx.admin.user.id}`, { disabled: true })).status, 404);
    // Non-admins cannot use it.
    assert.equal((await ctx.request(ctx.aarav.token, 'PATCH', `/api/admin/users/${ctx.maya.user.id}`, { disabled: true })).status, 403);
  } finally {
    await ctx.cleanup();
  }
});

// ---------------------------------------------------------------- admin provisioning

test('Admin is provisioned only from environment variables, stored hashed, and never overwritten', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'internpulse-admin-'));
  const quiet = { log() {}, warn() {} };
  try {
    const store = new FileUserStore(path.join(tempDir, 'users.json'));

    // Nothing configured -> no admin, no default account.
    assert.equal((await provisionAdminFromEnv(store, {}, quiet)).status, 'not-configured');
    assert.equal(await store.count(), 0);

    // Weak / invalid config is refused.
    assert.equal((await provisionAdminFromEnv(store, { ADMIN_EMAIL: 'a@b.co', ADMIN_PASSWORD: 'short' }, quiet)).status, 'invalid-config');
    assert.equal(await store.count(), 0);

    const env = { ADMIN_EMAIL: 'Boss@Example.com', ADMIN_PASSWORD: 'a-long-env-password', ADMIN_NAME: 'The Boss' };
    assert.equal((await provisionAdminFromEnv(store, env, quiet)).status, 'created');
    const admin = await store.findByEmail('boss@example.com');
    assert.equal(admin.role, 'admin');
    assert.notEqual(admin.passwordHash, env.ADMIN_PASSWORD);
    assert.ok(await bcrypt.compare(env.ADMIN_PASSWORD, admin.passwordHash));
    const raw = await fs.readFile(path.join(tempDir, 'users.json'), 'utf8');
    assert.ok(!raw.includes(env.ADMIN_PASSWORD));

    // Running again, even with a different password, must not touch the existing admin.
    const again = await provisionAdminFromEnv(store, { ...env, ADMIN_PASSWORD: 'different-password-1' }, quiet);
    assert.equal(again.status, 'admin-exists');
    const same = await store.findByEmail('boss@example.com');
    assert.equal(same.passwordHash, admin.passwordHash);
    assert.equal(await store.count(), 1);

    // The password is never logged.
    const logs = [];
    const spy = { log: (m) => logs.push(m), warn: (m) => logs.push(m) };
    const store2 = new FileUserStore(path.join(tempDir, 'users2.json'));
    await provisionAdminFromEnv(store2, env, spy);
    assert.ok(logs.length > 0);
    assert.ok(!logs.join('\n').includes(env.ADMIN_PASSWORD));
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
test('Requests with an invalid JWT signature are rejected', async () => {
  const ctx = await startServer();

  try {
    // Create a JWT using a secret different from the application's secret.
    const invalidToken = jwt.sign(
      {
        sub: ctx.aarav.user.id,
        name: ctx.aarav.user.name,
        email: ctx.aarav.user.email,
        role: ctx.aarav.user.role,
      },
      'incorrect-secret'
    );

    const response = await ctx.request(
      invalidToken,
      'GET',
      '/api/updates'
    );

    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'Invalid or expired session token.');
  } finally {
    await ctx.cleanup();
  }
});
