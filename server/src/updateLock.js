/**
 * When may an intern still edit or delete their own update?
 *   - only on the calendar day it was posted, and
 *   - only while no mentor has commented on it.
 *
 * "Day" is evaluated in one server-side timezone (APP_TIMEZONE). A timezone or offset sent by the
 * client is deliberately ignored here, otherwise it could be used to reopen a closed day.
 */
const { canModifyUpdate } = require('./access');

const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/** Returns a function mapping a date to YYYY-MM-DD in `timeZone`. Throws on an invalid zone. */
function createDayKey(timeZone = process.env.APP_TIMEZONE || DEFAULT_TIMEZONE) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (input) => {
    const date = new Date(input);
    return Number.isNaN(date.getTime()) ? '' : formatter.format(date);
  };
}

const MENTOR_LOCK = {
  code: 'MENTOR_COMMENTED',
  message: 'A mentor has commented on this update, so it can no longer be edited or deleted.',
};
const DAY_LOCK = {
  code: 'EDIT_WINDOW_CLOSED',
  message: 'Updates can only be edited or deleted on the day they were posted.',
};

function createUpdateLock({ timeZone, now = () => Date.now() } = {}) {
  const dayKey = createDayKey(timeZone);

  function getInternLock(update) {
    if ((update.comments || []).some((c) => c.authorRole === 'mentor')) return MENTOR_LOCK;
    const posted = dayKey(update.createdAt);
    // Unknown creation time fails closed.
    return posted && posted === dayKey(now()) ? null : DAY_LOCK;
  }

  /** Adds the caller's permissions so the UI never has to repeat these rules. */
  function withPermissions(user, update) {
    const lock = user.role === 'intern' ? getInternLock(update) : null;
    const allowed = canModifyUpdate(user, update) && !lock;
    return {
      ...update,
      permissions: { canEdit: allowed, canDelete: allowed, lockReason: lock ? lock.message : null },
    };
  }

  return { getInternLock, withPermissions, dayKey, now };
}

module.exports = { createUpdateLock, createDayKey, DEFAULT_TIMEZONE, MENTOR_LOCK };
