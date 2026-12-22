const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, NOON_IST } = require('./helpers/server');
const { TEST_ADMIN_PASSWORD, TEST_INTERN_PASSWORD, TEST_MENTOR_PASSWORD } = require('./helpers/fixtures');

const HOUR = 60 * 60 * 1000;

async function setup() {
  const ctx = await startServer({ time: NOON_IST });
  const aarav = await ctx.tokenFor('aarav@company.com', TEST_INTERN_PASSWORD);
  const maya = await ctx.tokenFor('maya@company.com', TEST_INTERN_PASSWORD);
  const admin = await ctx.tokenFor('admin@company.com', TEST_ADMIN_PASSWORD);
  const mentor = await ctx.tokenFor('alpha@company.com', TEST_MENTOR_PASSWORD);

  async function post(token = aarav, createdAt = new Date(NOON_IST - HOUR).toISOString()) {
    const res = await ctx.request(token, 'POST', '/api/updates', { didToday: 'work', planTomorrow: 'more' });
    assert.equal(res.status, 201);
    await ctx.setCreatedAt(res.body.update.id, createdAt);
    return res.body.update.id;
  }
  const edit = (token, id) => ctx.request(token, 'PATCH', `/api/updates/${id}`, { didToday: 'edited' });
  const remove = (token, id) => ctx.request(token, 'DELETE', `/api/updates/${id}`);
  const comment = (token, id) => ctx.request(token, 'POST', `/api/updates/${id}/feedback`, { text: 'Reviewed' });
  const view = async (token, id) => (await ctx.request(token, 'GET', `/api/updates/${id}`)).body.update;
  return { ...ctx, aarav, maya, admin, mentor, post, edit, remove, comment, view };
}

function run(name, fn) {
  test(name, async () => {
    const ctx = await setup();
    try {
      await fn(ctx);
    } finally {
      await ctx.cleanup();
    }
  });
}

run('intern can edit and delete their own update on the posting day', async (c) => {
  const id = await c.post();
  assert.deepEqual((await c.view(c.aarav, id)).permissions, { canEdit: true, canDelete: true, lockReason: null });
  const edited = await c.edit(c.aarav, id);
  assert.equal(edited.status, 200);
  assert.equal(edited.body.update.didToday, 'edited');
  const put = await c.request(c.aarav, 'PUT', `/api/updates/${id}`, { didToday: 'replaced', planTomorrow: 'next' });
  assert.equal(put.status, 200);
  assert.equal((await c.remove(c.aarav, id)).status, 200);
});

run('intern cannot edit (PATCH or PUT) or delete after the posting day', async (c) => {
  const id = await c.post();
  c.clock.time = NOON_IST + 24 * HOUR;
  for (const res of [
    await c.edit(c.aarav, id),
    await c.request(c.aarav, 'PUT', `/api/updates/${id}`, { didToday: 'x', planTomorrow: 'y' }),
    await c.remove(c.aarav, id),
  ]) {
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'EDIT_WINDOW_CLOSED');
    assert.match(res.body.error, /on the day they were posted/);
  }
  const update = await c.view(c.aarav, id);
  assert.equal(update.didToday, 'work');
  assert.equal(update.permissions.canEdit, false);
  assert.equal(update.permissions.canDelete, false);
});

run('the day boundary is midnight in APP_TIMEZONE, not UTC, and client offsets are ignored', async (c) => {
  // Posted 23:30 IST on the 22nd (18:00 UTC).
  const id = await c.post(c.aarav, '2026-12-22T18:00:00.000Z');
  c.clock.time = Date.parse('2026-12-22T18:29:59.000Z'); // 23:59:59 IST
  assert.equal((await c.edit(c.aarav, id)).status, 200);
  c.clock.time = Date.parse('2026-12-22T18:30:00.000Z'); // 00:00 IST on the 23rd, same UTC day
  assert.equal((await c.edit(c.aarav, id)).status, 403);
  const spoof = await c.request(c.aarav, 'PATCH', `/api/updates/${id}?tzOffset=720`, { didToday: 'z' });
  assert.equal(spoof.status, 403);

  // Posted 00:15 IST on the 22nd (still the 21st in UTC) is editable all of the 22nd.
  const early = await c.post(c.aarav, '2026-12-21T18:45:00.000Z');
  c.clock.time = NOON_IST;
  assert.equal((await c.edit(c.aarav, early)).status, 200);
});

run('a mentor comment blocks the intern from editing and deleting', async (c) => {
  const id = await c.post();
  assert.equal((await c.comment(c.mentor, id)).status, 200);
  for (const res of [await c.edit(c.aarav, id), await c.remove(c.aarav, id)]) {
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'MENTOR_COMMENTED');
  }
  const update = await c.view(c.aarav, id);
  assert.equal(update.didToday, 'work');
  assert.equal(update.permissions.canEdit, false);
  assert.match(update.permissions.lockReason, /mentor has commented/);
});

run('an admin comment alone does not lock the update', async (c) => {
  const id = await c.post();
  assert.equal((await c.comment(c.admin, id)).status, 200);
  assert.equal((await c.edit(c.aarav, id)).status, 200);
});

run('a mentor comment arriving between the check and the write still blocks', async (c) => {
  const id = await c.post();
  const addComment = () => c.updateStore.addFeedback(id, { text: 'late', authorName: 'M', authorRole: 'mentor' });
  for (const method of ['update', 'remove']) {
    const original = c.updateStore[method].bind(c.updateStore);
    c.updateStore[method] = async (...args) => {
      await addComment();
      return original(...args);
    };
  }
  assert.equal((await c.edit(c.aarav, id)).status, 403);
  assert.equal((await c.remove(c.aarav, id)).status, 403);
  assert.equal((await c.view(c.aarav, id)).didToday, 'work');
});

run("an intern cannot edit or delete another intern's update", async (c) => {
  const id = await c.post(c.aarav);
  assert.equal((await c.edit(c.maya, id)).status, 404);
  assert.equal((await c.remove(c.maya, id)).status, 404);
  assert.equal((await c.view(c.aarav, id)).didToday, 'work');
});

run('admin and mentor permissions are unchanged', async (c) => {
  const id = await c.post();
  await c.comment(c.mentor, id);
  c.clock.time = NOON_IST + 72 * HOUR;
  assert.equal((await c.edit(c.mentor, id)).status, 403);
  assert.equal((await c.remove(c.mentor, id)).status, 403);
  assert.equal((await c.comment(c.mentor, id)).status, 200);
  assert.equal((await c.edit(c.admin, id)).status, 200);
  assert.equal((await c.remove(c.admin, id)).status, 200);
});

run('unauthenticated edit and delete return 401', async (c) => {
  const id = await c.post();
  assert.equal((await c.edit(null, id)).status, 401);
  assert.equal((await c.remove(null, id)).status, 401);
});
