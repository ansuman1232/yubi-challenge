import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCall } from '../shared/validate.js';
import { ALL_INVARIANTS } from '../shared/invariants.js';
import { newCallId } from './processor.js';
import { MAX_CALLS, getReport, runProgress, startRun } from './runs.js';

const here = dirname(fileURLToPath(import.meta.url));
const VERDICTS = ['confirmed', 'false_positive'];

const int = (v, d, lo, hi) => {
  if (v === undefined) return d;
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : NaN;
};

export function createApp({ store, queue, staticDir = join(here, '../../dist/client') }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // Ingest one real transcript. Queued through BullMQ; audit happens in a worker.
  app.post('/api/calls', async (req, res) => {
    const v = validateCall(req.body);
    if (!v.ok) return res.status(400).json({ error: v.error });
    const call = { ...v.call, callId: v.call.callId ?? newCallId() };
    if (await store.getCall(call.callId)) return res.status(409).json({ error: 'callId already audited' });
    await queue.add('call', { call }, { jobId: `call__${call.callId}` });
    res.status(202).json({ callId: call.callId, status: 'queued' });
  });

  app.get('/api/calls', async (req, res) => {
    const { invariant, review, runId } = req.query;
    if (invariant !== undefined && !ALL_INVARIANTS.includes(invariant)) return res.status(400).json({ error: 'unknown invariant' });
    if (review !== undefined && ![...VERDICTS, 'pending'].includes(review)) return res.status(400).json({ error: 'bad review filter' });
    const limit = int(req.query.limit, 50, 1, 200), skip = int(req.query.skip, 0, 0, 1e9);
    if (Number.isNaN(limit) || Number.isNaN(skip)) return res.status(400).json({ error: 'bad limit/skip' });
    res.json(await store.listCalls({ invariant, review, runId: typeof runId === 'string' ? runId : undefined, limit, skip }));
  });

  app.get('/api/calls/:id', async (req, res) => {
    const doc = await store.getCall(req.params.id);
    if (doc) return res.json(doc);
    const job = await queue.getJob(`call__${req.params.id}`);
    if (job) return res.status(202).json({ callId: req.params.id, status: await job.getState() });
    res.status(404).json({ error: 'not found' });
  });

  app.post('/api/calls/:id/review', async (req, res) => {
    const verdict = req.body?.verdict;
    if (!VERDICTS.includes(verdict)) return res.status(400).json({ error: `verdict must be one of ${VERDICTS.join(', ')}` });
    const doc = await store.setReview(req.params.id, verdict);
    if (!doc) return res.status(404).json({ error: 'not found' });
    res.json({ callId: doc._id, review: doc.review });
  });

  app.post('/api/runs', async (req, res) => {
    const b = req.body ?? {};
    const calls = int(b.calls, 100_000, 1, MAX_CALLS), seed = int(b.seed, 7, -(2 ** 31), 2 ** 31);
    if (Number.isNaN(calls) || Number.isNaN(seed)) return res.status(400).json({ error: `calls must be 1..${MAX_CALLS}, seed an integer` });
    const run = await startRun({ store, queue, calls, seed });
    res.status(202).json({ runId: run._id, chunks: run.chunks });
  });

  app.get('/api/runs/latest', async (req, res) => {
    const run = await store.latestRun();
    if (!run) return res.status(404).json({ error: 'no runs yet' });
    res.json(await getReport(store, run._id));
  });

  app.get('/api/runs/:id', async (req, res) => {
    const out = await getReport(store, req.params.id);
    if (!out) return res.status(404).json({ error: 'not found' });
    res.json(out);
  });

  app.get('/api/queue', async (req, res) => {
    res.json(await queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed'));
  });

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api/') ? res.sendFile(join(staticDir, 'index.html')) : next()));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'body too large' });
    console.error('[api]', err);
    res.status(500).json({ error: 'internal error' });
  });
  return app;
}
