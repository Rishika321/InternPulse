const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { startServer } = require('./helpers/server');
const { planCleanup, applyCleanup } = require('../src/maintenance/demoCleanup');
const { TEST_ADMIN_PASSWORD, TEST_INTERN_PASSWORD } = require('./helpers/fixtures');

// The shared fixtures reproduce the originally seeded accounts exactly.
async function setup({ realAdmin = true } = {}) {
  const ctx = await startServer();
  const backupDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cleanup-backup-'));
  if (realAdmin) {
    await ctx.userStore.create({
      name: 'Real Admin', email: 'owner@realco.test', role: 'admin',
      passwordHash: await bcrypt.hash('Owner-pass-2026', 4),
    });
  }
  await ctx.userStore.create({
    name: 'Real Intern', email: 'real@realco.test', role: 'intern',
    passwordHash: await bcrypt.hash('Real-pass-2026', 4),
  });
  const done = async () => {
    await ctx.cleanup();
    await fs.rm(backupDir, { recursive: true, force: true });
  };
  return { ...ctx, backupDir, done };
}

test('dry-run planning changes nothing', async () => {
  const c = await setup();
  try {
    const plan = await planCleanup(c);
    assert.equal(plan.targets.length, 4);
    assert.equal((await c.login('admin@company.com', TEST_ADMIN_PASSWORD)).status, 200);
    assert.deepEqual(await fs.readdir(c.backupDir), []);
  } finally {
    await c.done();
  }
});

test('confirmed demo accounts are backed up and disabled; genuine accounts keep working', async () => {
  const c = await setup();
  try {
    const oldToken = await c.tokenFor('admin@company.com', TEST_ADMIN_PASSWORD);
    const demoAdmin = await c.userStore.findByEmail('admin@company.com');
    await c.inviteStore.create({
      email: 'x@evil.test', role: 'mentor', invitedBy: { id: demoAdmin.id, name: 'Sarah Jenkins' },
      expiresAt: new Date(Date.now() + 60000),
    });

    const result = await applyCleanup(await planCleanup(c), c, { backupDir: c.backupDir });
    assert.equal(result.disabled.length, 4);
    assert.equal(result.revoked, 1);
    const backup = JSON.parse(await fs.readFile(result.backupFile, 'utf8'));
    assert.equal(backup.users.length, 4);
    assert.ok(backup.users.every((u) => u.passwordHash));

    for (const [email, password] of [
      ['admin@company.com', TEST_ADMIN_PASSWORD],
      ['aarav@company.com', TEST_INTERN_PASSWORD],
      ['maya@company.com', TEST_INTERN_PASSWORD],
      ['liam@company.com', TEST_INTERN_PASSWORD],
    ]) {
      assert.equal((await c.login(email, password)).status, 401, email);
    }
    assert.equal((await c.request(oldToken, 'GET', '/api/auth/me')).status, 401);
    assert.equal((await c.login('owner@realco.test', 'Owner-pass-2026')).status, 200);
    assert.equal((await c.login('real@realco.test', 'Real-pass-2026')).status, 200);
    assert.equal((await planCleanup(c)).targets.length, 0); // safe to run twice
  } finally {
    await c.done();
  }
});

test('the only admin is never disabled', async () => {
  const c = await setup({ realAdmin: false });
  try {
    const result = await applyCleanup(await planCleanup(c), c, { backupDir: c.backupDir });
    assert.equal(result.adminBlocked, true);
    assert.equal(result.disabled.length, 3);
    assert.equal((await c.login('admin@company.com', TEST_ADMIN_PASSWORD)).status, 200);
  } finally {
    await c.done();
  }
});

test('rotated passwords and look-alike accounts are skipped unless explicitly confirmed', async () => {
  const c = await setup();
  try {
    const admin = await c.userStore.findByEmail('admin@company.com');
    await c.userStore.updatePassword(admin.id, await bcrypt.hash('Rotated-pass-2026', 4));
    const maya = await c.userStore.findByEmail('maya@company.com');
    await c.userStore.mutate(maya.id, (u) => ({ ...u, name: 'A Different Maya' }));

    const emails = async (opts) => (await planCleanup(c, opts)).targets.map((t) => t.email);
    assert.deepEqual(await emails(), ['aarav@company.com', 'liam@company.com']);
    assert.ok((await emails({ confirmCompromised: ['admin@company.com'] })).includes('admin@company.com'));
    assert.ok(!(await emails({ confirmCompromised: ['maya@company.com'] })).includes('maya@company.com'));
    await assert.rejects(planCleanup(c, { confirmCompromised: ['owner@realco.test'] }), /only accepts/);
  } finally {
    await c.done();
  }
});
