import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRenderServer, createLimiter } from "../src/server.mjs";
import { launchBrowser } from "../src/render.mjs";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

function jpegDimensions(bytes) {
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    offset += 2;
    if (marker === 0xd9 || marker === 0xda) break;
    const length = bytes.readUInt16BE(offset);
    if ([0xc0, 0xc1, 0xc2].includes(marker) && offset + 7 < bytes.length) {
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += length;
  }
  throw new Error("JPEG dimensions not found");
}

function webpDimensions(bytes) {
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (type === "VP8X") {
      return {
        width: 1 + bytes.readUIntLE(data + 4, 3),
        height: 1 + bytes.readUIntLE(data + 7, 3),
      };
    }
    if (type === "VP8L") {
      const bits = bytes.readUInt32LE(data + 1);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    }
    offset = data + size + (size % 2);
  }
  throw new Error("WebP dimensions not found");
}

let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip = browser ? false : `no browser: ${browserError?.message ?? "unknown"}`;

const server = createRenderServer({ env: { RENDER_MAX_BODY_BYTES: "4000" }, browser, fontFaces: [] });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => {
  await new Promise(resolve => server.close(resolve));
  if (browser) await browser.close();
});

const doc = {
  width: 320,
  height: 180,
  background: "#203040",
  layers: [
    {
      id: "t",
      type: "text",
      binding: "Title",
      x: 10,
      y: 10,
      width: 300,
      height: 60,
      text: "{Title}",
      textStyle: { fontSize: 40 },
      textRuns: [{ text: "{Title}", color: "#ffffff" }],
    },
  ],
};

test("GET /health answers ok", async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
});

test("POST /render returns a PNG of the document size", { skip }, async () => {
  const res = await fetch(`${base}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: doc, values: { Title: "Hello" } }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.ok(bytes.subarray(0, 4).equals(PNG_SIGNATURE));
  // IHDR: width and height are the first two 32-bit values after the chunk header.
  assert.equal(bytes.readUInt32BE(16), 320);
  assert.equal(bytes.readUInt32BE(20), 180);
});

test("POST /render scales PNG output and rejects excessive scale", { skip }, async () => {
  const res = await fetch(`${base}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: doc, format: "png", scale: 2 }),
  });
  assert.equal(res.status, 200);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(bytes.readUInt32BE(16), 640);
  assert.equal(bytes.readUInt32BE(20), 360);
});

test("POST /render supports JPEG and WebP quality output", { skip }, async () => {
  const jpeg = await fetch(`${base}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: doc, format: "jpeg", quality: 75, scale: 1.5 }),
  });
  assert.equal(jpeg.status, 200);
  assert.equal(jpeg.headers.get("content-type"), "image/jpeg");
  const jpegBytes = Buffer.from(await jpeg.arrayBuffer());
  assert.ok(jpegBytes.subarray(0, 3).equals(JPEG_SIGNATURE));
  assert.deepEqual(jpegDimensions(jpegBytes), { width: 480, height: 270 });

  const webp = await fetch(`${base}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: doc, format: "webp", quality: 75, dpi: 144 }),
  });
  assert.equal(webp.status, 200);
  assert.equal(webp.headers.get("content-type"), "image/webp");
  assert.deepEqual(webpDimensions(Buffer.from(await webp.arrayBuffer())), { width: 480, height: 270 });
});

test("POST /render validates raster controls and output pixel limits", async () => {
  for (const input of [
    { format: "gif" },
    { quality: 0 },
    { quality: 101 },
    { scale: 0 },
    { scale: 20 },
    { scale: 2, dpi: 192 },
  ]) {
    const res = await fetch(`${base}/render`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ document: doc, ...input }),
    });
    assert.equal(res.status, 400);
  }
});

test("a body over the limit is refused with 413", async () => {
  const res = await fetch(`${base}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: doc, values: { Title: "x".repeat(5000) } }),
  });
  assert.equal(res.status, 413);
});

test("a body that is not JSON is refused with 400", async () => {
  const res = await fetch(`${base}/render`, { method: "POST", body: "{nope" });
  assert.equal(res.status, 400);
});

test("unknown routes answer 404", async () => {
  assert.equal((await fetch(`${base}/other`)).status, 404);
});

test("the limiter runs at most the given number of tasks at once", async () => {
  const run = createLimiter(2);
  let active = 0;
  let peak = 0;
  const task = async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 10));
    active--;
  };
  await Promise.all([1, 2, 3, 4, 5].map(() => run(task)));
  assert.equal(peak, 2);
});

test("CORS is granted only to listed origins", async () => {
  const corsServer = createRenderServer({
    env: { RENDER_CORS_ORIGINS: "http://allowed.test" },
    browser: {},
    fontFaces: [],
  });
  await new Promise(resolve => corsServer.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${corsServer.address().port}/health`;
  try {
    const allowed = await fetch(url, { headers: { origin: "http://allowed.test" } });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://allowed.test");
    const other = await fetch(url, { headers: { origin: "http://evil.test" } });
    assert.equal(other.status, 403);
    assert.equal(other.headers.get("access-control-allow-origin"), null);
    const preflight = await fetch(`http://127.0.0.1:${corsServer.address().port}/render`, {
      method: "OPTIONS",
      headers: { origin: "http://allowed.test" },
    });
    assert.equal(preflight.status, 204);
  } finally {
    await new Promise(resolve => corsServer.close(resolve));
  }
});

test("a font the renderer does not have fails with 422 instead of falling back", { skip }, async () => {
  const res = await fetch(`${base}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      document: {
        width: 200,
        height: 80,
        layers: [
          {
            id: "t",
            type: "text",
            x: 0,
            y: 0,
            width: 200,
            height: 80,
            text: "Hi",
            textStyle: { fontFamily: "NoSuchChurchFontXyz" },
          },
        ],
      },
    }),
  });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.match(body.error, /NoSuchChurchFontXyz/);
});

test("an empty required field fails with 422 that names the field", async () => {
  const res = await fetch(`${base}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      document: {
        width: 200,
        height: 80,
        fields: [{ key: "Title", label: "Title", kind: "text", required: true }],
        layers: [],
      },
      values: { Title: "" },
    }),
  });
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /required field "Title" is empty/);
});
