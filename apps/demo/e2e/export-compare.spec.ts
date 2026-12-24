import { expect, test } from "@playwright/test";

/**
 * Editor canvas vs export: the same unbound document, shown in the 2D editor and
 * exported through the render service, must look the same. Runs only when a render
 * service is configured, because the export needs one:
 *   RENDER_URL=http://localhost:3420 VITE_RENDER_URL=http://localhost:3420 npm run test:e2e -- --trace off export-compare
 * Both images are compared at the document's size. Scaling the artboard to that size
 * is the only resampling, so the thresholds below are about font and antialiasing noise.
 */
const SERVICE = process.env.RENDER_URL;
const MEAN_DIFF_LIMIT = 6; // mean absolute difference per channel, 0-255
const PIXEL_DIFF_LIMIT = 0.02; // share of pixels that differ by more than 32 in any channel

test.skip(!SERVICE, "set RENDER_URL to run the editor-vs-export comparison");

test("the export of the default document matches the editor canvas", async ({ page }) => {
  await page.goto("/?editor=2d");
  const artboard = page.locator(".ge-artboard");
  await expect(artboard.getByText("Hello graphics editor")).toBeVisible();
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
      for (let i = 0; i < pa.length; i += 4) {
        const d = [0, 1, 2].map(c => Math.abs(pa[i + c]! - pb[i + c]!));
        total += d[0]! + d[1]! + d[2]!;
        if (Math.max(...d) > 32) bigDiff++;
      }
      (window as unknown as { compare: unknown }).compare = {
        meanDiff: total / (w * h * 3),
        pixelShare: bigDiff / (w * h),
      };
      return { width: w, height: h };
    },
    { editor: editorPng, exported: exportedPng },
  );

  const result = await page.evaluate(
    () => (window as unknown as { compare: { meanDiff: number; pixelShare: number } }).compare,
  );
  console.log(
    `export vs editor at ${width}x${height}: mean diff ${result.meanDiff.toFixed(2)}, pixels over 32: ${(result.pixelShare * 100).toFixed(2)}%`,
  );
  expect(result.meanDiff).toBeLessThan(MEAN_DIFF_LIMIT);
  expect(result.pixelShare).toBeLessThan(PIXEL_DIFF_LIMIT);
});
