import { test } from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { applyMask, createCutoutProcessor, validatePngHeader } from "../src/cutout.mjs";
import { createRenderServer } from "../src/server.mjs";

function solidWithCenter() {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(255);
  for (let y = 0; y < 8; y++) {
    for (let x = 2; x < 6; x++) {
      const offset = (y * 8 + x) * 4;
      image.data[offset] = 0;
      image.data[offset + 1] = 128;
      image.data[offset + 2] = 0;
    }
  }
  return PNG.sync.write(image);
}

function maskSession() {
  return {
    inputNames: ["input.1"],
    outputNames: ["1959"],
    async run(feeds) {
      assert.equal(feeds["input.1"].dims.join("x"), "1x3x320x320");
      const data = new Float32Array(320 * 320);
      for (let y = 0; y < 320; y++)
        for (let x = 0; x < 320; x++) data[y * 320 + x] = x >= 80 && x < 240 ? 1 : 0;
      return { 1959: { data } };
    },
  };
}

test("cutout processor applies the model mask as PNG alpha", async () => {
  const remove = createCutoutProcessor({ session: maskSession() });
  const decoded = PNG.sync.read(await remove(solidWithCenter()));
  assert.equal(decoded.data[(0 * 8 + 0) * 4 + 3], 0);
  assert.equal(decoded.data[(4 * 8 + 3) * 4 + 3], 255);
});

test("POST /cutout returns a transparent-background PNG", async t => {
  const server = createRenderServer({
    env: { RENDER_MAX_BODY_BYTES: "20000" },
    cutout: createCutoutProcessor({ session: maskSession() }),
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/cutout`, {
    method: "POST",
    headers: { "content-type": "image/png" },
    body: solidWithCenter(),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  const result = PNG.sync.read(Buffer.from(await response.arrayBuffer()));
  assert.equal(result.data[(0 * 8 + 0) * 4 + 3], 0);
  assert.equal(result.data[(4 * 8 + 3) * 4 + 3], 255);
});

test("POST /cutout reports a missing model path clearly", async t => {
  const server = createRenderServer({ env: {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/cutout`, {
    method: "POST",
    headers: { "content-type": "image/png" },
    body: solidWithCenter(),
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /CUTOUT_MODEL_PATH/);
});

test("applyMask keeps RGB and uses normalized alpha", () => {
  const image = PNG.sync.read(solidWithCenter());
  image.data[(4 * 8 + 4) * 4 + 3] = 0;
  const mask = new Float32Array(320 * 320).fill(1);
  for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) mask[y * 320 + x] = 0;
  const output = PNG.sync.read(applyMask(image, mask));
  assert.equal(output.data[0], image.data[0]);
  assert.equal(output.data[3], 0);
  assert.equal(output.data[(4 * 8 + 4) * 4 + 3], 0);
  assert.equal(output.data[(2 * 8 + 4) * 4 + 3], 255);
});

test("PNG dimensions are checked before decode", () => {
  const header = Buffer.alloc(24);
  solidWithCenter().copy(header, 0, 0, 24);
  header.writeUInt32BE(100_000, 16);
  header.writeUInt32BE(100_000, 20);
  assert.throws(
    () => validatePngHeader(header, 16_777_216),
    error => error.status === 413,
  );
});
