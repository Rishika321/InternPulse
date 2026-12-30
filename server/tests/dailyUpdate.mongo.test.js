// Runs against a real MongoDB only when MONGODB_TEST_URI is set. Uses its own throwaway database.
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Update = require('../src/models/Update');
const { createStores } = require('../src/storage/updateStore');
const { createDayKey } = require('../src/updateLock');

const uri = process.env.MONGODB_TEST_URI;
const toDayKey = createDayKey('Asia/Kolkata');
const NOW = Date.parse('2026-12-22T06:30:00.000Z');
const fields = (userId) => ({ userId, internName: userId, didToday: 'work', planTomorrow: 'more' });

  test('MongoDB: one update per intern per day', { skip: !uri && 'MONGODB_TEST_URI not set', timeout: 30000 }, async (t) => {
  const url = new URL(uri);
  url.pathname = `/internpulse_test_${process.pid}_${Date.now()}`;
  // Historical duplicates exist before the new index is built.
  await mongoose.connect(url.toString());
  const historic = { ...fields('a'), createdAt: new Date(NOW - 5 * 86400000) };
  await Update.collection.insertMany([{ ...historic }, { ...historic }]);
  await mongoose.disconnect();

  const { updateStore } = await createStores({ mongoUri: url.toString(), storageMode: 'mongodb', provisionAdmin: false });
  const post = (userId, now = NOW) => updateStore.createForDay(fields(userId), { now, toDayKey });
  try {
    await t.test('the unique index is built despite old data', async () => {
      assert.ok((await Update.collection.indexes()).some((i) => i.name === 'one_update_per_user_per_day' && i.unique));
    });

    await t.test('simultaneous submissions create one record per intern', async () => {
      const results = await Promise.all(['a', 'b'].flatMap((id) => Array.from({ length: 20 }, () => post(id))));
      assert.equal(results.filter((r) => r.created).length, 2);
      assert.equal(new Set(results.map((r) => r.update.id)).size, 2);
      assert.equal(await Update.countDocuments(), 4);
    });

    await t.test('the index alone rejects a duplicate insert', async () => {
      await assert.rejects(Update.create({ ...fields('a'), dayKey: toDayKey(NOW) }), { code: 11000 });
    });

    await t.test('editing keeps one record, and the next day allows another', async () => {
      const { update } = await post('a');
      const edited = await updateStore.update(update.id, { didToday: 'edited' });
      assert.equal(edited.id, update.id);
      assert.equal(edited.createdAt.getTime(), NOW);
      assert.equal((await post('a', NOW + 86400000)).created, true);
      assert.equal(await Update.countDocuments(), 5);
    });

    await t.test('a same-day record without dayKey counts', async () => {
      await Update.collection.insertOne({ ...fields('c'), createdAt: new Date(NOW - 1000) });
      assert.equal((await post('c')).created, false);
    });
  } finally {
    await Promise.all(
      Object.values(mongoose.connection.collections).map((collection) =>
        collection.drop().catch((err) => {
          if (err.codeName !== 'NamespaceNotFound') throw err;
        })
      )
    );
    await mongoose.disconnect();
  }
});