import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, writeFile, chmod, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { documentToHtml, documentToPdfHtml } from "../src/html.mjs";
import { oversized3D } from "../src/html.mjs";
import { launchBrowser, renderImage, renderJpegFrame } from "../src/render.mjs";
import { pdfPageSize, renderPdf } from "../src/pdf.mjs";
import { documentAtTime, frameTimes, renderVideo } from "../src/video.mjs";

let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip = browser ? false : `no browser: ${browserError?.message ?? "unknown"}`;
const bridge = readFileSync(new URL("../src/vendor/three-bridge.js", import.meta.url), "utf8");

after(async () => {
  if (browser) await browser.close();
});

function world(color = "#ff0000") {
  return {
    id: "world",
    name: "Render world",
    meshes: [
      {
        id: "box",
        name: "Box",
        geometry: {
          vertices: [-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1],
          indices: [
            0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 4, 7, 0, 7, 3, 1, 2, 6,
            1, 6, 5,
          ],
          uv: [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1],
        },
        transform: { position: [0, 0, 0], rotation: [0.3, 0.4, 0], scale: [1, 1, 1] },
        material: { color, roughness: 0.7, smoothShading: false },
      },
    ],
    cameras: [
      {
        id: "camera",
        position: [0, 0, 6],
        rotation: [0, 0, 0],
        projection: "perspective",
        fov: 45,
        near: 0.1,
        far: 100,
      },
    ],
    lights: [
      { id: "ambient", type: "ambient", color: "#ffffff", intensity: 1.2 },
      { id: "key", type: "directional", position: [3, 4, 6], rotation: [-0.2, 0.4, 0], intensity: 2 },
    ],
  };
}

function viewDocument({ textured = false, animated = false } = {}) {
  const checker = new PNG({ width: 2, height: 2 });
  for (let index = 0; index < checker.data.length; index += 4) {
    const pixel = index / 4;
    checker.data[index] = pixel % 2 === 0 ? 0 : 0;
    checker.data[index + 1] = pixel < 2 ? 255 : 0;
    checker.data[index + 2] = pixel >= 2 ? 255 : 0;
    checker.data[index + 3] = 255;
  }
  const asset = {
    id: "texture",
    name: "Checker texture",
    type: "image",
    mimeType: "image/png",
    url: `data:image/png;base64,${PNG.sync.write(checker).toString("base64")}`,
  };
  const sourceWorld = world();
  if (textured) {
    sourceWorld.meshes[0].material.color = "#ffffff";
    sourceWorld.meshes[0].material.textureAssetId = asset.id;
  }
  if (animated)
    sourceWorld.timeline = {
      duration: 1,
      loop: false,
      tracks: [
        {
          id: "spin",
          targetType: "mesh",
          targetId: "box",
          property: "rotationY",
          keyframes: [
            { id: "a", time: 0, value: 0 },
            { id: "b", time: 1, value: 2 },
          ],
        },
      ],
    };
  return {
    width: 160,
    height: 120,
    background: "#101010",
    assets: textured ? [asset] : [],
    worlds3d: [sourceWorld],
    views3d: [
      {
        id: "view",
        worldId: "world",
        cameraId: "camera",
        x: 20,
        y: 10,
        width: 120,
        height: 100,
        opacity: 1,
        renderMode: "live",
        renderSettings: {
          background: "#101010",
          backgroundOpacity: 1,
          shadows: false,
          resolutionScale: 1,
          maxPixelRatio: 1,
        },
        worldTime: { offset: 0, rate: 1 },
      },
    ],
    layers: [
      {
        id: "backdrop",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 160,
        height: 120,
        style: { "background-color": "#101010" },
      },
      {
        id: "3d-layer",
        type: "3d-view",
        view3dId: "view",
        x: 20,
        y: 10,
        width: 120,
        height: 100,
      },
    ],
    compositions: [
      {
        id: "main",
        name: "Main",
        layerIds: ["backdrop", "3d-layer"],
        duration: animated ? 1 : 1,
      },
    ],
  };
}

function coloredPixels(buffer) {
  const image = PNG.sync.read(buffer);
  let red = 0;
  let blue = 0;
  let green = 0;
  for (let index = 0; index < image.data.length; index += 4) {
    const [r, g, b] = image.data.subarray(index, index + 3);
    if (r > g * 1.5 && r > b * 1.5) red++;
    if (b > r * 1.5 && b > g * 1.5) blue++;
    if (g > r * 1.5 && g > b * 1.5) green++;
  }
  return { red, blue, green };
}

test("static 3D view renders with transparent 2D compositing parity", { skip }, async () => {
  const document = viewDocument();
  const rendered = await renderImage(
    browser,
    documentToHtml(document, { threeBridge: bridge }),
    { width: document.width, height: document.height },
  );
  const colors = coloredPixels(rendered);
  assert.ok(colors.red > 200, JSON.stringify(colors));
  assert.match(documentToHtml(document, { threeBridge: bridge }), /class="layer layer-3d-view"/);
});

test("textured 3D view resolves embedded texture assets", { skip }, async () => {
  const document = viewDocument({ textured: true });
  const rendered = await renderImage(
    browser,
    documentToHtml(document, { threeBridge: bridge }),
    { width: document.width, height: document.height },
  );
  const colors = coloredPixels(rendered);
  assert.ok(colors.green + colors.blue > 20, JSON.stringify(colors));
});

test("PDF rendering includes the 3D view", { skip }, async () => {
  const document = viewDocument();
  const size = pdfPageSize(document);
  const pdf = await renderPdf(
    browser,
    documentToPdfHtml(document, { threeBridge: bridge }),
    { size },
  );
  assert.ok(pdf.length > 1000);
  assert.equal(pdf.subarray(0, 4).toString("ascii"), "%PDF");
});

test("animated 3D frames differ and the video path returns encoded output", { skip }, async () => {
  const document = viewDocument({ animated: true });
  const context = await browser.newContext({
    viewport: { width: document.width, height: document.height },
    javaScriptEnabled: true,
  });
  const page = await context.newPage();
  try {
    const frames = [];
    for (const time of [0, 0.5]) {
      const evaluated = documentAtTime(document, time);
      frames.push(
        await renderJpegFrame(
          page,
          documentToHtml(evaluated, { threeBridge: bridge, time }),
          { reusePage: frames.length > 0 },
        ),
      );
    }
    assert.equal(await page.evaluate(() => window.wegra3DContextCount()), 1);
    assert.notDeepEqual(frames[0], frames[1]);
  } finally {
    await context.close();
  }

  const dir = await mkdtemp(join(tmpdir(), "render-3d-video-"));
  const isWin = process.platform === "win32";
  const ffmpeg = join(dir, isWin ? "fake-ffmpeg.cmd" : "fake-ffmpeg");
  try {
    if (isWin) {
      await writeFile(
        ffmpeg,
        "@echo off\r\nset \"out=\"\r\n:loop\r\nif \"%~1\"==\"\" goto done\r\nif \"%~1\"==\"+faststart\" if not \"%~2\"==\"\" set \"out=%~2\"\r\nshift\r\ngoto loop\r\n:done\r\n<nul set /p =mp4>\"%out%\"\r\n",
      );
    } else {
      await writeFile(
        ffmpeg,
        "#!/bin/sh\nout=\"\"\nwhile [ \"$#\" -gt 0 ]; do\n  if [ \"$1\" = \"+faststart\" ] && [ -n \"$2\" ]; then out=\"$2\"; fi\n  shift\ndone\nprintf 'mp4' > \"$out\"\n",
      );
      await chmod(ffmpeg, 0o755);
    }
    const mp4 = await renderVideo(browser, document, {
      fps: 2,
      seconds: 1,
      ffmpeg,
      timeoutMs: 30_000,
    });
    assert.equal(mp4.toString(), "mp4");
    assert.deepEqual(frameTimes(2, 1), [0, 0.5]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("3D rendering enforces vertex and per-view pixel limits", () => {
  const document = viewDocument();
  assert.equal(oversized3D(document, 100, 100_000), null);
  assert.match(oversized3D(document, 1, 100_000), /vertices/);
  assert.match(oversized3D(document, 100, 10), /pixel limit/);
  document.worlds3d[0].meshes[0].geometry.vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  document.worlds3d[0].meshes[0].geometry.indices = Array.from({ length: 300 }, (_, index) => index % 3);
  assert.match(oversized3D(document, 100, 100_000), /vertices/);
});

test("PDF keeps page-local 3D views and animated dimensions are rechecked", () => {
  const document = viewDocument();
  document.layers = [{ id: "plain", type: "rectangle", x: 0, y: 0, width: 160, height: 120 }];
  document.compositions[0].layerIds = ["plain"];
  document.pages = [
    {
      id: "page",
      width: 160,
      height: 120,
      layers: [
        {
          id: "page-3d",
          type: "3d-view",
          view3dId: "view",
          x: 0,
          y: 0,
          width: 160,
          height: 120,
        },
      ],
    },
  ];
  const evaluated = documentAtTime(document, 0);
  assert.equal(evaluated.views3d.length, 1);
  assert.match(
    documentToPdfHtml(evaluated, { threeBridge: bridge }),
    /class="layer layer-3d-view"/,
  );

  document.timeline = {
    scenes: [{ id: "scene", start: 0, duration: 1 }],
    currentSceneId: "scene",
    currentTime: 0,
    tracks: [],
    tracks3d: [
      {
        id: "width",
        targetType: "view",
        targetId: "view",
        property: "worldTimeRate",
        keyframes: [{ id: "rate", time: 0, value: 1 }],
      },
    ],
  };
  document.timeline.tracks = [
    {
      id: "view-width",
      targetId: "view",
      layerId: "view",
      property: "width",
      keyframes: [{ id: "wide", time: 0, value: 10_000 }],
    },
  ];
  const wide = documentAtTime(document, 0);
  assert.match(oversized3D(wide, 10_000, 1_000), /pixel limit/);
});
