FROM node:24-bookworm-slim AS builder

ARG VITE_BASE_PATH=/
ENV VITE_BASE_PATH=${VITE_BASE_PATH}

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/studio/package.json ./apps/studio/package.json
COPY packages/graphics-editor/package.json ./packages/graphics-editor/package.json

RUN npm ci --workspace=@jsilvanus/graphics-studio

COPY packages/graphics-editor/pii-redaction.mjs ./packages/graphics-editor/pii-redaction.mjs
COPY packages/graphics-editor/src ./packages/graphics-editor/src
COPY apps/studio ./apps/studio

RUN npm run build --workspace=@jsilvanus/graphics-studio

FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=3101 \
    FONT_DIR=/data/fonts \
    STUDIO_THUMBNAIL_DIR=/data/thumbnails

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/studio/package.json ./apps/studio/package.json
COPY packages/graphics-editor/package.json ./packages/graphics-editor/package.json

RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates \
    && npm ci --omit=dev --workspace=@jsilvanus/graphics-studio \
    && rm -rf /var/lib/apt/lists/*

COPY packages/graphics-editor/pii-redaction.mjs ./packages/graphics-editor/pii-redaction.mjs
COPY apps/studio/server ./apps/studio/server
COPY --from=builder /app/apps/studio/dist ./apps/studio/dist

RUN groupadd --gid 10001 studio \
    && useradd --uid 10001 --gid studio --home-dir /home/studio --create-home --shell /usr/sbin/nologin studio \
    && install -d -o studio -g studio /data/fonts /data/thumbnails

WORKDIR /app/apps/studio

EXPOSE 3101

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3101') + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

USER 10001:10001

CMD ["node", "server/index.mjs"]
