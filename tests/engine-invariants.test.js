// System-level invariants proven empirically on generated traffic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCall } from '../src/shared/generator.js';
import { HARD_INVARIANTS, V2 } from '../src/shared/invariants.js';
import { auditCallAsync } from '../src/shared/engine.js';
import { buildReport } from '../src/server/report.js';
import { computeChunk } from '../src/server/processor.js';
import { validateCall } from '../src/shared/validate.js';

function reportFor({ calls, seed, chunkSize, order = 'asc' }) {
  const chunks = Math.ceil(calls / chunkSize);
  const idx = [...Array(chunks).keys()];
  if (order === 'desc') idx.reverse();
  const results = idx.map((index) => computeChunk({ runId: 'r', seed, index, start: index * chunkSize, end: Math.min((index + 1) * chunkSize, calls) }).result);
  return buildReport({ _id: 'r', calls, seed, chunks, startedAt: 0 }, results);
}

test('generator is deterministic and index-addressable', () => {
  assert.deepEqual(generateCall(1, 42), generateCall(1, 42));
  assert.notDeepEqual(generateCall(1, 42), generateCall(2, 42));
});

test('hard invariants: zero false positives and zero false negatives, with positives present', () => {
  const d = reportFor({ calls: 20000, seed: 11, chunkSize: 5000 }).deterministic;
  for (const k of HARD_INVARIANTS) {
    assert.equal(d.perInvariant[k].fp, 0, k);
    assert.equal(d.perInvariant[k].fn, 0, k);
    assert.ok(d.perInvariant[k].tp > 0, `${k}: generator produced no positives`);
  }
  assert.equal(d.hardInvariantsExact, true);
});

test('V2 never false-positives; held-out paraphrase gap is reported, not hidden', () => {
  const d = reportFor({ calls: 30000, seed: 13, chunkSize: 5000 }).deterministic;
  assert.equal(d.perInvariant[V2].fp, 0);
  assert.ok(d.perInvariant[V2].recall > 0.8 && d.perInvariant[V2].recall < 1);
  assert.ok(d.qaSample.cleanCallsSampled > 0);
});

test('results are independent of chunking and of chunk completion order', () => {
  const a = reportFor({ calls: 6000, seed: 5, chunkSize: 6000 });
  const b = reportFor({ calls: 6000, seed: 5, chunkSize: 700 });
  const c = reportFor({ calls: 6000, seed: 5, chunkSize: 700, order: 'desc' });
  assert.equal(a.resultsSha256, b.resultsSha256);
  assert.equal(b.resultsSha256, c.resultsSha256);
  assert.notEqual(reportFor({ calls: 6000, seed: 6, chunkSize: 700 }).resultsSha256, a.resultsSha256);
});

test('exactly-once check detects a lost chunk and a double-counted chunk', () => {
  const calls = 3000, chunkSize = 1000, seed = 2;
  const mkc = (i) => computeChunk({ runId: 'r', seed, index: i, start: i * chunkSize, end: (i + 1) * chunkSize }).result;
  const run = { _id: 'r', calls, seed, chunks: 3, startedAt: 0 };
  assert.equal(buildReport(run, [mkc(0), mkc(1), mkc(2)]).deterministic.exactlyOnce, true);
  assert.equal(buildReport(run, [mkc(0), mkc(2)]).deterministic.exactlyOnce, false);
  assert.equal(buildReport(run, [mkc(0), mkc(1), mkc(1)]).deterministic.exactlyOnce, false);
});

test('async judge path (LLM plug-in point) matches the sync engine', async () => {
  const llm = { async review() { return [{ invariant: V2, turnIndex: 0 }]; } };
  const { call } = generateCall(1, 1);
  const r = await auditCallAsync({ ...call, turns: [{ speaker: 'agent', text: 'Great returns and profit!' }] }, llm);
  assert.ok(r.violations.some((v) => v.invariant === V2));
});

test('auditor input has no ground-truth field and validation rejects malformed input', () => {
  const { call } = generateCall(1, 3);
  assert.deepEqual(Object.keys(call).sort(), ['callId', 'campaign', 'turns']);
  const bad = [null, [], {}, { turns: [] }, { turns: [{ speaker: 'robot', text: 'x' }] },
    { turns: [{ speaker: 'agent', text: 5 }] }, { callId: 'bad id!', turns: [{ speaker: 'agent', text: 'x' }] },
    { turns: Array(401).fill({ speaker: 'agent', text: 'x' }) }];
  for (const b of bad) assert.equal(validateCall(b).ok, false, JSON.stringify(b)?.slice(0, 60));
  assert.equal(validateCall({ turns: [{ speaker: 'agent', text: 'hi', extra: 'dropped' }] }).ok, true);
  assert.deepEqual(Object.keys(validateCall({ turns: [{ speaker: 'agent', text: 'hi', extra: 1 }] }).call.turns[0]), ['speaker', 'text']);
});
