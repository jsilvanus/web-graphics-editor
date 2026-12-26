import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../server/app.mjs";
import { CATEGORY_NAMES, StudioDatabase } from "../server/database.mjs";
import { MemoryThumbnailStore } from "../server/thumbnails.mjs";

const projectInput = (name = "Sunday service") => ({
  name,
  category: "Church Projector Slides",
  description: "Service deck",
  document: { version: 1, width: 1920, height: 1080, pages: [{ layers: [] }] },
});

test("project, folder, template and thumbnail APIs enforce ownership", async t => {
  const database = new StudioDatabase();
  const thumbnailStore = new MemoryThumbnailStore();
  const app = buildApp({
    config: {},
    database,
    thumbnailStore,
    userForRequest: request => {
      const id = request.headers["x-test-user"];
      return id ? { user: { id, name: id }, tokens: {} } : undefined;
    },
  });
  t.after(async () => {
    await app.close();
    await database.close();
  });
  const alice = { headers: { "x-test-user": "alice" } };
  const bob = { headers: { "x-test-user": "bob" } };

  const folderResponse = await app.inject({
    method: "POST",
    url: "/api/folders",
    headers: alice.headers,
    payload: { name: "Services" },
  });
  assert.equal(folderResponse.statusCode, 201);
  const folder = folderResponse.json();
  const childFolder = (
    await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: alice.headers,
      payload: { name: "Easter", parentId: folder.id },
    })
  ).json();
  assert.equal(childFolder.parentId, folder.id);
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: `/api/folders/${folder.id}`,
        headers: alice.headers,
        payload: { parentId: childFolder.id },
      })
    ).statusCode,
    400,
  );

  const createdResponse = await app.inject({
    method: "POST",
    url: "/api/projects",
    headers: alice.headers,
    payload: { ...projectInput(), folderId: folder.id },
  });
  assert.equal(createdResponse.statusCode, 201);
  const project = createdResponse.json();
  assert.equal(project.folderId, folder.id);

  const hidden = await app.inject({
    method: "GET",
    url: `/api/projects/${project.id}`,
    ...bob,
  });
  assert.equal(hidden.statusCode, 404);
  assert.equal(
    (await app.inject({ method: "DELETE", url: `/api/projects/${project.id}`, ...bob })).statusCode,
    404,
  );

  const renamed = await app.inject({
    method: "PATCH",
    url: `/api/projects/${project.id}`,
    headers: alice.headers,
    payload: {
      name: "Easter service",
      document: {
        version: 1,
        width: 1920,
        height: 1080,
        layers: [],
        pages: [{ id: "page-1", name: "Opening", layers: [] }],
      },
    },
  });
  assert.equal(renamed.json().name, "Easter service");
  assert.equal(renamed.json().document.pages[0].name, "Opening");

  const duplicate = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/duplicate`,
    headers: alice.headers,
  });
  assert.equal(duplicate.statusCode, 201);
  assert.equal(duplicate.json().name, "Easter service copy");
  assert.equal(
    (
      await app.inject({
        url: "/api/projects",
        headers: alice.headers,
      })
    ).json().projects.length,
    2,
  );

  const thumbnail = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/thumbnail`,
    headers: alice.headers,
    payload: {
      contentType: "image/png",
      dataBase64: Buffer.from("not-a-real-image").toString("base64"),
    },
  });
  assert.equal(thumbnail.statusCode, 200);
  assert.match(thumbnail.json().thumbnailUrl, new RegExp(project.id));
  assert.equal((await app.inject(thumbnail.json().thumbnailUrl)).statusCode, 200);

  assert.equal((await app.inject({ url: "/api/projects", headers: alice.headers })).statusCode, 200);
  assert.equal((await app.inject({ url: "/api/projects" })).statusCode, 401);
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: `/api/folders/${childFolder.id}`,
        headers: alice.headers,
        payload: { parentId: null },
      })
    ).json().parentId,
    null,
  );
  await app.inject({
    method: "PATCH",
    url: `/api/folders/${childFolder.id}`,
    headers: alice.headers,
    payload: { parentId: folder.id },
  });
  assert.equal(
    (
      await app.inject({
        method: "DELETE",
        url: `/api/folders/${folder.id}`,
        headers: alice.headers,
      })
    ).statusCode,
    204,
  );
  const folders = (await app.inject({ url: "/api/folders", headers: alice.headers })).json().folders;
  assert.equal(folders.find(candidate => candidate.id === childFolder.id).parentId, null);
});

test("gallery covers all six categories and templates open as projects", async t => {
  const database = new StudioDatabase();
  const app = buildApp({
    config: {},
    database,
    thumbnailStore: new MemoryThumbnailStore(),
    userForRequest: request => ({
      user: { id: request.headers["x-test-user"] || "alice", name: "Alice" },
    }),
  });
  t.after(async () => {
    await app.close();
    await database.close();
  });

  const headers = { "x-test-user": "alice" };
  const gallery = (await app.inject({ url: "/api/templates", headers })).json().templates;
  assert.deepEqual(new Set(gallery.map(template => template.category)), new Set(CATEGORY_NAMES));
  assert.ok(gallery.every(template => template.isShared));
  assert.equal(gallery.length, 8);
  assert.ok(gallery.some(template => template.name === "Infoscreen 16:9"));
  assert.ok(gallery.some(template => template.name === "Infoscreen 9:16"));
  assert.ok(gallery.some(template => template.name === "A4 Poster"));
  assert.ok(gallery.some(template => template.name === "A5 Bi-Fold Leaflet"));

  for (const template of gallery) {
    const opened = await app.inject({
      method: "POST",
      url: `/api/templates/${template.id}/use`,
      headers,
    });
    assert.equal(opened.statusCode, 201, template.name);
    assert.equal(opened.json().category, template.category);
    assert.deepEqual(opened.json().document, template.document);
    assert.ok(opened.json().document.width > 0);
    assert.ok(opened.json().document.height > 0);
    assert.ok(Array.isArray(opened.json().document.layers));
  }

  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/templates",
        headers,
        payload: projectInput("Private starter"),
      })
    ).statusCode,
    201,
  );
  const privateGallery = (
    await app.inject({ url: "/api/templates", headers: { "x-test-user": "bob" } })
  ).json().templates;
  assert.equal(
    privateGallery.some(template => template.name === "Private starter"),
    false,
  );
  assert.equal(
    (
      await app.inject({
        method: "DELETE",
        url: `/api/templates/starter-social-campaign`,
        headers,
      })
    ).statusCode,
    404,
  );
});

test("invalid project and folder writes are rejected", async t => {
  const database = new StudioDatabase();
  const app = buildApp({
    config: {},
    database,
    thumbnailStore: new MemoryThumbnailStore(),
    userForRequest: () => ({ user: { id: "alice", name: "Alice" } }),
  });
  t.after(async () => {
    await app.close();
    await database.close();
  });

  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { name: "Bad", category: "Unknown", document: {} },
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        payload: { name: "", parentId: "foreign" },
      })
    ).statusCode,
    400,
  );
});
