# Web Graphics Editor

A reusable React-based graphics editor for structured visual content workflows.

The project is built around a serializable graphics document rather than a canvas-only editing model. It supports 2D compositions, timelines, SVG import/export, 3D worlds and meshes, animation, and multiple output views. The architecture is designed so the same document can be edited by a human UI, rendered by different hosts, or eventually manipulated by AI tooling.

## Repository structure

- `packages/graphics-editor` — reusable `@jsilvanus/graphics-editor` package (2D editor, 3D workspace, document model, timelines, outputs, WEGRA format)
- `apps/studio` — `@jsilvanus/graphics-studio`, the Wegra Studio web app and Fastify backend (OIDC auth, Postgres/PGlite persistence, collaboration, versioning, provenance, AI chat, and MCP endpoint)
- `apps/render-service` — `@jsilvanus/graphics-render-service`, headless Chromium worker for PNG/JPEG/WebP, PDF, MP4 video, and ONNX background-removal rendering
- `apps/demo` — `@jsilvanus/graphics-editor-demo`, Vite demo application and Playwright E2E suite
- `docs/` — architecture, deployment, and design documents (`docs/DEPLOYMENT.md`, `docs/STATUS.md`, `docs/FONT-POLICY.md`)

## Current capabilities

### 2D graphics

- Layer-based graphics documents
- Shapes, lines, paths, text, images, groups and custom content
- Transforms, styling, alignment and distribution
- Selection, snapping and canvas editing
- SVG import/export
- Project serialization and asset references

### Time and composition

- Compositions with their own dimensions and timelines
- Scenes, clips, tracks and keyframes
- Property interpolation and easing
- Playback, seeking and timeline editing
- Viewports that select how compositions/worlds are displayed

### 3D

- Structured 3D worlds containing cameras, lights, meshes, PBR materials, textures, and per-face materials
- Vertex/edge/face modeling, six primitives, gizmos, topology validation, and reversible world history
- UV generation/projection, texture upload/picking, and a UV island preview
- Two-clock animation: main-timeline 3D-view presentation plus world-local mesh/camera/light tracks
- Seamless in-editor 3D workspace, including world creation/import/export and `.wegra3d` / GLB workflows
- One-context cached 3D rendering in the 2D editor and textured 3D PNG/PDF/MP4 render-service export
- Studio 3D editing, persistence, provenance, and focused 3D MCP tools

### Outputs

Graphics documents can define named outputs independently from the worlds and compositions they display. Output runtime primitives support operations such as play, pause, seek, reset and take/take-off style control.

External production-control transports and integrations are intentionally not part of the current editor package.

## Architecture

The core model separates the major concepts:

```text
Project / Document
│
├── Assets
├── Compositions ── Timelines ── Keyframes
├── Worlds ──────── 3D objects / cameras / lights
├── Viewports ───── choose what is displayed
└── Outputs ─────── define presentation/control targets
```

A **world** has its own time. A **composition** organizes visual content and timing. A **viewport** chooses what the viewer sees. An **output** describes how that view is presented.

Editor packages expose React components and serializable document models. Host applications provide persistence, APIs, authentication, and application-specific assets.

The editor package should not depend on Next.js or a backend API. This keeps it reusable from Vite/React applications as well as Next.js applications such as Saarnavideo.

## Applications

### Wegra Studio (`apps/studio`)

Wegra Studio (`@jsilvanus/graphics-studio`) is the full-stack host application for `@jsilvanus/graphics-editor`:

- **Server (`apps/studio/server/index.mjs`):** Fastify server listening on `PORT` (default `3101`), serving the built Vite SPA in production (`apps/studio/dist`) plus API, auth, font, thumbnail, and metrics routes.
- **Auth & Sessions:** OIDC Authorization Code + PKCE (`GET /auth/login`, `GET /auth/callback`, `POST /auth/logout`) via `STUDIO_OIDC_*`. Sessions are stored in Postgres (`PgSessionStore`) when `STUDIO_DATABASE_URL` uses `postgres://`/`postgresql://`, or in memory for local dev.
- **Persistence & Thumbnails:** Projects, folders, templates, version history, comments, collaborators, share links, and layer provenance are stored in PostgreSQL (or PGlite via `memory://` / directory path). Thumbnails support `local` (`STUDIO_THUMBNAIL_DIR`) or `s3` HTTP relay (`STUDIO_S3_ENDPOINT`, `STUDIO_S3_PUBLIC_URL`, `STUDIO_S3_TOKEN`).
- **Collaboration & Fonts:** Real-time presence and SSE updates (`/api/projects/:id/events`, `/api/projects/:id/presence`), plus runtime font serving (`/fonts.css`, `/fonts/:file` from `FONT_DIR`).
- **Operations:** `GET /health` (`{"ok":true}`) and `GET /metrics` (Prometheus metrics with optional `METRICS_BEARER_TOKEN`).
- **External Integrations:** Configured via `STUDIO_RENDER_SERVICE_URL`, `STUDIO_VALOPANKKI_URL`, `STUDIO_PIGATEWAY_URL`, `STUDIO_SISSI_URL`, `STUDIO_SIPSI_URL`, `STUDIO_SIEVE_URL`, `STUDIO_ANNO_URL`, and `STUDIO_STT_URL`.

### Render Service (`apps/render-service`)

The render service (`@jsilvanus/graphics-render-service`) is a stateless internal HTTP worker listening on `PORT` (default `3420`) with no built-in authentication:

- `GET /health` — readiness check returning `200 {"ok":true}`.
- `POST /render` — renders a WEGRA document to `png`, `jpeg`, or `webp` using headless Chromium.
- `POST /pdf` — renders single- or multi-page documents to PDF, with optional CMYK/PDF-X conversion via Ghostscript (`GS_PATH`, `GS_ICC_PROFILE_PATH`).
- `POST /video` — renders composition timelines to H.264 MP4 via headless Chromium and `ffmpeg` (`FFMPEG_PATH`).
- `POST /cutout` — removes image backgrounds via ONNX Runtime (`u2netp.onnx` from `CUTOUT_MODEL_PATH`).

See [`apps/render-service/README.md`](apps/render-service/README.md) and [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for full runtime limits, CORS (`RENDER_CORS_ORIGINS`), and deployment details.

## AI / MCP

The document model is structured for programmatic and AI tooling. While `@jsilvanus/graphics-editor` itself stays backend-agnostic, `apps/studio` implements both:

- **MCP JSON-RPC endpoint (`POST /api/mcp`):** Authenticated via Studio session, `STUDIO_MCP_BEARER_TOKEN`, or OIDC bearer token, with opaque contributor pseudonymization (`actor_identity_map`) and project provenance recording.
- **Multi-provider AI chat & STT (`POST /api/ai/chat`, `POST /api/ai/transcribe`, `GET /api/ai/config`, `PUT /api/admin/ai/config`):** Supports OpenAI, GitHub Copilot, Anthropic Claude, and local Ollama/OpenAI-compatible providers, plus speech-to-text dictation.

## Development

Requires Node.js `>=20`. Run from the repository root:

```bash
npm ci
npm run dev                                        # demo at http://localhost:5173 (package resolved from src)
npm run dev:server -w @jsilvanus/graphics-studio   # Studio Fastify API server at http://localhost:3101
npm run dev -w @jsilvanus/graphics-studio          # Studio Vite dev server (proxies /api and /auth to :3101)
npm run start -w @jsilvanus/graphics-render-service # Render service at http://localhost:3420
```

Verification commands:

```bash
npm run typecheck                                  # tsc --noEmit across all workspaces
npm test                                           # runs tests in workspaces (graphics-editor, studio, render-service)
npm run build                                      # builds all workspaces
npm run format:check                               # Prettier check (CI requirement)
npm run test:e2e -w @jsilvanus/graphics-editor-demo # Playwright E2E tests
```

## Containers and CI

- **Docker images (`.github/workflows/docker-publish.yml`):** On pushes to `main` (or manual dispatch with `vite_base_path`), GitHub Actions builds and pushes two non-root (`10001:10001`) Node 24 images to GHCR:
  - `ghcr.io/<owner>/wegra-studio` (`apps/studio/Dockerfile`, port `3101`, `HEALTHCHECK /health`)
  - `ghcr.io/<owner>/wegra-render-service` (`apps/render-service/Dockerfile`, port `3420`, includes Playwright Chromium + `ffmpeg`, `HEALTHCHECK /health`)
- **CI test pyramid (`.github/workflows/test-pyramid.yml`):** Runs `format:check`, validates `packages/graphics-editor/test-manifest.json`, executes Vitest floors (`unit` → `model` → `integration` → `package` with `typecheck`, `test`, and `build`), and runs `render-service` tests plus Playwright E2E parity/smoke tests against a live `render-service`.
- **Lockfile sync (`.github/workflows/update-lockfile.yml`):** Regenerates `package-lock.json` when root `package.json` changes.

## Design principles

1. Keep editor state and document formats reusable.
2. Keep application/backend concerns out of editor packages.
3. Prefer small focused packages over one large editor framework.
4. Keep the document model independent from the React UI.
5. Keep document serialization stable for persistence and future interoperability.
6. Treat worlds, compositions, viewports and outputs as distinct concepts.
7. Make the editor suitable for both human interaction and future programmatic/AI control.
8. Keep rendering implementations replaceable where practical.

## Status

Typecheck, workspace unit/integration tests, builds, and browser E2E tests pass in CI (`.github/workflows/test-pyramid.yml`), and both `apps/studio` and `apps/render-service` have production Dockerfiles and GHCR publish pipelines (`.github/workflows/docker-publish.yml`). See [`docs/STATUS.md`](docs/STATUS.md) for the earlier 2026-09-26 audit and stabilization notes.

Ongoing priorities include:

1. Expanding advanced 3D lighting, interchange consumers, and production render workflows.
2. Expanding Studio collaboration, provenance/C2PA, and print/export workflows.
3. Continuing to strengthen project-format and editor invariants.
