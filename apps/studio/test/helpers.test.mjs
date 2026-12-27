import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import Fastify from "fastify";
import { readConfig } from "../server/config.mjs";
import { fontsPlugin } from "../server/fonts.mjs";
import { metricsPlugin } from "../server/metrics.mjs";
import { PgSessionStore } from "../server/session.mjs";

test("readConfig parses basePath, fontDir, and metricsBearerToken", () => {
  const config = readConfig({
    STUDIO_BASE_PATH: "wegra/",
    FONT_DIR: "/custom/fonts",
    METRICS_BEARER_TOKEN: "scrape-secret",
  });
  assert.equal(config.basePath, "/wegra");
  assert.equal(config.fontDir, "/custom/fonts");
  assert.equal(config.metricsBearerToken, "scrape-secret");

  const rootConfig = readConfig({ STUDIO_BASE_PATH: "/" });
  assert.equal(rootConfig.basePath, "");
});

test("PgSessionStore persists pending auth and sessions across store instances", async t => {
  const pg = new PGlite("memory://");
  t.after(() => pg.close());

  const store1 = new PgSessionStore({ pool: pg });
  const pendingId = await store1.createPending({ state: "abc", verifier: "ver" });
  assert.equal(await store1.consumePending(pendingId, "wrong"), undefined);
  // Already consumed on first attempt
  assert.equal(await store1.consumePending(pendingId, "abc"), undefined);

  const pendingId2 = await store1.createPending({ state: "xyz", verifier: "ver2" });
  const consumed = await store1.consumePending(pendingId2, "xyz");
  assert.deepEqual(consumed, { state: "xyz", verifier: "ver2" });

  const sessionId = await store1.createSession({
    user: { id: "u1", name: "Test User" },
    tokens: { accessToken: "tok", expiresAt: Date.now() + 60_000 },
  });

  // Simulate process restart with a new PgSessionStore pointing at the same DB
  const store2 = new PgSessionStore({ pool: pg });
  const loaded = await store2.get(sessionId);
  assert.equal(loaded.user.id, "u1");
  assert.equal(loaded.tokens.accessToken, "tok");

  await store2.delete(sessionId);
  assert.equal(await store2.get(sessionId), undefined);
});

test("fontsPlugin serves /fonts.css and font files from FONT_DIR", async t => {
  const fontDir = await mkdtemp(path.join(tmpdir(), "studio-fonts-"));
  t.after(() => rm(fontDir, { recursive: true, force: true }));
  await writeFile(path.join(fontDir, "Martti-Bold.woff2"), Buffer.from("woff2-martti"));
  await writeFile(path.join(fontDir, "Aptos-Regular.ttf"), Buffer.from("ttf-aptos"));
  await writeFile(path.join(fontDir, "README.txt"), "ignore");

  const app = Fastify();
  t.after(() => app.close());
  await app.register(fontsPlugin, { fontDir, basePath: "/wegra" });

  const cssRes = await app.inject("/fonts.css");
  assert.equal(cssRes.statusCode, 200);
  assert.match(cssRes.headers["content-type"], /text\/css/);
  assert.match(cssRes.body, /font-family: "Martti"/);
  assert.match(cssRes.body, /font-weight: 700/);
  assert.match(cssRes.body, /url\("\/wegra\/fonts\/Martti-Bold\.woff2"\)/);
  assert.match(cssRes.body, /font-family: "Aptos"/);
  assert.doesNotMatch(cssRes.body, /README/);

  const fontRes = await app.inject("/fonts/Martti-Bold.woff2");
  assert.equal(fontRes.statusCode, 200);
  assert.equal(fontRes.headers["content-type"], "font/woff2");
  assert.equal(fontRes.body, "woff2-martti");

  const missingRes = await app.inject("/fonts/README.txt");
  assert.equal(missingRes.statusCode, 404);
});

test("metricsPlugin enforces bearer token and returns Prometheus metrics", async t => {
  const app = Fastify();
  t.after(() => app.close());
  await app.register(metricsPlugin, { bearerToken: "secret-token", serviceName: "wegra_studio" });
  app.get("/health", async () => ({ ok: true }));

  await app.inject("/health");

  const unauth = await app.inject("/metrics");
  assert.equal(unauth.statusCode, 401);

  const wrong = await app.inject({
    url: "/metrics",
    headers: { authorization: "Bearer wrong-token" },
  });
  assert.equal(wrong.statusCode, 401);

  const ok = await app.inject({
    url: "/metrics",
    headers: { authorization: "Bearer secret-token" },
  });
  assert.equal(ok.statusCode, 200);
  assert.match(ok.headers["content-type"], /text\/plain/);
  assert.match(ok.body, /up\{service="wegra_studio"\} 1/);
  assert.match(ok.body, /http_requests_total\{service="wegra_studio"\} 1/);
});
