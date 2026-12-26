import { after, test } from "node:test";
import assert from "node:assert/strict";
import { documentToPdfHtml } from "../src/html.mjs";
import { launchBrowser } from "../src/render.mjs";
import { createRenderServer } from "../src/server.mjs";

function pdfPageCount(bytes) {
  return (bytes.toString("latin1").match(/\/Type\s*\/Page(?!s)\b/g) ?? []).length;
}

function textLayer(id, text) {
  return {
    id,
    type: "text",
    x: 20,
    y: 20,
    width: 1600,
    height: 180,
    text,
    textStyle: { fontSize: 72, fontFamily: "sans-serif" },
  };
}

let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip = browser ? false : `no browser: ${browserError?.message ?? "unknown"}`;
const server = createRenderServer({
  env: { RENDER_MAX_BODY_BYTES: "2000000" },
  browser,
  fontFaces: [],
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  await new Promise(resolve => server.close(resolve));
  if (browser) await browser.close();
});

const printDocument = {
  width: 1748,
  height: 2480,
  layers: [],
  print: { unit: "mm", dpi: 300, bleedMm: 3, colorProfile: "rgb" },
  pages: [
    { id: "one", name: "One", background: "#ffffff", layers: [textLayer("one", "Print one")] },
    { id: "two", name: "Two", background: "#f0f0f0", layers: [textLayer("two", "Print two")] },
  ],
};

test("print HTML uses exact mm page sizing, bleed, crop marks, and page order", () => {
  const html = documentToPdfHtml(printDocument);
  assert.match(html, /@page pdf-0\{size:153\.9\d+mm 215\.9\d+mm/);
  assert.equal((html.match(/data-crop-marks/g) ?? []).length, 2);
  assert.ok(html.indexOf("Print one") < html.indexOf("Print two"));
  assert.doesNotMatch(html, /https?:\/\//);
});

test("POST /pdf renders an ordered two-page A5 print PDF", { skip }, async () => {
  const response = await fetch(`${base}/pdf`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: printDocument, values: {} }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  const pdf = Buffer.from(await response.arrayBuffer());
  assert.ok(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
  assert.equal(pdfPageCount(pdf), 2);
  assert.match(pdf.toString("latin1"), /\/MediaBox\s*\[\s*0 0 437(?:\.03998)? 612(?:\.\d+)?\s*\]/);
  assert.match(pdf.toString("latin1"), /\/Font/);
});

test("POST /pdf renders a three-page landscape deck without bleed", { skip }, async () => {
  const document = {
    width: 1920,
    height: 1080,
    background: "#101828",
    layers: [],
    print: { unit: "px", dpi: 96 },
    pages: ["One", "Two", "Three"].map((name, index) => ({
      id: String(index),
      name,
      kind: "slide",
      layers: [textLayer(`slide-${index}`, name)],
    })),
  };
  const response = await fetch(`${base}/pdf`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document }),
  });
  assert.equal(response.status, 200);
  const pdf = Buffer.from(await response.arrayBuffer());
  assert.ok(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
  assert.equal(pdfPageCount(pdf), 3);
  for (const box of pdf.toString("latin1").matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)) {
    assert.ok(Number(box[1]) > Number(box[2]));
  }
  assert.equal((documentToPdfHtml(document).match(/data-crop-marks/g) ?? []).length, 0);
});

test("POST /pdf preserves image and page security limits", async () => {
  const oversizedServer = createRenderServer({
    env: { RENDER_MAX_IMAGE_BYTES: "1", RENDER_MAX_PDF_PAGES: "1" },
    browser: {},
    fontFaces: [],
  });
  await new Promise(resolve => oversizedServer.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${oversizedServer.address().port}`;
  try {
    const image = await fetch(`${url}/pdf`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        document: {
          width: 10,
          height: 10,
          layers: [{ id: "image", type: "image", src: "data:image/png;base64,YWJjZA==" }],
        },
      }),
    });
    assert.equal(image.status, 413);
    const pages = await fetch(`${url}/pdf`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        document: {
          width: 10,
          height: 10,
          layers: [],
          pages: [
            { id: "1", name: "One", layers: [] },
            { id: "2", name: "Two", layers: [] },
          ],
        },
      }),
    });
    assert.equal(pages.status, 413);
  } finally {
    await new Promise(resolve => oversizedServer.close(resolve));
  }
});
