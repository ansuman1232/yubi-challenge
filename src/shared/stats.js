/** 95% Wilson score interval for a binomial proportion. */
export function wilson(k, n, z = 1.96) {
  if (n === 0) return [0, 1];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

// Latency histogram: quarter-octave buckets over nanoseconds. Mergeable across
// workers, unlike raw percentiles. Percentile error is at most ~19% (one bucket).
export const HIST_BUCKETS = 160;
export const histIndex = (ns) => Math.min(HIST_BUCKETS - 1, Math.floor(Math.log2(Math.max(ns, 1)) * 4));
export const histUpper = (idx) => 2 ** ((idx + 1) / 4);
export const newHist = () => new Array(HIST_BUCKETS).fill(0);

export function histMerge(a, b) { return a.map((x, i) => x + b[i]); }

export function histPercentile(hist, q) {
  const total = hist.reduce((s, x) => s + x, 0);
  if (total === 0) return 0;
  const target = Math.ceil(q * total);
  let acc = 0;
  for (let i = 0; i < hist.length; i++) { acc += hist[i]; if (acc >= target) return histUpper(i); }
  return histUpper(hist.length - 1);
}
