import { after, test } from "node:test";
import assert from "node:assert/strict";
import { documentToHtml } from "../src/html.mjs";
import { launchBrowser, renderPng } from "../src/render.mjs";

let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip = browser ? false : `no browser: ${browserError?.message ?? "unknown"}`;

after(async () => {
  if (browser) await browser.close();
});

async function pixelsOf(png) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(
      async dataUrl => {
        const image = new Image();
        image.src = dataUrl;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        return [...context.getImageData(0, 0, canvas.width, canvas.height).data];
      },
      `data:image/png;base64,${png.toString("base64")}`,
    );
  } finally {
    await page.close();
  }
}

test("text on a curved path matches the editor SVG", { skip }, async () => {
  const document = {
    width: 240,
    height: 120,
    background: "#102030",
    layers: [
      {
        id: "curve",
        type: "path",
        x: 20,
        y: 10,
        width: 200,
        height: 100,
        nodes: [
          { x: 10, y: 70, handleOut: { x: 65, y: 5 } },
          { x: 190, y: 70, handleIn: { x: 125, y: 130 } },
        ],
      },
      {
        id: "title",
        type: "text",
        x: 0,
        y: 0,
        width: 240,
        height: 120,
        textStyle: {
          fontFamily: "Arial, sans-serif",
          fontWeight: 700,
          textAlign: "center",
          letterSpacing: "1px",
        },
        textRuns: [
          { text: "Curved ", color: "#ffcc00" },
          { text: "headline", color: "#ffffff", fontStyle: "italic" },
        ],
        style: {
          "text-path-layer-id": "curve",
          "text-path-direction": "forward",
          "text-path-start-offset": "15",
          "font-size": "24px",
          color: "#ffffff",
        },
      },
    ],
  };
  const editorStage = `<!DOCTYPE html>
<html><head><style>
html,body{margin:0;padding:0;overflow:hidden;}
#stage{position:relative;width:240px;height:120px;background:#102030;overflow:hidden;}
.layer{box-sizing:border-box;position:absolute;}
</style></head><body><div id="stage">
<svg class="layer" width="100%" height="100%" viewBox="0 0 240 120" preserveAspectRatio="none" style="left:0;top:0;width:240px;height:120px;display:block;overflow:visible">
  <defs><path id="title-text-path" d="M 10 70 C 65 5 125 130 190 70" transform="translate(20 10) scale(0.8333333333333334 0.8333333333333334)"/></defs>
  <text text-anchor="middle" font-family="Arial, sans-serif" font-size="24" font-weight="700" font-style="normal" fill="#ffffff" letter-spacing="1px">
    <textPath href="#title-text-path" startOffset="15%">
      <tspan fill="#ffcc00">Curved </tspan><tspan font-style="italic" fill="#ffffff">headline</tspan>
    </textPath>
  </text>
</svg>
</div></body></html>`;

  const exported = await renderPng(browser, documentToHtml(document), { width: 240, height: 120 });
  const expected = await renderPng(browser, editorStage, { width: 240, height: 120 });
  const exportedPixels = await pixelsOf(exported);
  const expectedPixels = await pixelsOf(expected);
  const maxDifference = exportedPixels.reduce(
    (max, channel, index) => Math.max(max, Math.abs(channel - expectedPixels[index])),
    0,
  );
  assert.ok(maxDifference <= 1, `text-path render differs by at most one channel unit, got ${maxDifference}`);
});
