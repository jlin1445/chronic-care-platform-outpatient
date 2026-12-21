FROM node:22-bookworm-slim

ENV NODE_ENV=development
ENV PROJECT_ROOT=/app
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY apps/api/package.json apps/api/package-lock.json ./apps/api/
COPY prisma ./prisma
RUN cd apps/api \
  && npm install --ignore-scripts --include=dev --no-audit --no-fund \
  && npx prisma generate

COPY apps/api ./apps/api
COPY config ./config
RUN cd apps/api && npm run build

ENV NODE_ENV=production
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/main.js"]
