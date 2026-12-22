/*
 * Disable the publicly exposed demo accounts. Dry run by default; nothing is ever deleted.
 *
 * Usage (from /server, with MONGODB_URI set in the environment or server/.env):
 *   node scripts/cleanup-demo-accounts.js                 # report only
 *   node scripts/cleanup-demo-accounts.js --apply         # back up, then disable
 *
 * Options:
 *   --create-admin                  first create a replacement admin from ADMIN_EMAIL /
 *                                   ADMIN_PASSWORD / ADMIN_NAME (needs --apply)
 *   --confirm-compromised=<email>   also disable a seeded account whose password was changed
 *                                   by someone you do not recognise (repeatable)
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { createStores } = require('../src/storage/updateStore');
const { planCleanup, applyCleanup, SEEDED_DEMO_ACCOUNTS } = require('../src/maintenance/demoCleanup');
const { getPasswordProblem } = require('../src/security/passwordPolicy');

async function createReplacementAdmin(userStore) {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = String(process.env.ADMIN_NAME || '').trim() || 'Administrator';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || SEEDED_DEMO_ACCOUNTS.some((d) => d.email === email)) {
    throw new Error('ADMIN_EMAIL must be a real email address that is not a demo account.');
  }
  const problem = getPasswordProblem(password);
  if (problem) throw new Error(`ADMIN_PASSWORD rejected: ${problem}`);
  if (await userStore.findByEmail(email)) throw new Error('ADMIN_EMAIL already belongs to an account.');
  await userStore.create({
    name, email, passwordHash: await bcrypt.hash(password, 10), role: 'admin', department: 'Administration',
  });
  console.log(`Created replacement admin ${email}. Sign in with it to verify before continuing to use the app.`);
}

async function main() {
  const args = process.argv.slice(2);
  const known = (a) => a === '--apply' || a === '--create-admin' || a.startsWith('--confirm-compromised=');
  if (!args.every(known)) throw new Error(`Unknown option: ${args.find((a) => !known(a))}`);
  const apply = args.includes('--apply');
  const confirmCompromised = args
    .filter((a) => a.startsWith('--confirm-compromised='))
    .map((a) => a.slice('--confirm-compromised='.length));

  // Never fall back silently to another database: a clean report on the wrong one is dangerous.
  const fileMode = String(process.env.STORAGE_MODE || '').toLowerCase() === 'file';
  if (!fileMode && !process.env.MONGODB_URI) {
    throw new Error('Set MONGODB_URI (the production connection string), or STORAGE_MODE=file.');
  }
  // A dry run must not create collections or indexes.
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const stores = await createStores({ storageMode: fileMode ? 'file' : 'mongodb', provisionAdmin: false });
  const where = fileMode ? 'local JSON files' : `MongoDB ${mongoose.connection.host}/${mongoose.connection.name}`;
  console.log(`Target: ${where}\nMode:   ${apply ? 'APPLY' : 'dry run'}\n`);
  if ((await stores.userStore.count()) === 0) {
    throw new Error('This database has no users. Check that MONGODB_URI names the production database.');
  }

  if (args.includes('--create-admin')) {
    if (!apply) throw new Error('--create-admin requires --apply.');
    await createReplacementAdmin(stores.userStore);
  }

  const plan = await planCleanup(stores, { confirmCompromised });
  for (const a of plan.accounts) console.log(`${a.email.padEnd(20)} ${a.reason}`);
  console.log('\nAdmin and mentor accounts (check that you recognise every one):');
  for (const u of plan.staff) console.log(`  ${u.role.padEnd(7)} ${u.email}${u.disabled ? ' (disabled)' : ''}`);
  if (plan.otherWeakAccounts.length) {
    console.log(`\nAlso using a leaked password (ask them to change it): ${plan.otherWeakAccounts.join(', ')}`);
  }
  for (const i of plan.pendingInvites) console.log(`Pending invite from demo admin, will be revoked: ${i.email} (${i.role})`);
  for (const i of plan.acceptedInvites) console.log(`REVIEW: account created by demo-admin invite: ${i.email} (${i.role})`);

  const noOtherAdmin = plan.remainingAdmins.length === 0 && plan.targets.some((a) => a.user.role === 'admin');
  if (noOtherAdmin) {
    console.log(
      '\nWARNING: the demo admin is the only usable admin and will NOT be disabled. Either\n' +
        '  - if it is really your admin account, sign in and change its password now, or\n' +
        '  - set ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME and re-run with --apply --create-admin.'
    );
    process.exitCode = 2;
  }

  if (!apply) {
    console.log(`\nDry run only: ${plan.targets.length} account(s) confirmed. Re-run with --apply to disable.`);
    return;
  }
  const result = await applyCleanup(plan, stores, { backupDir: path.resolve(__dirname, '../backups') });
  console.log(`\nDisabled: ${result.disabled.join(', ') || 'none'}; invites revoked: ${result.revoked}.`);
  if (result.backupFile) console.log(`Backup (contains password hashes, keep private): ${result.backupFile}`);
}

main()
  .catch((err) => {
    console.error(`Cleanup failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
