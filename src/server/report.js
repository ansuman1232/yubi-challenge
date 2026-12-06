import { createHash } from 'node:crypto';
import { ALL_INVARIANTS, HARD_INVARIANTS, V2 } from '../shared/invariants.js';
import { histMerge, histPercentile, newHist, wilson } from '../shared/stats.js';

export function stableStringify(x) {
  if (Array.isArray(x)) return `[${x.map(stableStringify).join(',')}]`;
  if (x && typeof x === 'object') {
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(x[k])}`).join(',')}}`;
  }
  return JSON.stringify(x);
}

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

/** Pure function of the run doc + chunk results. Recomputable at any time. */
export function buildReport(run, chunks) {
  const sorted = [...chunks].sort((a, b) => a.start - b.start);
  const n = sorted.reduce((s, c) => s + c.n, 0);
  const idxSum = sorted.reduce((s, c) => s + c.idxSum, 0);
  const contiguous = sorted.every((c, k) => k === sorted.length - 1 || c.start + c.n === sorted[k + 1].start);
  const exactlyOnce = n === run.calls && sorted.length === run.chunks && contiguous
    && sorted[0]?.start === 0 && idxSum === (run.calls * (run.calls - 1)) / 2;

  const per = {};
  for (const k of ALL_INVARIANTS) {
    const [tp, fp, fn] = [0, 1, 2].map((j) => sorted.reduce((s, c) => s + c.inv[k][j], 0));
    const [lo, hi] = wilson(tp, tp + fn);
    per[k] = {
      tp, fp, fn,
      precision: tp + fp ? tp / (tp + fp) : 1,
      recall: tp + fn ? tp / (tp + fn) : 1,
      recallCi95: [round(lo, 4), round(hi, 4)],
    };
  }
  const qaN = sorted.reduce((s, c) => s + c.qaN, 0);
  const qaMiss = sorted.reduce((s, c) => s + c.qaMiss, 0);
  const [, qaHi] = wilson(qaMiss, qaN);
  const det = {
    calls: n, seed: run.seed, exactlyOnce, perInvariant: per,
    judgeFraction: round(sorted.reduce((s, c) => s + c.judged, 0) / Math.max(n, 1), 4),
    flaggedCalls: sorted.reduce((s, c) => s + c.flagged, 0),
    qaSample: { cleanCallsSampled: qaN, violationsMissed: qaMiss, missRateUpper95: round(qaHi, 4) },
    hardInvariantsExact: HARD_INVARIANTS.every((k) => per[k].fp === 0 && per[k].fn === 0),
    v2ZeroFalsePositives: per[V2].fp === 0,
  };
  const hist = sorted.reduce((h, c) => histMerge(h, c.hist), newHist());
  const finishedAt = sorted.reduce((m, c) => Math.max(m, c.completedAt), 0);
  const wall = Math.max((finishedAt - run.startedAt) / 1000, 0.001);
  const busy = sorted.reduce((s, c) => s + c.busyMs, 0) / 1000;
  const us = (q) => round(histPercentile(hist, q) / 1000, 2);
  return {
    runId: run._id,
    deterministic: det,
    resultsSha256: createHash('sha256').update(stableStringify(det)).digest('hex'),
    gatePass: det.exactlyOnce && det.hardInvariantsExact && det.v2ZeroFalsePositives,
    timing: {
      wallSeconds: round(wall, 2), callsPerSecond: Math.round(n / wall), workerBusySeconds: round(busy, 2),
      auditUsP50: us(0.5), auditUsP99: us(0.99), auditUsP999: us(0.999), chunks: sorted.length, mode: run.mode ?? 'bullmq',
    },
  };
}

export function renderMarkdown(r) {
  const d = r.deterministic, t = r.timing, qa = d.qaSample;
  const rows = ['| Invariant | TP | FP | FN | Precision | Recall | Recall 95% CI |', '|---|---|---|---|---|---|---|'];
  for (const [k, v] of Object.entries(d.perInvariant)) {
    rows.push(`| ${k} | ${v.tp} | ${v.fp} | ${v.fn} | ${v.precision.toFixed(4)} | ${v.recall.toFixed(4)} | ${v.recallCi95[0].toFixed(3)}-${v.recallCi95[1].toFixed(3)} |`);
  }
  return [
    `# Audit report (${d.calls.toLocaleString('en-US')} calls, seed ${d.seed})`, '',
    `- Exactly-once processing: **${d.exactlyOnce}**`,
    `- Hard invariants (V1,V3-V7) exact (FP=FN=0): **${d.hardInvariantsExact}**`,
    `- V2 zero false positives: **${d.v2ZeroFalsePositives}**`,
    `- Flagged calls (review queue): ${d.flaggedCalls.toLocaleString('en-US')}`,
    `- Calls escalated to semantic judge: ${(d.judgeFraction * 100).toFixed(1)}%`,
    `- QA sample: ${qa.violationsMissed} missed in ${qa.cleanCallsSampled} sampled clean calls (residual miss-rate upper bound ${(qa.missRateUpper95 * 100).toFixed(2)}% @95%)`,
    `- Results hash: \`${r.resultsSha256}\``, '', ...rows, '',
    `**Throughput:** ${t.callsPerSecond.toLocaleString('en-US')} calls/s through ${t.mode === 'inline' ? 'inline shards, no broker' : 'BullMQ'} (${t.chunks} chunk jobs, wall ${t.wallSeconds}s, worker busy ${t.workerBusySeconds}s); ` +
    `per-call audit p50 ~${t.auditUsP50}us, p99 ~${t.auditUsP99}us, p99.9 ~${t.auditUsP999}us (histogram buckets, <=19% error).`, '',
  ].join('\n');
}
