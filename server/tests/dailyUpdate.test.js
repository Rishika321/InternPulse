const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, NOON_IST } = require('./helpers/server');
const { TEST_ADMIN_PASSWORD, TEST_INTERN_PASSWORD, TEST_MENTOR_PASSWORD } = require('./helpers/fixtures');

const DAY = 24 * 60 * 60 * 1000;
const body = (didToday = 'work') => ({ didToday, planTomorrow: 'more' });

function run(name, fn) {
  test(name, async () => {
    const ctx = await startServer({ time: NOON_IST });
    try {
      const aarav = await ctx.tokenFor('aarav@company.com', TEST_INTERN_PASSWORD);
      const maya = await ctx.tokenFor('maya@company.com', TEST_INTERN_PASSWORD);
      await fn({
        ...ctx,
        aarav,
        maya,
        post: (token = aarav, payload = body()) => ctx.request(token, 'POST', '/api/updates', payload),
        today: (token = aarav) => ctx.request(token, 'GET', '/api/updates/today'),
        count: async () => (await ctx.updateStore.readAllRaw()).length,
      });
    } finally {
      await ctx.cleanup();
    }
  });
}

run('a second submission returns the existing update and changes nothing', async (c) => {
  assert.deepEqual((await c.today()).body, { date: '2026-12-22', update: null });
  const first = await c.post();
  assert.equal(first.status, 201);
  const second = await c.post(c.aarav, body('different'));
  assert.equal(second.status, 409);
  assert.equal(second.body.code, 'UPDATE_EXISTS');
  assert.equal(second.body.update.id, first.body.update.id);
  assert.equal(second.body.update.didToday, 'work');
  assert.equal(second.body.update.permissions.canEdit, true);
  assert.equal((await c.today()).body.update.id, first.body.update.id);
  assert.equal(await c.count(), 1);
});

run('editing updates the same record', async (c) => {
  const { id, createdAt } = (await c.post()).body.update;
  const edited = await c.request(c.aarav, 'PATCH', `/api/updates/${id}`, { didToday: 'edited' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.update.id, id);
  assert.equal(edited.body.update.createdAt, createdAt);
  assert.equal((await c.today()).body.update.didToday, 'edited');
  assert.equal(await c.count(), 1);
});

run('different interns can submit on the same day and only see their own', async (c) => {
  const a = await c.post(c.aarav);
  assert.equal((await c.today(c.maya)).body.update, null);
  const m = await c.post(c.maya);
  assert.deepEqual([a.status, m.status], [201, 201]);
  assert.equal((await c.today(c.maya)).body.update.id, m.body.update.id);
  assert.equal((await c.request(c.maya, 'PATCH', `/api/updates/${a.body.update.id}`, { didToday: 'x' })).status, 404);
});

run('client-supplied owner and date fields cannot bypass the rule', async (c) => {
  const maya = await c.userStore.findByEmail('maya@company.com');
  await c.post();
  const spoof = await c.post(c.aarav, {
    ...body(), userId: maya.id, dayKey: '2000-01-01', createdAt: '2000-01-01T00:00:00Z',
  });
  assert.equal(spoof.status, 409);
  assert.equal((await c.today(c.maya)).body.update, null);
});

run('the next APP_TIMEZONE day allows a new update and keeps the old one locked', async (c) => {
  c.clock.time = Date.parse('2026-12-22T18:29:59.000Z'); // 23:59:59 IST
  const first = await c.post();
  assert.equal((await c.post()).status, 409);
  c.clock.time = Date.parse('2026-12-22T18:30:00.000Z'); // 00:00 IST, same UTC day
  assert.deepEqual((await c.today()).body, { date: '2026-12-23', update: null });
  const next = await c.post();
  assert.equal(next.status, 201);
  assert.notEqual(next.body.update.id, first.body.update.id);
  const old = await c.request(c.aarav, 'PATCH', `/api/updates/${first.body.update.id}`, { didToday: 'x' });
  assert.equal(old.body.code, 'EDIT_WINDOW_CLOSED');
  assert.equal(await c.count(), 2);
});

run('a record saved before dayKey existed still counts, and history is preserved', async (c) => {
  const aarav = await c.userStore.findByEmail('aarav@company.com');
  const legacy = { userId: aarav.id, internName: aarav.name, ...body() };
  const older = await c.updateStore.create(legacy);
  const newer = await c.updateStore.create(legacy); // historical same-day duplicate
  await c.setCreatedAt(older.id, new Date(NOON_IST - 2000).toISOString());
  await c.setCreatedAt(newer.id, new Date(NOON_IST - 1000).toISOString());
  const before = await c.updateStore.readAllRaw();
  const res = await c.post();
  assert.equal(res.status, 409);
  assert.equal(res.body.update.id, newer.id);
  assert.deepEqual(await c.updateStore.readAllRaw(), before);
  c.clock.time += DAY;
  assert.equal((await c.post()).status, 201);
  assert.deepEqual((await c.updateStore.readAllRaw()).slice(0, 2), before);
});

run('a mentor-locked update is returned locked rather than replaced', async (c) => {
  const { id } = (await c.post()).body.update;
  const mentor = await c.tokenFor('alpha@company.com', TEST_MENTOR_PASSWORD);
  await c.request(mentor, 'POST', `/api/updates/${id}/feedback`, { text: 'ok' });
  const res = await c.post();
  assert.equal(res.status, 409);
  assert.equal(res.body.update.permissions.canEdit, false);
  assert.match(res.body.update.permissions.lockReason, /mentor/);
});

run('simultaneous submissions create exactly one record per intern', async (c) => {
  const results = await Promise.all(
    [c.aarav, c.maya].flatMap((token) => Array.from({ length: 10 }, () => c.post(token)))
  );
  for (const group of [results.slice(0, 10), results.slice(10)]) {
    assert.equal(group.filter((r) => r.status === 201).length, 1);
    assert.equal(group.filter((r) => r.status === 409).length, 9);
    assert.equal(new Set(group.map((r) => r.body.update.id)).size, 1);
  }
  assert.equal(await c.count(), 2);
});

run('today is intern-only and requires authentication', async (c) => {
  assert.equal((await c.today(null)).status, 401);
  const admin = await c.tokenFor('admin@company.com', TEST_ADMIN_PASSWORD);
  assert.equal((await c.today(admin)).status, 403);
});
