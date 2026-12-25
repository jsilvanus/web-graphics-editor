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

test("bulleted and numbered text match native editor list rendering", { skip }, async () => {
  for (const listStyle of ["bullet", "number"]) {
    const document = {
      width: 320,
      height: 180,
      background: "#203040",
      layers: [
        {
          id: "list",
          type: "text",
          x: 20,
          y: 10,
          width: 280,
          height: 160,
          text: "ignored",
          textStyle: {
            fontFamily: "Arial, sans-serif",
            fontSize: 24,
            lineHeight: "1.4",
            listStyle,
          },
          textRuns: [
            { text: "Bold ", fontWeight: 700, color: "#ffcc00" },
            { text: "first\nSecond\nThird", color: "#ffffff" },
          ],
          style: { color: "#ffffff" },
        },
      ],
    };
    const tag = listStyle === "number" ? "ol" : "ul";
    const editorStage = `<!DOCTYPE html><html><head><style>
html,body{margin:0;padding:0;overflow:hidden;}
#stage{position:relative;width:320px;height:180px;background:#203040;overflow:hidden;}
.layer{position:absolute;left:20px;top:10px;width:280px;height:160px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:flex-start;text-align:left;font-family:Arial, sans-serif;font-size:24px;font-weight:400;font-style:normal;line-height:1.4;letter-spacing:0px;color:#fff;overflow:hidden;white-space:pre-wrap;overflow-wrap:break-word;}
</style></head><body><div id="stage"><div class="layer"><${tag} style="box-sizing:border-box;margin:0;padding-left:1.5em;width:100%"><li><span style="font-weight:700;color:#ffcc00">Bold </span><span style="color:#ffffff">first</span></li><li><span style="color:#ffffff">Second</span></li><li><span style="color:#ffffff">Third</span></li></${tag}></div></div></body></html>`;

    const exported = await renderPng(browser, documentToHtml(document), { width: 320, height: 180 });
    const expected = await renderPng(browser, editorStage, { width: 320, height: 180 });
    const exportedPixels = await pixelsOf(exported);
    const expectedPixels = await pixelsOf(expected);
    const maxDifference = exportedPixels.reduce(
      (max, channel, index) => Math.max(max, Math.abs(channel - expectedPixels[index])),
      0,
    );
    assert.ok(
      maxDifference <= 1,
      `${listStyle} list differs by at most one channel unit, got ${maxDifference}`,
    );
  }
});
