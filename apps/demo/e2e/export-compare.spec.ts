import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

/**
 * Editor canvas vs export: the same unbound document, shown in the 2D editor and
 * exported through the render service, must look the same. Runs only when a render
 * service is configured, because the export needs one:
 *   RENDER_URL=http://localhost:3420 VITE_RENDER_URL=http://localhost:3420 npm run test:e2e -- --trace off export-compare
 * Both images are compared at the document's size, inside a 2 px border (the artboard has
 * its own border, the export does not). The editor's selection frame is cleared first.
 * What remains is glyph edge antialiasing: a thin outline around the letters in the difference
 * image, with no one-sided band, so no text is shifted. A shift would show as a band on one side.
 */
const SERVICE = process.env.RENDER_URL;
const MEAN_DIFF_LIMIT = 1; // mean absolute difference per channel, 0-255 (measured 0.37)
const PIXEL_DIFF_LIMIT = 0.01; // share of pixels that differ by more than 32 in any channel (measured 0.43%)

test.skip(!SERVICE, "set RENDER_URL to run the editor-vs-export comparison");

/** Compares the editor artboard as it stands with the export of the same document, and asserts the thresholds. */
async function expectEditorMatchesExport(page: Page, testInfo: TestInfo, label: string) {
  const artboard = page.locator(".ge-artboard");
  // Clear the selection first: the editor draws its frame and handles over the layer, which the export never has.
  const box = (await artboard.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.02, box.y + box.height * 0.02);
  const editorPng = (await artboard.screenshot()).toString("base64");

  await page.getByRole("button", { name: "Export PNG" }).click();
  const exported = page.locator("img[alt='Exported PNG']");
  await exported.waitFor({ timeout: 60_000 });
  const exportedSrc = await exported.getAttribute("src");
  const exportedPng = await page.evaluate(async src => {
    const bytes = new Uint8Array(await (await fetch(src!)).arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }, exportedSrc);

  const { width, height } = await page.evaluate(
    async ({ editor, exported }) => {
      const load = (base64: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("image failed to decode"));
          image.src = `data:image/png;base64,${base64}`;
        });
      const [a, b] = await Promise.all([load(editor), load(exported)]);
      const w = b.naturalWidth;
      const h = b.naturalHeight;
      const pixels = (image: HTMLImageElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h).data;
      };
      const pa = pixels(a);
      const pb = pixels(b);
      let total = 0;
      let bigDiff = 0;
      // The artboard's own 2 px border is outside the comparison: the export has no border.
      const inside = (i: number) => {
        const x = (i / 4) % w;
        const y = Math.floor(i / 4 / w);
        return x >= 2 && x < w - 2 && y >= 2 && y < h - 2;
      };
      let counted = 0;
      for (let i = 0; i < pa.length; i += 4) {
        if (!inside(i)) continue;
        counted++;
        const d = [0, 1, 2].map(c => Math.abs(pa[i + c]! - pb[i + c]!));
        total += d[0]! + d[1]! + d[2]!;
        if (Math.max(...d) > 32) bigDiff++;
      }
      // Difference image: changed pixels red, the rest the export faded, so the place of a difference is visible.
      const out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      const octx = out.getContext("2d")!;
      const picture = octx.createImageData(w, h);
      for (let i = 0; i < pa.length; i += 4) {
        const d = Math.max(
          Math.abs(pa[i]! - pb[i]!),
          Math.abs(pa[i + 1]! - pb[i + 1]!),
          Math.abs(pa[i + 2]! - pb[i + 2]!),
        );
        const faded = 255 - (255 - pb[i]!) * 0.25;
        picture.data[i] = d > 32 ? 255 : faded;
        picture.data[i + 1] = d > 32 ? 0 : faded;
        picture.data[i + 2] = d > 32 ? 0 : faded;
        picture.data[i + 3] = 255;
      }
      octx.putImageData(picture, 0, 0);
      (window as unknown as { compare: unknown }).compare = {
        meanDiff: total / (counted * 3),
        pixelShare: bigDiff / counted,
        diffPng: out.toDataURL("image/png").split(",")[1],
      };
      return { width: w, height: h };
    },
    { editor: editorPng, exported: exportedPng },
  );

  const result = await page.evaluate(
    () =>
      (window as unknown as { compare: { meanDiff: number; pixelShare: number; diffPng: string } }).compare,
  );
  if (process.env.COMPARE_OUT) {
    writeFileSync(
      join(process.env.COMPARE_OUT, "editor-vs-export-diff.png"),
      Buffer.from(result.diffPng, "base64"),
    );
    writeFileSync(join(process.env.COMPARE_OUT, "editor.png"), Buffer.from(editorPng, "base64"));
    writeFileSync(join(process.env.COMPARE_OUT, "export.png"), Buffer.from(exportedPng, "base64"));
  }
  await testInfo.attach("editor-vs-export-diff.png", {
    body: Buffer.from(result.diffPng, "base64"),
    contentType: "image/png",
  });
  console.log(
    `export vs editor at ${width}x${height}: mean diff ${result.meanDiff.toFixed(2)}, pixels over 32: ${(result.pixelShare * 100).toFixed(2)}%`,
  );
  expect(result.meanDiff).toBeLessThan(MEAN_DIFF_LIMIT);
  expect(result.pixelShare).toBeLessThan(PIXEL_DIFF_LIMIT);
}

test("the export of the default document matches the editor canvas", async ({ page }, testInfo) => {
  await page.goto("/?editor=2d");
  await expect(page.locator(".ge-artboard").getByText("Hello graphics editor")).toBeVisible();
  await expectEditorMatchesExport(page, testInfo, "default");
});

test("with fill-in values shown, the template canvas matches its export", async ({ page }, testInfo) => {
  await page.goto("/?editor=2d");
  await page.getByRole("button", { name: "Load fill-in sample" }).click();
  await page.locator(".fields-panel input").first().fill("Kiitos");
  await page.locator(".fields-panel textarea, .fields-panel input").nth(1).fill("Sunnuntai");
  await page.getByRole("button", { name: "Show fill-in values" }).click();
  await expect(page.locator(".ge-artboard").getByText("Kiitos")).toBeVisible();
  await expectEditorMatchesExport(page, testInfo, "template");
});
