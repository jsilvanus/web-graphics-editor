FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PORT=3420 \
    FONT_DIR=/data/fonts \
    CUTOUT_MODEL_PATH=/data/models/u2netp.onnx

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/render-service/package.json ./apps/render-service/package.json
COPY packages/graphics-editor/package.json ./packages/graphics-editor/package.json
COPY packages/graphics-editor/src ./packages/graphics-editor/src
COPY apps/render-service/scripts ./apps/render-service/scripts
COPY apps/render-service/src ./apps/render-service/src

RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates ffmpeg \
    && npm ci --omit=dev --workspace=@jsilvanus/graphics-render-service --workspace=@jsilvanus/graphics-editor \
    && node node_modules/playwright-core/cli.js install --with-deps chromium \
    && npm run build:evaluator --workspace=@jsilvanus/graphics-render-service \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --gid 10001 render \
    && useradd --uid 10001 --gid render --home-dir /home/render --create-home --shell /usr/sbin/nologin render \
    && install -d -o render -g render /data/fonts /data/models \
    && chmod -R a+rX /ms-playwright

WORKDIR /app/apps/render-service

EXPOSE 3420

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3420') + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

USER 10001:10001

CMD ["node", "src/server.mjs"]
