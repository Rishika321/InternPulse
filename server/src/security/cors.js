const OFFICIAL_FRONTEND = 'https://intern-pulse.vercel.app';
const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

/**
 * CORS_ORIGINS (comma separated) replaces the defaults when set. Otherwise production allows the
 * official frontend only, and other environments also allow the local Vite dev server.
 */
function resolveAllowedOrigins(env = process.env) {
  const configured = String(env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (configured.some((origin) => origin.includes('*'))) {
    throw new Error('CORS_ORIGINS must list exact origins; wildcards are not allowed.');
  }
  if (configured.length > 0) return configured;
  return env.NODE_ENV === 'production' ? [OFFICIAL_FRONTEND] : [OFFICIAL_FRONTEND, ...DEV_ORIGINS];
}

module.exports = { resolveAllowedOrigins };
