# Voice Agent Safety & Invariant Verification (Project 4, MERN + BullMQ)

Continuously audits autonomous voice-agent calls (100,000/day scale) against 7
machine-checkable safety invariants. **M**ongoDB stores results and the review queue,
**E**xpress serves the API, **R**eact is the dashboard, **N**ode runs the BullMQ
workers that do the auditing. Redis backs the queue.

## One command

```bash
make run
```

Builds the pinned image (the build **runs the test suite and fails on regression**),
starts MongoDB 7, Redis 7, the API and 2 BullMQ workers, enqueues a 100,000-call run
as 40 shard jobs, waits for the workers, prints the report, and exits non-zero if the
gate fails. Reports land in `out/` (`report.md`, `report.json`, `flagged_samples.jsonl`).
The dashboard stays up at http://localhost:3000 (`make down` stops everything).

**No `make` (Windows, or any machine without it)?** Same thing, via npm (works in
PowerShell, cmd, bash):

```bash
npm run docker:run   # = make run   (build + start Mongo/Redis/API/workers + benchmark)
npm run docker:down  # = make down
```

or the two raw commands that `make run` executes:

```bash
docker compose up -d --build --wait mongo redis api worker
docker compose --profile bench run --rm bench
```

No Docker at all (Node 22.12+ only): `npm ci && npm run bench:inline`.

Want the `make` shortcut on Windows? It is optional. Install it with
`choco install make`, `scoop install make`, or `winget install GnuWin32.Make`,
then reopen the terminal and run `make run`.

Other entry points:

```bash
make test            # npm ci + 34 tests (BullMQ tests use Redis on localhost:6379 if present)
make run-local       # no Docker/Redis/Mongo: same shard logic in-process, same report
npm run dev:memory   # API + worker + dashboard in one process (needs only Redis; run `npm run build` first)
npm run demo         # = npm run build && npm run dev:memory, then open http://localhost:3000
```

## Layout

```
README.md  SUBMISSION.md  Dockerfile  docker-compose.yml  Makefile
package.json  package-lock.json  vite.config.js
src/shared/   rng, invariants, judge, engine, generator, validate, stats   (pure, no I/O)
src/server/   app (Express), queue (BullMQ), processor, runs, report, store/{memory,mongo}
src/worker/   BullMQ worker entrypoint
src/bench/    end-to-end benchmark CLI + gate
src/client/   React dashboard (Vite)
tests/        unit, edge-case, system-invariant, API, and BullMQ integration tests
```

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/calls` | Queue one real transcript for audit (202) |
| GET | `/api/calls?invariant=&review=&limit=&skip=` | Flagged-call review queue |
| GET | `/api/calls/:id` | Transcript + violations (202 while still queued) |
| POST | `/api/calls/:id/review` | `{verdict: "confirmed" or "false_positive"}` |
| POST | `/api/runs` | Start a synthetic benchmark run |
| GET | `/api/runs/latest`, `/api/runs/:id` | Progress and report |
| GET | `/api/queue` | BullMQ job counts |

## Pinning

Base image `node:22.12.0-bookworm-slim`; every dependency in `package.json` is an exact
version and `package-lock.json` is committed (`npm ci` fails on any drift); infra images
are `mongo:7.0.14` and `redis:7.4.1-alpine`. Tests use Node's built-in runner, so there
is no test-framework dependency.
