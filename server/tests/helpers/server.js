const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { FileUpdateStore } = require('../../src/storage/updateStore');
const { FileUserStore } = require('../../src/storage/userStore');
const { FileInviteStore } = require('../../src/storage/inviteStore');
const { createApp } = require('../../src/app');
const fixtures = require('./fixtures');

// 12:00 in Asia/Kolkata on 22 Dec 2026.
const NOON_IST = Date.parse('2026-12-22T06:30:00.000Z');

/** Test server with a controllable clock (`clock.time`) used by the lock and limiter rules. */
async function startServer({ env = {}, time = null } = {}) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'internpulse-sec-'));
  const updatesFile = path.join(tempDir, 'updates.json');
  const updateStore = new FileUpdateStore(updatesFile);
  const userStore = new FileUserStore(path.join(tempDir, 'users.json'));
  const inviteStore = new FileInviteStore(path.join(tempDir, 'invites.json'));
  await fixtures.seedTestUsers(userStore);
  const mentor = await fixtures.createTestMentor(userStore, { name: 'Mentor Alpha', email: 'alpha@company.com' });
  const aaravRecord = await userStore.findByEmail('aarav@company.com');
  await userStore.updateUser(aaravRecord.id, { mentorId: mentor.id });

  const clock = { time: time ?? Date.now() };
  const app = createApp({
    updateStore,
    userStore,
    inviteStore,
    env: { APP_TIMEZONE: 'Asia/Kolkata', ...env },
    now: () => clock.time,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function request(token, method, url, body, headers = {}) {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => ({})) };
  }

  const login = (email, password) => request(null, 'POST', '/api/auth/login', { email, password });

  async function tokenFor(email, password) {
    const res = await login(email, password);
    if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
    return res.body.token;
  }

  /** Writes an update with a chosen createdAt straight into the test data file. */
  async function setCreatedAt(id, iso) {
    const all = await updateStore.readAllRaw();
    all.find((u) => u.id === id).createdAt = iso;
    await fs.writeFile(updatesFile, JSON.stringify(all));
  }

  return {
    baseUrl, clock, request, login, tokenFor, setCreatedAt, userStore, updateStore, inviteStore,
    cleanup: async () => {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tempDir, { recursive: true, force: true });
    },
  };
}

module.exports = { startServer, NOON_IST };
