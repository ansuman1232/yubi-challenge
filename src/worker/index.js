import { config } from '../server/config.js';
import { createAuditWorker, createConnection } from '../server/queue.js';
import { connectMongo } from '../server/store/mongo.js';

const store = await connectMongo(config.mongoUrl);
const connection = createConnection();
const worker = createAuditWorker({ connection, store });
console.log(`[worker] started (concurrency ${config.concurrency}, queue "${config.queueName}")`);

const shutdown = async () => {
  await worker.close(); // waits for in-flight jobs to finish
  await connection.quit(); await store.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
