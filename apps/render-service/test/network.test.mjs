import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { launchBrowser, renderPng } from "../src/render.mjs";

// The render browser must not reach the network. A local server counts every request it receives;
// the page asks for an image, a stylesheet and a font from it, and the count must stay at zero.
let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip = browser ? false : `no browser: ${browserError?.message ?? "unknown"}`;

const hits = [];
const probe = createServer((req, res) => {
  hits.push(req.url);
  res.setHeader("content-type", req.url.endsWith(".css") ? "text/css" : "image/png");
  res.end(req.url.endsWith(".css") ? "" : Buffer.alloc(0));
});
await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${probe.address().port}`;
after(async () => {
  await new Promise(resolve => probe.close(resolve));
  if (browser) await browser.close();
});

test("the render browser makes no network request, even when the page asks for one", { skip }, async () => {
  const html = `<!doctype html><html><head>
    <link rel="stylesheet" href="${origin}/style.css">
    <style>@font-face{font-family:"Remote";src:url(${origin}/font.woff2)}</style>
  </head><body><div id="stage" style="position:relative;width:64px;height:32px;background:#123">
    <img src="${origin}/picture.png" style="width:20px;height:20px" alt="">
    <div style="font-family:Remote">Hi</div>
  </div></body></html>`;
  const png = await renderPng(browser, html, { width: 64, height: 32, timeoutMs: 15000 });
  assert.equal(png[0], 0x89, "a PNG is still produced");
  assert.deepEqual(hits, [], `the page reached the network: ${hits.join(", ")}`);
});
