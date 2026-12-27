# Graphics render service

Stateless internal worker that renders WEGRA graphics documents using headless Chromium, FFmpeg, ONNX Runtime, and optional Ghostscript.

## Endpoints

- `GET /health` — returns `200 {"ok":true}`.
- `POST /render` — renders `{ document, values?, format?, quality?, scale?, dpi? }` to `image/png`, `image/jpeg`, or `image/webp`.
- `POST /pdf` — renders `{ document, values? }` (single- or multi-page) to `application/pdf`, with optional CMYK/PDF-X conversion when `GS_PATH` and `GS_ICC_PROFILE_PATH` are configured.
- `POST /video` — renders `{ document, values?, fps?, seconds? }` to `video/mp4` (H.264 via `ffmpeg`).
- `POST /cutout` — accepts a raw PNG body (`image/png`) and removes its background using `u2netp.onnx`, returning a transparent PNG.

```bash
PORT=3420 CHROMIUM_PATH=/path/to/chrome FONT_DIR=/secure/church-fonts node src/server.mjs
curl -s -X POST localhost:3420/render -H 'content-type: application/json' \
  -d '{"document":{"width":960,"height":240,"layers":[]},"values":{"Title":"Name"}}' -o out.png
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3420` | Listen port. |
| `CHROMIUM_PATH` | Playwright's own | Chromium binary to launch. |
| `FONT_DIR` | none (`/data/fonts` in Docker) | Folder of `.woff2`, `.ttf`, or `.otf` files, embedded as fonts named after the file. |
| `RENDER_CORS_ORIGINS` | none | Comma-separated exact browser origins allowed to call the API. |
| `RENDER_MAX_BODY_BYTES` | `20000000` | Largest request body, images included (`413` above it). |
| `RENDER_MAX_IMAGE_BYTES` | `5000000` | Largest embedded image, decoded (`413` above it). Editors should scale photos down to the export size first. |
| `RENDER_MAX_OUTPUT_PIXELS` | `50000000` | Maximum output pixel count (`width * height * scale^2`, `413` above it). |
| `RENDER_MAX_SCALE` | `8` (capped at `16`) | Maximum allowed `scale` factor on `/render`. |
| `RENDER_TIMEOUT_MS` | `15000` | Per-image/PDF Chromium render timeout. |
| `RENDER_MAX_CONCURRENCY` | `2` | Renders/cutouts/videos running at once; the rest wait in order. |
| `RENDER_VIDEO_TIMEOUT_MS` | `300000` | Whole-video render timeout. |
| `RENDER_VIDEO_MAX_SECONDS` | `30` | Maximum accepted video duration in seconds. |
| `FFMPEG_PATH` | `ffmpeg` | `ffmpeg` binary for `/video`. |
| `CUTOUT_MODEL_PATH` | none (`/data/models/u2netp.onnx` in Docker) | Local `u2netp.onnx` model file for `/cutout`. |
| `CUTOUT_MAX_PIXELS` | `16777216` | Maximum decoded PNG pixel count for `/cutout`. |
| `RENDER_MAX_PDF_PAGES` | `100` | Maximum pages accepted by `/pdf`. |
| `RENDER_MAX_PDF_BYTES` | `50000000` | Maximum output PDF size in bytes. |
| `RENDER_PRINT_PROFILE_TIMEOUT_MS` | `30000` | Ghostscript CMYK/PDF-X conversion timeout. |
| `GS_PATH` | none | Optional Ghostscript binary for CMYK/PDF-X `/pdf` output. |
| `GS_ICC_PROFILE_PATH` / `ICC_PROFILE_PATH` | none | ICC output profile required when `print.colorProfile === "cmyk"`. |

Fonts and models: church fonts and `u2netp.onnx` are never committed or baked into the Docker image. Mount them read-only at runtime (`FONT_DIR`, `CUTOUT_MODEL_PATH`). See `../../docs/DEPLOYMENT.md` for full deployment and Traefik guidance.

Tests: `npm test -w @jsilvanus/graphics-render-service`. The Chromium integration tests require Playwright Chromium or `CHROMIUM_PATH` (otherwise skipped).

## Network

The render browser makes no network requests. Every request except `data:` is aborted, and images are accepted only as embedded PNG, JPEG or WebP data URLs. Remote images, remote fonts and CSS that names a URL are dropped. `test/network.test.mjs` checks this with a local server that counts requests.
