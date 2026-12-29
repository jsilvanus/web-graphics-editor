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

/** Fit each text root to its layer box using the same font-size scale as the editor. */
export async function fitTextLayers(page) {
  await page.evaluate(() => {
    for (const element of document.querySelectorAll("[data-fit-text]")) {
      element.style.setProperty("--text-fit", "1");
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (!width || !height) continue;
      const fits = () => {
        const root = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const tolerance = Math.max(0.5, Number.parseFloat(getComputedStyle(element).fontSize) * 0.2);
        return (
          element.scrollWidth <= width + 0.5 &&
          element.scrollHeight <= height + 0.5 &&
          [...range.getClientRects()].every(
            rect =>
              rect.left >= root.left - tolerance &&
              rect.right <= root.right + tolerance &&
              rect.top >= root.top - tolerance &&
              rect.bottom <= root.bottom + tolerance,
          )
        );
      };
      if (fits()) continue;
      element.style.setProperty("--text-fit", "0");
      let low = 0;
      let high = 1;
      for (let index = 0; index < 16; index++) {
        const scale = (low + high) / 2;
        element.style.setProperty("--text-fit", String(scale));
        if (fits()) low = scale;
        else high = scale;
      }
      element.style.setProperty("--text-fit", String(low));
    }
  });
}

async function captureStage(page, { format, quality, scale, timeoutMs }) {
  const stage = page.locator("#stage");
  await stage.waitFor({ state: "visible", timeout: timeoutMs });
  const bounds = await stage.boundingBox();
  if (!bounds) throw new Error("rendered document has no stage");
  const session = await page.context().newCDPSession(page);
  try {
    const parameters = {
      format,
      clip: {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        scale,
      },
      captureBeyondViewport: true,
      fromSurface: true,
    };
    if (format !== "png") parameters.quality = quality;
    const result = await session.send("Page.captureScreenshot", parameters);
    return Buffer.from(result.data, "base64");
  } finally {
    await session.detach();
  }
}

async function findMissingFonts(page, families) {
  return page.evaluate(names => {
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
}

/**
 * Renders one HTML page at width x height to a raster buffer.
 * `families` are the named fonts the document uses; any that the browser cannot
 * find (and that are not embedded) fail the render instead of falling back silently.
 * `scale` controls the browser device scale factor and therefore the output dimensions.
 */
export async function renderImage(
  browser,
  html,
  { width, height, format = "png", quality = 92, scale = 1, timeoutMs = 15000, families = [] },
) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    javaScriptEnabled: true,
  });
  try {
    await blockNetwork(context);
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    await page.setContent(html, { waitUntil: "load", timeout: timeoutMs });
    await page.evaluate(() => document.fonts.ready);
    await renderThreeDViews(page, timeoutMs);
    const missing = await findMissingFonts(page, families);
    if (missing.length) throw new MissingFontError(missing);
    await fitTextLayers(page);
    return await captureStage(page, { format, quality, scale, timeoutMs });
  } finally {
    await context.close();
  }
}

/** Backward-compatible PNG-only entry point. */
export async function renderPng(browser, html, options) {
  return renderImage(browser, html, { ...options, format: "png" });
}

/**
 * One JPEG frame of an already-open page: the same font check as renderPng, then a
 * JPEG screenshot of the stage. Used for video frames.
 */
export async function renderJpegFrame(
  page,
  html,
  { families = [], timeoutMs = 15000, reusePage = false },
) {
  if (reusePage && (await page.locator("#stage").count())) {
    await page.evaluate(nextHtml => {
      const next = new DOMParser().parseFromString(nextHtml, "text/html");
      const stage = next.querySelector("#stage");
      const state = next.querySelector("#wegra-3d-state");
      if (!stage || !state) throw new Error("render HTML is missing stage or 3D state");
      document.querySelector("#stage")?.replaceWith(stage);
      const target = document.querySelector("#wegra-3d-state");
      if (target) target.textContent = state.textContent;
    }, html);
  } else await page.setContent(html, { waitUntil: "load", timeout: timeoutMs });
  await page.evaluate(() => document.fonts.ready);
  await renderThreeDViews(page, timeoutMs);
  if (families.length) {
    const missing = await findMissingFonts(page, families);
    if (missing.length) throw new MissingFontError(missing);
  }
  await fitTextLayers(page);
  return page.locator("#stage").screenshot({ type: "jpeg", quality: 92, timeout: timeoutMs });
}

export async function renderThreeDViews(page, timeoutMs = 15000) {
  await page.evaluate(
    async timeout => {
      const state = document.querySelector("#wegra-3d-state")?.textContent;
      if (!state || typeof window.renderWegra3D !== "function") return;
      const decoded = new TextDecoder().decode(
        Uint8Array.from(atob(state), character => character.charCodeAt(0)),
      );
      await Promise.race([
        window.renderWegra3D(JSON.parse(decoded)),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("3D view rendering timed out")), timeout),
        ),
      ]);
    },
    timeoutMs,
  );
}
