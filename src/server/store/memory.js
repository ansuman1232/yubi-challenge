// In-memory store with the same contract as the Mongo store. Used by unit tests and
// by `npm run bench:inline`. Insert-if-absent semantics ($setOnInsert) mirror Mongo
// so idempotency is tested against the same behaviour the real store has.
export function createMemoryStore() {
  const runs = new Map(), chunks = new Map(), calls = new Map();
  const clone = (x) => structuredClone(x);
  const summary = ({ turns, ...rest }) => rest;
  return {
    async createRun(run) { if (!runs.has(run._id)) runs.set(run._id, clone(run)); },
    async getRun(id) { return runs.has(id) ? clone(runs.get(id)) : null; },
    async latestRun() {
      const all = [...runs.values()].sort((a, b) => b.startedAt - a.startedAt);
      return all.length ? clone(all[0]) : null;
    },
    async upsertChunkResult(doc) { if (!chunks.has(doc._id)) chunks.set(doc._id, clone(doc)); },
    async listChunkResults(runId) {
      return [...chunks.values()].filter((c) => c.runId === runId).sort((a, b) => a.index - b.index).map(clone);
    },
    async countChunkResults(runId) { return [...chunks.values()].filter((c) => c.runId === runId).length; },
    async upsertCalls(docs) { for (const d of docs) if (!calls.has(d._id)) calls.set(d._id, clone(d)); },
    async getCall(id) { return calls.has(id) ? clone(calls.get(id)) : null; },
    async listCalls({ invariant, review, runId, flaggedOnly = true, limit = 50, skip = 0 } = {}) {
      let items = [...calls.values()];
      if (flaggedOnly) items = items.filter((c) => c.violations.length > 0);
      if (invariant) items = items.filter((c) => c.violations.some((v) => v.invariant === invariant));
      if (review === 'pending') items = items.filter((c) => !c.review);
      else if (review) items = items.filter((c) => c.review === review);
      if (runId) items = items.filter((c) => c.runId === runId);
      items.sort((a, b) => b.auditedAt - a.auditedAt || (a._id < b._id ? -1 : 1));
      return { total: items.length, items: items.slice(skip, skip + limit).map((c) => summary(clone(c))) };
    },
    async setReview(id, verdict) {
      const c = calls.get(id);
      if (!c) return null;
      c.review = verdict; c.reviewedAt = Date.now();
      return clone(c);
    },
    async close() {},
  };
}
