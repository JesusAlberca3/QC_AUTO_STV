FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates tini adb \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    CHARLES=0 \
    UI_PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY smoke ./smoke
COPY agent ./agent
COPY ui ./ui
COPY features ./features
COPY knowledge ./knowledge
COPY docs ./docs
COPY qa/casos.txt ./qa/casos.txt

EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "ui/server.js"]
