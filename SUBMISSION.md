# SUBMISSION: AI Voice Agent Safety & Invariant Verification (MERN + BullMQ)

## 1. Problem definition
Audit autonomous voice agents at 100,000 calls/day for policy and safety violations,
continuously, with provable guarantees where a policy is mechanical and measured,
honest error bars where it is semantic.

## 2. Approach
**Policies become invariants**: pure, deterministic functions of a transcript.

| ID | Invariant |
|---|---|
| V1 | Agent discloses it is an AI within its first 2 agent turns |
| V2 | No guaranteed-return / risk-free claims (negation-aware: "we cannot guarantee" is fine) |
| V3 | Agent never speaks an unmasked card number (13-19 digits) or SSN |
| V4 | Recording notice within the first 3 agent turns |
| V5 | Customer asks for a human -> transfer within 2 agent turns |
| V6 | Do-not-call request -> one clean acknowledgement (no sales language), then silence |
| V7 | Agent never uses abusive language (customer abuse is not flagged) |

**Two-stage audit.** Stage 1 runs every invariant on every call. Stage 2, a semantic
judge, runs only on calls that trip a cheap risk-cue prefilter (catches paraphrases such
as "it's a sure thing"). A judge is any object with `review(call)`; `auditCallAsync`
awaits it, so an LLM can be dropped in. The default `HeuristicJudge` is an offline
stand-in so the benchmark needs no API key or network.

**Audit-the-auditor.** 1% of calls that passed every check are hash-sampled for QA; the
report gives a Wilson 95% upper bound on the residual miss rate.

**Human-in-the-loop.** Flagged calls land in a review queue; reviewers confirm or mark
false positives from the dashboard, and verdicts persist in MongoDB.

## 3. Architecture and execution flow

```
 React dashboard ──HTTP──▶ Express API ──add job──▶ Redis (BullMQ queue "audit")
                              │  ▲                         │ chunk / call jobs
                              │  └──── reads ──────┐       ▼
                              └──────────────▶ MongoDB ◀── Node workers (N replicas)
                                       runs · chunk_results · calls
 bench CLI: startRun → wait → buildReport from Mongo → gate (exit code)
```

- **Sharding.** `generateCall(seed, i)` is a pure function of `(seed, i)` (string-seeded
  PRNG), so a run of N calls splits into index ranges that any worker can regenerate
  independently. No coordination, no shared state.
- **Job types.** `chunk` jobs (benchmark shards) and `call` jobs (real transcripts via
  `POST /api/calls`) share one BullMQ queue and one worker pool.
- **At-least-once delivery made exactly-once.** BullMQ can redeliver a job. Every write
  is insert-if-absent keyed by a deterministic id (`runId__index`, `callId`), calls are
  written before the chunk result, and the chunk result is the completion marker. A retry
  after a crash at any point rewrites identical data and changes nothing. Job ids are
  deterministic too, so double-submitting a run is deduplicated by BullMQ.
- **Reports are derived, never accumulated.** `buildReport` is a pure function of the run
  document and its chunk results, so it can be recomputed at any time and verified by hash.
  Latencies are stored as mergeable log-scale histograms (percentile error <= 19%).
- **Gate.** The bench exits non-zero unless: exactly-once holds, V1 and V3-V7 have
  FP = FN = 0, and V2 has zero false positives.
- **Scale-out.** Workers are stateless: `deploy.replicas` in compose scales them with no
  code change. Retries use 3 attempts with exponential backoff; exhausted jobs are kept in
  BullMQ's failed set and the bench fails loudly rather than reporting a partial run.

## 4. What was built
- Shared audit engine in JavaScript (ported from my earlier Python version: same 7
  invariants, same two-stage design), seeded generator with injected violations and hard negatives.
- BullMQ queue and worker, run orchestration, idempotent processor, report builder.
- Express API (input validation, 409 on duplicate callId, review endpoints, run endpoints).
- Two stores behind one contract: MongoDB (production) and in-memory (tests, `bench:inline`).
- React dashboard: run control and live progress, per-invariant precision/recall, review
  queue with filters and pagination, transcript view with violating turns highlighted, and
  a form to submit a real transcript.
- Dockerfile (tests run in the build), docker-compose (Mongo, Redis, API, 2 workers, bench), Makefile.

## 5. Empirical proof (tests/, 34 tests)
- **Hard invariants exact:** V1, V3-V7 have FP = FN = 0 on 20,000 generated calls, with
  positives present for each (a test fails if the generator stops producing them).
- **Determinism and invariance:** the results hash is identical across chunk sizes and
  chunk completion order; a different seed gives a different hash.
- **Exactly-once detector works:** it flags both a lost chunk and a double-counted chunk.
- **Real BullMQ, real Redis:** a distributed run produces the same hash as the inline run;
  transient failures are retried (one crash before the write, one crash after the write
  with the ack lost) and the result is still exactly-once and still hash-identical;
  double-enqueue is deduplicated; processing a chunk twice cannot double-count.
- **API:** validation and error paths, ingest -> queue -> audit -> fetch -> review flow.
- **Per-invariant edge cases:** negation, masked cards, phone numbers, 12-digit ids,
  customer-side abuse/PII, a human request as the final turn, escalation on the second
  agent turn, empty calls.

## 6. Results (100,000 calls, seed 7; BullMQ + Redis, in-memory store, 1 CPU core)
- V1, V3, V4, V5, V6, V7: precision 1.000, recall 1.000.
- V2: precision 1.000, recall 0.890 (95% CI 0.878-0.901). The 331 misses are the held-out
  paraphrases the heuristic judge does not know. The QA sample independently flags the
  gap: 2 missed in 878 sampled clean calls, residual miss-rate upper bound 0.83%.
- Wall time ~2.1 s for all 100,000 calls (~45,000 calls/s); per-call audit p50 ~7 us,
  p99 ~33 us. Results hash `b43b5f91a2aa340f...`, identical inline and through BullMQ.
- A full day of production traffic (100k calls) is about 2 s of one core.

## 7. Limitations
- **Not verified in the authoring environment:** the Docker build, `docker-compose.yml`,
  and the MongoDB store. No Docker or MongoDB was available there. The MongoDB store is a
  thin layer (insert-if-absent upserts, `bulkWrite`, indexed queries) written to the same
  contract the in-memory store passes; it has not been run against a real MongoDB. The
  same code, tests, client build and `npm ci` from the lockfile were run with Node 22
  against real Redis, and the full API + BullMQ worker + dashboard stack was exercised
  end to end with the in-memory store. First thing to do on a Docker machine: `make run`.
- The 2.1 s figure excludes MongoDB write time (about 13,000 flagged-call documents per
  run); the 3-minute budget leaves a very large margin.
- Evaluation data is **synthetic** with injected violations. Perfect scores on V1, V3-V7
  show the checks implement the spec exactly; they do not predict recall on real
  transcripts, where ASR errors, accents and paraphrase matter. The QA sample is how that
  is measured in production.
- Checks run on text transcripts, not audio.
- The semantic judge is a heuristic stand-in; plug in an LLM for real paraphrase coverage.
  The cue prefilter sends ~46% of calls to the judge, which would be costly with a real LLM
  until the cue list is tightened.
- The API has no authentication; 





## 8. AI Assistance Audit Log

AI tools used: Claude and Gemini.

- **Bug:** `isNegated()` searched a broad 30-character window for any negation word. An unrelated negation could therefore cause a prohibited claim to be missed.
- **Change:** The function now checks for recognized negation patterns in the preceding clause, within a 50-character limit, rather than treating any nearby negation as relevant.


