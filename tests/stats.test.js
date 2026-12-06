import test from 'node:test';
import assert from 'node:assert/strict';
import { histIndex, histMerge, histPercentile, newHist, wilson } from '../src/shared/stats.js';

test('wilson bounds', () => {
  assert.deepEqual(wilson(0, 0), [0, 1]);
  let [lo, hi] = wilson(0, 1000); assert.ok(lo === 0 && hi > 0 && hi < 0.01);
  [lo, hi] = wilson(1000, 1000); assert.ok(hi === 1 && lo > 0.99 && lo < 1);
  [lo, hi] = wilson(50, 100); assert.ok(lo < 0.5 && 0.5 < hi);
});

test('histogram merges across workers and percentiles are within one bucket', () => {
  const a = newHist(), b = newHist();
  for (let i = 0; i < 900; i++) a[histIndex(10_000)]++;   // 10us
  for (let i = 0; i < 100; i++) b[histIndex(1_000_000)]++; // 1ms
  const h = histMerge(a, b);
  const p50 = histPercentile(h, 0.5), p99 = histPercentile(h, 0.99);
  assert.ok(p50 >= 10_000 && p50 <= 10_000 * 1.2, String(p50));
  assert.ok(p99 >= 1_000_000 && p99 <= 1_000_000 * 1.2, String(p99));
  assert.equal(histPercentile(newHist(), 0.5), 0);
});
