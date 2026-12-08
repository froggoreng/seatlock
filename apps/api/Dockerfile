# Multi-stage production Dockerfile for SeatLock API + BullMQ Worker
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/

RUN npm ci --workspace=@seatlock/shared --workspace=@seatlock/api --include-workspace-root

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN npm run build --workspace=@seatlock/shared && npm run build --workspace=@seatlock/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/drizzle.config.cjs ./apps/api/drizzle.config.cjs
COPY --from=builder /app/apps/api/src/db/schema.ts ./apps/api/src/db/schema.ts

EXPOSE 4000

# Push schema idempotently before booting API + BullMQ worker (auto-seeds if empty)
CMD ["sh", "-c", "cd apps/api && ../../node_modules/.bin/drizzle-kit push --force --config=drizzle.config.cjs && node dist/index.js"]
