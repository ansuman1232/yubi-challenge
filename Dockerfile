# ---- build: install pinned deps, run the invariant tests, build the React client ----
FROM node:22.12.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY vite.config.js ./
COPY src ./src
COPY tests ./tests
# Build fails if any invariant test regresses. (BullMQ integration tests need Redis
# and skip here; they run against real Redis via `make test` and in the compose run.)
RUN npm test && npm run build

# ---- runtime: production deps only ----
FROM node:22.12.0-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit
COPY --from=build /app/dist ./dist
COPY src ./src
RUN mkdir -p /app/out && chown node:node /app/out
USER node
EXPOSE 3000
CMD ["node", "src/server/index.js"]
