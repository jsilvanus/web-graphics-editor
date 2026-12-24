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

test("group children render at document positions with the group's opacity", { skip }, async () => {
  const grouped = {
    width: 160,
    height: 100,
    background: "#203040",
    layers: [
      {
        id: "group",
        type: "group",
        x: 20,
        y: 10,
        width: 70,
        height: 70,
        opacity: 0.4,
        scaleX: 0.8,
        scaleY: 1.1,
        skewX: 5,
        skewY: -3,
        transformOrigin: { x: 10, y: 12 },
        children: ["red", "blue"],
      },
      {
        id: "red",
        type: "rectangle",
        x: 20,
        y: 10,
        width: 50,
        height: 50,
        opacity: 0.5,
        parentId: "group",
        style: { "background-color": "#ff0000" },
      },
      {
        id: "blue",
        type: "rectangle",
        x: 40,
        y: 30,
        width: 50,
        height: 50,
        opacity: 0.5,
        parentId: "group",
        style: { "background-color": "#0000ff" },
      },
    ],
  };
  const editorStage = `<!DOCTYPE html>
<html><head><style>
html,body{margin:0;padding:0;overflow:hidden;}
#stage{position:relative;width:160px;height:100px;background:#203040;overflow:hidden;}
.layer{box-sizing:border-box;position:absolute;}
</style></head><body><div id="stage">
<div class="layer" style="left:20px;top:10px;width:70px;height:70px;transform:scale(0.8, 1.1) skewX(5deg) skewY(-3deg);transform-origin:10px 12px;opacity:0.4">
  <div style="position:absolute;left:-20px;top:-10px;width:0;height:0;overflow:visible">
    <div class="layer" style="left:20px;top:10px;width:50px;height:50px;opacity:0.5;background-color:#ff0000"></div>
    <div class="layer" style="left:40px;top:30px;width:50px;height:50px;opacity:0.5;background-color:#0000ff"></div>
  </div>
</div>
</div></body></html>`;

  const groupedPng = await renderPng(browser, documentToHtml(grouped), {
    width: grouped.width,
    height: grouped.height,
  });
  const expectedPng = await renderPng(browser, editorStage, {
    width: grouped.width,
    height: grouped.height,
  });
  const groupedPixels = await pixelsOf(groupedPng);
  const expectedPixels = await pixelsOf(expectedPng);
  const maxDifference = groupedPixels.reduce(
    (max, channel, index) => Math.max(max, Math.abs(channel - expectedPixels[index])),
    0,
  );
  assert.ok(maxDifference <= 1, `grouped render differs by at most one channel unit, got ${maxDifference}`);
});
