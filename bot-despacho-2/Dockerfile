FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates chromium fonts-liberation && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY . .
RUN node --check baileys.mjs && node --check web-integration.mjs && node --check x-api.mjs && node --check storage-maintenance.mjs && node --test storage-maintenance.test.mjs && node --test geolocation-local.test.mjs && npm test
CMD ["node","baileys.mjs"]
