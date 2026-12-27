import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createThumbnailStore,
  LocalThumbnailStore,
  S3CompatibleThumbnailStore,
} from "../server/thumbnails.mjs";

test("S3CompatibleThumbnailStore relays thumbnail URLs through studio /api/thumbnails", async () => {
  const objects = new Map();
  const requests = [];
  const fetchMock = async (url, init = {}) => {
    requests.push({ url, method: init.method || "GET", headers: init.headers });
    if (init.method === "PUT") {
      objects.set(url, Buffer.from(init.body));
      return new Response(null, { status: 200 });
    }
    if (init.method === "DELETE") {
      objects.delete(url);
      return new Response(null, { status: 204 });
    }
    const body = objects.get(url);
    return body ? new Response(body, { status: 200 }) : new Response(null, { status: 404 });
  };

  const store = new S3CompatibleThumbnailStore({
    endpoint: "http://s3.shared.local:7070/wegra-storage",
    publicUrl: "http://s3.shared.local:7070/wegra-storage",
    token: "s3-secret",
    fetchImpl: fetchMock,
  });

  const payload = Buffer.from("png-bytes");
  const stored = await store.put("user-1/project-1.png", payload, "image/png");
  assert.equal(stored.key, "user-1/project-1.png");
  assert.equal(stored.url, "/api/thumbnails/user-1/project-1.png");
  assert.equal(stored.contentType, "image/png");
  assert.equal(requests[0].url, "http://s3.shared.local:7070/wegra-storage/user-1/project-1.png");
  assert.equal(requests[0].headers.authorization, "Bearer s3-secret");

  const loaded = await store.get("user-1/project-1.png");
  assert.deepEqual(loaded, payload);

  await store.remove("user-1/project-1.png");
  await assert.rejects(() => store.get("user-1/project-1.png"), /Thumbnail download failed/);
});

test("S3CompatibleThumbnailStore respects basePath and rejects traversal keys", async () => {
  const store = createThumbnailStore({
    thumbnailDriver: "s3",
    s3Endpoint: "http://s3.shared.local:7070/wegra-storage",
    basePath: "/wegra",
  });
  store.fetchImpl = async () => new Response(null, { status: 200 });

  const stored = await store.put("u/p.jpg", Buffer.from("jpg"), "image/jpeg");
  assert.equal(stored.url, "/wegra/api/thumbnails/u/p.jpg");

  await assert.rejects(() => store.put("../escape.png", Buffer.from("x"), "image/png"), /Invalid thumbnail key/);
});

test("LocalThumbnailStore writes, reads, and removes thumbnails", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "studio-thumbs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const store = new LocalThumbnailStore(dir, "/wegra");
  const stored = await store.put("u1/doc.png", Buffer.from("hello"), "image/png");
  assert.equal(stored.url, "/wegra/api/thumbnails/u1/doc.png");
  assert.deepEqual(await store.get("u1/doc.png"), Buffer.from("hello"));
  await store.remove("u1/doc.png");
  await assert.rejects(() => store.get("u1/doc.png"));
});
