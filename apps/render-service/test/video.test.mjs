import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRenderServer } from "../src/server.mjs";
import { launchBrowser } from "../src/render.mjs";
import { documentAtTime, durationOf, frameTimes } from "../src/video.mjs";
import { evaluateComposition } from "../src/evaluator.mjs";

/** A three-second sample: the title slides from x=40 to x=400, and the band fades in over the first second. */
export const animatedSample = {
  width: 480,
  height: 120,
  background: "#1d3557",
  compositions: [
    {
      id: "main",
      name: "Main",
      layerIds: ["band", "title"],
      duration: 3,
      timeline: {
        tracks: [
          {
            id: "slide",
            targetId: "title",
            property: "x",
            keyframes: [
              { id: "s0", time: 0, value: 40 },
              { id: "s1", time: 3, value: 400 },
            ],
          },
          {
            id: "fade",
            targetId: "band",
            property: "opacity",
            keyframes: [
              { id: "f0", time: 0, value: 0 },
              { id: "f1", time: 1, value: 1 },
            ],
          },
        ],
      },
    },
  ],
  layers: [
    {
      id: "band",
      type: "rectangle",
      x: 0,
      y: 80,
      width: 480,
      height: 40,
      style: { "background-color": "#e63946" },
    },
    {
      id: "title",
      type: "text",
      x: 40,
      y: 10,
      width: 400,
      height: 60,
      text: "Slide",
      textStyle: { fontSize: 40 },
    },
  ],
};

test("frame times run from 0 and cover the duration", () => {
  assert.deepEqual(frameTimes(4, 1), [0, 0.25, 0.5, 0.75]);
  assert.equal(frameTimes(25, 3).length, 75);
});

test("the evaluator moves the title over time", () => {
  const start = evaluateComposition(animatedSample, "main", 0).layers.find(layer => layer.id === "title");
  const end = evaluateComposition(animatedSample, "main", 3).layers.find(layer => layer.id === "title");
  const mid = evaluateComposition(animatedSample, "main", 1.5).layers.find(layer => layer.id === "title");
  assert.equal(start.x, 40);
  assert.equal(end.x, 400);
  assert.ok(mid.x > 40 && mid.x < 400);
});

test("documentAtTime applies the first composition's layers at that time", () => {
  const frame = documentAtTime(animatedSample, 3);
  assert.equal(frame.layers.find(layer => layer.id === "title").x, 400);
  assert.equal(durationOf(animatedSample), 3);
});

test("documentAtTime and durationOf evaluate root SceneTimeline tracks, clips, and In/Out animations", () => {
  const sceneTimelineDoc = {
    width: 640,
    height: 360,
    background: "#0f172a",
    timeline: {
      scenes: [{ id: "s1", name: "Intro", start: 0, duration: 4 }],
      currentSceneId: "s1",
      currentTime: 0,
      tracks: [
        {
          id: "move-x",
          targetId: "headline",
          layerId: "headline",
          property: "x",
          keyframes: [
            { id: "k0", time: 0, value: 20 },
            { id: "k1", time: 4, value: 220 },
          ],
        },
      ],
      clips: [{ id: "clip-1", layerId: "headline", start: 1, duration: 2 }],
    },
    layers: [
      {
        id: "headline",
        type: "text",
        x: 20,
        y: 80,
        width: 300,
        height: 60,
        text: "Welcome",
        animations: {
          in: { preset: "fade", duration: 0.5, easing: "linear" },
          out: { preset: "zoom-out", duration: 0.5, easing: "linear" },
        },
      },
    ],
  };

  assert.equal(durationOf(sceneTimelineDoc), 4);

  const beforeClip = documentAtTime(sceneTimelineDoc, 0.5).layers[0];
  assert.equal(beforeClip.opacity, 0);

  const midIn = documentAtTime(sceneTimelineDoc, 1.25).layers[0];
  assert.ok(midIn.opacity > 0.4 && midIn.opacity < 0.6);

  const steady = documentAtTime(sceneTimelineDoc, 2).layers[0];
  assert.equal(steady.x, 120);
  assert.equal(steady.opacity, 1);

  const midOut = documentAtTime(sceneTimelineDoc, 2.75).layers[0];
  assert.ok(midOut.scaleX < 0.8);
  assert.ok(midOut.opacity < 0.7);
});

const ffmpegAvailable = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip =
  browser && ffmpegAvailable
    ? false
    : `needs a browser and ffmpeg: ${browserError?.message ?? "ffmpeg not found"}`;

const server = createRenderServer({ env: {}, browser, fontFaces: [] });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => {
  await new Promise(resolve => server.close(resolve));
  if (browser) await browser.close();
});

test("POST /video returns an H.264 MP4 with the document's size and frame count", { skip }, async () => {
  const res = await fetch(`${base}/video`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: animatedSample, fps: 10 }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "video/mp4");
  const bytes = Buffer.from(await res.arrayBuffer());
  const dir = await mkdtemp(join(tmpdir(), "video-test-"));
  const file = join(dir, "out.mp4");
  await writeFile(file, bytes);
  const probe = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-count_frames",
      "-show_entries",
      "stream=width,height,codec_name,pix_fmt,nb_read_frames",
      "-of",
      "csv=p=0",
      file,
    ],
    { encoding: "utf8" },
  ).trim();
  assert.match(probe, /^h264,480,120,yuvj?420p,30,?$/);
});

test("a bad fps is refused with 400", async () => {
  const res = await fetch(`${base}/video`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: animatedSample, fps: 500 }),
  });
  assert.equal(res.status, 400);
});
