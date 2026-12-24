# Graphics render service

`POST /render` turns a WEGRA graphics document into a PNG, using headless Chromium.

```bash
PORT=3420 CHROMIUM_PATH=/path/to/chrome FONT_DIR=/secure/church-fonts node src/server.mjs
curl -s -X POST localhost:3420/render -H 'content-type: application/json' \
  -d '{"document":{"width":960,"height":240,"layers":[]},"values":{"Title":"Name"}}' -o out.png
```

Request body: `{ "document": <WEGRA document>, "values": { "<binding key>": "<text>" } }`.
Response: `image/png` at the document's width and height.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 3420 | Listen port. |
| `CHROMIUM_PATH` | Playwright's own | Chromium binary to launch. |
| `FONT_DIR` | none | Folder of `.woff2`, `.ttf` or `.otf` files, embedded as fonts named after the file. |
| `RENDER_MAX_BODY_BYTES` | 20000000 | Largest request body, images included (413 above it). |
| `RENDER_MAX_IMAGE_BYTES` | 5000000 | Largest embedded image, decoded (413 above it). Editors should scale photos down to the export size first. |
| `RENDER_TIMEOUT_MS` | 15000 | Per-render timeout. |
| `RENDER_MAX_CONCURRENCY` | 2 | Renders at once; the rest wait. |

Fonts: church fonts are licensed for church machines only. They are never committed and never baked into an image. Mount them at run time through `FONT_DIR`.

Tests: `npm test -w @jsilvanus/graphics-render-service`. The server tests need a browser: set `CHROMIUM_PATH`, or they are skipped.

## Network

The render browser makes no network requests. Every request except `data:` is aborted, and images are accepted only as embedded PNG, JPEG or WebP data URLs. Remote images, remote fonts and CSS that names a URL are dropped. `test/network.test.mjs` checks this with a local server that counts requests.
