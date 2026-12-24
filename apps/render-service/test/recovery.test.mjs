import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRenderServer } from "../src/server.mjs";
import { launchBrowser } from "../src/render.mjs";

// Needs a real Chromium. The test closes the browser the service is using, then checks that
// the next render starts a new one instead of answering 500 for the rest of the process.
let probe;
let probeError;
try {
  probe = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  probeError = error;
}
const skip = probe ? false : `no browser: ${probeError?.message ?? "unknown"}`;
await probe?.close();

const started = [];
const launch = async options => {
  const browser = await launchBrowser(options);
  started.push(browser);
  return browser;
};
const server = createRenderServer({
  env: { CHROMIUM_PATH: process.env.CHROMIUM_PATH },
  fontFaces: [],
  launch,
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => {
  await new Promise(resolve => server.close(resolve));
  await Promise.all(started.map(browser => browser.close().catch(() => {})));
});

const body = JSON.stringify({ document: { width: 64, height: 32, layers: [] } });
const render = () =>
  fetch(`${base}/render`, { method: "POST", headers: { "content-type": "application/json" }, body });

test("a render after the browser has exited starts a new browser", { skip }, async () => {
  const first = await render();
  assert.equal(first.status, 200);
  assert.equal(started.length, 1);

  await started[0].close();
  assert.equal(started[0].isConnected(), false);

  const second = await render();
  assert.equal(second.status, 200, "the service must recover, not answer 500");
  assert.equal(started.length, 2);
  assert.equal(started[1].isConnected(), true);
});
