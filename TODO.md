# TODO

Build plan for the editor's next features and the media-library link. Each bite is written so that one agent can build it from this file alone.

**Keep the checkboxes up to date while building.** See [AGENTS.md](AGENTS.md).

A bite is built when the maintainer asks for it. A request from the maintainer to build a bite counts as the go for that bite. Open choices are listed first, because some bites depend on them.

## Done

- [x] Fill-in template model: fields, bindings, validation (`template-fields.ts`)
- [x] Headless PNG render service (`apps/render-service`)
- [x] PNG export client and demo button
- [x] Export matches the editor: text defaults, missing-font check (422)
- [x] Video export: H.264 MP4 at 1920x1080, 25 fps (benchmark: 10 s clip in 23 s, 314 KB)
- [x] Video export client and demo button
- [x] WEGRA to pigraphics converter, checked against pigraphics' import contract
- [x] Empty optional fields export as nothing; empty required fields return 422 with the field name
- [x] Editor-vs-export comparison in CI (default and filled template; difference image attached)
- [x] Render browser makes no network requests; images are embedded data URLs only; size limits from the environment
- [x] Fill-in value preview on the editor canvas (preview only, not saved)

## Open choices

These are decisions, not bites. A bite that depends on one says so.

- [x] **D1. Background removal:** run a model in the browser, or on the render-service host. _Decided by Juha, 2026-12-24: the render-service host._
  - In the browser: no server, images stay on the machine. Needs a model file of tens of MB and a licence check. Speed depends on the machine.
  - On the render-service host: output matches the export. Needs a host with CPU or GPU and a deploy.
  - Recommendation: the render-service host.
- [x] **D2. Media-library access:** the editor reads the library as the signed-in person. _Chosen (the coordinator's pick, not yet objected to by Juha). Juha can change it._
  - Recommended. Each person sees only what their rights allow, and the editor holds no secret.
  - No asset in the library is marked public yet, so a public-only set is not possible.
- [ ] **D3. Where the render service runs:** any host that runs Node and Chromium. Its address comes from configuration. Nothing is built in.
- [ ] **D4. Font embedding:** which fonts a render may embed. No font licence is recorded in the library, so this needs an owner.
- [ ] **D5. Library CORS:** the library's owners add the editor's address to their allowlist. The editor cannot do this itself.

## Build order

Two lanes run side by side. Each lane has one builder. Lane R edits the render service and its tests. Lane L edits the library client, the image panel and the export client. They share no files until bite 11, which waits for Lane L (see below).

- **Lane R (render service, `apps/render-service/src/html.mjs` and its tests):** 1, 4, 2, 5, 10, 6, 7, 9, 8, then 11 once bites 3, 13 and 15 are merged.
  - 4 needs 1. 6 and 7 need nothing, but sit here because they edit `html.mjs` and its tests. 9 needs 7. 8 needs 6 and 7.
  - 11 edits `ImageProperties.tsx`, which Lane L owns until bite 15 is merged.
- **Lane L (library, image panel and export client):** 12, 3, 13, 15, then 14.
  - 12 needs D2 (chosen, see above). 3 and 13 both edit `ImageProperties.tsx`, so they stay in order. 13 needs 12. 15 needs 13.
  - 14 needs 12 and 13. It edits only the export files.

Lane R and Lane L can start on the same day. Lane R has nine bites in sequence before bite 11, so it is the longer lane.

## Bites

Each bite lists its goal, the files it touches, what it depends on, and how to know it is done.

### Images

- [x] **1. Export test for image filters.** Brightness, contrast and saturation are set in the editor and passed to the export as a CSS filter. Make a test that proves the export shows them.
  - Files: `apps/render-service/src/html.mjs`, `apps/render-service/test/` (new test file). Reference: `packages/graphics-editor/src/components/properties/ImageProperties.tsx`.
  - Depends on: nothing.
  - Done when: a test renders an image layer with a filter and with none, and the two PNGs differ in the expected direction. The test is in CI.

- [x] **2. Export test for crop and fit.** `object-fit` and `object-position` are set in the editor and passed to the export. Make a test that proves the export follows them.
  - Files: `apps/render-service/src/html.mjs`, `apps/render-service/test/`.
  - Depends on: nothing.
  - Done when: a test renders the same image with `cover`, `contain` and `fill`, and the three PNGs differ as expected.

- [x] **3. Image upload callback.** The package asks the host to store a new image and gets back an asset. The editor shows an "Upload" button in the image panel.
  - Files: `packages/graphics-editor/src/components/properties/ImageProperties.tsx`, a new `packages/graphics-editor/src/asset-upload.ts`, `apps/demo/src/`.
  - Depends on: nothing.
  - Done when: a unit test calls the callback with a fake host and the layer gets the returned asset. The demo has a stub host.

- [x] **4. Blur and shape masks.** Add a blur and a mask shape (ellipse, rounded rectangle) to image layers. Both in the editor and in the export.
  - Files: `packages/graphics-editor/src/components/canvas/renderers/ImageLayerRenderer.tsx`, `apps/render-service/src/html.mjs`, tests in both packages.
  - Depends on: 1 (the filter path).
  - Done when: an editor test and an export test show the blur and the mask.

- [x] **5. Export of groups.** Groups are drawn in the editor but not in the export. Draw a group's children in the export, with the group's position and opacity.
  - Files: `apps/render-service/src/html.mjs`, `apps/render-service/test/`.
  - Depends on: nothing.
  - Done when: a test renders a group with two children and the export matches the editor's stage at the same size.

### Text

- [x] **6. Underline and strikethrough.** Add the controls in the text panel. The export already reads the decoration from text runs; add a test that proves it.
  - Files: `packages/graphics-editor/src/components/properties/TextProperties.tsx`, `apps/render-service/test/html.test.mjs`.
  - Depends on: nothing.
  - Done when: the controls toggle the decoration on a run, and a render test shows the line.

- [x] **7. Line height and letter spacing.** Controls for both in the text panel. The export already honours them; add a test.
  - Files: `packages/graphics-editor/src/components/properties/TextProperties.tsx`, `apps/render-service/test/html.test.mjs`.
  - Depends on: nothing.
  - Done when: changing the values changes the rendered text height and width as expected.

- [x] **8. Bullets and numbered lists.** Add a list style to a text layer, drawn in the editor and in the export. Design the model first, in `packages/graphics-editor/src/types.ts`, and record it in `docs/`.
  - Files: `packages/graphics-editor/src/types.ts`, the text renderer and text panel in the editor, `apps/render-service/src/html.mjs`.
  - Depends on: 6 and 7.
  - Done when: a bulleted and a numbered text layer render the same in the editor and the export.

- [x] **9. Fit text to box.** The text shrinks until it fits its box, in the editor and in the export.
  - Files: `packages/graphics-editor/src/components/canvas/renderers/TextLayerRenderer.tsx`, `apps/render-service/src/html.mjs`, `apps/render-service/src/render.mjs`.
  - Depends on: 7.
  - Done when: a long text in a small box renders with a smaller size in both places, and the sizes agree.

- [x] **10. Text on a path in the export.** The editor draws text along a path. The export does not. Add it to the export.
  - Files: `apps/render-service/src/html.mjs`, `apps/render-service/test/`, `packages/graphics-editor/src/geometry.ts` (open-path parity fix), `packages/graphics-editor/src/geometry.test.ts`.
  - Depends on: nothing.
  - Done when: a test renders text on a curved path, and the export matches the editor's stage at the same size.

### Background removal

- [x] **11. Background removal.** The render service removes the background of an image and returns a PNG with transparent pixels where the background was. The editor calls it from the image panel and shows the result.
  - Decision D1 is made: the render-service host.
  - Files: `apps/render-service/src/` (new module and route `POST /cutout`), `apps/render-service/test/` (new test file), `packages/graphics-editor/src/background-removal.ts` (client, new file), and one line in `packages/graphics-editor/src/components/properties/ImageProperties.tsx`, added last in the file. Bite 11 starts after bites 3, 13 and 15 are merged, because it edits `ImageProperties.tsx`.
  - Model: pick one whose licence allows use in a church's own tools. Read the licence text before adding it, and write the model name, version and licence in this bite in the same commit that adds it. The model file is not stored in git. The service loads it from a path set in configuration.
  - Selected model: **U²-Net portable (`u2netp.onnx`) — rembg release v0.0.0 — Apache License 2.0**. The original U-2-Net Apache-2.0 licence text was read before implementation; the model is loaded from `CUTOUT_MODEL_PATH` and is not stored in git.
  - Depends on: a licence-checked model (see Files and Model above).
  - Done when: a test posts a PNG with a plain background to `POST /cutout` and gets a PNG whose background pixels are transparent. A test with the service's model path unset returns a clear error. The editor button works in the demo, and the export shows the same result.

- [x] **12. Client for the media library.** Types for the brand kit, the assets and the collections, and a client that takes its base URL from configuration. No base URL in the code.
  - Files: a new `packages/graphics-editor/src/media-library.ts` with tests that mock `fetch`.
  - Depends on: D2 (for the sign-in header).
  - Done when: the client calls each endpoint in a test with a mocked `fetch`, and sends the signed-in person's token and nothing else.

- [x] **13. Asset picker reads from the client.** The image panel lists the library's assets, and a chosen asset becomes the layer's image.
  - Files: `packages/graphics-editor/src/components/properties/ImageProperties.tsx`, `apps/demo/src/`.
  - Depends on: 12.
  - Done when: a test with a fake client lists the assets and sets a layer's image from one of them.

- [x] **14. Export sends the image data.** For an export, the editor fetches each library image as the signed-in person, scales it down to the export size, and sends it as a data URL with the document. The render service never fetches a library file.
  - Files: `packages/graphics-editor/src/png-export.ts`, `packages/graphics-editor/src/video-export.ts`, `apps/demo/src/ExportPng.tsx`.
  - Depends on: 12, 13, and the render-service limits (`RENDER_MAX_IMAGE_BYTES`).
  - Done when: an export of a document with a library image renders the picture, and an image over the limit is scaled down before it is sent.

- [x] **15. Offline message.** The editor opens without the media library and says it cannot reach it. Picking and exporting library images are disabled while it is unreachable.
  - Files: `packages/graphics-editor/src/components/properties/ImageProperties.tsx`, `packages/graphics-editor/src/media-library.ts`.
  - Depends on: 13.
  - Done when: a test with a failing client shows the message and the editor still loads the document.
