/**
 * Bundles the graphics package's composition evaluator for Node, so the render service
 * evaluates the same timeline the editor does. Output goes to src/vendor (not committed).
 */
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, "../../../packages/graphics-editor/src/composition-evaluator.ts");
const outfile = join(here, "../src/vendor/composition-evaluator.mjs");

await build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", outfile, logLevel: "warning" });
console.log(`bundled ${outfile}`);

const threeEntry = join(here, "../src/three-bridge.ts");
const threeOutfile = join(here, "../src/vendor/three-bridge.js");
await build({
  entryPoints: [threeEntry],
  bundle: true,
  format: "iife",
  platform: "browser",
  outfile: threeOutfile,
  logLevel: "warning",
});
console.log(`bundled ${threeOutfile}`);
