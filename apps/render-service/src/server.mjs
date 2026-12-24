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
 *   RENDER_MAX_BODY_BYTES     largest request body (default 2000000)
 *   RENDER_TIMEOUT_MS         per-render timeout (default 15000)
 *   RENDER_MAX_CONCURRENCY    renders at once (default 2)
 *   RENDER_CORS_ORIGINS       comma-separated browser origins allowed to call /render (default none)
 */
import { createServer } from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, basename } from "node:path";
import { documentToHtml, fontFamiliesOf } from "./html.mjs";
import { launchBrowser, renderPng } from "./render.mjs";

const FONT_TYPES = { ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf" };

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

/** Builds the server. `deps` lets tests supply a browser and fonts. */
export function createRenderServer({ env = process.env, browser, fontFaces } = {}) {
  const maxBody = readLimit(env, "RENDER_MAX_BODY_BYTES", 2_000_000);
  const timeoutMs = readLimit(env, "RENDER_TIMEOUT_MS", 15_000);
  const limit = createLimiter(readLimit(env, "RENDER_MAX_CONCURRENCY", 2));
  const faces = fontFaces ?? loadFontFaces(env.FONT_DIR);
  // The browser starts on the first render, so a missing browser is a render error, not a crash at startup.
  let launched = null;
  const getBrowser = () => {
    launched ??= browser ? Promise.resolve(browser) : launchBrowser({ chromiumPath: env.CHROMIUM_PATH });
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
        return sendJson(res, 400, { error: "expected { document, values? }" });
      }
      const html = documentToHtml(doc, { values, fontFaces: faces });
      const png = await limit(async () => {
        const b = await getBrowser();
        return renderPng(b, html, {
          width: Number(doc.width),
          height: Number(doc.height),
          timeoutMs,
          families: fontFamiliesOf(doc),
        });
      });
      res.writeHead(200, { "content-type": "image/png", "content-length": png.length });
      res.end(png);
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
