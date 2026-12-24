# Handoff: Lane L (media library, image panel and export client)

Read first: [TODO.md](../../TODO.md), [AGENTS.md](../../AGENTS.md), [CLAUDE.md](../../CLAUDE.md).

Decision D2 is made: the editor signs in to the media library with the person's own Tunnus login. The editor never stores a token in a document, and the render service never holds a library token. Do not build any other sign-in method.

Build these bites in this order, one PR per bite. Tick each box in `TODO.md` in the same commit as the change:

1. Bite 12: client for the media library (`packages/graphics-editor/src/media-library.ts`, new). The base URL comes from configuration, never hard-coded. Test with a mocked `fetch`.
2. Bite 3: image upload callback (`packages/graphics-editor/src/asset-upload.ts`, new, plus `ImageProperties.tsx`). It can start alongside bite 12, since it touches different files.
3. Bite 13: asset picker reads from the client (after 12). It edits `ImageProperties.tsx`, so it comes after bite 3.
4. Bite 15: offline message (after 13). It edits `ImageProperties.tsx` and `media-library.ts`.
5. Bite 14: export sends the image data (after 12 and 13). It edits `png-export.ts`, `video-export.ts` and `ExportPng.tsx`, and no other lane touches those files.

Every bite has its file list, dependencies and "Done when" in `TODO.md`. Follow them.

Rules for this lane:
- Edit only the files each bite lists. The render service (`apps/render-service/src/html.mjs` and its tests) belongs to Lane R. Bite 11 (Lane R, after your bites 3, 13 and 15) will edit `ImageProperties.tsx` once you have merged those.
- Before each PR: `npm run typecheck`, `npm test`, `npm run format`. Add any new test file to `packages/graphics-editor/test-manifest.json`.
- Merge each PR when CI is green (Juha's standing rule for this repo). Then start the next bite from the new `main`.
- If a bite turns out different from its description, change the bite text in `TODO.md` in the same PR.
- Stop and ask Juha if a bite needs a decision that is not in `TODO.md`. Decision D5 (library CORS, added by the library's owners) is needed before the live library can be reached from a browser. Local tests can use a mocked client.
