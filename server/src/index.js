require('dotenv').config();
const { createStores } = require('./storage/updateStore');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 5000;

async function main() {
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
