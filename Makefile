.PHONY: run down test run-local

run:        ## one command: build, start Mongo+Redis+API+2 workers, audit 100k calls via BullMQ, print report
	docker compose up -d --build --wait mongo redis api worker
	docker compose --profile bench run --rm bench
	@echo "Dashboard: http://localhost:3000   (stop everything: make down)"

down:
	docker compose --profile bench down -v

test:       ## unit + invariant + API tests; BullMQ integration tests run if Redis is on localhost:6379
	npm ci --no-fund --no-audit && npm test

run-local:  ## no Docker, no Redis, no Mongo: same shard logic in-process
	npm ci --no-fund --no-audit && npm run bench:inline
