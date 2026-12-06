import { randomBytes } from 'node:crypto';
import { buildReport } from './report.js';

export const MAX_CALLS = 1_000_000;

/** Create a run and enqueue one idempotent job per shard. Job ids are deterministic
 *  (runId__index), so double-submitting a shard is deduplicated by BullMQ itself. */
export async function startRun({ store, queue, calls = 100_000, seed = 7, chunkSize = 2500, runId, mode = 'bullmq' }) {
  if (!Number.isInteger(calls) || calls < 1 || calls > MAX_CALLS) throw new RangeError(`calls must be an integer in [1, ${MAX_CALLS}]`);
  if (!Number.isInteger(seed)) throw new RangeError('seed must be an integer');
  if (!Number.isInteger(chunkSize) || chunkSize < 1) throw new RangeError('chunkSize must be a positive integer');
  runId = runId || `run-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  const chunks = Math.ceil(calls / chunkSize);
  const run = { _id: runId, calls, seed, chunkSize, chunks, mode, startedAt: Date.now() };
  await store.createRun(run);
  const jobs = [];
  for (let index = 0; index < chunks; index++) {
    const start = index * chunkSize;
    jobs.push({ name: 'chunk', data: { runId, seed, start, end: Math.min(start + chunkSize, calls), index }, opts: { jobId: `${runId}__${index}` } });
  }
  await queue.addBulk(jobs);
  return run;
}

export async function runProgress(store, runId) {
  const run = await store.getRun(runId);
  if (!run) return null;
  const done = await store.countChunkResults(runId);
  return { run, done, total: run.chunks, complete: done >= run.chunks };
}

export async function getReport(store, runId) {
  const p = await runProgress(store, runId);
  if (!p) return null;
  return { ...p, report: p.complete ? buildReport(p.run, await store.listChunkResults(runId)) : null };
}

export async function waitForRun(store, runId, { timeoutMs = 170_000, pollMs = 250, onProgress, queue } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = -1;
  for (;;) {
    const p = await runProgress(store, runId);
    if (!p) throw new Error(`run ${runId} not found`);
    if (p.done !== last) { last = p.done; onProgress?.(p); }
    if (p.complete) return p;
    if (queue) {
      const failed = (await queue.getFailed(0, 200)).filter((j) => j.id?.startsWith(`${runId}__`));
      if (failed.length > 0) throw new Error(`${failed.length} chunk job(s) exhausted retries (e.g. ${failed[0].id}: ${failed[0].failedReason}); run cannot complete`);
    }
    if (Date.now() > deadline) throw new Error(`timed out waiting for run ${runId}: ${p.done}/${p.total} chunks`);
    await new Promise((r) => setTimeout(r, pollMs));
  }
}
