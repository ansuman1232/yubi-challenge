// Real BullMQ + real Redis. Skipped (loudly) when no Redis is reachable.
// Proves: distributed result == inline result; retries and duplicate adds cannot
// double-count; a worker crash mid-run still yields exactly-once.
import test from 'node:test';
import assert from 'node:assert/strict';
import IORedis from 'ioredis';
import { Queue } from 'bullmq';
import { createAuditWorker } from '../src/server/queue.js';
import { DEFAULT_JOB_OPTS } from '../src/server/queue.js';
import { computeChunk, processChunk } from '../src/server/processor.js';
import { buildReport } from '../src/server/report.js';
import { getReport, startRun, waitForRun } from '../src/server/runs.js';
import { createMemoryStore } from '../src/server/store/memory.js';

const url = process.env.REDIS_URL || 'redis://localhost:6379';
async function redisUp() {
  const c = new IORedis(url, { lazyConnect: true, maxRetriesPerRequest: 0, retryStrategy: () => null, connectTimeout: 800 });
  c.on('error', () => {});
  try { await c.connect(); await c.ping(); await c.quit(); return true; } catch { c.disconnect(); return false; }
}
const up = await redisUp();
if (!up) console.warn(`SKIP: no Redis at ${url}; BullMQ integration tests not run`);

function inlineReport({ calls, seed, chunkSize }) {
  const chunks = Math.ceil(calls / chunkSize);
  const results = [...Array(chunks).keys()].map((index) => computeChunk({ runId: 'x', seed, index, start: index * chunkSize, end: Math.min((index + 1) * chunkSize, calls) }).result);
  return buildReport({ _id: 'x', calls, seed, chunks, startedAt: 0 }, results);
}

async function harness(name, processorWrap) {
  const connection = new IORedis(url, { maxRetriesPerRequest: null });
  const store = createMemoryStore();
  const queue = new Queue(name, { connection, defaultJobOptions: { ...DEFAULT_JOB_OPTS, backoff: { type: 'fixed', delay: 20 } } });
  const base = async (job) => processChunk(job.data, store);
  const worker = createAuditWorker({ connection, store, name, concurrency: 3, processor: processorWrap ? processorWrap(base) : base });
  await worker.waitUntilReady();
  return { store, queue, worker, async close() { await worker.close(); await queue.obliterate({ force: true }); await queue.close(); await connection.quit(); } };
}

test('BullMQ run equals inline run (same hash), exactly once', { skip: !up }, async () => {
  const h = await harness(`t-eq-${Date.now()}`);
  try {
    const run = await startRun({ store: h.store, queue: h.queue, calls: 12000, seed: 21, chunkSize: 1000 });
    await waitForRun(h.store, run._id, { timeoutMs: 30000, queue: h.queue });
    const { report } = await getReport(h.store, run._id);
    assert.equal(report.deterministic.exactlyOnce, true);
    assert.equal(report.resultsSha256, inlineReport({ calls: 12000, seed: 21, chunkSize: 1000 }).resultsSha256);
    assert.equal(report.gatePass, true);
  } finally { await h.close(); }
});

test('transient failures are retried and still count exactly once', { skip: !up }, async () => {
  const attemptsSeen = new Map();
  const h = await harness(`t-retry-${Date.now()}`, (base) => async (job) => {
    const n = (attemptsSeen.get(job.id) ?? 0) + 1;
    attemptsSeen.set(job.id, n);
    if (job.data.index % 3 === 0 && n === 1) throw new Error('simulated crash before write');
    if (job.data.index % 3 === 1 && n === 1) { await base(job); throw new Error('simulated crash AFTER write'); } // work done, ack lost
    return base(job);
  });
  try {
    const run = await startRun({ store: h.store, queue: h.queue, calls: 9000, seed: 4, chunkSize: 1000 });
    await waitForRun(h.store, run._id, { timeoutMs: 30000, queue: h.queue });
    const { report } = await getReport(h.store, run._id);
    assert.equal(report.deterministic.exactlyOnce, true);
    assert.equal(report.resultsSha256, inlineReport({ calls: 9000, seed: 4, chunkSize: 1000 }).resultsSha256);
    assert.ok([...attemptsSeen.values()].some((n) => n > 1), 'test must actually exercise retries');
  } finally { await h.close(); }
});

test('duplicate enqueue of a run is deduplicated by deterministic job ids', { skip: !up }, async () => {
  const h = await harness(`t-dup-${Date.now()}`);
  try {
    const opts = { store: h.store, queue: h.queue, calls: 4000, seed: 9, chunkSize: 1000, runId: 'fixed-run' };
    await startRun(opts);
    await startRun(opts); // double submit
    await waitForRun(h.store, 'fixed-run', { timeoutMs: 30000 });
    const counts = await h.queue.getJobCounts('completed', 'waiting', 'active');
    assert.ok(counts.completed <= 4, `expected at most 4 jobs, saw ${counts.completed}`);
    assert.equal((await getReport(h.store, 'fixed-run')).report.deterministic.exactlyOnce, true);
  } finally { await h.close(); }
});

test('a chunk processed twice (at-least-once delivery) cannot double-count', async () => {
  const store = createMemoryStore();
  const data = { runId: 'r', seed: 1, start: 0, end: 500, index: 0 };
  await processChunk(data, store); await processChunk(data, store);
  const run = { _id: 'r', calls: 500, seed: 1, chunks: 1, startedAt: 0 };
  const rep = buildReport(run, await store.listChunkResults('r'));
  assert.equal(rep.deterministic.exactlyOnce, true);
  assert.equal(rep.deterministic.calls, 500);
  assert.equal((await store.listCalls({ limit: 1000 })).total, rep.deterministic.flaggedCalls);
});
