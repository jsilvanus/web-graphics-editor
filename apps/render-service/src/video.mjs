import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentToHtml, fontFamiliesOf, oversized3D } from "./html.mjs";
import { documentAnimationDuration, evaluateComposition, evaluateDocumentAtTime } from "./evaluator.mjs";
import { MissingFontError, blockNetwork, renderJpegFrame } from "./render.mjs";

export const DEFAULT_FPS = 25;
export const MAX_FPS = 60;
export const DEFAULT_SECONDS = 1;

/** Frame times in seconds: frame i is at i / fps, from 0 up to but not including the duration. */
export function frameTimes(fps, seconds) {
  const count = Math.max(1, Math.round(seconds * fps));
  return Array.from({ length: count }, (_, index) => index / fps);
}

/** The document as it looks at time t: evaluates compositions[0] (layers + 3D views), else root document.timeline and layer in/out/loop animations. */
export function documentAtTime(doc, t, duration = durationOf(doc)) {
  const composition = doc.compositions?.[0];
  if (composition) {
    const evaluated = evaluateComposition(doc, composition.id, t);
    if (!evaluated) return doc;
    const evaluatedViews = new Map(evaluated.views3d.map(view => [view.id, view]));
    return {
      ...doc,
      layers: evaluated.layers,
      views3d: (doc.views3d ?? []).map(view => evaluatedViews.get(view.id) ?? view),
    };
  }
  return evaluateDocumentAtTime(doc, t, duration);
}

/** Seconds of video for a document: first composition's duration, else root timeline duration, else requested length. */
export function durationOf(doc, requestedSeconds) {
  const fromDoc = documentAnimationDuration(doc, 0);
  if (fromDoc > 0) return fromDoc;
  return requestedSeconds ?? DEFAULT_SECONDS;
}

function run(ffmpeg, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", chunk => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on("error", reject);
    child.on("close", code =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}: ${stderr.trim()}`)),
    );
  });
}

/**
 * Renders a document (and its fill-in values) to an MP4 buffer: one JPEG per frame from
 * headless Chromium, then one ffmpeg encode. H.264, yuv420p, CRF 18, no audio.
 */
export async function renderVideo(
  browser,
  doc,
  {
    values = {},
    fps = DEFAULT_FPS,
    seconds,
    timeoutMs = 300000,
    ffmpeg = "ffmpeg",
    max3DVertices = Number.POSITIVE_INFINITY,
    max3DViewPixels = Number.POSITIVE_INFINITY,
  },
) {
  const width = Number(doc.width);
  const height = Number(doc.height);
  const duration = durationOf(doc, seconds);
  const times = frameTimes(fps, duration);
  const families = fontFamiliesOf(doc);
  const dir = await mkdtemp(join(tmpdir(), "render-video-"));
  try {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      javaScriptEnabled: true,
    });
    await blockNetwork(context);
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(timeoutMs);
      let checkedFonts = false;
      for (let index = 0; index < times.length; index++) {
        const frameDoc = documentAtTime(doc, times[index], duration);
        const tooComplex3D = oversized3D(frameDoc, max3DVertices, max3DViewPixels);
        if (tooComplex3D) throw new Error(tooComplex3D);
        const html = documentToHtml(frameDoc, {
          values,
          time: times[index],
          threeBridge: readThreeBridge(),
        });
        const jpeg = await renderJpegFrame(page, html, {
          families: checkedFonts ? [] : families,
          timeoutMs,
          reusePage: checkedFonts,
        });
        checkedFonts = true;
        await writeFile(join(dir, `frame${String(index).padStart(6, "0")}.jpg`), jpeg);
      }
    } finally {
      await context.close();
    }
    const out = join(dir, "out.mp4");
    await run(ffmpeg, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-framerate",
      String(fps),
      "-i",
      join(dir, "frame%06d.jpg"),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "18",
      "-movflags",
      "+faststart",
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export { MissingFontError };

let bridge;
function readThreeBridge() {
  bridge ??= readFileSync(new URL("./vendor/three-bridge.js", import.meta.url), "utf8");
  return bridge;
}
