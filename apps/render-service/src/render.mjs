import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

/**
 * Opens one headless Chromium and renders pages to PNG.
 *
 * `chromiumPath` is optional: without it, Playwright uses its own browser
 * (installed with `npx playwright install chromium` on the host).
 */
export async function launchBrowser({ chromiumPath } = {}) {
  if (chromiumPath && !existsSync(chromiumPath)) {
    throw new Error(`CHROMIUM_PATH does not exist: ${chromiumPath}`);
  }
  return chromium.launch({
    headless: true,
    executablePath: chromiumPath || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
  });
}

/**
 * Blocks every request the render browser makes except data: URLs. A document cannot make the
 * service fetch anything: images, fonts and styles must be embedded.
 */
export async function blockNetwork(context) {
  await context.route("**/*", route => {
    const url = route.request().url();
    if (url.startsWith("data:") || url === "about:blank") return route.continue();
    return route.abort("blockedbyclient");
  });
}

/** Raised when a font the document asks for is not available to the renderer. Mapped to HTTP 422. */
export class MissingFontError extends Error {
  constructor(families) {
    super(`font not available to the render service: ${families.join(", ")}`);
    this.name = "MissingFontError";
    this.status = 422;
    this.families = families;
  }
}

/**
 * Renders one HTML page at width x height to a PNG buffer.
 * `families` are the named fonts the document uses; any that the browser cannot
 * find (and that are not embedded) fail the render instead of falling back silently.
 * Fails with a timeout error when the page takes longer than `timeoutMs`.
 */
export async function renderPng(browser, html, { width, height, timeoutMs = 15000, families = [] }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    javaScriptEnabled: false,
  });
  try {
    await blockNetwork(context);
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    await page.setContent(html, { waitUntil: "load", timeout: timeoutMs });
    await page.evaluate(() => document.fonts.ready);
    const missing = await page.evaluate(names => {
      // Browser-side. A family is available when text in it measures differently from every
      // generic family; embedded faces (@font-face) count as available once loaded.
      const loaded = [...document.fonts]
        .filter(face => face.status === "loaded")
        .map(face => face.family.replace(/["']/g, ""));
      const ctx = document.createElement("canvas").getContext("2d");
      const sample = "mmmmmmmmmmlli WWWW 0123456789";
      const measure = family => {
        ctx.font = `72px ${family}`;
        return ctx.measureText(sample).width;
      };
      // A name that cannot exist measures as the browser's fallback. A requested family that
      // measures the same as that fallback is missing; any other width means the browser found it.
      const fallback = measure('"__no_such_font_for_render_check__"');
      return names.filter(name => {
        if (loaded.includes(name)) return false;
        return Math.abs(measure(`"${name}"`) - fallback) < 0.5;
      });
    }, families);
    if (missing.length) throw new MissingFontError(missing);
    return await page.locator("#stage").screenshot({ type: "png", timeout: timeoutMs });
  } finally {
    await context.close();
  }
}

/**
 * One JPEG frame of an already-open page: the same font check as renderPng, then a
 * JPEG screenshot of the stage. Used for video frames.
 */
export async function renderJpegFrame(page, html, { families = [], timeoutMs = 15000 }) {
  await page.setContent(html, { waitUntil: "load", timeout: timeoutMs });
  await page.evaluate(() => document.fonts.ready);
  if (families.length) {
    const missing = await page.evaluate(names => {
      const loaded = [...document.fonts]
        .filter(face => face.status === "loaded")
        .map(face => face.family.replace(/["']/g, ""));
      const ctx = document.createElement("canvas").getContext("2d");
      const sample = "mmmmmmmmmmlli WWWW 0123456789";
      const measure = family => {
        ctx.font = `72px ${family}`;
        return ctx.measureText(sample).width;
      };
      const fallback = measure('"__no_such_font_for_render_check__"');
      return names.filter(name => !loaded.includes(name) && Math.abs(measure(`"${name}"`) - fallback) < 0.5);
    }, families);
    if (missing.length) throw new MissingFontError(missing);
  }
  return page.locator("#stage").screenshot({ type: "jpeg", quality: 92, timeout: timeoutMs });
}
