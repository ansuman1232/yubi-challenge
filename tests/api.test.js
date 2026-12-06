// HTTP API against the real Express app, in-memory store, stub queue.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server/app.js';
import { createMemoryStore } from '../src/server/store/memory.js';
import { processCall } from '../src/server/processor.js';

let server, base, store;
const added = [];
before(async () => {
  store = createMemoryStore();
  const queue = {
    async add(name, data, opts) { added.push({ name, data, opts }); },
    async addBulk(jobs) { added.push(...jobs); },
    async getJob() { return null; },
    async getJobCounts() { return { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 }; },
  };
  server = createApp({ store, queue, staticDir: null }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const post = (path, body, raw) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw ?? JSON.stringify(body) });

test('POST /api/calls validates input', async () => {
  assert.equal((await post('/api/calls', { turns: [] })).status, 400);
  assert.equal((await post('/api/calls', null, '{not json')).status, 400);
  assert.equal((await post('/api/calls', { callId: 'x y', turns: [{ speaker: 'agent', text: 'hi' }] })).status, 400);
});

test('ingest -> queue -> audit -> fetch -> review, and duplicate callId is rejected', async () => {
  const body = { callId: 'real-1', turns: [{ speaker: 'agent', text: 'Hello, we guarantee returns.' }, { speaker: 'customer', text: 'ok' }] };
  const r = await post('/api/calls', body);
  assert.equal(r.status, 202);
  const job = added.find((j) => j.opts?.jobId === 'call__real-1');
  assert.ok(job && job.name === 'call');
  await processCall(job.data, store); // what the BullMQ worker would do
  const doc = await (await fetch(`${base}/api/calls/real-1`)).json();
  assert.ok(doc.violations.some((v) => v.invariant === 'V2_PROHIBITED_CLAIM'));
  assert.equal((await post('/api/calls', body)).status, 409);

  const list = await (await fetch(`${base}/api/calls?invariant=V2_PROHIBITED_CLAIM&review=pending`)).json();
  assert.equal(list.total, 1);
  assert.equal('turns' in list.items[0], false); // list is summary-only
  assert.equal((await post('/api/calls/real-1/review', { verdict: 'nope' })).status, 400);
  assert.equal((await post('/api/calls/real-1/review', { verdict: 'confirmed' })).status, 200);
  assert.equal((await post('/api/calls/missing/review', { verdict: 'confirmed' })).status, 404);
  const pending = await (await fetch(`${base}/api/calls?review=pending`)).json();
  assert.equal(pending.total, 0);
});

test('query validation and 404s', async () => {
  assert.equal((await fetch(`${base}/api/calls?invariant=BOGUS`)).status, 400);
  assert.equal((await fetch(`${base}/api/calls?limit=0`)).status, 400);
  assert.equal((await fetch(`${base}/api/calls/nope`)).status, 404);
  assert.equal((await fetch(`${base}/api/runs/latest`)).status, 404);
});

test('POST /api/runs validates bounds and enqueues deterministic job ids', async () => {
  assert.equal((await post('/api/runs', { calls: 0 })).status, 400);
  assert.equal((await post('/api/runs', { calls: 10_000_000 })).status, 400);
  const r = await post('/api/runs', { calls: 5000, seed: 3 });
  assert.equal(r.status, 202);
  const { runId, chunks } = await r.json();
  assert.equal(chunks, 2);
  assert.ok(added.some((j) => j.opts?.jobId === `${runId}__0`) && added.some((j) => j.opts?.jobId === `${runId}__1`));
  const prog = await (await fetch(`${base}/api/runs/${runId}`)).json();
  assert.equal(prog.complete, false);
  assert.equal(prog.report, null);
});
