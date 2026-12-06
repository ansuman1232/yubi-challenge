import { config } from './config.js';
import { createApp } from './app.js';
import { createConnection, createQueue } from './queue.js';
import { connectMongo } from './store/mongo.js';

const store = await connectMongo(config.mongoUrl);
const connection = createConnection();
const queue = createQueue(connection);
const server = createApp({ store, queue }).listen(config.port, () => console.log(`[api] listening on :${config.port}`));

const shutdown = async () => {
  server.close();
  await queue.close(); await connection.quit(); await store.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
