FROM oven/bun:1.4.5-alpine AS base
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/cli/package.json apps/cli/

RUN bun install --frozen-lockfile

COPY packages/shared packages/shared
COPY apps/server apps/server

ENV NODE_ENV=production
EXPOSE 8787
CMD ["bun", "run", "apps/server/src/index.ts"]
