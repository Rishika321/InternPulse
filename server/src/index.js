require('dotenv').config();
const { createStores } = require('./storage/updateStore');
const { createApp } = require('./app');
const { assertJwtSecretConfigured } = require('./middleware/auth');

const PORT = Number(process.env.PORT) || 5000;

async function main() {
  assertJwtSecretConfigured();
  const stores = await createStores();
  const app = createApp(stores);

  app.listen(PORT, () => {
    console.log(
      `[server] Listening on http://localhost:${PORT} (storage: ${stores.updateStore.mode})`
    );
  });
}

main().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
