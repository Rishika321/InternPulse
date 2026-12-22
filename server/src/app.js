const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { createAuthMiddleware } = require('./middleware/auth');
const { createAuthRouter } = require('./routes/auth');
const { createUpdatesRouter } = require('./routes/updates');
const { createAdminRouter } = require('./routes/admin');
const { createReportsRouter } = require('./routes/reports');
const { createStatsRouter } = require('./routes/stats');
const { createLoginLimiter } = require('./security/loginLimiter');
const { resolveAllowedOrigins } = require('./security/cors');
const { createUpdateLock } = require('./updateLock');

function createApp(storesOrUpdateStore, maybeUserStore, maybeInviteStore) {
  const updateStore = storesOrUpdateStore?.updateStore || storesOrUpdateStore;
  const userStore = storesOrUpdateStore?.userStore || maybeUserStore;
  const inviteStore = storesOrUpdateStore?.inviteStore || maybeInviteStore || null;

  // Optional overrides, used by tests to control the clock and environment.
  const { env = process.env, now = () => Date.now() } = storesOrUpdateStore || {};
  const loginLimiter = createLoginLimiter({ now });
  const updateLock = createUpdateLock({ timeZone: env.APP_TIMEZONE, now });

  const app = express();
  const authMiddleware = createAuthMiddleware(userStore);

  app.use(cors({ origin: resolveAllowedOrigins(env) }));
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storageMode: updateStore.mode,
    });
  });

  app.use('/api/auth', createAuthRouter(userStore, inviteStore, authMiddleware, loginLimiter));
  app.use('/api/updates', createUpdatesRouter(updateStore, userStore, authMiddleware, updateLock));
  app.use('/api/admin', createAdminRouter({ updateStore, userStore, inviteStore }, authMiddleware));
  app.use('/api/reports', createReportsRouter(updateStore, userStore, authMiddleware));
  app.use('/api/stats', createStatsRouter({ updateStore, userStore }, authMiddleware));

  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err, _req, res, _next) => {
    console.error('[server error]', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
