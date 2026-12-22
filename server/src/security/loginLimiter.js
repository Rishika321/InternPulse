/**
 * In-memory limiter for password guessing.
 *
 * Policy: at most `maxAttempts` consecutive failures for one key within `windowMs`. Reaching the
 * limit locks the key for `windowMs`. Attempts made while locked do not extend the lock, and a
 * correct password clears the counter.
 *
 * Each attempt is counted *before* the password is verified, so parallel requests cannot slip
 * past the limit. State lives in this process: it resets on restart and is not shared between
 * multiple server instances.
 */
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

function createLoginLimiter({
  maxAttempts = MAX_ATTEMPTS,
  windowMs = WINDOW_MS,
  maxKeys = 10000,
  now = () => Date.now(),
} = {}) {
  const entries = new Map();

  function makeRoom(time) {
    for (const [key, entry] of entries) {
      const lastAttempt = entry.attempts[entry.attempts.length - 1] || 0;
      if (entry.lockedUntil <= time && lastAttempt <= time - windowMs) entries.delete(key);
    }
    // Still full: drop the oldest unlocked entry so active lockouts survive a flood of new keys.
    if (entries.size >= maxKeys) {
      const victim = [...entries].find(([, e]) => e.lockedUntil <= time) || [...entries][0];
      entries.delete(victim[0]);
    }
  }

  return {
    /** Records an attempt and says whether it may proceed. */
    attempt(key) {
      const time = now();
      let entry = entries.get(key);
      if (entry && entry.lockedUntil > time) {
        return { allowed: false, retryAfterSeconds: Math.ceil((entry.lockedUntil - time) / 1000) };
      }
      if (!entry || entry.lockedUntil) {
        if (!entry && entries.size >= maxKeys) makeRoom(time);
        entry = { attempts: [], lockedUntil: 0 };
        entries.set(key, entry);
      }
      entry.attempts = entry.attempts.filter((t) => t > time - windowMs);
      entry.attempts.push(time);
      if (entry.attempts.length >= maxAttempts) entry.lockedUntil = time + windowMs;
      return { allowed: true, retryAfterSeconds: 0 };
    },
    reset(key) {
      entries.delete(key);
    },
  };
}

function sendLockedResponse(res, retryAfterSeconds) {
  const minutes = Math.ceil(retryAfterSeconds / 60);
  res.set('Retry-After', String(retryAfterSeconds));
  return res.status(429).json({
    error: `Too many failed attempts. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    retryAfterSeconds,
  });
}

module.exports = { createLoginLimiter, sendLockedResponse, MAX_ATTEMPTS, WINDOW_MS };
