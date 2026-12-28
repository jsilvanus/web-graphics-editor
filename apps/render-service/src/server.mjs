#!/usr/bin/env node
/**
 * HTTP service: POST /render turns a WEGRA document into a PNG.
 *
 * Configuration comes only from the environment, so the service runs the same
 * in a container, on a host, or in a test:
 *   PORT                      listen port (default 3420)
 *   CHROMIUM_PATH             optional Chromium binary; default is Playwright's own
 *   FONT_DIR                  optional folder of .woff2/.ttf/.otf files, embedded as fonts.
 *                             Church fonts live only here, never in git or the image.
 *   RENDER_MAX_BODY_BYTES     largest request body, images included (default 20000000)
 *   RENDER_MAX_IMAGE_BYTES    largest embedded image, decoded (default 5000000)
 *   RENDER_TIMEOUT_MS         per-render timeout (default 15000)
 *   RENDER_MAX_CONCURRENCY    renders at once (default 2)
 *   RENDER_CORS_ORIGINS       comma-separated browser origins allowed to call export endpoints (default none)
 *   CUTOUT_MODEL_PATH         local u2netp.onnx path; the model is never downloaded or stored in git
 *   CUTOUT_MAX_PIXELS         largest decoded PNG pixel count (default 16777216)
 *   RENDER_VIDEO_TIMEOUT_MS   whole-video timeout (default 300000)
 *   RENDER_VIDEO_MAX_SECONDS  longest video allowed (default 30)
 *   FFMPEG_PATH               ffmpeg binary (default "ffmpeg" on PATH)
 */
import { createServer } from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, basename } from "node:path";
import {
  documentToHtml,
  documentToPdfHtml,
  fontFamiliesOf,
  missingRequiredFields,
  oversizedImage,
  oversized3D,
} from "./html.mjs";
import { launchBrowser, renderImage } from "./render.mjs";
import { pdfPageSize, renderPdf } from "./pdf.mjs";
import { DEFAULT_FPS, MAX_FPS, documentAtTime, renderVideo } from "./video.mjs";
import { createCutoutProcessor } from "./cutout.mjs";
import { applyPrintProfile, printProfileConfiguration } from "./print-profile.mjs";

const FONT_TYPES = { ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf" };
const THREE_BRIDGE = readFileSync(new URL("./vendor/three-bridge.js", import.meta.url), "utf8");

export function loadFontFaces(fontDir) {
  if (!fontDir) return [];
  return readdirSync(fontDir)
    .filter(name => FONT_TYPES[extname(name).toLowerCase()])
    .map(name => {
      const bytes = readFileSync(join(fontDir, name));
      const type = FONT_TYPES[extname(name).toLowerCase()];
      return {
        family: basename(name, extname(name)),
        dataUrl: `data:${type};base64,${bytes.toString("base64")}`,
      };
    });
}

export function readLimit(env, name, fallback) {
  const value = Number(env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** A small semaphore: at most `max` renders run at once; the rest wait in order. */
export function createLimiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || queue.length === 0) return;
    active++;
    queue.shift()();
  };
  return function run(task) {
    return new Promise((resolve, reject) => {
      queue.push(() => {
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
  };
}

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const error = new Error("request body too large");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readBinaryBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const error = new Error("request body too large");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Builds the server. `deps` lets tests supply a browser and fonts. */
export function createRenderServer({
  env = process.env,
  browser,
  fontFaces,
  launch = launchBrowser,
  printProfile = applyPrintProfile,
  cutout = createCutoutProcessor({
    modelPath: env.CUTOUT_MODEL_PATH,
    maxPixels: readLimit(env, "CUTOUT_MAX_PIXELS", 16_777_216),
  }),
} = {}) {
  // The whole request, images included. Each embedded image has its own cap.
  const maxBody = readLimit(env, "RENDER_MAX_BODY_BYTES", 20_000_000);
  const maxImageBytes = readLimit(env, "RENDER_MAX_IMAGE_BYTES", 5_000_000);
  const maxOutputPixels = readLimit(env, "RENDER_MAX_OUTPUT_PIXELS", 50_000_000);
  const max3DVertices = readLimit(env, "RENDER_MAX_3D_VERTICES", 2_000_000);
  const maxScale = Math.min(readLimit(env, "RENDER_MAX_SCALE", 8), 16);
  const timeoutMs = readLimit(env, "RENDER_TIMEOUT_MS", 15_000);
  const videoTimeoutMs = readLimit(env, "RENDER_VIDEO_TIMEOUT_MS", 300_000);
  const videoMaxSeconds = readLimit(env, "RENDER_VIDEO_MAX_SECONDS", 30);
  const maxPdfPages = readLimit(env, "RENDER_MAX_PDF_PAGES", 100);
  const maxPdfBytes = readLimit(env, "RENDER_MAX_PDF_BYTES", 50_000_000);
  const printProfileTimeoutMs = readLimit(env, "RENDER_PRINT_PROFILE_TIMEOUT_MS", 30_000);
  const limit = createLimiter(readLimit(env, "RENDER_MAX_CONCURRENCY", 2));
  const faces = fontFaces ?? loadFontFaces(env.FONT_DIR);
  // The browser starts on the first render, so a missing browser is a render error, not a crash at startup.
  // A browser that has exited (crashed, killed, or closed by the OS) is replaced on the next render;
  // the injected `browser` stays the caller's responsibility.
  let launched = null;
  const getBrowser = async () => {
    if (browser) return browser;
    if (launched) {
      const current = await launched.catch(() => null);
      if (current?.isConnected()) return current;
    }
    launched = launch({ chromiumPath: env.CHROMIUM_PATH });
    return launched;
  };

  const allowedOrigins = new Set(
    String(env.RENDER_CORS_ORIGINS ?? "")
      .split(",")
      .map(origin => origin.trim())
      .filter(Boolean),
  );

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      return sendJson(res, 403, { error: "origin is not allowed" });
    }
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "origin");
      res.setHeader("access-control-allow-methods", "POST, GET");
      res.setHeader("access-control-allow-headers", "content-type");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    try {
      if (req.method === "GET" && req.url === "/health") {
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === "POST" && req.url === "/cutout") {
        const raw = await readBinaryBody(req, maxBody);
        const png = await limit(() => cutout(raw));
        res.writeHead(200, { "content-type": "image/png", "content-length": png.length });
        return res.end(png);
      }
      if (req.method === "POST" && req.url === "/video") {
        const raw = await readBody(req, maxBody);
        let input;
        try {
          input = JSON.parse(raw);
        } catch {
          return sendJson(res, 400, { error: "body must be JSON" });
        }
        const doc = input?.document;
        const fps = input?.fps ?? DEFAULT_FPS;
        const seconds = input?.seconds;
        if (!doc || typeof doc !== "object")
          return sendJson(res, 400, { error: "expected { document, values?, fps?, seconds? }" });
        if (!Number.isInteger(fps) || fps < 1 || fps > MAX_FPS)
          return sendJson(res, 400, { error: `fps must be an integer from 1 to ${MAX_FPS}` });
        if (
          seconds !== undefined &&
          (typeof seconds !== "number" || !(seconds > 0) || seconds > videoMaxSeconds)
        ) {
          return sendJson(res, 400, { error: `seconds must be above 0 and at most ${videoMaxSeconds}` });
        }
        const tooBig = oversizedImage(doc, maxImageBytes);
        if (tooBig) return sendJson(res, 413, { error: tooBig });
        const tooComplex3D = oversized3D(doc, max3DVertices, maxOutputPixels);
        if (tooComplex3D) return sendJson(res, 413, { error: tooComplex3D });
        const missingVideo = missingRequiredFields(doc, input.values ?? {});
        if (missingVideo.length)
          return sendJson(res, 422, { error: `required field "${missingVideo[0]}" is empty` });
        const mp4 = await limit(async () => {
          const b = await getBrowser();
          return renderVideo(b, doc, {
            values: input.values ?? {},
            fps,
            seconds,
            timeoutMs: videoTimeoutMs,
            ffmpeg: env.FFMPEG_PATH || "ffmpeg",
            max3DVertices,
            max3DViewPixels: maxOutputPixels,
          });
        });
        res.writeHead(200, { "content-type": "video/mp4", "content-length": mp4.length });
        return res.end(mp4);
      }
      if (req.method === "POST" && req.url === "/pdf") {
        const raw = await readBody(req, maxBody);
        let input;
        try {
          input = JSON.parse(raw);
        } catch {
          return sendJson(res, 400, { error: "body must be JSON" });
        }
        const doc = input?.document;
        const values = input?.values ?? {};
        if (!doc || typeof doc !== "object" || typeof values !== "object") {
          return sendJson(res, 400, { error: "expected { document, values? }" });
        }
        if (doc.pages !== undefined && !Array.isArray(doc.pages)) {
          return sendJson(res, 400, { error: "document pages must be an array" });
        }
        const pageCount = doc.pages?.length || 1;
        if (pageCount > maxPdfPages) {
          return sendJson(res, 413, { error: `PDF exceeds the ${maxPdfPages} page limit` });
        }
        if (doc.print?.unit !== undefined && !["px", "mm"].includes(doc.print.unit)) {
          return sendJson(res, 400, { error: 'print unit must be "px" or "mm"' });
        }
        const tooBig = oversizedImage(doc, maxImageBytes);
        if (tooBig) return sendJson(res, 413, { error: tooBig });
        const tooComplex3D = oversized3D(doc, max3DVertices, maxOutputPixels);
        if (tooComplex3D) return sendJson(res, 413, { error: tooComplex3D });
        const missing = missingRequiredFields(doc, values);
        if (missing.length) return sendJson(res, 422, { error: `required field "${missing[0]}" is empty` });
        printProfileConfiguration(doc.print, env);
        const evaluatedDoc = documentAtTime(doc, 0);
        const evaluated3DLimit = oversized3D(evaluatedDoc, max3DVertices, maxOutputPixels);
        if (evaluated3DLimit) return sendJson(res, 413, { error: evaluated3DLimit });
        const html = documentToPdfHtml(evaluatedDoc, {
          values,
          fontFaces: faces,
          threeBridge: THREE_BRIDGE,
        });
        const size = pdfPageSize(doc);
        const pdf = await limit(async () => {
          const b = await getBrowser();
          const chromiumPdf = await renderPdf(b, html, {
            size,
            timeoutMs,
            families: fontFamiliesOf(evaluatedDoc),
          });
          return printProfile(chromiumPdf, doc.print, {
            env,
            timeoutMs: printProfileTimeoutMs,
            maxOutputBytes: maxPdfBytes,
          });
        });
        if (pdf.length > maxPdfBytes) {
          return sendJson(res, 413, { error: `PDF exceeds the ${maxPdfBytes} byte limit` });
        }
        res.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length });
        return res.end(pdf);
      }
      if (req.method !== "POST" || req.url !== "/render") {
        return sendJson(res, 404, { error: "not found" });
      }
      const raw = await readBody(req, maxBody);
      let input;
      try {
        input = JSON.parse(raw);
      } catch {
        return sendJson(res, 400, { error: "body must be JSON" });
      }
      const doc = input?.document;
      const values = input?.values ?? {};
      if (!doc || typeof doc !== "object" || typeof values !== "object") {
        return sendJson(res, 400, {
          error: "expected { document, values?, format?, quality?, scale?, dpi? }",
        });
      }
      const format = input.format ?? "png";
      if (!["png", "jpeg", "webp"].includes(format))
        return sendJson(res, 400, { error: 'format must be "png", "jpeg", or "webp"' });
      const quality = input.quality ?? 92;
      if (!Number.isInteger(quality) || quality < 1 || quality > 100)
        return sendJson(res, 400, { error: "quality must be an integer from 1 to 100" });
      if (input.scale !== undefined && input.dpi !== undefined)
        return sendJson(res, 400, { error: "provide either scale or dpi, not both" });
      const scale = input.scale ?? (input.dpi === undefined ? 1 : Number(input.dpi) / 96);
      if (!Number.isFinite(scale) || scale <= 0 || scale > maxScale)
        return sendJson(res, 400, { error: `scale must be above 0 and at most ${maxScale}` });
      const width = Number(doc.width);
      const height = Number(doc.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
        return sendJson(res, 400, { error: "document width and height must be positive numbers" });
      const outputWidth = Math.max(1, Math.round(width * scale));
      const outputHeight = Math.max(1, Math.round(height * scale));
      if (outputWidth * outputHeight > maxOutputPixels)
        return sendJson(res, 413, {
          error: `rendered image exceeds the ${maxOutputPixels} pixel limit`,
        });
      const tooBig = oversizedImage(doc, maxImageBytes);
      if (tooBig) return sendJson(res, 413, { error: tooBig });
      const tooComplex3D = oversized3D(doc, max3DVertices, maxOutputPixels);
      if (tooComplex3D) return sendJson(res, 413, { error: tooComplex3D });
      const missing = missingRequiredFields(doc, values);
      if (missing.length) return sendJson(res, 422, { error: `required field "${missing[0]}" is empty` });
      const evaluatedDoc = documentAtTime(doc, 0);
      const evaluated3DLimit = oversized3D(evaluatedDoc, max3DVertices, maxOutputPixels);
      if (evaluated3DLimit) return sendJson(res, 413, { error: evaluated3DLimit });
      const html = documentToHtml(evaluatedDoc, {
        values,
        fontFaces: faces,
        threeBridge: THREE_BRIDGE,
        time: 0,
      });
      const image = await limit(async () => {
        const b = await getBrowser();
        return renderImage(b, html, {
          width,
          height,
          format,
          quality,
          scale,
          timeoutMs,
          families: fontFamiliesOf(evaluatedDoc),
        });
      });
      const mimeType = format === "jpeg" ? "image/jpeg" : `image/${format}`;
      res.writeHead(200, { "content-type": mimeType, "content-length": image.length });
      res.end(image);
    } catch (error) {
      const status = error.status ?? (error instanceof TypeError ? 400 : 500);
      sendJson(res, status, { error: status === 500 ? "render failed" : error.message });
      if (status === 500) console.error(error);
    }
  });
  server.on("close", () => {
    if (launched && !browser) launched.then(b => b.close()).catch(() => {});
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = readLimit(process.env, "PORT", 3420);
  const server = createRenderServer();
  server.listen(port, () => console.log(`render-service listening on ${port}`));
}
