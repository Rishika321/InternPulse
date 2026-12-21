/**
 * Central update-visibility rules. Every route that returns update data (lists, single
 * records, stats, exports) goes through these helpers so the rules cannot drift apart.
 *
 *   admin  -> everything, including legacy updates that have no owner
 *   mentor -> only updates owned by interns currently assigned to that mentor
 *   intern -> only their own updates
 *
 * Ownership is decided by the stored `userId` only. Names are never used for authorization.
 */

/**
 * Returns the list of owner userIds the caller may see, or null meaning "no restriction"
 * (admin only). An empty array means "nothing".
 */
async function getVisibleOwnerIds(user, userStore) {
  if (!user) return [];
  if (user.role === 'admin') return null;
  if (user.role === 'mentor') {
    const interns = await userStore.listByMentor(user.id);
    return interns.map((i) => i.id);
  }
  if (user.role === 'intern') return [user.id];
  return [];
}

/** Interns whose data the caller may see (used for dashboards and "who is pending"). */
async function getVisibleInterns(user, userStore) {
  if (!user) return [];
  if (user.role === 'admin') return userStore.listByRole('intern');
  if (user.role === 'mentor') return userStore.listByMentor(user.id);
  if (user.role === 'intern') return [user];
  return [];
}

/** Can `user` read this specific update? */
async function canViewUpdate(user, update, userStore) {
  if (!user || !update) return false;
  if (user.role === 'admin') return true;
  // Legacy/orphaned updates (no owner) are admin-only.
  if (!update.userId) return false;
  if (user.role === 'intern') return update.userId === user.id;
  if (user.role === 'mentor') {
    const owner = await userStore.findById(update.userId);
    return Boolean(
      owner && owner.role === 'intern' && owner.mentorId && owner.mentorId === user.id
    );
  }
  return false;
}

/** Can `user` modify/delete the content of this update? (owner intern, or admin) */
function canModifyUpdate(user, update) {
  if (!user || !update) return false;
  if (user.role === 'admin') return true;
  return user.role === 'intern' && Boolean(update.userId) && update.userId === user.id;
}

module.exports = {
  getVisibleOwnerIds,
  getVisibleInterns,
  canViewUpdate,
  canModifyUpdate,
};
