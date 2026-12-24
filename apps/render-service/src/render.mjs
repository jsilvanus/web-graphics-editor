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
 * Renders one HTML page at width x height to a PNG buffer.
 * Fails with a timeout error when the page takes longer than `timeoutMs`.
 */
export async function renderPng(browser, html, { width, height, timeoutMs = 15000 }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    await page.setContent(html, { waitUntil: "load", timeout: timeoutMs });
    await page.evaluate(() => document.fonts.ready);
    return await page.locator("#stage").screenshot({ type: "png", timeout: timeoutMs });
  } finally {
    await context.close();
  }
}
