import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from './config.js';
import { makeProcessor } from './processor.js';

// BullMQ requires maxRetriesPerRequest: null on connections used by Workers.
export const createConnection = (url = config.redisUrl) => new IORedis(url, { maxRetriesPerRequest: null });

export const DEFAULT_JOB_OPTS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 500 },
  removeOnComplete: { count: 1000 },
  removeOnFail: false, // keep failures for inspection (dead-letter style)
};

export const createQueue = (connection, name = config.queueName) =>
  new Queue(name, { connection, defaultJobOptions: DEFAULT_JOB_OPTS });

export function createAuditWorker({ connection, store, judge, concurrency = config.concurrency,
  name = config.queueName, processor = makeProcessor(store, judge) }) {
  const worker = new Worker(name, processor, { connection, concurrency });
  worker.on('failed', (job, err) => console.error(`[worker] job ${job?.id} (${job?.name}) failed: ${err.message}`));
  worker.on('error', (err) => console.error(`[worker] error: ${err.message}`));
  return worker;
}
