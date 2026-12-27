import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../server/app.mjs";
import { CollaborationHub } from "../server/collab.mjs";
import { StudioDatabase } from "../server/database.mjs";
import { MemoryThumbnailStore } from "../server/thumbnails.mjs";

const USERS = {
  alice: { id: "alice", name: "Alice Pastor", email: "alice@riihimaenseurakunta.fi" },
  bob: { id: "bob", name: "Bob Cantor", email: "bob@riihimaenseurakunta.fi" },
  carol: { id: "carol", name: "Carol Youth", email: "carol@riihimaenseurakunta.fi" },
  dave: { id: "dave", name: "Dave Comms", email: "dave@riihimaenseurakunta.fi" },
  eve: { id: "eve", name: "Eve Visitor", email: "eve@riihimaenseurakunta.fi" },
};

function createTestApp() {
  const database = new StudioDatabase();
  const collabHub = new CollaborationHub({ presenceTtlMs: 30_000, keepAliveMs: 60_000 });
  const app = buildApp({
    config: {},
    database,
    collabHub,
    thumbnailStore: new MemoryThumbnailStore(),
    userForRequest: request => {
      const id = request.headers["x-test-user"] || request.query?.testUser;
      const user = id ? USERS[id] || { id, name: id } : undefined;
      return user ? { user, tokens: {} } : undefined;
    },
  });
  return { app, database, collabHub };
}

const sampleProject = (name = "Sunday Service Deck") => ({
  name,
  category: "Church Projector Slides",
  description: "Weekly liturgy",
  document: {
    version: 1,
    width: 1920,
    height: 1080,
    layers: [{ id: "title-1", type: "text", text: "Welcome" }],
    pages: [{ id: "page-1", name: "Opening", layers: [{ id: "title-1", type: "text", text: "Welcome" }] }],
  },
});

test("version snapshots can be created, listed, and restored without losing history", async t => {
  const { app, database } = createTestApp();
  t.after(async () => {
    await app.close();
    await database.close();
  });

  const alice = { headers: { "x-test-user": "alice" } };
  const project = (
    await app.inject({
      method: "POST",
      url: "/api/projects",
      ...alice,
      payload: sampleProject(),
    })
  ).json();
  assert.equal(project.revision, 1);

  const v1 = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/versions`,
    ...alice,
    payload: { label: "Initial liturgy draft" },
  });
  assert.equal(v1.statusCode, 201);
  assert.equal(v1.json().versionNumber, 1);
  assert.equal(v1.json().label, "Initial liturgy draft");
  assert.equal(v1.json().createdBy, "alice");

  const updatedDoc = {
    version: 1,
    width: 1920,
    height: 1080,
    layers: [{ id: "title-1", type: "text", text: "Easter Sunday" }],
  };
  const patchRes = await app.inject({
    method: "PATCH",
    url: `/api/projects/${project.id}`,
    ...alice,
    payload: { document: updatedDoc, expectedRevision: 1 },
  });
  assert.equal(patchRes.statusCode, 200);
  assert.equal(patchRes.json().revision, 2);

  const vNamed = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/versions`,
    ...alice,
    payload: { label: "Easter revision" },
  });
  assert.equal(vNamed.statusCode, 201);
  assert.equal(vNamed.json().label, "Easter revision");

  const restored = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/versions/${v1.json().id}/restore`,
    ...alice,
    payload: {},
  });
  assert.equal(restored.statusCode, 200);
  assert.equal(restored.json().project.revision, 3);
  assert.equal(restored.json().project.document.layers[0].text, "Welcome");
  assert.match(restored.json().version.label, /Restored from v1/);

  const versions = (
    await app.inject({
      method: "GET",
      url: `/api/projects/${project.id}/versions`,
      ...alice,
    })
  ).json().versions;
  assert.ok(versions.length >= 3);
  assert.ok(versions[0].versionNumber > versions[versions.length - 1].versionNumber);
});

test("optimistic concurrency rejects stale expectedRevision with 409 Conflict and latest document", async t => {
  const { app, database } = createTestApp();
  t.after(async () => {
    await app.close();
    await database.close();
  });

  const alice = { headers: { "x-test-user": "alice" } };
  const bob = { headers: { "x-test-user": "bob" } };

  const project = (
    await app.inject({
      method: "POST",
      url: "/api/projects",
      ...alice,
      payload: sampleProject("Shared Poster"),
    })
  ).json();

  await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/collaborators`,
    ...alice,
    payload: { userId: "bob", role: "editor" },
  });

  const bobSave = await app.inject({
    method: "PATCH",
    url: `/api/projects/${project.id}`,
    ...bob,
    payload: {
      expectedRevision: 1,
      document: { version: 1, width: 1920, height: 1080, layers: [{ id: "l1", text: "Bob edit" }] },
    },
  });
  assert.equal(bobSave.statusCode, 200);
  assert.equal(bobSave.json().revision, 2);

  // Alice still holds revision 1 -> must receive 409 with latest document
  const staleAliceSave = await app.inject({
    method: "PATCH",
    url: `/api/projects/${project.id}`,
    ...alice,
    payload: {
      expectedRevision: 1,
      document: { version: 1, width: 1920, height: 1080, layers: [{ id: "l1", text: "Alice stale" }] },
    },
  });
  assert.equal(staleAliceSave.statusCode, 409);
  const conflictBody = staleAliceSave.json();
  assert.equal(conflictBody.code, "REVISION_CONFLICT");
  assert.equal(conflictBody.latest.revision, 2);
  assert.equal(conflictBody.latest.document.layers[0].text, "Bob edit");

  // Retry with latest revision 2 succeeds
  const resolvedSave = await app.inject({
    method: "PATCH",
    url: `/api/projects/${project.id}`,
    ...alice,
    payload: {
      expectedRevision: 2,
      document: { version: 1, width: 1920, height: 1080, layers: [{ id: "l1", text: "Merged edit" }] },
    },
  });
  assert.equal(resolvedSave.statusCode, 200);
  assert.equal(resolvedSave.json().revision, 3);
});

test("project collaborators, share links, and role permissions work end-to-end", async t => {
  const { app, database } = createTestApp();
  t.after(async () => {
    await app.close();
    await database.close();
  });

  const alice = { headers: { "x-test-user": "alice" } };
  const bob = { headers: { "x-test-user": "bob" } };
  const carol = { headers: { "x-test-user": "carol" } };
  const dave = { headers: { "x-test-user": "dave" } };
  const eve = { headers: { "x-test-user": "eve" } };

  const project = (
    await app.inject({
      method: "POST",
      url: "/api/projects",
      ...alice,
      payload: sampleProject("Parish Newsletter"),
    })
  ).json();

  // Share with Bob (editor by userId) and Carol (viewer by email)
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: `/api/projects/${project.id}/collaborators`,
        ...alice,
        payload: { userId: "bob", name: "Bob Cantor", role: "editor" },
      })
    ).statusCode,
    201,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: `/api/projects/${project.id}/collaborators`,
        ...alice,
        payload: { email: "carol@riihimaenseurakunta.fi", role: "viewer" },
      })
    ).statusCode,
    201,
  );

  // Shared project appears in Bob's and Carol's project lists
  const bobProjects = (await app.inject({ url: "/api/projects", ...bob })).json().projects;
  assert.equal(bobProjects.length, 1);
  assert.equal(bobProjects[0].id, project.id);
  assert.equal(bobProjects[0].accessRole, "editor");
  assert.equal(bobProjects[0].isSharedWithMe, true);

  const carolProjects = (await app.inject({ url: "/api/projects", ...carol })).json().projects;
  assert.equal(carolProjects.length, 1);
  assert.equal(carolProjects[0].accessRole, "viewer");

  // Viewer cannot edit, create versions, or delete
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: `/api/projects/${project.id}`,
        ...carol,
        payload: { name: "Blocked rename" },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: `/api/projects/${project.id}/versions`,
        ...carol,
        payload: { label: "Blocked snapshot" },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (await app.inject({ method: "DELETE", url: `/api/projects/${project.id}`, ...carol })).statusCode,
    403,
  );

  // Editor can edit, but cannot delete or manage collaborators
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: `/api/projects/${project.id}`,
        ...bob,
        payload: { name: "Parish Newsletter — March" },
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await app.inject({ method: "DELETE", url: `/api/projects/${project.id}`, ...bob })).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: `/api/projects/${project.id}/collaborators`,
        ...bob,
        payload: { userId: "eve", role: "viewer" },
      })
    ).statusCode,
    403,
  );

  // Share link creation, acceptance, and revocation
  const linkRes = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/share-links`,
    ...alice,
    payload: { role: "editor" },
  });
  assert.equal(linkRes.statusCode, 201);
  const link = linkRes.json();
  assert.match(link.url, /^\/share\//);

  const accepted = await app.inject({
    method: "POST",
    url: `/api/share/${link.token}/accept`,
    ...dave,
  });
  assert.equal(accepted.statusCode, 200);
  assert.equal(accepted.json().role, "editor");
  assert.equal((await app.inject({ url: "/api/projects", ...dave })).json().projects.length, 1);

  assert.equal(
    (
      await app.inject({
        method: "DELETE",
        url: `/api/projects/${project.id}/share-links/${link.id}`,
        ...alice,
      })
    ).statusCode,
    204,
  );
  assert.equal(
    (await app.inject({ method: "POST", url: `/api/share/${link.token}/accept`, ...eve })).statusCode,
    404,
  );
});

test("comments support page/layer anchors, replies, resolve/reopen, and viewer review", async t => {
  const { app, database } = createTestApp();
  t.after(async () => {
    await app.close();
    await database.close();
  });

  const alice = { headers: { "x-test-user": "alice" } };
  const carol = { headers: { "x-test-user": "carol" } };

  const project = (
    await app.inject({
      method: "POST",
      url: "/api/projects",
      ...alice,
      payload: sampleProject(),
    })
  ).json();

  await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/collaborators`,
    ...alice,
    payload: { userId: "carol", role: "viewer" },
  });

  // Viewer Carol leaves a review comment anchored to a page and layer
  const created = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/comments`,
    ...carol,
    payload: {
      body: "Please increase title contrast",
      pageId: "page-1",
      layerId: "title-1",
    },
  });
  assert.equal(created.statusCode, 201);
  const rootComment = created.json();
  assert.equal(rootComment.pageId, "page-1");
  assert.equal(rootComment.layerId, "title-1");
  assert.equal(rootComment.resolved, false);

  // Alice replies and resolves
  const reply = await app.inject({
    method: "POST",
    url: `/api/projects/${project.id}/comments`,
    ...alice,
    payload: { body: "Updated font weight and contrast!", parentId: rootComment.id },
  });
  assert.equal(reply.statusCode, 201);
  assert.equal(reply.json().parentId, rootComment.id);

  const resolved = await app.inject({
    method: "PATCH",
    url: `/api/projects/${project.id}/comments/${rootComment.id}`,
    ...alice,
    payload: { resolved: true },
  });
  assert.equal(resolved.statusCode, 200);
  assert.equal(resolved.json().resolved, true);
  assert.ok(resolved.json().resolvedAt);

  // Carol reopens it
  const reopened = await app.inject({
    method: "PATCH",
    url: `/api/projects/${project.id}/comments/${rootComment.id}`,
    ...carol,
    payload: { resolved: false },
  });
  assert.equal(reopened.statusCode, 200);
  assert.equal(reopened.json().resolved, false);
  assert.equal(reopened.json().resolvedAt, null);

  // Carol cannot delete Alice's reply
  assert.equal(
    (
      await app.inject({
        method: "DELETE",
        url: `/api/projects/${project.id}/comments/${reply.json().id}`,
        ...carol,
      })
    ).statusCode,
    403,
  );

  // Alice (owner) can delete Carol's comment
  assert.equal(
    (
      await app.inject({
        method: "DELETE",
        url: `/api/projects/${project.id}/comments/${rootComment.id}`,
        ...alice,
      })
    ).statusCode,
    204,
  );
});

test("shared templates are visible across parish users while private templates stay private", async t => {
  const { app, database } = createTestApp();
  t.after(async () => {
    await app.close();
    await database.close();
  });

  const alice = { headers: { "x-test-user": "alice" } };
  const bob = { headers: { "x-test-user": "bob" } };

  const sharedRes = await app.inject({
    method: "POST",
    url: "/api/templates",
    ...alice,
    payload: { ...sampleProject("Parish Sunday Shared"), isShared: true },
  });
  assert.equal(sharedRes.statusCode, 201);
  assert.equal(sharedRes.json().isShared, true);

  const privateRes = await app.inject({
    method: "POST",
    url: "/api/templates",
    ...alice,
    payload: { ...sampleProject("Alice Only"), isShared: false },
  });
  assert.equal(privateRes.statusCode, 201);
  assert.equal(privateRes.json().isShared, false);

  const bobTemplates = (await app.inject({ url: "/api/templates", ...bob })).json().templates;
  assert.equal(
    bobTemplates.some(template => template.id === sharedRes.json().id),
    true,
  );
  assert.equal(
    bobTemplates.some(template => template.id === privateRes.json().id),
    false,
  );

  // Bob can create a project from the shared template, but cannot delete Alice's shared template
  const used = await app.inject({
    method: "POST",
    url: `/api/templates/${sharedRes.json().id}/use`,
    ...bob,
  });
  assert.equal(used.statusCode, 201);
  assert.equal(
    (await app.inject({ method: "DELETE", url: `/api/templates/${sharedRes.json().id}`, ...bob })).statusCode,
    404,
  );
});

test("SSE stream delivers live presence and document update events to collaborators", async t => {
  const { app, database } = createTestApp();
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  t.after(async () => {
    await app.close();
    await database.close();
  });

  const createRes = await fetch(`${address}/api/projects`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-user": "alice" },
    body: JSON.stringify(sampleProject("Live Sync Deck")),
  });
  const project = await createRes.json();

  await fetch(`${address}/api/projects/${project.id}/collaborators`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-user": "alice" },
    body: JSON.stringify({ userId: "bob", role: "editor" }),
  });

  const controller = new AbortController();
  const sseResponse = await fetch(`${address}/api/projects/${project.id}/events?clientId=alice-tab`, {
    headers: { "x-test-user": "alice" },
    signal: controller.signal,
  });
  assert.equal(sseResponse.status, 200);
  assert.match(sseResponse.headers.get("content-type") || "", /text\/event-stream/);

  const reader = sseResponse.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const receivedEvents = [];

  const readUntil = async predicate => {
    const deadline = Date.now() + 3_000;
    while (Date.now() < deadline) {
      if (predicate(receivedEvents)) return;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() || "";
      for (const block of blocks) {
        const eventMatch = /^event:\s*(.+)$/m.exec(block);
        const dataMatch = /^data:\s*(.+)$/m.exec(block);
        if (eventMatch && dataMatch) {
          receivedEvents.push({ event: eventMatch[1], data: JSON.parse(dataMatch[1]) });
        }
      }
    }
    assert.ok(predicate(receivedEvents), `Expected SSE event not received: ${JSON.stringify(receivedEvents)}`);
  };

  await readUntil(events => events.some(entry => entry.event === "connected"));

  // Bob sends presence heartbeat
  const presenceRes = await fetch(`${address}/api/projects/${project.id}/presence`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-user": "bob" },
    body: JSON.stringify({ clientId: "bob-tab", activePageId: "page-1" }),
  });
  assert.equal(presenceRes.status, 200);
  const presenceJson = await presenceRes.json();
  assert.equal(presenceJson.collaborators.length, 2);
  assert.equal(
    presenceJson.collaborators.every(person => !("email" in person)),
    true,
  );

  await readUntil(events =>
    events.some(
      entry =>
        entry.event === "presence" &&
        entry.data.collaborators.some(person => person.userId === "bob"),
    ),
  );

  // Bob saves an update -> Alice receives project.updated via SSE
  await fetch(`${address}/api/projects/${project.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "x-test-user": "bob" },
    body: JSON.stringify({
      expectedRevision: 1,
      clientId: "bob-tab",
      document: { version: 1, width: 1920, height: 1080, layers: [{ id: "live-1", text: "Synced!" }] },
    }),
  });

  await readUntil(events =>
    events.some(
      entry =>
        entry.event === "project.updated" &&
        entry.data.revision === 2 &&
        entry.data.updatedBy.id === "bob" &&
        entry.data.document.layers[0].text === "Synced!",
    ),
  );

  controller.abort();
  await reader.cancel().catch(() => undefined);
});
