import { MongoClient } from 'mongodb';

const DUP = 11000;
const omitId = ({ _id, ...rest }) => rest;

// Concurrent retries can race two upserts of the same _id; the loser gets E11000.
// Insert-if-absent means the winner already stored identical data, so that is success.
async function ignoreDup(fn) {
  try { return await fn(); } catch (e) {
    const errs = e?.writeErrors ?? (e?.code === DUP ? [e] : null);
    if (errs && errs.length && errs.every((x) => (x.code ?? x.err?.code) === DUP)) return null;
    throw e;
  }
}

export function createMongoStore(db, client = null) {
  const runs = db.collection('runs');
  const chunks = db.collection('chunk_results');
  const calls = db.collection('calls');
  const insertIfAbsent = (col, d) =>
    ignoreDup(() => col.updateOne({ _id: d._id }, { $setOnInsert: omitId(d) }, { upsert: true }));

  return {
    async ensureIndexes() {
      await chunks.createIndex({ runId: 1, index: 1 });
      await calls.createIndex({ 'violations.invariant': 1, auditedAt: -1 });
      await calls.createIndex({ review: 1, auditedAt: -1 });
      await calls.createIndex({ runId: 1 });
      await runs.createIndex({ startedAt: -1 });
    },
    createRun: (run) => insertIfAbsent(runs, run),
    getRun: (id) => runs.findOne({ _id: id }),
    latestRun: () => runs.find().sort({ startedAt: -1 }).limit(1).next(),
    upsertChunkResult: (doc) => insertIfAbsent(chunks, doc),
    listChunkResults: (runId) => chunks.find({ runId }).sort({ index: 1 }).toArray(),
    countChunkResults: (runId) => chunks.countDocuments({ runId }),
    async upsertCalls(docs) {
      if (!docs.length) return;
      await ignoreDup(() => calls.bulkWrite(
        docs.map((d) => ({ updateOne: { filter: { _id: d._id }, update: { $setOnInsert: omitId(d) }, upsert: true } })),
        { ordered: false }));
    },
    getCall: (id) => calls.findOne({ _id: id }),
    async listCalls({ invariant, review, runId, flaggedOnly = true, limit = 50, skip = 0 } = {}) {
      const q = {};
      if (flaggedOnly) q['violations.0'] = { $exists: true };
      if (invariant) q['violations.invariant'] = invariant;
      if (review === 'pending') q.review = null;
      else if (review) q.review = review;
      if (runId) q.runId = runId;
      const [items, total] = await Promise.all([
        calls.find(q, { projection: { turns: 0 } }).sort({ auditedAt: -1, _id: 1 }).skip(skip).limit(limit).toArray(),
        calls.countDocuments(q),
      ]);
      return { total, items };
    },
    setReview: (id, verdict) =>
      calls.findOneAndUpdate({ _id: id }, { $set: { review: verdict, reviewedAt: Date.now() } }, { returnDocument: 'after' }),
    async close() { if (client) await client.close(); },
  };
}

export async function connectMongo(url) {
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const store = createMongoStore(client.db(), client);
  await store.ensureIndexes();
  return store;
}
