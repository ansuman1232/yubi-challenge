// Single-process dev mode: API + BullMQ worker + in-memory store (needs Redis only).
// Handy without MongoDB. Production uses src/server/index.js + src/worker/index.js.
import { config } from './config.js';
import { createApp } from './app.js';
import { createAuditWorker, createConnection, createQueue } from './queue.js';
import { createMemoryStore } from './store/memory.js';

const store = createMemoryStore();
const connection = createConnection();
const queue = createQueue(connection);
createAuditWorker({ connection, store });
createApp({ store, queue }).listen(config.port, () => console.log(`[dev] http://localhost:${config.port} (memory store)`));
