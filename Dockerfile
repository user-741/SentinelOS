# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S sentinel && adduser -S sentinel -G sentinel
# Web server (standalone output) and static assets
COPY --from=build --chown=sentinel:sentinel /app/.next/standalone ./
COPY --from=build --chown=sentinel:sentinel /app/.next/static ./.next/static
COPY --from=build --chown=sentinel:sentinel /app/public ./public
# Migrations + seed run at start-up, so keep the tooling they need
COPY --from=build --chown=sentinel:sentinel /app/node_modules ./node_modules
COPY --from=build --chown=sentinel:sentinel /app/prisma ./prisma
COPY --from=build --chown=sentinel:sentinel /app/prisma.config.ts /app/package.json ./
COPY --from=build --chown=sentinel:sentinel /app/scripts ./scripts
COPY --from=build --chown=sentinel:sentinel /app/src/generated ./src/generated
COPY --from=build --chown=sentinel:sentinel /app/src/lib/auth/password.ts ./src/lib/auth/password.ts
USER sentinel
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx prisma/seed.ts && node server.js"]
