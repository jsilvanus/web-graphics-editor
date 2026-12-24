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

async function splitImageDataUrl() {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 32;
      canvas.height = 32;
      const context = canvas.getContext("2d");
      context.fillStyle = "#ff0000";
      context.fillRect(0, 0, 16, 32);
      context.fillStyle = "#000000";
      context.fillRect(16, 0, 16, 32);
      return canvas.toDataURL("image/png");
    });
  } finally {
    await page.close();
  }
}

async function pixelAt(png, x, y) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(
      async ({ dataUrl, x, y }) => {
        const image = new Image();
        image.src = dataUrl;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        return [...context.getImageData(x, y, 1, 1).data];
      },
      { dataUrl: `data:image/png;base64,${png.toString("base64")}`, x, y },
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
  const plainPixel = await pixelAt(plain, 16, 16);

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
    const filteredPixel = await pixelAt(filtered, 16, 16);
    for (const channel of [0, 1, 2]) {
      assert.ok(
        expectations[channel](filteredPixel[channel]),
        `${css}, channel ${channel}: unexpected value ${filteredPixel[channel]} from ${plainPixel[channel]}`,
      );
    }
  }
});

test("blur and shape masks affect the rendered image", { skip }, async () => {
  const split = await splitImageDataUrl();
  const image = {
    id: "image",
    type: "image",
    x: 0,
    y: 0,
    width: 32,
    height: 32,
    src: split,
  };
  const plain = await renderPng(browser, documentToHtml({ width: 32, height: 32, layers: [image] }), {
    width: 32,
    height: 32,
  });
  const blurred = await renderPng(
    browser,
    documentToHtml({
      width: 32,
      height: 32,
      layers: [{ ...image, style: { filter: "blur(4px)" } }],
    }),
    { width: 32, height: 32 },
  );
  const plainEdge = await pixelAt(plain, 18, 16);
  const blurredEdge = await pixelAt(blurred, 18, 16);
  assert.ok(blurredEdge[0] > plainEdge[0] + 10, "blur should bleed red into the black half");

  const solid = { ...image, src: await solidImageDataUrl() };
  for (const clipPath of ["ellipse(50% 45% at 50% 50%)", "inset(2px round 8px)"]) {
    const masked = await renderPng(
      browser,
      documentToHtml({
        width: 32,
        height: 32,
        background: "#000000",
        layers: [{ ...solid, style: { "clip-path": clipPath } }],
      }),
      { width: 32, height: 32 },
    );
    const corner = await pixelAt(masked, 1, 1);
    const center = await pixelAt(masked, 16, 16);
    assert.deepEqual(corner, [0, 0, 0, 255], `${clipPath} should mask the corner`);
    assert.ok(center[0] > 100 && center[1] > 40, `${clipPath} should keep the image center`);
  }
});
