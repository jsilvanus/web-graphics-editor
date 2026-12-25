# Multi-Agent Execution Plan: Canva-Like Internal Editor

Build plan for evolving `web-graphics-editor` into an internal Canva-like design studio for Riihimäen seurakunta (`riksunsrk`), covering all target outputs:

1. **Social media across multiple platform targets** (Instagram, Facebook, Stories/Reels, YouTube/video thumbnails, LinkedIn/web banners — design once, adapt & batch-export).
2. **Church projector slides** (multi-slide service/hymn/liturgy decks pushed directly to PiGateway / PiProgram & PiGraphics).
3. **Internal presentations & slide decks** (multi-slide editing, speaker notes, full-screen browser presentation mode, PDF/PNG deck export).
4. **Infoscreens & web views** (16:9 / 9:16 signage published directly to SiSSi).
5. **Leaflets & posters** (print-ready 300 DPI multi-page PDFs with bleed/crop marks, plus direct publish to SiPSi parish kiosk printing).
6. **Monthly 1-page newspaper layout** (data-driven event page pulled from SiEvE + Anno API with multi-column flow and print-shop PDF export).

This plan is structured for **parallel multi-agent execution** using disjoint file ownership, short contract gates, and merge-when-green PRs.

> **Standing rules for all agents**
> - Read `AGENTS.md` and `CLAUDE.md` first.
> - Only edit files listed under your task's **Owned files**. Never touch files marked **Off-limits**.
> - Tick your task checkbox in this file in the same commit as the change.
> - Before opening/merging a PR: run `npm run typecheck`, `npm test`, and `npm run format:check`.
> - Register any new `packages/graphics-editor/src/**/*.test.ts` file in `packages/graphics-editor/test-manifest.json` (when your task owns it or via the wave's Gate task).
> - Never commit church fonts, secrets, or hard-coded hostnames; all URLs and paths come from environment/host configuration.

---

## Decisions (Resolved 2026-12-25)

- [x] **D3. Render service host & `fffleet`:** Dedicated worker/host target (may run on `vps-1` initially). Use `dev/fffleet` (`FFFLEET_URL` / `FFFLEET_TOKEN`) for offloading FFmpeg video jobs (with local fallback when `FFFLEET_URL` is unset).
- [x] **D4. Brand font policy:** **Martti** and **Aptos** — downloaded at deploy/runtime into `FONT_DIR` and the studio font directory, **never** bundled in git.
- [x] **D5. Valopankki & S3 CORS:** Allowlisting accepted for the studio origin on both Valopankki API and Hetzner S3 / VersityGW presigned URLs.
- [x] **D6. Newspaper print spec (Aamuposti / Meks):** Runtime-configurable dimensions/columns (not hardcoded; Aamuposti tabloid full-page is typically `254×365 mm`, 0 mm bleed, 200 DPI images). Requires **CMYK PDF** with newspaper ICC profile (e.g., `WAN-IFRAnewspaper26v5`, max TAC 240%) and **100% K-only black (`C0 M0 Y0 K100`)** for black text (no 4-color rich black).
- [x] **D7. Studio persistence & deploy stack:** PostgreSQL (shared `pg.shared.local` or dedicated), Hetzner S3 (`s3.shared.local` / VersityGW), Tunnus OIDC, and `riksunsrk` two-repo deploy pattern (do not create the deploy repo yet).

---

## Dispatch Wave / Parallelization Map

Launch all agents listed in a wave **simultaneously**. Wait for the wave's **Gate** task to merge to `main` before launching the next wave.

```text
WAVE 0 (Contract Gate — 1 agent, quick PR)
  └── G0: Shared types & interfaces (unified pages/slides, social platform viewports, print specs, brand kit props, event-list layer, studio mode)

WAVE 1 (Up to 5 parallel agents — Foundations, Connectors, Brand/Preset UI, Studio Scaffold, Infra)
  ├── Lane I: I1 (Render-service Dockerfile, health/CORS, deployment & font policy docs)
  ├── Lane U: U1 (Multi-platform Social, Projector, Deck, Signage & Print Presets + DocumentSettingsPanel)
  │           → U2 (BrandKitPanel + BrandColorPicker) → U3 (AssetBrowserPanel)
  ├── Lane C: C1 (Valopankki upload + brand-kit helpers)
  │           → C2 (SiSSi publish client)
  │           → C3 (PiGateway multi-slide push + PiGraphics template import client)
  ├── Lane H: H1 (apps/studio scaffold + Tunnus OIDC auth)
  │           → H2 (Projects & templates persistence API + Template Gallery across all 6 output categories)
  └── Lane R: R1 (High-DPI scaling + JPEG/WebP output in render-service + multi-target/slide batch export client)

WAVE 2 (Integration Gate — 1 agent)
  └── G1: Wire U1–U3, C1–C3, Brand Kit & static-design mode into GraphicsEditor.tsx, LayerProperties.tsx, index.ts

WAVE 3 (Up to 5 parallel agents — Multi-Platform Resize, Slides/Pages & Present Mode, PDF Engine, Publish & Event Clients)
  ├── Lane U: U4 (Multi-Platform Social ViewportSwitcher, Magic Resize & Batch Export UI)
  │           → U5 (Template-user lock mode for brand & hymn/service templates)
  ├── Lane P: P1 (Unified pages/slides model helpers & print-units mm/DPI)
  │           → P2 (Slide/PageStrip + PrintGuidesOverlay + Browser Presentation Mode)
  ├── Lane R: R2 (Multi-page/multi-slide vector PDF export POST /pdf — both screen decks & print bleed/crop marks)
  │           → R3 (Optional CMYK/PDF-X Ghostscript profile)
  ├── Lane C: C4 (SiPSi leaflet PDF publish client)
  │           → C5 (SiEvE + Anno API event-feed, hymn/liturgy & map-SVG client)
  └── Lane H: H3 (Studio editor shell: save/load, Valopankki token, Multi-Platform Social Batch Export, PiProgram multi-slide push, SiSSi publish, Internal Deck Present/PDF)

WAVE 4 (Integration Gate — 1 agent)
  └── G2: Wire P1–P2 (pages/slides, print guides, present mode), U4–U5 (multi-platform viewports, template lock), and R2 (pdf-export) into GraphicsEditor.tsx & index.ts

WAVE 5 (Up to 3 parallel agents — Monthly Newspaper Layout & Full Studio Publish)
  ├── Lane P: P3 (Repeating EventList layer & multi-column text-flow engine with Finnish hyphenation)
  │           → P4 (EventsPanel UI + SiEvE/Anno picker for newspaper & service slides)
  ├── Lane R: R4 (Render-service support for EventList / linked multi-column frames in html.mjs + PDF parity tests)
  └── Lane H: H4 (Studio Print & Newspaper workflows: Print PDF + SiPSi publish + starter templates for Social Pack, Church Service/Hymn Deck, Internal Deck, Leaflet, Poster, Monthly Newspaper)

WAVE 6 (Final Integration & E2E Gate — 1 agent)
  └── G3: Wire P3–P4 into GraphicsEditor.tsx, run full CI + Playwright E2E export parity across all 6 output categories
```

---

## Lane & File Ownership Matrix

| Lane | Focus | Exclusive Owned Paths (No Other Lane Edits During Active Wave) |
| :--- | :--- | :--- |
| **G** | Contracts & Wiring Gates | `packages/graphics-editor/src/types.ts`, `index.ts`, `GraphicsEditor.tsx`, `GraphicsEditorCanvas.tsx`, `GraphicsEditorToolbar.tsx`, `components/properties/LayerProperties.tsx`, `test-manifest.json` |
| **I** | Infra & Render Deploy | `apps/render-service/Dockerfile`, `apps/render-service/.dockerignore`, `docs/DEPLOYMENT.md`, `docs/FONT-POLICY.md` |
| **U** | Canva UX, Brand & Multi-Platform | `packages/graphics-editor/src/presets.ts`, `packages/graphics-editor/src/viewport-reflow.ts`, `packages/graphics-editor/src/template-lock.ts`, `packages/graphics-editor/src/components/studio/{DocumentSettingsPanel,BrandKitPanel,BrandColorPicker,AssetBrowserPanel,ViewportSwitcher,TemplateLockBanner}.tsx` |
| **C** | External API Clients | `packages/graphics-editor/src/media-library.ts`, `packages/graphics-editor/src/connectors/*` |
| **P** | Slides, Pages, Print & Newspaper | `packages/graphics-editor/src/pages.ts`, `packages/graphics-editor/src/print-units.ts`, `packages/graphics-editor/src/event-flow.ts`, `packages/graphics-editor/src/components/studio/{PageStrip,PrintGuidesOverlay,PresentationViewer,EventsPanel}.tsx`, `packages/graphics-editor/src/components/canvas/renderers/EventListRenderer.tsx` |
| **R** | Render Service & Export | `apps/render-service/src/*`, `apps/render-service/test/*`, `packages/graphics-editor/src/{png-export,video-export,pdf-export,batch-export}.ts` |
| **H** | Standalone Host App | `apps/studio/**` |

---

## Detailed Tasks by Wave & Lane

### Wave 0 — Contract Gate

- [x] **G0. Shared schema & contract extensions (`types.ts`, `index.ts`)**
  - **Goal:** Define backward-compatible TypeScript types so Waves 1–5 can build against stable contracts without editing `types.ts`.
  - **Scope:**
    - `PrintSpec`: `{ unit: "px" | "mm"; dpi: number; bleedMm?: number; marginMm?: number; fold?: "none" | "bifold" | "trifold"; colorProfile?: "rgb" | "cmyk" }`.
    - `DocumentPage` (unified for **print pages**, **church projector slides**, and **internal presentation slides**): `{ id: string; name: string; kind?: "page" | "slide"; width?: number; height?: number; background?: string; layers: Layer[]; speakerNotes?: string; transition?: SceneTransition }` (optional `pages?: DocumentPage[]` on `GraphicsDocument`; single-page docs continue using top-level `layers`).
    - Optional `platform?: string` / `category?: "social" | "projector" | "presentation" | "signage" | "print" | "newspaper"` metadata on `Viewport` for multi-platform social adaptation and batch export.
    - `EditorMode`: `"design" | "slides" | "motion" | "template-fill"` prop on `GraphicsEditorProps` (hides video timeline/3D in `"design"` and `"slides"`, shows slide/page strip in `"slides"`, restricts edits to unlocked/bound layers in `"template-fill"`).
    - `EventListLayer` fields on `Layer` (`type: LayerType | "event-list"`, `eventItems?: EventItem[]`, `columns?: number`, `columnGap?: number`, `linkedNextLayerId?: string`).
    - Export new types from `packages/graphics-editor/src/index.ts`.
  - **Owned files:** `packages/graphics-editor/src/types.ts`, `packages/graphics-editor/src/index.ts`, `packages/graphics-editor/src/serialization.ts` (passthrough preservation), `packages/graphics-editor/src/serialization.test.ts`.
  - **Dependencies:** None.
  - **Unblocks:** All of Wave 1.
  - **Done when:** `npm run typecheck && npm test` pass and round-trip serialization preserves `pages` (including `speakerNotes`/`kind`), `viewports` metadata, `print`, and `event-list` fields without breaking existing `.wegra` or JSON documents.

---

### Wave 1 — Foundations (5 Parallel Agents)

#### Lane I — Infra & Render Deploy (Phase 0)

- [x] **I1. Containerize `apps/render-service` & write deploy/font-policy docs**
  - **Goal:** Make `apps/render-service` production-deployable (D3) with runtime mounts for church fonts (D4) and `u2netp.onnx`.
  - **Scope:**
    - Add `apps/render-service/Dockerfile` (Node 24 + Playwright Chromium + FFmpeg, non-root user, `/health` healthcheck, no bundled fonts or ONNX model).
    - Add `apps/render-service/.dockerignore`.
    - Add `docs/DEPLOYMENT.md` (env vars: `PORT`, `FONT_DIR`, `CUTOUT_MODEL_PATH`, `RENDER_CORS_ORIGINS`, `RENDER_MAX_BODY_BYTES`, `RENDER_MAX_IMAGE_BYTES`, Traefik internal network notes, Valopankki + S3 CORS checklist for D5).
    - Add `docs/FONT-POLICY.md` template for recording approved fonts and licences (D4).
  - **Owned files:** `apps/render-service/Dockerfile`, `apps/render-service/.dockerignore`, `docs/DEPLOYMENT.md`, `docs/FONT-POLICY.md`.
  - **Off-limits:** `apps/render-service/src/*`, `packages/*`.
  - **Dependencies:** None (notes D3/D4/D5).
  - **Done when:** `docker build -f apps/render-service/Dockerfile .` succeeds (or Dockerfile lints cleanly) and `GET /health` responds `200 { ok: true }` in container smoke test.

#### Lane U — Canva UX, Multi-Platform Presets & Brand UI (Phase 1)

- [x] **U1. Multi-platform Social, Projector, Presentation, Signage & Print presets + `DocumentSettingsPanel`**
  - **Goal:** Let users pick or edit document dimensions (`width`, `height`, `background`, `print` spec) using church-tailored presets grouped by output channel.
  - **Scope:**
    - `presets.ts` categories:
      - **Social Media:** Instagram Feed Square (`1080×1080`), Instagram Feed Portrait (`1080×1350`), Instagram/Facebook Story & Reel (`1080×1920`), Facebook Feed Post (`1200×630`), Facebook Event/Cover (`1920×1005`), YouTube / Saarnavideo Thumbnail (`1280×720` / `1920×1080`), LinkedIn / Web Banner (`1200×627`).
      - **Church Projectors & Presentations:** Widescreen 16:9 (`1920×1080`, projector safe zone), Legacy Projector 4:3 (`1440×1080`).
      - **Infoscreens (SiSSi):** Landscape (`1920×1080`), Portrait (`1080×1920`).
      - **Print & Newspaper:** A4 (`210×297mm @ 300 DPI`), A5 (`148×210mm`), A3 Poster (`297×420mm`), A4 Bi-Fold / Tri-Fold Leaflet, Monthly Newspaper Tabloid (`254×365mm`, configurable per D6).
    - `DocumentSettingsPanel.tsx`: Grouped preset picker, custom width/height (px or mm), background color.
  - **Owned files:** `packages/graphics-editor/src/presets.ts`, `packages/graphics-editor/src/presets.test.ts`, `packages/graphics-editor/src/components/studio/DocumentSettingsPanel.tsx`.
  - **Off-limits:** `GraphicsEditor.tsx`, `types.ts`, `index.ts`.
  - **Dependencies:** G0.
  - **Done when:** Unit tests validate all preset pixel/mm conversions and `DocumentSettingsPanel` emits updated document patches.

- [x] **U2. `BrandKitPanel` & `BrandColorPicker`**
  - **Goal:** Surface Valopankki Brand Kit (`primaryColors`, `fonts`, `guidelines`, pinned `assets`) in a Canva-style left-rail panel and reusable color swatch picker.
  - **Scope:**
    - `BrandColorPicker.tsx`: Swatches from `MediaLibraryBrandKit.primaryColors` + standard hex color input.
    - `BrandKitPanel.tsx`: Loads via `mediaLibrary.getBrandKit()`, displays brand colors (apply to selected layer or background), brand font pairs (apply to selected text layer), and pinned logos/symbols (click or drag to add as image layer). Handles loading/offline states gracefully.
  - **Owned files:** `packages/graphics-editor/src/components/studio/BrandColorPicker.tsx`, `packages/graphics-editor/src/components/studio/BrandKitPanel.tsx`, `packages/graphics-editor/src/components/studio/BrandKitPanel.test.tsx`.
  - **Off-limits:** `GraphicsEditor.tsx`, `TextProperties.tsx`, `ShapeProperties.tsx` (wired in G1).
  - **Dependencies:** G0, U1.
  - **Done when:** Component tests with mocked `MediaLibrary` verify brand colors, fonts, and pinned assets render and invoke callbacks; offline fallback shows alert without throwing.

- [x] **U3. Searchable `AssetBrowserPanel` (Valopankki photos & collections)**
  - **Goal:** Replace the flat text-only asset list with a Canva-style thumbnail grid supporting search, `kind` filter (`photo | logo | symbol | graphic | badge`), `collectionId` filter (`getCollections()`), pagination, upload trigger, and drag-and-drop payload.
  - **Owned files:** `packages/graphics-editor/src/components/studio/AssetBrowserPanel.tsx`, `packages/graphics-editor/src/components/studio/AssetBrowserPanel.test.tsx`.
  - **Off-limits:** `GraphicsEditor.tsx`, `ImageProperties.tsx`.
  - **Dependencies:** G0, U2.
  - **Done when:** Tests verify debounced search query, collection filter, pagination (`page`/`limit`), thumbnail rendering, and offline state handling against a mocked `MediaLibrary`.

#### Lane C — External API Clients (Phases 1 & 2)

- [x] **C1. Extend `media-library.ts` with Valopankki asset upload & brand-font CSS loader**
  - **Goal:** Allow uploading new photos directly to Valopankki (`POST /api/v1/assets` multipart with Tunnus Bearer token) and expose a helper to resolve brand kit font families.
  - **Owned files:** `packages/graphics-editor/src/media-library.ts`, `packages/graphics-editor/src/media-library.test.ts`.
  - **Off-limits:** `GraphicsEditor.tsx`, `ImageProperties.tsx`.
  - **Dependencies:** G0.
  - **Done when:** Mocked `fetch` tests cover multipart upload, 401/403/5xx error messages, and brand-font resolution.

- [x] **C2. SiSSi (`simple-smart-signage`) publish client**
  - **Goal:** Pure TypeScript client matching `dev/simple-smart-signage/openapi/sissi-v1.yaml`: list writable screens/views (`GET /api/v1/screens`), push PNG/MP4 slide with optional heading/description/link/schedule.
  - **Owned files:** `packages/graphics-editor/src/connectors/sissi.ts`, `packages/graphics-editor/src/connectors/sissi.test.ts`.
  - **Off-limits:** `index.ts` (exported in G1).
  - **Dependencies:** G0.
  - **Done when:** Unit tests with mocked `fetch` cover `listSissiScreens()` and `pushToSissi()`, validating URL parsing, Bearer auth, and error handling.

- [x] **C3. PiGateway (multi-slide projector push) & PiGraphics (ATEM template import) client**
  - **Goal:** HTTP client supporting both:
    1. **Church projector multi-slide deck push** to PiGateway (`POST /api/v1/canva/push` with ordered slide PNGs + `GET /api/v1/canva/tasks/{taskId}` status polling, matching `simple-canva-utility`'s PiProgram staging contract) with optional use-date/range.
    2. **PiGraphics template import** pairing `wegraToPigraphics()` with `POST /api/v1/graphics/templates/import-canva`.
  - **Owned files:** `packages/graphics-editor/src/connectors/pigraphics-client.ts`, `packages/graphics-editor/src/connectors/pigraphics-client.test.ts`.
  - **Off-limits:** `wegra-to-pigraphics.ts`, `index.ts`.
  - **Dependencies:** G0.
  - **Done when:** Unit tests with mocked `fetch` verify multi-slide deck staging + polling and PiGraphics template import requests.

#### Lane R — Render Service & Batch Export Enhancements (Phases 1 & 3 Prep)

- [x] **R1. High-DPI raster export (`scale` / `dpi`), JPEG/WebP output & multi-target/slide batch export client**
  - **Goal:**
    - Allow `POST /render` to accept optional `format: "png" | "jpeg" | "webp"`, `quality` (1–100), and `scale` (e.g., `2` or `300/96` for print raster), and update `embedLibraryImages()` in `png-export.ts` to scale library images accordingly.
    - Add `packages/graphics-editor/src/batch-export.ts`: renders either (a) all selected **social platform viewports** (using `resolveViewportComposition`) or (b) all **slides/pages** in `document.pages[]` as ordered PNG/JPEG blobs (with progress callback and ZIP bundling helper for multi-platform social packs & projector slide bundles).
  - **Owned files:** `apps/render-service/src/render.mjs`, `apps/render-service/src/server.mjs`, `apps/render-service/test/server.test.mjs`, `packages/graphics-editor/src/png-export.ts`, `packages/graphics-editor/src/png-export.test.ts`, `packages/graphics-editor/src/batch-export.ts`, `packages/graphics-editor/src/batch-export.test.ts`.
  - **Off-limits:** `types.ts`, `GraphicsEditor.tsx`.
  - **Dependencies:** G0.
  - **Done when:** Render-service tests verify PNG/JPEG/WebP output and `scale` pixel dimensions; `batch-export.test.ts` verifies multi-viewport social batch export and ordered multi-slide PNG export.

#### Lane H — Standalone Host App `apps/studio` (Phase 1)

- [x] **H1. Scaffold `apps/studio` workspace with Tunnus OIDC auth**
  - **Goal:** Create the internal host app (`apps/studio`: React + Vite frontend + lightweight Node/Fastify BFF) replacing `apps/demo` for real parish staff usage.
  - **Scope:** Tunnus OIDC authorization-code + PKCE sign-in/out, session handling, `/api/me` returning user profile and token bridge for Valopankki/SiEvE/SiSSi/PiGateway, `/health` endpoint.
  - **Owned files:** `apps/studio/**` (new workspace, auto-included by root `"workspaces": ["packages/*", "apps/*"]`).
  - **Off-limits:** `packages/*`, `apps/render-service/*`, `apps/demo/*`.
  - **Dependencies:** G0 (notes D7).
  - **Done when:** `npm run typecheck && npm test` pass including `apps/studio`, and mocked OIDC login/logout flow tests pass.

- [x] **H2. `apps/studio` project & template persistence API + Template Gallery UI**
  - **Goal:** Save, load, duplicate, delete, and organize `.wegra`/JSON projects and shared parish templates in PostgreSQL (PGlite in dev/tests) + S3/local thumbnail storage.
  - **Scope:** REST API (`/api/projects`, `/api/templates`, `/api/folders`), Home screen with "Create New" preset cards across all 6 categories (**Social Media**, **Church Projector Slides**, **Internal Presentation**, **Infoscreen**, **Poster / Leaflet**, **Monthly Newspaper**), recent projects grid, and shared template gallery.
  - **Owned files:** `apps/studio/**`.
  - **Off-limits:** `packages/*`, `apps/render-service/*`.
  - **Dependencies:** H1.
  - **Done when:** API CRUD + permission tests pass with PGlite, and Template Gallery renders and opens a project into the editor route.

---

### Wave 2 — Integration Gate 1

- [ ] **G1. Wire Brand Kit, Asset Rail, Presets & Static/Slides Mode into `GraphicsEditor`**
  - **Goal:** Connect Wave 1's U1–U3, C1–C3, and R1 into the core package and export them cleanly.
  - **Scope:**
    - Add Canva-style left rail tabs (`Brand Kit | Photos | Elements | Settings`) in `GraphicsEditor.tsx` with canvas drag-and-drop image placement.
    - Wire `BrandColorPicker` into `TextProperties.tsx` and `ShapeProperties.tsx` (passing brand kit `primaryColors`).
    - Load brand kit fonts into the font picker in `TextProperties.tsx`.
    - Honour `mode="design"` and `mode="slides"` (hide timeline and 3D controls unless in `"motion"`).
    - Export `presets`, `batch-export`, `connectors/*`, and new components from `packages/graphics-editor/src/index.ts`; update `packages/graphics-editor/test-manifest.json`.
  - **Owned files:** `packages/graphics-editor/src/GraphicsEditor.tsx`, `packages/graphics-editor/src/components/GraphicsEditorToolbar.tsx`, `packages/graphics-editor/src/components/properties/{LayerProperties,TextProperties,ShapeProperties,ImageProperties}.tsx`, `packages/graphics-editor/src/index.ts`, `packages/graphics-editor/test-manifest.json`.
  - **Dependencies:** U1, U2, U3, C1, C2, C3, R1.
  - **Unblocks:** Wave 3.
  - **Done when:** `npm run typecheck && npm test && npm run format:check` pass and `apps/demo` boots with the new left rail and brand swatches.

---

### Wave 3 — Multi-Platform Social, Slides/Pages & Present Mode, PDF Engine, Publish & Event Clients (5 Parallel Agents)

#### Lane U — Multi-Platform Social Resize & Brand Governance (Phase 1)

- [ ] **U4. `ViewportSwitcher` — Multi-Platform Social Magic Resize & Batch Target Picker**
  - **Goal:** Expose `document.viewports` and `Layer.viewportOverrides` in the UI so staff can design one campaign visual (e.g., 1080×1080 IG post) and adapt it in one click to multiple social platforms (IG Portrait 4:5, Story/Reel 9:16, FB Post, FB Event, YouTube Thumbnail, LinkedIn/Web Banner, or Infoscreen 16:9) with proportional Magic Resize, per-platform tweak overrides, and a "Batch Export Selected Platforms" trigger.
  - **Owned files:** `packages/graphics-editor/src/viewport-reflow.ts`, `packages/graphics-editor/src/viewport-reflow.test.ts`, `packages/graphics-editor/src/components/studio/ViewportSwitcher.tsx`.
  - **Off-limits:** `GraphicsEditor.tsx`, `types.ts`.
  - **Dependencies:** G1.
  - **Done when:** Unit tests prove proportional reflow preserves margins, centering, and text readability across 1:1 → 4:5 → 9:16 → 16:9 without mutating the base viewport's coordinates.

- [ ] **U5. Template-user lock mode (`TemplateLockBanner` & edit guard)**
  - **Goal:** When `mode="template-fill"`, locked brand layers (logos, footers, background shapes, service-slide frames) cannot be moved/deleted/recolored; users only edit fill-in fields (including hymn/person/title fields on church projector slides) and unlocked photo slots.
  - **Owned files:** `packages/graphics-editor/src/template-lock.ts`, `packages/graphics-editor/src/template-lock.test.ts`, `packages/graphics-editor/src/components/studio/TemplateLockBanner.tsx`.
  - **Off-limits:** `GraphicsEditor.tsx`.
  - **Dependencies:** G1.
  - **Done when:** Guard unit tests confirm locked layers reject transform/style/delete commands in `template-fill` mode while unlocked/bound layers remain editable.

#### Lane P — Unified Slides/Pages, Print Guides & Presentation Mode (Phases 2 & 3)

- [ ] **P1. Unified multi-page / multi-slide helpers (`pages.ts`) & physical unit math (`print-units.ts`)**
  - **Goal:** Pure functions for `addPage`, `duplicatePage`, `removePage`, `reorderPages`, `updatePageNotes`, `activePageLayers`, `mmToPx(mm, dpi)`, `pxToMm(px, dpi)`, and bi-fold/tri-fold panel geometry. Works identically for print leaflets (`kind: "page"`) and projector/internal decks (`kind: "slide"`).
  - **Owned files:** `packages/graphics-editor/src/pages.ts`, `packages/graphics-editor/src/pages.test.ts`, `packages/graphics-editor/src/print-units.ts`, `packages/graphics-editor/src/print-units.test.ts`.
  - **Off-limits:** `GraphicsEditor.tsx`, `types.ts`.
  - **Dependencies:** G1.
  - **Done when:** Unit tests verify backward compatibility with single-page docs (migrating seamlessly on `addPage`) and exact A4/A5/tabloid mm↔px conversions at 300 DPI.

- [ ] **P2. `PageStrip`, `PrintGuidesOverlay` & `PresentationViewer` (Internal Slideshow Mode)**
  - **Goal:**
    - `PageStrip.tsx`: Bottom thumbnail strip to add, duplicate, reorder, and delete pages/slides, plus an optional speaker-notes drawer when `kind === "slide"`.
    - `PrintGuidesOverlay.tsx`: SVG canvas overlay rendering bleed frame, trim box, safe margin, and bi-fold/tri-fold lines in mm (and 16:9/4:3 projector title-safe guides when in slide mode).
    - `PresentationViewer.tsx`: Full-screen browser slideshow player for internal presentations (keyboard `ArrowRight`/`Space`/`PageDown`, `ArrowLeft`/`PageUp`, `B` Fade-to-Black, `Esc` exit, optional presenter notes view).
  - **Owned files:** `packages/graphics-editor/src/components/studio/PageStrip.tsx`, `packages/graphics-editor/src/components/studio/PrintGuidesOverlay.tsx`, `packages/graphics-editor/src/components/studio/PresentationViewer.tsx`, `packages/graphics-editor/src/components/studio/PageStrip.test.tsx`.
  - **Off-limits:** `GraphicsEditorCanvas.tsx`, `GraphicsEditor.tsx`.
  - **Dependencies:** P1.
  - **Done when:** Component tests verify page/slide switching & reordering, fold-line coordinates for `bifold`/`trifold`, and keyboard slide navigation + Fade-to-Black in `PresentationViewer`.

#### Lane R — Multi-Page/Slide Vector PDF Export (Phases 2 & 3)

- [ ] **R2. Vector PDF export (`POST /pdf`) for print leaflets AND internal presentation decks**
  - **Goal:** Add `POST /pdf` to `apps/render-service` using Playwright Chromium `page.pdf({ width, height, printBackground: true, preferCSSPageSize: true })`:
    - **Print mode (`unit: "mm"`):** Exact mm `@page` sizing, multi-page CSS page breaks, optional 3 mm bleed extension + SVG crop marks, 300 DPI image embedding.
    - **Deck mode (`unit: "px"`, e.g., 16:9 internal presentation):** Multi-slide vector PDF matching slide aspect ratio cleanly with zero bleed/crop marks.
    - Browser client `packages/graphics-editor/src/pdf-export.ts`.
  - **Owned files:** `apps/render-service/src/pdf.mjs`, `apps/render-service/src/html.mjs`, `apps/render-service/src/server.mjs`, `apps/render-service/test/pdf.test.mjs`, `packages/graphics-editor/src/pdf-export.ts`, `packages/graphics-editor/src/pdf-export.test.ts`.
  - **Off-limits:** `GraphicsEditor.tsx`, `index.ts`.
  - **Dependencies:** G1, R1.
  - **Done when:** Tests verify (1) a 2-page A5 print document with `bleedMm: 3` produces a valid 2-page `%PDF-` with crop marks, and (2) a 3-slide 1920×1080 internal deck produces a valid 3-page landscape `%PDF-` with embedded fonts and zero network requests.

- [ ] **R3. Print-shop CMYK / PDF-X post-processing hook (optional profile)**
  - **Goal:** When `print.colorProfile === "cmyk"` (and `GS_PATH` / ICC profile configured), pipe the Chromium PDF through Ghostscript (`-sProcessColorModel=DeviceCMYK`, `-dPDFX`) with clear 501/error if Ghostscript is not configured.
  - **Owned files:** `apps/render-service/src/print-profile.mjs`, `apps/render-service/test/print-profile.test.mjs`, `apps/render-service/src/server.mjs`.
  - **Off-limits:** `packages/*`.
  - **Dependencies:** R2 (notes D6).
  - **Done when:** Unit test verifies command construction and clean error when `GS_PATH` is unset; integration test converts a sample PDF when Ghostscript is available.

#### Lane C — Print & Event/Liturgy Data Clients (Phases 3 & 4)

- [ ] **C4. SiPSi (`simple-print-service`) leaflet PDF publish client**
  - **Goal:** Client for uploading generated leaflet PDFs (title, description, category) to SiPSi `/api/v1` using Tunnus auth.
  - **Owned files:** `packages/graphics-editor/src/connectors/sipsi.ts`, `packages/graphics-editor/src/connectors/sipsi.test.ts`.
  - **Off-limits:** `index.ts`.
  - **Dependencies:** G1.
  - **Done when:** Mocked `fetch` tests verify multipart PDF upload and error handling.

- [ ] **C5. SiEvE (`simple-event-funnel`) + Anno API (`anno-api`) event-feed & liturgy client**
  - **Goal:** Fetch monthly parish events (`GET /api/v1/events?from=&to=&source=&category=&venue=`), event map SVGs (`GET /api/v1/maps/{slug}/{date}/{zoom}.svg`), and church-year Sunday names, readings, hymns & liturgical colours (`GET /api/v1/date/:date` from Anno API) — usable both for the **monthly newspaper layout** and for pre-filling **church service projector slides**.
  - **Owned files:** `packages/graphics-editor/src/connectors/events.ts`, `packages/graphics-editor/src/connectors/events.test.ts`.
  - **Off-limits:** `index.ts`.
  - **Dependencies:** G1.
  - **Done when:** Unit tests with fixture JSON verify date-range filtering, Finnish date/time formatting, grouping by date/category, and Anno API holy-day/hymn/liturgical-colour enrichment.

#### Lane H — Studio Editor Shell, Multi-Platform Social & Screen Publishing (Phases 1 & 2)

- [ ] **H3. `apps/studio` Editor Workspace + Multi-Platform Social Export + Projector/Signage/Deck Publish**
  - **Goal:** Wire `<GraphicsEditor />` into `apps/studio` with auto-save/manual-save, Valopankki Tunnus token pass-through, and export/publish flows:
    - **Social Media Batch Export modal:** Select target platforms (IG Square, IG Portrait, Story/Reel, FB Post/Event, YouTube Thumbnail, LinkedIn) → download labeled PNG/JPEG/MP4 ZIP pack.
    - **Church Projectors modal:** Render ordered slide PNGs and push deck to **PiGateway / PiProgram** (with task progress) or import template to **PiGraphics**.
    - **Internal Presentation actions:** Launch full-screen **Present** mode in browser or export **Presentation PDF / PNG Slide Bundle**.
    - **Infoscreen Publish modal:** Push slide/video to **SiSSi** screens/web views.
  - **Owned files:** `apps/studio/**`.
  - **Off-limits:** `packages/*`, `apps/render-service/*`.
  - **Dependencies:** G1, H2, C2, C3, R1.
  - **Done when:** Integration tests in `apps/studio` verify saving a project, batch-exporting a multi-platform social pack, pushing a multi-slide deck to mocked PiGateway, and pushing a slide to mocked SiSSi.

---

### Wave 4 — Integration Gate 2

- [ ] **G2. Wire Pages/Slides, Print Guides, Presentation Mode, Multi-Platform Viewports, Template Lock & PDF Client**
  - **Goal:** Connect Wave 3's P1–P2, U4–U5, R2, and C4–C5 into `GraphicsEditor.tsx`, `GraphicsEditorCanvas.tsx`, and `index.ts`.
  - **Owned files:** `packages/graphics-editor/src/GraphicsEditor.tsx`, `packages/graphics-editor/src/components/GraphicsEditorCanvas.tsx`, `packages/graphics-editor/src/index.ts`, `packages/graphics-editor/test-manifest.json`.
  - **Dependencies:** U4, U5, P1, P2, R2, C4, C5.
  - **Unblocks:** Wave 5.
  - **Done when:** `npm run typecheck && npm test && npm run format:check` pass; multi-slide/multi-page editing, Presentation Mode, print guides, and multi-platform viewport switching work in the editor.

---

### Wave 5 — Monthly Newspaper Layout & Full Studio Publish (3 Parallel Agents)

#### Lane P — Repeating Event List & Multi-Column Flow (Phase 4)

- [ ] **P3. Repeating `EventListRenderer` & multi-column text flow (`event-flow.ts`)**
  - **Goal:** Render structured monthly event lists across N columns (`column-count`, `column-gap`, `break-inside: avoid` per event/date block, `lang="fi"`, `hyphens: auto`) with customizable typography roles (Date Heading, Time, Title, Venue, Body) and an **overflow indicator** when events exceed the box height.
  - **Owned files:** `packages/graphics-editor/src/event-flow.ts`, `packages/graphics-editor/src/event-flow.test.ts`, `packages/graphics-editor/src/components/canvas/renderers/EventListRenderer.tsx`, `packages/graphics-editor/src/components/canvas/renderers/EventListRenderer.test.tsx`.
  - **Off-limits:** `GraphicsEditor.tsx`, `apps/render-service/*`.
  - **Dependencies:** G2.
  - **Done when:** Unit & DOM tests verify 50+ events flow cleanly across 3–4 columns, avoid mid-event splits, and flag overflow accurately.

- [ ] **P4. `EventsPanel` UI (SiEvE + Anno API picker & local copy curator)**
  - **Goal:** Left-rail "Events & Church Year" tab where staff pick a month/date range, filter by category/venue, toggle church-year headings/hymns/readings from Anno API, exclude/tweak individual event texts locally, and insert/update an `event-list` layer, SiEvE event map SVG, or pre-filled service slide fields on the canvas.
  - **Owned files:** `packages/graphics-editor/src/components/studio/EventsPanel.tsx`, `packages/graphics-editor/src/components/studio/EventsPanel.test.tsx`.
  - **Off-limits:** `GraphicsEditor.tsx`.
  - **Dependencies:** G2, C5, P3.
  - **Done when:** Component tests verify loading a month's events from mocked SiEvE + Anno clients, excluding an event, editing copy, and emitting an updated `event-list` layer.

#### Lane R — Newspaper Render Parity (Phase 4)

- [ ] **R4. Render-service `event-list` multi-column HTML & PDF parity**
  - **Goal:** Render `type: "event-list"` layers identically in `apps/render-service/src/html.mjs` (same CSS columns, Finnish hyphenation, typography roles) for both PNG preview and print PDF (`POST /pdf`).
  - **Owned files:** `apps/render-service/src/html.mjs`, `apps/render-service/test/event-list.test.mjs`.
  - **Off-limits:** `packages/*`.
  - **Dependencies:** G2, P3 (shared CSS/markup spec).
  - **Done when:** Render test generates both PNG and PDF of a 4-column monthly newspaper page with 40 events and matches editor layout without clipped/overlapping text.

#### Lane H — Studio Print, SiPSi & Starter Templates (Phases 3 & 4)

- [ ] **H4. `apps/studio` Print PDF export, SiPSi Publish & Built-In Starter Templates**
  - **Goal:** Add Print PDF export dialog (300 DPI, bleed/crop marks, RGB vs. CMYK), "Publish to SiPSi (Parish Leaflets)" modal, and built-in starter templates covering every parish workflow:
    - Multi-Platform Social Campaign (IG Square + Portrait + Story + FB Event)
    - Church Service / Hymn Projector Deck (16:9 fill-in slides)
    - Internal Presentation Deck (16:9 title/bullets/photo/closing slides)
    - Infoscreen Slide (16:9 & 9:16 SiSSi)
    - A4 Poster & A5 Bi-Fold Leaflet (Print / SiPSi)
    - Monthly 1-Page Newspaper Layout (multi-column event page)
  - **Owned files:** `apps/studio/**`.
  - **Off-limits:** `packages/*`, `apps/render-service/*`.
  - **Dependencies:** G2, C4, R2, H3.
  - **Done when:** Studio tests cover Print PDF download, SiPSi publish flow, and opening each starter template.

---

### Wave 6 — Final Integration & E2E Verification Gate

- [ ] **G3. Wire `EventListRenderer` & `EventsPanel` + Cross-Format E2E Parity**
  - **Goal:** Connect P3 and P4 into `CanvasLayerContent.tsx`, `LayerProperties.tsx`, and `GraphicsEditor.tsx`; add Playwright E2E tests covering all 6 target output categories (Multi-Platform Social batch export, Church Projector multi-slide deck + PiProgram push, Internal Presentation deck PDF + Present mode, Infoscreen PNG/MP4, Multi-Page Leaflet & Poster PDF, Monthly 1-Page Newspaper PDF).
  - **Owned files:** `packages/graphics-editor/src/GraphicsEditor.tsx`, `packages/graphics-editor/src/components/canvas/CanvasLayerContent.tsx`, `packages/graphics-editor/src/components/properties/LayerProperties.tsx`, `packages/graphics-editor/src/index.ts`, `packages/graphics-editor/test-manifest.json`, `apps/demo/e2e/*`.
  - **Dependencies:** P3, P4, R4, H4.
  - **Done when:** Full workspace `npm run typecheck && npm test && npm run format:check && npm run build` pass, and Playwright E2E export parity tests are green in CI.
