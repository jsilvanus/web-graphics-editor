# Render service deployment

The graphics render service is an internal, stateless worker for raster, video,
and cutout rendering. Run it behind the internal Traefik network; it does not
provide authentication and must not be exposed directly to the public internet.

## Build and run

Build from the repository root so the service can bundle the shared composition
evaluator:

```bash
docker build -f apps/render-service/Dockerfile -t riksunsrk/render-service .
docker run --rm \
  --name graphics-render-service \
  --publish 127.0.0.1:3420:3420 \
  --env RENDER_CORS_ORIGINS=https://studio.example.invalid \
  --mount type=bind,src=/srv/studio/fonts,dst=/data/fonts,readonly \
  --mount type=bind,src=/srv/studio/models/u2netp.onnx,dst=/data/models/u2netp.onnx,readonly \
  riksunsrk/render-service
```

The image contains no church fonts or ONNX model. Supply them at runtime and
follow `FONT-POLICY.md` for font approval, licensing, and inventory. Use the
actual host paths and studio origin from the deployment environment; the names
above are intentionally examples.

The container runs as UID/GID `10001:10001`. Runtime mounts must therefore be
readable by that identity. Keep source paths owned by the deployment service
account and use read-only mounts.

Check readiness independently of the container health status:

```bash
curl --fail http://127.0.0.1:3420/health
# {"ok":true}
```

## Runtime configuration

| Variable | Default in container | Purpose |
| --- | --- | --- |
| `PORT` | `3420` | HTTP listen port. A changed value must match Traefik and the health endpoint. |
| `FONT_DIR` | `/data/fonts` | Read-only runtime directory containing approved `.woff2`, `.ttf`, or `.otf` files. |
| `CUTOUT_MODEL_PATH` | `/data/models/u2netp.onnx` | Read-only path to the deployed `u2netp.onnx` model. |
| `RENDER_CORS_ORIGINS` | empty | Comma-separated exact browser origins allowed to call the render API. Do not use `*`. |
| `RENDER_MAX_BODY_BYTES` | `20000000` | Maximum complete request body, including embedded images. |
| `RENDER_MAX_IMAGE_BYTES` | `5000000` | Maximum decoded bytes for each embedded image. |
| `RENDER_TIMEOUT_MS` | `15000` | Per-image render timeout. |
| `RENDER_MAX_CONCURRENCY` | `2` | Concurrent render/cutout/video jobs. Size this to available CPU and memory. |
| `CUTOUT_MAX_PIXELS` | `16777216` | Maximum decoded cutout image area. |
| `RENDER_VIDEO_TIMEOUT_MS` | `300000` | Whole-video render timeout. |
| `RENDER_VIDEO_MAX_SECONDS` | `30` | Maximum accepted video duration. |
| `FFMPEG_PATH` | `ffmpeg` | FFmpeg executable available in the image. |
| `CHROMIUM_PATH` | Playwright-managed | Optional external Chromium executable; the image's Playwright Chromium is used when unset. |

The service accepts fonts by filename-derived family name. Repeated deployments
must preserve the approved filenames documented in the font inventory.

## Traefik/internal networking

1. Attach the container to a dedicated internal Docker network shared with
   Traefik. Do not attach it to a public network.
2. Publish no host port in production. Let Traefik route an internal-only
   hostname (for example, `render.shared.local`) to container port `3420`.
3. Restrict ingress to the studio/BFF network and required worker networks with
   firewall or overlay policies. No unauthenticated public router is permitted.
4. Disable middleware that rewrites the `/health` path. Keep `/health` available
   to Traefik and the container healthcheck without authentication.
5. Set request and response timeouts above
   `RENDER_VIDEO_TIMEOUT_MS` for `/video`, while using smaller limits for
   `/render` and `/cutout`. Set a proxy body limit consistent with
   `RENDER_MAX_BODY_BYTES`.
6. Terminate TLS at Traefik. Preserve the browser `Origin` header so the
   service's exact allowlist can be applied.
7. Apply deployment resource limits and verify that
   `RENDER_MAX_CONCURRENCY` cannot exhaust the host. Chromium and FFmpeg are
   CPU- and memory-intensive.
8. Mount `/tmp` as a bounded tmpfs when using a read-only container filesystem.

## Browser CORS

Set `RENDER_CORS_ORIGINS` to the exact scheme, host, and optional port of every
approved studio frontend. Keep the list environment-specific and comma-separated:

```text
RENDER_CORS_ORIGINS=https://studio.example.invalid,https://admin.example.invalid
```

The service does not add `Access-Control-Allow-Origin` for unlisted origins.
Server-to-server BFF calls do not require CORS. Preflight and browser requests
must be tested after each origin change.

## Deployment checklist

- [ ] The image was built from the release commit and its `/health` response is
      `200 {"ok":true}`.
- [ ] The container is running as a non-root user and is not publicly published.
- [ ] `FONT_DIR` is a read-only mount containing only approved fonts; no fonts
      are present in the image.
- [ ] `CUTOUT_MODEL_PATH` is a read-only mount and the model is absent from the
      image.
- [ ] `RENDER_CORS_ORIGINS` contains exact studio origins and no wildcard.
- [ ] Request/body and proxy timeouts match the configured render and video
      limits.
- [ ] CPU, memory, storage, concurrency, logs, `/health`, and render failure
      alerts have been verified.
- [ ] Traefik exposes only the internal route and preserves `Origin`.

## D5 CORS checklist: Valopankki and object storage

Complete these checks for the studio origin independently of the render-service
allowlist:

### Valopankki API

- [ ] Add the exact studio origin to the Valopankki API CORS allowlist.
- [ ] Allow the methods the studio uses (`GET`, `POST`, `PUT`, and
      `OPTIONS` only as required).
- [ ] Allow `Authorization` and `Content-Type` request headers; allow upload
      headers only where the Valopankki contract requires them.
- [ ] Handle `OPTIONS` without authentication and return the request origin
      rather than `*` when credentials are used.
- [ ] Test asset browsing, upload, and brand-kit loading from the production
      studio origin and verify a rejected unlisted origin.

### Hetzner S3 / VersityGW

- [ ] Configure a bucket CORS rule for the exact studio origin. Do not grant
      wildcard access.
- [ ] Permit the methods required by presigned URLs (typically `GET`, `PUT`,
      `HEAD`, plus `OPTIONS` preflight).
- [ ] Verify the allowed/required headers used by presigned upload and download
      requests, including `Content-Type` and storage checksum/signature headers.
- [ ] Expose any response headers the studio must read, such as `ETag`, without
      exposing unrelated internal headers.
- [ ] Test both presigned upload and subsequent browser download with the
      production origin, then confirm an unlisted origin is denied.
- [ ] Confirm signing URLs and request headers use the same endpoint/host
      (`s3.shared.local`, VersityGW, or the configured gateway), and that Traefik
      preserves that host through the internal route.

## Rollback

Keep the previous immutable image tag available. A rollback must restore the
matching environment configuration and remount the approved font/model
inventory; do not copy assets into a replacement image. Verify `/health`, one
basic render, and CORS from the studio origin before returning traffic.
