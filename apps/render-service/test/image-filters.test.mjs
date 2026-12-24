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

async function solidImageDataUrl() {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 8;
      canvas.height = 8;
      const context = canvas.getContext("2d");
      context.fillStyle = "#a05028";
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    });
  } finally {
    await page.close();
  }
}

async function pixelAtCenter(png) {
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
        return [...context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
      },
      `data:image/png;base64,${png.toString("base64")}`,
    );
  } finally {
    await page.close();
  }
}

test("image filters change the rendered PNG in the expected direction", { skip }, async () => {
  const src = await solidImageDataUrl();
  const image = {
    id: "image",
    type: "image",
    x: 0,
    y: 0,
    width: 32,
    height: 32,
    src,
  };
  const plain = await renderPng(browser, documentToHtml({ width: 32, height: 32, layers: [image] }), {
    width: 32,
    height: 32,
  });
  const plainPixel = await pixelAtCenter(plain);

  const filters = [
    {
      css: "brightness(0.6) contrast(1) saturate(1)",
      expectations: [plainPixel[0], plainPixel[1], plainPixel[2]].map(value => pixel => pixel < value),
    },
    {
      css: "brightness(1) contrast(0.5) saturate(1)",
      expectations: [
        pixel => pixel < plainPixel[0],
        pixel => pixel > plainPixel[1],
        pixel => pixel > plainPixel[2],
      ],
    },
    {
      css: "brightness(1) contrast(1) saturate(0)",
      expectations: [
        pixel => pixel < plainPixel[0],
        pixel => pixel > plainPixel[1],
        pixel => pixel > plainPixel[2],
      ],
    },
  ];

  for (const { css, expectations } of filters) {
    const filtered = await renderPng(
      browser,
      documentToHtml({
        width: 32,
        height: 32,
        layers: [{ ...image, style: { filter: css } }],
      }),
      { width: 32, height: 32 },
    );
    assert.notDeepEqual(filtered, plain, css);
    const filteredPixel = await pixelAtCenter(filtered);
    for (const channel of [0, 1, 2]) {
      assert.ok(
        expectations[channel](filteredPixel[channel]),
        `${css}, channel ${channel}: unexpected value ${filteredPixel[channel]} from ${plainPixel[channel]}`,
      );
    }
  }
});
