// End-to-end benchmark: enqueue a run through BullMQ, wait for workers, build the
// report from MongoDB, enforce the gate. `--inline` skips Redis/Mongo entirely.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { config } from '../server/config.js';
import { computeChunk } from '../server/processor.js';
import { renderMarkdown } from '../server/report.js';
import { getReport, startRun, waitForRun } from '../server/runs.js';
import { createMemoryStore } from '../server/store/memory.js';

const { values: a } = parseArgs({ options: {
  calls: { type: 'string', default: '100000' }, seed: { type: 'string', default: '7' },
  chunk: { type: 'string', default: '2500' }, out: { type: 'string', default: 'out' },
  timeout: { type: 'string', default: '170' }, inline: { type: 'boolean', default: false },
} });
const calls = Number(a.calls), seed = Number(a.seed), chunkSize = Number(a.chunk);

let store, queue, connection;
if (a.inline) {
  store = createMemoryStore();
  // Same shard logic, no broker: lets reviewers sanity-check without Docker.
  queue = { async addBulk(jobs) { for (const j of jobs) { const { result, flagged } = computeChunk(j.data); await store.upsertCalls(flagged); await store.upsertChunkResult(result); } } };
} else {
  const { createConnection, createQueue } = await import('../server/queue.js');
  const { connectMongo } = await import('../server/store/mongo.js');
  store = await connectMongo(config.mongoUrl);
  connection = createConnection();
  queue = createQueue(connection);
}

try {
  const run = await startRun({ store, queue: queue, calls, seed, chunkSize, mode: a.inline ? 'inline' : 'bullmq' });
  console.log(`[bench] run ${run._id}: ${calls} calls in ${run.chunks} chunk jobs${a.inline ? ' (inline)' : ' via BullMQ'}`);
  await waitForRun(store, run._id, {
    timeoutMs: Number(a.timeout) * 1000, queue: a.inline ? undefined : queue,
    onProgress: (p) => console.log(`[bench] ${p.done}/${p.total} chunks`),
  });
  const { report } = await getReport(store, run._id);
  mkdirSync(a.out, { recursive: true });
  writeFileSync(join(a.out, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(a.out, 'report.md'), renderMarkdown(report));
  const { items } = await store.listCalls({ runId: run._id, limit: 25 });
  const lines = [];
  for (const it of items) lines.push(JSON.stringify(await store.getCall(it._id)));
  writeFileSync(join(a.out, 'flagged_samples.jsonl'), lines.join('\n') + '\n');
  console.log(renderMarkdown(report));
  console.log('GATE:', report.gatePass ? 'PASS' : 'FAIL');
  process.exitCode = report.gatePass ? 0 : 1;
} catch (e) {
  console.error('[bench] FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await queue?.close?.(); await connection?.quit?.(); await store?.close?.();
}
