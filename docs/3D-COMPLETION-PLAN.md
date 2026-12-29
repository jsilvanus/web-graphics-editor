# 3D Completion Plan

A codebase-verified roadmap to finish the 3D subsystem in `web-graphics-editor` (`@jsilvanus/graphics-editor`, `apps/render-service`, `apps/demo`, and `apps/studio`), closing the remaining items in [`3d-feature-plan.md`](./3d-feature-plan.md), [`3D-PLAN.md`](./3D-PLAN.md), [`WEGRA3D_FORMAT.md`](./WEGRA3D_FORMAT.md), and [`WORLD-TIME-MODEL.md`](./WORLD-TIME-MODEL.md).

> **Standing rules**
> - Read [`AGENTS.md`](../AGENTS.md) and [`CLAUDE.md`](../CLAUDE.md) first.
> - Tick checkboxes in this file and in [`3d-feature-plan.md`](./3d-feature-plan.md) in the same commit as the change.
> - Register any new `packages/graphics-editor/src/**/*.test.ts` file in [`packages/graphics-editor/test-manifest.json`](../packages/graphics-editor/test-manifest.json).
> - Run `npm run format:check`, `npm run typecheck`, `npm test`, and `npm run build` before finishing a phase; run `npm run test:e2e -w @jsilvanus/graphics-editor-demo` whenever UI or rendering changes.

---

## 1. Verified Current State vs. Gaps

### Already working (with passing tests)
- **Core data model & validation:** `Graphics3DWorld`, `Graphics3DMesh`, `Graphics3DCamera`, `Graphics3DLight`, `Graphics3DView`, `WorldTimeMapping`, `validate-references.ts`.
- **Half-edge mesh kernel (`packages/graphics-editor/src/mesh/`):** face inset, multi-edge/boundary bevel with corner closure, multi-face region extrusion, face translate/scale/duplicate/extract/delete, vertex add/move/weld/delete, edge split/connect/loop/ring, normal flip/recalculate, topology validation.
- **Basic 3D workspace:** Orbit/pan/zoom, mesh picking, object transform gizmo, camera gizmos + "Camera view", basic PBR material sliders, Playwright smoke test (`apps/demo/e2e/smoke.spec.ts`).
- **World animation evaluation & render cache:** `world-animation.ts`, `world-time.ts`, `3d-render-cache.ts` (LRU), `ThreeDViewLayer.tsx` live & cached modes.
- **Reversible world history model:** `history/worldOperations.ts` & `history/worldResolver.ts` (tested, not yet wired to UI).

### Verified Bugs & Unfinished Areas

| Area | Verified Gap / Bug | Key Files |
| :--- | :--- | :--- |
| **Modeling UX** | `syncTransform()` checks `selection.faces.size` before attaching gizmo — **vertex drag & edge bevel gizmos never attach** | [`controller.ts`](../packages/graphics-editor/src/components/mesh-edit/controller.ts) |
| **Workspace UX** | Only `+ Box` in UI (Sphere/Cylinder/Cone exist in `3d-primitives.ts` but aren't exposed); no Plane/Torus; no object-level Undo/Redo (`worldOperations` unused); no light gizmos or camera rotation fields; no delete light/camera | [`ThreeDWorkspace.tsx`](../packages/graphics-editor/src/ThreeDWorkspace.tsx), [`ThreeDWorkspaceInspector.tsx`](../packages/graphics-editor/src/components/ThreeDWorkspaceInspector.tsx) |
| **Materials & UVs** | `textureAssetId` is ignored in both `createThreeMaterial()` and `ThreeDWorkspaceViewport`; all primitives in `3d-primitives.ts` emit **no UVs**; no UV unwrap/editor; no per-face materials | [`3d-renderer-material.ts`](../packages/graphics-editor/src/3d-renderer-material.ts), [`3d-primitives.ts`](../packages/graphics-editor/src/3d-primitives.ts) |
| **3D Animation & Timeline** | `tracks3d` (`view` opacity/visibility) is never evaluated at render time; `composition-evaluator.ts` evaluates `evaluate3DViewAtTime` with `worldTime` instead of main `time`; `ThreeDWorkspace` has no timeline; `WorldTimelinePanel` lacks Play/Pause, track creation, light tracks, keyframe editing; `Graphics3DViewInspector` is orphaned while `GraphicsEditor` duplicates a subset missing `WorldTimeMapping` & visibility filters | [`composition-evaluator.ts`](../packages/graphics-editor/src/composition-evaluator.ts), [`WorldTimelinePanel.tsx`](../packages/graphics-editor/src/components/WorldTimelinePanel.tsx), [`ThreeDTimelineTree.tsx`](../packages/graphics-editor/src/components/ThreeDTimelineTree.tsx) |
| **Render Performance** | `ThreeDViewLayer` creates & disposes a brand-new `WebGLRenderer` context on every cache miss (causes WebGL context exhaustion during scrubbing); `create3DRenderCacheKey` `JSON.stringify`s full vertex/index arrays every render | [`ThreeDViewLayer.tsx`](../packages/graphics-editor/src/components/canvas/ThreeDViewLayer.tsx), [`3d-render-cache.ts`](../packages/graphics-editor/src/3d-render-cache.ts) |
| **Headless Export** | `apps/render-service/src/html.mjs` has **no `case "3d-view"`** — PNG, JPEG, WebP, PDF, and MP4 exports silently omit every 3D view layer | [`html.mjs`](../apps/render-service/src/html.mjs) |
| **Serialization & Interchange** | `.wegra` dumps `worlds3d` inline in `document.json` with no `.wegra3d` package or `worlds3d/<id>/` layout per `WEGRA3D_FORMAT.md`; `3d-interchange.ts` (glTF/GLB) has zero tests, no UI, drops textures/materials/animations/parent transforms | [`wegra.ts`](../packages/graphics-editor/src/wegra.ts), [`3d-interchange.ts`](../packages/graphics-editor/src/3d-interchange.ts) |
| **2D ↔ 3D & Studio** | `GraphicsEditor` cannot launch `ThreeDWorkspace` to edit an embedded world; `apps/studio` does not expose 3D world editing or 3D MCP tools | [`GraphicsEditor.tsx`](../packages/graphics-editor/src/GraphicsEditor.tsx), [`EditorScreen.tsx`](../apps/studio/src/EditorScreen.tsx) |

---

## 2. Target End-to-End Architecture

```mermaid
flowchart LR
  subgraph Editor["@jsilvanus/graphics-editor"]
    W3D["ThreeDWorkspace\n(Modeling, UVs, Materials, World Timeline)"]
    MODEL["GraphicsDocument\n(worlds3d, views3d, assets, histories)"]
    G2D["GraphicsEditor\n(2D Canvas + ThreeDViewLayer\nshared WebGL pool)"]
    SER["Serialization\n(.wegra v3 + .wegra3d + glTF/GLB)"]
    W3D <--> MODEL
    G2D <--> MODEL
    MODEL <--> SER
  end

  subgraph Hosts["Host Apps"]
    DEMO["apps/demo"]
    STUDIO["apps/studio\n(Editor + 3D Modal + MCP)"]
    RENDER["apps/render-service\n(Headless Chromium + Three.js\nPNG / PDF / MP4)"]
  end

  Editor --> DEMO
  Editor --> STUDIO
  STUDIO --> RENDER
  DEMO --> RENDER
```

---

## 3. Open Decisions

- [x] **D3D-1 — Headless 3D export strategy (`apps/render-service`):** *(Decided: Option A — bundled Three.js + `three-bridge.ts` in `apps/render-service`, shipped in PR #46.)*
  - **Option A (Recommended):** Bundle Three.js + `createThreeScene` / `evaluateWorldAtTime` into `apps/render-service` so headless Chromium (via SwiftShader WebGL) renders `3d-view` layers natively for PNG, PDF, and frame-accurate MP4 video — works identically for Studio UI, API, and MCP exports.
  - **Option B:** Pre-bake `3d-view` layers to PNG data URLs in the client browser before posting to `/render` (faster to build for still PNGs, but breaks headless/MCP exports and frame-by-frame animated video exports).
- [x] **D3D-2 — Studio & MCP scope:** *(Decided: Option A — in-editor 3D modal + Studio integration + 3D MCP tools, shipped in PR #47.)*
  - **Option A (Recommended):** Include an "Edit 3D World" modal/mode in `GraphicsEditor` and `apps/studio` in Phase 6, and add a focused set of 3D MCP tools (`list_3d_worlds`, `add_3d_view`, `add_3d_mesh`, `update_3d_transform`, `set_3d_keyframe`) as Phase 6b.
  - **Option B:** Keep `apps/studio` 2D-only for now and finish 3D inside `@jsilvanus/graphics-editor` + `apps/demo` + `apps/render-service` first.
- [x] **D3D-3 — Texture PBR scope:** *(Decided: Option A — PBR map slots, UV tiling, auto-projection, and 2D UV preview, shipped in PR #42.)*
  - **Option A (Recommended):** Support `baseColor` (`textureAssetId` / `map`), `normalMap`, `roughnessMap`, `emissiveMap`, plus UV tiling (`repeat`, `offset`, `rotation`), with a lightweight 2D UV preview & auto-projection (Box / Planar / Spherical / Cylindrical).
  - **Option B:** Base color texture (`textureAssetId`) + primitive/box UVs only (defer PBR map slots and UV editor UI).

---

## 4. Phased Implementation Plan

### Phase 1 — Modeling UX Fixes, Workspace Completeness & Unified Undo/Redo

**Goal:** Make `ThreeDWorkspace` rock-solid for daily 3D modeling without losing work or hitting broken gizmos.

- [x] **1.1 Fix sub-object gizmo attachment & vertex/edge editing** (`components/mesh-edit/controller.ts`, `handles.ts`, `ThreeDMeshEditControls.tsx`):
  - Fix `syncTransform()` to attach `TransformControls` when `selection.vertices.size > 0` (vertex translate/scale), `selection.edges.size > 0` (edge translate/scale/bevel), or `selection.faces.size > 0` (face translate/extrude/scale/inset).
  - Add interactive numeric inputs for bevel amount, inset amount, and vertex XYZ position; place added vertices at pivot/selection midpoint instead of hardcoded `[0, 0, 0]`.
  - Surface topology health from `mesh/validate.ts` (manifold/winding/degenerate count badge + "Fix normals" action).
- [x] **1.2 Wire object-level Undo/Redo via `history/worldOperations.ts`** (`ThreeDWorkspace.tsx`, `history/worldOperations.ts`):
  - Wrap mesh/light/camera/geometry/material mutations in reversible `WorldOperation` entries so `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` work across both object mode and sub-object modeling (coalescing drags into a single entry).
  - Expose optional `history` / `onHistoryChange` props on `ThreeDWorkspace` so hosts and `.wegra3d` serialization can persist world history.
- [x] **1.3 Complete scene creation & viewport helpers** (`3d-primitives.ts`, `ThreeDWorkspaceViewport.tsx`, `ThreeDWorkspaceInspector.tsx`):
  - Expose Box, Sphere, Cylinder, Cone, plus add **Plane** and **Torus** primitives in an `+ Add Mesh` menu.
  - Add Duplicate Mesh, Delete Light, Delete Camera (guarding the last camera), and Camera **rotation / near / far / orthographic zoom** fields in the inspector.
  - Render light gizmos/helpers in the viewport (`DirectionalLightHelper`, `PointLightHelper`, `SpotLightHelper`) and attach `TransformControls` when a light is selected; sync directional/spot light target from `rotation`.
  - Add viewport toggles: shadows preview, grid/axes visibility, camera view presets (Front / Top / Right / Perspective).

**Done when:**
- Vertex drag, edge bevel drag, and face extrude/inset/scale gizmos all work interactively in Chromium.
- Object-level & mesh-edit Undo/Redo pass unit tests and Playwright E2E tests.
- All 6 primitives, light gizmos, and camera controls work without console errors.

---

### Phase 2 — Materials, Textures, UVs & Per-Face Material Assignment

**Goal:** Close every unchecked item in [`3d-feature-plan.md`](./3d-feature-plan.md) §2 (`textures/images`, `UV coordinates/editor`, `material assignment per face`).

- [x] **2.1 UV generation & preservation** (`3d-primitives.ts`, new `src/mesh/uv.ts`):
  - Generate proper `[u, v]` arrays on all primitives (Box, Sphere, Cylinder, Cone, Plane, Torus).
  - Create pure UV projection utilities (`projectBoxUV`, `projectPlanarUV`, `projectCylindricalUV`, `projectSphericalUV`, `transformUV`) for arbitrary edited meshes, and preserve/interpolate UVs during `split-edge`, `extrude`, `inset`, and `bevel` (with safe fallback regeneration).
- [x] **2.2 Texture loading & PBR material pipeline** (`types.ts`, `3d-renderer-material.ts`, new `src/3d-texture-cache.ts`, `ThreeDWorkspaceViewport.tsx`):
  - Extend `Graphics3DMaterial` (backward-compatibly) with optional `id`, `name`, `uvScale`, `uvOffset`, `uvRotation`, and optional PBR map asset IDs (`normalAssetId`, `roughnessAssetId`, `emissiveAssetId`, `emissiveColor`, `emissiveIntensity`) alongside existing `textureAssetId`.
  - Build a reference-counted `TextureCache` resolving `GraphicsAsset` URLs/data URLs to `THREE.Texture` (`SRGBColorSpace` for color maps, `RepeatWrapping`, clean `.dispose()`).
  - Pass `assets?: GraphicsAsset[]` into `createThreeScene` / `ThreeGraphics3DRenderer` / `ThreeDWorkspace` / `ThreeDViewLayer` so textures render identically in both the 3D workspace and 2D composition views.
  - Add texture picker / upload / clear + UV projection & tiling controls in `ThreeDWorkspaceInspector`, plus a lightweight 2D UV Inspector/Preview canvas visualizing UV islands over the selected texture.
- [x] **2.3 Per-face materials** (`types.ts`, `3d-renderer-geometry.ts`, `3d-renderer-scene.ts`, `ThreeDMeshEditControls.tsx`):
  - Add world-level `materials?: Graphics3DMaterial[]` (aligning with `WEGRA3D_FORMAT.md` §6) and mesh-level `materialSlots?: string[]` + `geometry.faceMaterials?: number[]` (defaulting to single `mesh.material` for backward compatibility).
  - Convert `faceMaterials` into Three.js `BufferGeometry` groups (`addGroup`) with an array of `MeshStandardMaterial`s in both `ThreeDWorkspaceViewport` and `3d-renderer-scene.ts`.
  - In Face edit mode, add "Assign material slot" to apply a material to selected faces.

**Done when:**
- Textured primitives and modeled meshes render with crisp UV mapping in both `ThreeDWorkspace` and `ThreeDViewLayer`.
- Multi-material meshes render distinct materials per face and pass `validate-references.ts` checks.
- Unit tests cover UV projections, texture cache disposal, and face-material group building.

---

### Phase 3 — 3D Animation, View Property Animation & Timeline Cleanup

**Goal:** Close every unchecked item in [`3d-feature-plan.md`](./3d-feature-plan.md) §4 (`animate View properties`, `3D timeline UI cleanup`) and enforce the two-timeline separation in [`WORLD-TIME-MODEL.md`](./WORLD-TIME-MODEL.md).

- [x] **3.1 Unify animation evaluators & wire `tracks3d` View animation** (`world-animation.ts`, `3d-animation.ts`, `composition-evaluator.ts`, `CanvasLayerContent.tsx`):
  - Fix `evaluate3DViewAtTime()` to evaluate **both** 2D transform tracks (`x`, `y`, `width`, `height`, `rotation`, `opacity`) AND `timeline.tracks3d` entries where `targetType === "view"` (`opacity`, `visibility`, plus view `worldTime` offset/rate if keyframed).
  - Fix `composition-evaluator.ts` to evaluate the View at **main timeline `time`** (not `worldTime`), and evaluate the World separately at `mapWorldTime(time, evaluatedView.worldTime)`.
  - Unify `evaluate3DWorldAtTime` onto `evaluateWorldAtTime` so lights, meshes, and cameras always follow one code path.
  - Pass evaluated view state (`opacity`, `visibility`, `worldTime`) into `ThreeDViewLayer` on the 2D canvas.
- [x] **3.2 Clean up & power up `WorldTimelinePanel` and mount it in `ThreeDWorkspace`** (`WorldTimelinePanel.tsx`, `world-keyframe-edit.ts`, `ThreeDWorkspace.tsx`):
  - Add collapsible bottom World Timeline drawer inside `ThreeDWorkspace` with Play/Pause (`requestAnimationFrame`), scrubbable ruler, loop toggle, and duration control.
  - Evaluate `world` at `worldTime` for live viewport preview while playing/scrubbing; wire keyframe diamond (`◆`) buttons next to inspector fields calling `editWorldPropertyAtTime()` (extended to support `"light"` targets).
  - Fix `WorldTimelinePanel`: support `mesh`, `camera`, and `light` tracks; allow adding/removing tracks; seed new keyframes from the actual current evaluated value (not `0`); wire `TimelineKeyframeEditor` for value, time, easing, and delete.
- [x] **3.3 Clean up `ThreeDTimelineTree` & consolidate `Graphics3DViewInspector`** (`ThreeDTimelineTree.tsx`, `Graphics3DViewInspector.tsx`, `GraphicsEditor.tsx`):
  - On the main `SceneTimeline`, show only **View presentation tracks** (`opacity`, `visibility`, plus a `+ Add track` picker) with a clear "Edit World Timeline →" button for world-local tracks.
  - Replace the duplicated inline inspector in `GraphicsEditor.tsx` with the consolidated `Graphics3DViewInspector` containing: World/Camera selectors, **Object Visibility filter** (`all` / `include` / `exclude` with mesh checkboxes), **World Time mapping** (offset, rate, loop, inPoint, outPoint), Render mode & `Graphics3DRenderSettingsPanel`, and buttons for **"Edit 3D World"** and **"Edit World Animation"**.
  - Remove dead `SceneTimeline.tsx.old`.

**Done when:**
- Keyframing a 3D view's `opacity` and `visibility` on the main timeline visibly animates the view during playback.
- Keyframing a mesh/camera/light in `ThreeDWorkspace` plays smoothly in both the 3D workspace and 2D composition views (including two views of the same world at different `worldTime` offsets/speeds).
- Unit & integration tests cover unified view+world evaluation and light keyframing.

---

### Phase 4 — Rendering Performance, `.wegra` / `.wegra3d` Serialization & Blender glTF/GLB Interchange

**Goal:** Eliminate WebGL context leaks/jank and close [`3d-feature-plan.md`](./3d-feature-plan.md) §6 (`.wegra serialization of 3D worlds` and `Blender import/export`).

- [x] **4.1 Shared offscreen WebGL renderer & fast cache keys** (`ThreeDViewLayer.tsx`, `3d-render-cache.ts`, new `src/3d-offscreen-renderer.ts`):
  - Replace per-render `new ThreeGraphics3DRenderer()` with a shared lazy singleton offscreen renderer (with `webglcontextlost` recovery and geometry/material disposal after each snapshot).
  - Stabilize `useEffect` dependencies in `ThreeDViewLayer` and replace full-array `JSON.stringify` in `create3DRenderCacheKey` with a fast `WeakMap`-memoized structural hash for `Graphics3DMeshGeometry` arrays.
- [x] **4.2 Standalone `.wegra3d` & embedded `.wegra` v3 serialization** (new `src/wegra3d.ts`, `wegra.ts`):
  - Implement `serializeWegra3D(world, { assets, history, provenance })` and `deserializeWegra3D(bytes)` conforming to [`WEGRA3D_FORMAT.md`](./WEGRA3D_FORMAT.md): `manifest.json`, `world.json`, `objects/<id>.json`, `materials/<id>.json`, `cameras/<id>.json`, `lights/<id>.json`, `assets/...`, `history/operations.jsonl`, `provenance/provenance.json`.
  - Upgrade `.wegra` (`WEGRA_VERSION = 3` with automatic v1 → v2 → v3 migration) to embed `worlds3d/<worldId>/...` while preserving backward compatibility for v1/v2 inline `worlds3d` in `document.json`.
  - Keep canonical JSON sorting and deterministic ZIP ordering ([`WEGRA-CANONICALIZATION.md`](./WEGRA-CANONICALIZATION.md)).
- [x] **4.3 Blender-ready glTF 2.0 / GLB import & export** (`3d-interchange.ts`, new `src/3d-interchange.test.ts`):
  - **Hierarchy & transforms:** Compose `matrixWorld` cleanly on import (so parented Blender empties/collections land in exact world position) and preserve mesh names/IDs in `extras`.
  - **Materials & textures:** Embed texture assets into GLB on export (`map`, `normalMap`, `roughnessMap`, `emissiveMap`) and extract embedded GLB images back into `GraphicsAsset`s on import; preserve multi-material face groups (`geometry.groups`) and `smoothShading`.
  - **Animations:** Export `world.timeline` tracks as `THREE.AnimationClip` and import glTF `animations[]` into `Graphics3DWorldTimeline`.
  - **Lights & cameras:** Support `KHR_lights_punctual` where present and report clear interchange warnings.
  - Add UI controls in `ThreeDWorkspace`: **Import GLB/glTF**, **Export GLB**, **Import `.wegra3d`**, **Export `.wegra3d`** (with warning banner).

**Done when:**
- Rapidly scrubbing a 10-second animated 3D view in 2D canvas uses **1** shared offscreen WebGL context with zero context-loss warnings.
- `.wegra3d` and `.wegra` v3 round-trip tests pass (including textures, per-face materials, world history, provenance, and v1/v2 migration).
- `3d-interchange.test.ts` verifies GLB export → import round-trip for meshes, UVs, multi-materials, textures, cameras, lights, and keyframe animations.

---

### Phase 5 — Headless 3D Export in `apps/render-service` (PNG, JPEG, WebP, PDF, MP4)

**Goal:** Ensure every export format (`POST /render`, `POST /pdf`, `POST /video`) renders `3d-view` layers with visual parity to the editor (depends on **D3D-1**).

- [x] **5.1 Bundle 3D headless renderer into `render-service`** (`apps/render-service/scripts/build-evaluator.mjs`, new `apps/render-service/src/three-bridge.mjs`, `packages/graphics-editor/src/png-export.ts`, `video-export.ts`):
  - Bundle `@jsilvanus/graphics-editor`'s pure 3D scene builder + `evaluateWorldAtTime` + Three.js into a local vendored script loaded inside the offline Chromium page (zero network requests).
  - Resolve media-library texture assets in `png-export.ts` and `video-export.ts` just like 2D image layers.
- [x] **5.2 Add `case "3d-view"` to HTML/PDF/Video rendering** (`apps/render-service/src/html.mjs`, `render.mjs`, `pdf.mjs`, `video.mjs`):
  - Emit `<canvas class="layer layer-3d-view" data-id="..." data-view3d-id="...">` with evaluated 2D geometry, opacity, and visibility.
  - Before taking a screenshot (PNG/PDF) or capturing each frame `t` (MP4 video), invoke the injected in-page 3D renderer for all visible `3d-view` layers at timestamp `t` (reusing one WebGL context across video frames).
  - Respect `renderSettings` (`shadows`, `background`, `backgroundOpacity`, `environmentColor`, `environmentIntensity`, `resolutionScale`, `maxPixelRatio`) and enforce safe vertex/texture limits.
- [x] **5.3 Export parity tests** (`apps/render-service/test/3d-view.test.mjs`, `apps/demo/e2e/export-compare.spec.ts`):
  - Test static 3D view PNG export, transparent compositing over 2D layers, textured 3D mesh export, PDF export, and animated 3D MP4 video export (confirming frames differ across time as the mesh rotates).

**Done when:**
- Exporting a document with 2D layers + animated 3D view to PNG, PDF, and MP4 produces accurate 3D frames matching the editor stage, with zero network requests in `render-service`.

---

### Phase 6 — Seamless 2D ↔ 3D Editing & Wegra Studio Integration

**Goal:** Let users in `GraphicsEditor` and `apps/studio` create, model, animate, import, and export 3D worlds without leaving their project (depends on **D3D-2**).

- [x] **6.1 In-editor 3D World modal/mode** (`GraphicsEditor.tsx`):
  - Clicking **"Edit 3D World"** on a selected `3d-view` opens `ThreeDWorkspace` (passing the document's `world`, `assets`, `mediaLibrary`, and `onUploadAsset` for textures) directly inside the editor; closing returns to the 2D canvas with live updated `ThreeDViewLayer`s and recorded history.
  - Support creating a new world, reusing an existing world across multiple views, or importing `.wegra3d` / `.glb` straight into a document.
- [x] **6.2 Studio & Demo integration** (`apps/studio/src/EditorScreen.tsx`, `apps/demo/src/main.tsx`):
  - Enable 3D view insertion & world editing inside `apps/studio` (saving `worlds3d`/`views3d` cleanly through Postgres/versioning/provenance, and exporting `.wegra` v3 / `.wegra3d` / PNG / MP4).
- [x] **6.3 (Optional) 3D MCP tools** (`apps/studio/server/mcp.mjs`):
  - Add `list_3d_worlds`, `add_3d_view`, `add_3d_mesh`, `update_3d_transform`, and `set_3d_keyframe` with actor pseudonymization and provenance tracking.
- [x] **6.4 Documentation sync** (`docs/3d-feature-plan.md`, `README.md`, `docs/STATUS.md`):
  - Update checklists and status documentation to reflect completed 3D capabilities.

---

## 5. Verification Strategy

Every phase must pass the CI test pyramid before moving to the next:

```bash
npm run format:check
npm run typecheck
npm test
npm run build
npm run test:e2e -w @jsilvanus/graphics-editor-demo
```

Expand Playwright E2E coverage (`apps/demo/e2e/smoke.spec.ts` or `apps/demo/e2e/3d-workflow.spec.ts`) to exercise:
1. Adding primitives, vertex/edge/face gizmo editing, and full object + mesh Undo/Redo.
2. Assigning a texture + per-face material.
3. Keyframing mesh/camera/view animation and verifying playback in a 2D composition view.
4. Importing/exporting `.glb` and `.wegra3d`.
5. Exporting a 3D composition to PNG via `render-service` with zero `console` or `pageerror` events.
