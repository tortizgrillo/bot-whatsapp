FROM node:22-bookworm-slim
ENV PUPPETEER_SKIP_DOWNLOAD=true PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends chromium xvfb xauth ca-certificates fonts-liberation && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY . .
RUN npm test
CMD ["xvfb-run","-a","-s","-screen 0 1280x800x24 -nolisten tcp","node","bot.cjs"]
