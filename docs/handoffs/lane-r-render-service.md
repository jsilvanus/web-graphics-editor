# Handoff: Lane R (render service)

Read first: [TODO.md](../../TODO.md), [AGENTS.md](../../AGENTS.md), [CLAUDE.md](../../CLAUDE.md).

You build the bites in this order, one PR per bite, tick each box in `TODO.md` in the same commit as the change:

1. Bite 1: export test for image filters.
2. Bite 4: blur and shape masks (after 1). Also touches `packages/graphics-editor/src/components/canvas/renderers/ImageLayerRenderer.tsx`, which no other lane edits.
3. Bite 2: export test for crop and fit.
4. Bite 5: export of groups.
5. Bite 10: text on a path in the export.
6. Bite 6: underline and strikethrough.
7. Bite 7: line height and letter spacing.
8. Bite 9: fit text to box (after 7).
9. Bite 8: bullets and numbered lists (after 6 and 7). Design the model in `packages/graphics-editor/src/types.ts` first and note it in `docs/`.

Every bite has its file list, dependencies and "Done when" in `TODO.md`. Follow them.

Rules for this lane:
- Edit only the files each bite lists. Lane L (`ImageProperties.tsx`, `media-library.ts`, `asset-upload.ts`) and the export client files (`png-export.ts`, `video-export.ts`, `ExportPng.tsx`) belong to other lanes or bites.
- Before each PR: `npm run typecheck`, `npm test`, `npm run format`, and the render-service tests. Add any new test file to `packages/graphics-editor/test-manifest.json`.
- Merge each PR when CI is green (Juha's standing rule for this repo). Then start the next bite from the new `main`.
- If a bite turns out different from its description, change the bite text in `TODO.md` in the same PR.
- Stop and ask Juha if a bite needs a decision that is not in `TODO.md`.
