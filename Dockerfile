# syntax=docker/dockerfile:1.7

# =============================================================================
# PayLink Backend - NestJS multi-stage build
# Targets:  dev (hot reload)  |  production (small, non-root, hardened)
# =============================================================================
# Pinned to exact Node patch + a SUPPORTED Alpine release (3.21 went EOL 2026-11-01).
# Dependabot (docker ecosystem) bumps it. Node 22 is security-only until 2027-04-30:
# plan the move to Node 24 LTS. Rebuild regularly: Egypt DST rules live in tzdata.
ARG NODE_VERSION=22.23.5-alpine3.23

# -----------------------------------------------------------------------------
# base: shared OS-level setup
# -----------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS base
WORKDIR /app
# tini  -> proper PID 1 (signal forwarding, zombie reaping => graceful shutdown)
# tzdata-> Africa/Cairo business-day logic (daily limits, promotions)
RUN apk add --no-cache tini tzdata
ENV TZ=Africa/Cairo

# -----------------------------------------------------------------------------
# deps: install ALL dependencies (cached unless package*.json changes)
# -----------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm,id=paylink-npm-deps \
    npm ci

# -----------------------------------------------------------------------------
# dev: used by docker-compose for local development (source is bind-mounted)
# -----------------------------------------------------------------------------
FROM deps AS dev
ENV NODE_ENV=development
COPY . .
EXPOSE 3000 9229
CMD ["npm", "run", "start:dev"]

# -----------------------------------------------------------------------------
# build: compile TypeScript -> dist/
# -----------------------------------------------------------------------------
FROM deps AS build
COPY . .
RUN npm run build

# -----------------------------------------------------------------------------
# prod-deps: runtime dependencies only
# -----------------------------------------------------------------------------
FROM base AS prod-deps
COPY package.json package-lock.json ./
# No `npm cache clean --force`: the cache mount is not in the final image, and
# cleaning it races with the parallel `deps` stage sharing the same cache dir.
RUN --mount=type=cache,target=/root/.npm,id=paylink-npm-prod-deps \
    npm ci --omit=dev

# -----------------------------------------------------------------------------
# production: final minimal image
# -----------------------------------------------------------------------------
FROM base AS production
ENV NODE_ENV=production \
    PORT=3000

COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=build     /app/dist         ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node scripts/run-migrations.js ./scripts/run-migrations.js

# Never run as root
USER node
EXPOSE 3000

# Requires a GET /health endpoint (e.g. @nestjs/terminus). Node 22 has global fetch.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
