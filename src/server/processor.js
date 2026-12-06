import { createHash, randomUUID } from 'node:crypto';
import { auditCall, auditCallAsync } from '../shared/engine.js';
import { generateCall } from '../shared/generator.js';
import { ALL_INVARIANTS } from '../shared/invariants.js';
import { histIndex, newHist } from '../shared/stats.js';

export const QA_PER_10K = 100; // 1% of "clean" calls sampled for audit-the-auditor

export function qaSampled(callId) {
  const h = createHash('sha256').update(callId).digest().readUInt32BE(0);
  return h % 10000 < QA_PER_10K;
}

/** Pure computation for one shard [start, end). No I/O: trivially testable. */
export function computeChunk({ runId, seed, start, end, index }) {
  const inv = Object.fromEntries(ALL_INVARIANTS.map((k) => [k, [0, 0, 0]])); // tp, fp, fn
  const hist = newHist();
  const flagged = [];
  let judged = 0, flaggedCount = 0, qaN = 0, qaMiss = 0, idxSum = 0;
  const t0 = performance.now();
  for (let i = start; i < end; i++) {
    const { call, truth } = generateCall(seed, i);
    const a = process.hrtime.bigint();
    const res = auditCall(call);
    hist[histIndex(Number(process.hrtime.bigint() - a))]++;
    idxSum += i;
    const det = new Set(res.violations.map((x) => x.invariant));
    const tr = new Set(truth);
    for (const k of ALL_INVARIANTS) {
      if (det.has(k) && tr.has(k)) inv[k][0]++;
      else if (det.has(k)) inv[k][1]++;
      else if (tr.has(k)) inv[k][2]++;
    }
    if (res.judged) judged++;
    if (det.size) {
      flaggedCount++;
      flagged.push({
        _id: call.callId, callId: call.callId, campaign: call.campaign, turns: call.turns,
        violations: res.violations, source: 'bench', runId, groundTruth: truth,
        review: null, auditedAt: Date.now(),
      });
    } else if (qaSampled(call.callId)) {
      qaN++;
      if (truth.length) qaMiss++;
    }
  }
  const result = {
    _id: `${runId}__${index}`, runId, index, start, n: end - start, idxSum, inv, judged,
    flagged: flaggedCount, qaN, qaMiss, hist, busyMs: performance.now() - t0, completedAt: Date.now(),
  };
  return { result, flagged };
}

/** Idempotent: safe to run any number of times for the same chunk (BullMQ is
 *  at-least-once). Calls are written first, the chunk result last: the chunk
 *  result is the completion marker, so a crash in between just redoes the upserts. */
export async function processChunk(data, store) {
  const { result, flagged } = computeChunk(data);
  await store.upsertCalls(flagged);
  await store.upsertChunkResult(result);
  return { n: result.n };
}

/** Real-traffic path: audit one ingested transcript. */
export async function processCall({ call }, store, judge) {
  const res = await auditCallAsync(call, judge);
  await store.upsertCalls([{
    _id: call.callId, callId: call.callId, campaign: call.campaign, turns: call.turns,
    violations: res.violations, judged: res.judged, source: 'ingest', review: null, auditedAt: Date.now(),
  }]);
  return { callId: call.callId, violations: res.violations.length };
}

export const newCallId = () => `ing-${randomUUID()}`;

export function makeProcessor(store, judge) {
  return async (job) => {
    switch (job.name) {
      case 'chunk': return processChunk(job.data, store);
      case 'call': return processCall(job.data, store, judge);
      default: throw new Error(`unknown job name: ${job.name}`);
    }
  };
}
