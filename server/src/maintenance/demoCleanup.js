/**
 * Finds and disables the demo accounts that the first InternPulse release (14 Dec 2026) seeded
 * into an empty database, whose passwords are public in the repository history.
 *
 * An account is disabled only when its email, name and role match the seed record exactly AND the
 * leaked password still works (or the operator explicitly confirms that email as compromised).
 * Creation date is never used. Nothing is deleted.
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { PUBLICLY_LEAKED_PASSWORDS } = require('../security/passwordPolicy');

// Copied from seedInitialUsersIfEmpty() in commit 149937d.
const SEEDED_DEMO_ACCOUNTS = [
  { email: 'admin@company.com', name: 'Sarah Jenkins', role: 'admin', password: 'Admin@123' },
  { email: 'aarav@company.com', name: 'Aarav Patel', role: 'intern', password: 'Intern@123' },
  { email: 'maya@company.com', name: 'Maya Lin', role: 'intern', password: 'Intern@123' },
  { email: 'liam@company.com', name: 'Liam Chen', role: 'intern', password: 'Intern@123' },
];

async function usesLeakedPassword(passwordHash) {
  for (const password of PUBLICLY_LEAKED_PASSWORDS) {
    if (await bcrypt.compare(password, passwordHash || '')) return true;
  }
  return false;
}

/** Read-only. Classifies the four seeded identities and collects anything worth reviewing. */
async function planCleanup({ userStore, inviteStore }, { confirmCompromised = [] } = {}) {
  const confirmed = confirmCompromised.map((e) => e.trim().toLowerCase());
  const unknown = confirmed.filter((e) => !SEEDED_DEMO_ACCOUNTS.some((d) => d.email === e));
  if (unknown.length) {
    throw new Error(`--confirm-compromised only accepts seeded demo emails, not: ${unknown.join(', ')}`);
  }

  const accounts = [];
  for (const demo of SEEDED_DEMO_ACCOUNTS) {
    const user = await userStore.findByEmail(demo.email);
    const entry = { email: demo.email, user, disable: false };
    if (!user) {
      entry.reason = 'not found';
    } else if (user.name !== demo.name || user.role !== demo.role) {
      entry.reason = 'SKIPPED: name or role differs from the seeded record. Review manually.';
    } else if (await bcrypt.compare(demo.password, user.passwordHash)) {
      entry.disable = true;
      entry.reason = 'CONFIRMED: seeded identity and the public password still works';
    } else if (confirmed.includes(demo.email) && !user.disabled) {
      entry.disable = true;
      entry.reason = 'CONFIRMED BY OPERATOR as compromised (password was changed)';
    } else if (user.disabled) {
      entry.reason = 'already disabled';
    } else {
      entry.reason =
        'SKIPPED: password was changed. Treated as genuine. If nobody on your team changed it, ' +
        `re-run with --confirm-compromised=${demo.email}`;
    }
    accounts.push(entry);
  }

  const targets = accounts.filter((a) => a.disable);
  const targetIds = new Set(targets.map((a) => a.user.id));
  const admins = await userStore.listByRole('admin');
  const remainingAdmins = [];
  for (const admin of admins) {
    if (admin.disabled || targetIds.has(admin.id)) continue;
    const full = await userStore.findByEmail(admin.email);
    if (!(await usesLeakedPassword(full.passwordHash))) remainingAdmins.push(admin);
  }

  // Other accounts that chose a leaked password are reported, never changed automatically.
  const otherWeakAccounts = [];
  for (const user of await userStore.listByRole()) {
    if (user.disabled || SEEDED_DEMO_ACCOUNTS.some((d) => d.email === user.email)) continue;
    const full = await userStore.findByEmail(user.email);
    if (await usesLeakedPassword(full.passwordHash)) otherWeakAccounts.push(user.email);
  }

  const demoAdmin = targets.find((a) => a.user.role === 'admin');
  const invites = inviteStore && demoAdmin ? await inviteStore.list() : [];
  const issuedByDemoAdmin = invites.filter((i) => i.invitedBy?.id === demoAdmin?.user.id);

  return {
    accounts,
    targets,
    remainingAdmins,
    otherWeakAccounts,
    staff: [...admins, ...(await userStore.listByRole('mentor'))],
    pendingInvites: issuedByDemoAdmin.filter((i) => i.status === 'pending'),
    acceptedInvites: issuedByDemoAdmin.filter((i) => i.status === 'used'),
  };
}

async function writeBackup(plan, { updateStore }, backupDir) {
  const ids = new Set(plan.targets.map((a) => a.user.id));
  const { updates } = await updateStore.list({ userIds: [...ids] });
  const backup = {
    createdAt: new Date().toISOString(),
    users: plan.targets.map((a) => a.user), // includes password hashes: keep this file private
    updates,
    revokedInvites: plan.pendingInvites,
  };
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 });
  const file = path.join(backupDir, `demo-cleanup-${backup.createdAt.replace(/[:.]/g, '-')}.json`);
  await fs.writeFile(file, JSON.stringify(backup, null, 2), { mode: 0o600, flag: 'wx' });
  JSON.parse(await fs.readFile(file, 'utf8')); // verify before anything is changed
  return file;
}

/**
 * Applies a plan. The last usable admin is never disabled: in that case the admin account is
 * skipped (interns are still disabled) and `adminBlocked` is returned as true.
 */
async function applyCleanup(plan, stores, { backupDir }) {
  const adminBlocked = plan.remainingAdmins.length === 0 && plan.targets.some((a) => a.user.role === 'admin');
  const safe = adminBlocked
    ? { ...plan, targets: plan.targets.filter((a) => a.user.role !== 'admin'), pendingInvites: [] }
    : plan;
  if (safe.targets.length === 0) return { disabled: [], revoked: 0, backupFile: null, adminBlocked };

  const backupFile = await writeBackup(safe, stores, backupDir);
  const disabled = [];
  for (const { user, email } of safe.targets) {
    // Disabling ends existing sessions; replacing the hash keeps the old password dead even if
    // someone later re-enables the account.
    const hash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    if (!(await stores.userStore.updatePassword(user.id, hash))) throw new Error(`Could not update ${email}`);
    if (!(await stores.userStore.updateUser(user.id, { disabled: true }))) throw new Error(`Could not disable ${email}`);
    disabled.push(email);
  }
  for (const invite of safe.pendingInvites) await stores.inviteStore.revokeById(invite.id);
  return { disabled, revoked: safe.pendingInvites.length, backupFile, adminBlocked };
}

module.exports = { SEEDED_DEMO_ACCOUNTS, planCleanup, applyCleanup };
