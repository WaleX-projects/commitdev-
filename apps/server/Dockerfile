
# ==========================================
# Stage 1: Install dependencies
# ==========================================
FROM oven/bun:1.4.5-alpine AS dependencies

WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./

COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/cli/package.json apps/cli/

RUN bun install --frozen-lockfile


# ==========================================
# Stage 2: Node.js production runtime
# ==========================================
FROM node:22-bookworm-slim AS production

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8787

# Copy installed dependencies
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=dependencies /app/packages/shared/node_modules ./packages/shared/node_modules

# Copy package manifests
COPY package.json ./package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/server/package.json ./apps/server/package.json

# Copy application source
COPY packages/shared ./packages/shared
COPY apps/server ./apps/server

# Verify dependencies from the server workspace
RUN cd /app/apps/server && node --input-type=module -e "\
for (const p of ['tsx', 'hono', '@hono/node-server', '@atproto/api', '@atproto/oauth-client-node']) { \
  await import(p); \
  console.log(p + ': OK'); \
}"

# Switch working directory to the server workspace
WORKDIR /app/apps/server

EXPOSE 8787

# Start using Node.js 22
CMD ["node", "--import=tsx", "src/node-index.ts"]
