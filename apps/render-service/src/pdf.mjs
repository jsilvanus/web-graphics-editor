import { MissingFontError, blockNetwork, fitTextLayers, renderThreeDViews } from "./render.mjs";

const MM_PER_INCH = 25.4;

async function findMissingFonts(page, families) {
  return page.evaluate(names => {
    const loaded = [...document.fonts]
      .filter(face => face.status === "loaded")
      .map(face => face.family.replace(/["']/g, ""));
    const context = document.createElement("canvas").getContext("2d");
    const sample = "mmmmmmmmmmlli WWWW 0123456789";
    const measure = family => {
      context.font = `72px ${family}`;
      return context.measureText(sample).width;
    };
    const fallback = measure('"__no_such_font_for_render_check__"');
    return names.filter(name => {
      if (loaded.includes(name)) return false;
      return Math.abs(measure(`"${name}"`) - fallback) < 0.5;
    });
  }, families);
}

export function pdfPageSize(doc) {
  const first = Array.isArray(doc.pages) && doc.pages.length ? doc.pages[0] : doc;
  const width = Number(first.width ?? doc.width);
  const height = Number(first.height ?? doc.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new TypeError("every PDF page needs a positive width and height");
  }
  if (doc.print?.unit === "mm") {
    const dpi = Number(doc.print.dpi);
    const bleed = Number(doc.print.bleedMm ?? 0);
    if (!Number.isFinite(dpi) || dpi <= 0) throw new TypeError("PDF print DPI must be positive");
    if (!Number.isFinite(bleed) || bleed < 0) throw new TypeError("PDF bleed must not be negative");
    return {
      width: (width * MM_PER_INCH) / dpi + bleed * 2,
      height: (height * MM_PER_INCH) / dpi + bleed * 2,
      unit: "mm",
    };
  }
  return { width, height, unit: "px" };
}

/**
 * Renders a self-contained multi-page HTML document to an ordered PDF.
 * All external browser requests are blocked, exactly as for raster/video export.
 */
export async function renderPdf(browser, html, { size, timeoutMs = 15000, families = [] }) {
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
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
    return Buffer.from(
      await page.pdf({
        width: `${size.width}${size.unit}`,
        height: `${size.height}${size.unit}`,
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: "0", right: "0", bottom: "0", left: "0" },
        timeout: timeoutMs,
      }),
    );
  } finally {
    await context.close();
  }
}
