# syntax=docker/dockerfile:1.7

# ── Base ─────────────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app

# ── Dependencies (build: full tree, runtime: production only) ────────────────
FROM base AS deps
# Build stages need devDependencies (tsc, vite); only the runtime stage drops them.
ENV NODE_ENV=development
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/ai/package.json packages/ai/
COPY packages/corpus/package.json packages/corpus/
COPY packages/eval/package.json packages/eval/
COPY packages/guard/package.json packages/guard/
COPY packages/types/package.json packages/types/
COPY packages/widget/package.json packages/widget/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ── Build the three browser bundles ─────────────────────────────────────────
FROM deps AS build
# Vite picks its build mode from NODE_ENV: leaving it at development ships an
# unminified dev bundle with the dev admin token baked in. Dependencies are
# already installed at this point, so switching early costs nothing.
ENV NODE_ENV=production
# The publishable site key is inlined by Vite at build time; it is not a secret.
ARG VITE_SAHAJ_KEY=""
ENV VITE_SAHAJ_KEY=$VITE_SAHAJ_KEY
# Only hackathon/demo builds pass this (prod-env --demo); it enables the
# console's one-click "Fill demo token" button.
ARG VITE_DEMO_ADMIN_TOKEN=""
ENV VITE_DEMO_ADMIN_TOKEN=$VITE_DEMO_ADMIN_TOKEN
COPY . .
RUN pnpm --filter @sahaj/web build \
 && pnpm --filter @sahaj/admin build \
 && pnpm --filter @sahaj/widget build

# ── API runtime ──────────────────────────────────────────────────────────────
FROM base AS api
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/ai/package.json packages/ai/
COPY packages/corpus/package.json packages/corpus/
COPY packages/eval/package.json packages/eval/
COPY packages/guard/package.json packages/guard/
COPY packages/types/package.json packages/types/
COPY packages/widget/package.json packages/widget/
COPY apps/admin/package.json apps/admin/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod

COPY apps/api/src apps/api/src
COPY apps/api/tsconfig.json apps/api/
COPY apps/worker/src apps/worker/src
COPY apps/worker/tsconfig.json apps/worker/
COPY packages packages
COPY scripts scripts
COPY db db
COPY benchmarks/eval benchmarks/eval
COPY tsconfig.base.json ./

# Run as the unprivileged user that ships with the image.
USER node
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:8080/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["sh", "-c", "node scripts/migrate.mjs && node scripts/seed.mjs && node --import tsx apps/api/src/index.ts"]

# ── Single-origin gateway ────────────────────────────────────────────────────
FROM nginx:1.27-alpine AS gateway
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html/console
COPY --from=build /app/packages/widget/dist/sahaj-widget.js /usr/share/nginx/html/sahaj-widget.js
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
