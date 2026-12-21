/*
 * Optional one-off maintenance: link legacy updates (no userId) to their owner.
 *
 * Legacy updates are visible to admins only. This script attaches a userId ONLY when the
 * stored internName matches exactly one intern account (case-insensitive). Ambiguous or
 * unmatched records are left untouched. Nothing is ever deleted.
 *
 * Usage (from /server):
 *   node scripts/link-legacy-updates.js           # dry run, prints what would change
 *   node scripts/link-legacy-updates.js --apply   # perform the changes
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { createStores } = require('../src/storage/updateStore');
const Update = require('../src/models/Update');

async function main() {
  const apply = process.argv.includes('--apply');
  const { updateStore, userStore } = await createStores({ provisionAdmin: false });
  const interns = await userStore.listByRole('intern');
  const byName = new Map();
  for (const i of interns) {
    const key = i.name.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) || []), i]);
  }

  const { updates } = await updateStore.list();
  const legacy = updates.filter((u) => !u.userId);
  let linked = 0;
  let skipped = 0;
  for (const u of legacy) {
    const matches = byName.get(String(u.internName || '').trim().toLowerCase()) || [];
    if (matches.length !== 1) {
      skipped += 1;
      console.log(`SKIP  ${u.id} "${u.internName}" (${matches.length} matching interns)`);
      continue;
    }
    linked += 1;
    console.log(`${apply ? 'LINK ' : 'WOULD'} ${u.id} "${u.internName}" -> ${matches[0].email}`);
    if (apply) {
      if (updateStore.mode === 'mongodb') {
        await Update.updateOne({ _id: u.id }, { $set: { userId: matches[0].id } });
      } else {
        const all = await updateStore.readAllRaw();
        const idx = all.findIndex((x) => x.id === u.id);
        all[idx] = { ...all[idx], userId: matches[0].id };
        await require('fs/promises').writeFile(updateStore.filePath, JSON.stringify(all, null, 2) + '\n');
      }
    }
  }
  console.log(`\n${apply ? 'Linked' : 'Would link'} ${linked}, skipped ${skipped}, legacy total ${legacy.length}.`);
  if (!apply) console.log('Dry run only. Re-run with --apply to write changes.');
  if (mongoose.connection.readyState) await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
