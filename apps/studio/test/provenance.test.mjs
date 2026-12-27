import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../server/app.mjs";
import { readConfig } from "../server/config.mjs";
import { StudioDatabase } from "../server/database.mjs";
import { MemoryThumbnailStore } from "../server/thumbnails.mjs";

const users = {
  owner: { id: "user-owner", name: "Owner User", email: "owner@example.invalid" },
  viewer: { id: "user-viewer", name: "Viewer User", email: "viewer@example.invalid" },
};

function createTestServer() {
  const database = new StudioDatabase("memory://");
  const config = readConfig({
    STUDIO_VALOPANKKI_URL: "https://valopankki.example.invalid",
  });
  const app = buildApp({
    config,
    database,
    thumbnailStore: new MemoryThumbnailStore(),
    userForRequest: request => {
      const id = request.headers["x-test-user"] || "owner";
      return {
        user: users[id] || users.owner,
        tokens: { accessToken: `tunnus-${id}` },
      };
    },
  });
  return { app, database };
}

test("provenance tracks human edits, AI/MCP edits, review accept/reject+revert, and C2PA manifest", async () => {
  const { app, database } = createTestServer();
  try {
    // 1. Create project -> initial human-created provenance
    const createRes = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: {
        name: "Sunday Poster",
        category: "Poster / Leaflet",
        document: {
          width: 1080,
          height: 1080,
          background: "#ffffff",
          layers: [
            { id: "bg", name: "Background", type: "rectangle", x: 0, y: 0, width: 1080, height: 1080 },
          ],
        },
      },
    });
    assert.equal(createRes.statusCode, 201);
    const project = createRes.json();

    // 2. Human edit -> human-edit + hash chain
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/api/projects/${project.id}`,
      payload: {
        expectedRevision: project.revision,
        document: {
          width: 1080,
          height: 1080,
          background: "#ffffff",
          layers: [
            { id: "bg", name: "Background", type: "rectangle", x: 0, y: 0, width: 1080, height: 1080, style: { fill: "#f4f6f4" } },
          ],
        },
      },
    });
    assert.equal(patchRes.statusCode, 200);

    // 3. AI/MCP add_layer -> ai-generation
    const mcpAddRes = await app.inject({
      method: "POST",
      url: "/api/mcp",
      headers: {
        "x-project-id": project.id,
        "x-ai-provider": "openai",
        "x-ai-model": "gpt-4o",
      },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "add_layer",
          arguments: {
            id: "ai-title",
            type: "text",
            name: "AI Title",
            x: 80,
            y: 80,
            width: 600,
            height: 100,
            text: "Tervetuloa messuun",
          },
        },
      },
    });
    assert.equal(mcpAddRes.statusCode, 200);
    assert.equal(mcpAddRes.json().result.isError, false);

    // 4. Fetch provenance + C2PA manifest
    const provRes = await app.inject({
      method: "GET",
      url: `/api/projects/${project.id}/provenance?includeManifest=true&includeHistory=true`,
    });
    assert.equal(provRes.statusCode, 200);
    const prov = provRes.json();
    assert.equal(prov.summary.totalLayers, 2);
    assert.equal(prov.summary.aiGeneratedLayers, 1);
    assert.equal(prov.summary.aiUnreviewedLayers, 1);
    assert.equal(prov.summary.aiContentPercentage, 50);
    assert.equal(prov.manifest.format, "wegra-provenance-c2pa");
    assert.ok(prov.history.entries.length >= 2);
    assert.ok(prov.actors.actors["ai:openai:gpt-4o"]);

    const bgLayer = prov.layers.find(l => l.layerId === "bg");
    assert.equal(bgLayer.events.length, 2);
    assert.equal(bgLayer.events[1].previousHash, bgLayer.events[0].contentHash);
    assert.equal(bgLayer.summary.hashChainValid, true);
    assert.match(bgLayer.events[0].actorId, /^human-[a-f0-9]+$/);
    assert.equal(bgLayer.events[0].actorId, bgLayer.events[1].actorId);

    // Ensure raw Tunnus ID and real name are never stored in provenance/actors/history/manifest
    const serializedProv = JSON.stringify(prov);
    assert.equal(serializedProv.includes("user-owner"), false);
    assert.equal(serializedProv.includes("Owner User"), false);

    // 5. Viewer cannot review
    await app.inject({
      method: "POST",
      url: `/api/projects/${project.id}/collaborators`,
      payload: { userId: "user-viewer", role: "viewer" },
    });
    const viewerReview = await app.inject({
      method: "POST",
      url: `/api/projects/${project.id}/provenance/ai-title/review`,
      headers: { "x-test-user": "viewer" },
      payload: { decision: "accept" },
    });
    assert.equal(viewerReview.statusCode, 403);

    // 6. Owner accepts AI edit
    const acceptRes = await app.inject({
      method: "POST",
      url: `/api/projects/${project.id}/provenance/ai-title/review`,
      payload: { decision: "accept", note: "Looks good" },
    });
    assert.equal(acceptRes.statusCode, 200);
    assert.equal(acceptRes.json().summary.aiUnreviewedLayers, 0);
    assert.equal(acceptRes.json().summary.aiAcceptedLayers, 1);

    // 7. Owner rejects and reverts AI edit -> layer removed from document
    const rejectRes = await app.inject({
      method: "POST",
      url: `/api/projects/${project.id}/provenance/ai-title/review`,
      payload: { decision: "reject", revertToPrevious: true },
    });
    assert.equal(rejectRes.statusCode, 200);
    assert.equal(rejectRes.json().project.document.layers.some(l => l.id === "ai-title"), false);
    assert.equal(rejectRes.json().summary.aiContentPercentage, 0);

    // 8. MCP get_provenance returns opaque pseudonyms + resolveUrl links without leaking Tunnus ID or real name
    const mcpProvRes = await app.inject({
      method: "POST",
      url: "/api/mcp",
      headers: { "x-project-id": project.id },
      payload: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_provenance", arguments: {} },
      },
    });
    assert.equal(mcpProvRes.statusCode, 200);
    const mcpProvText = mcpProvRes.json().result.content[0].text;
    assert.equal(mcpProvText.includes("user-owner"), false);
    assert.equal(mcpProvText.includes("Owner User"), false);
    const mcpProv = mcpProvRes.json().result.structuredContent;
    const opaqueId = bgLayer.events[0].actorId;
    assert.ok(mcpProv.actors[opaqueId].resolveUrl.endsWith(`/actors/${opaqueId}`));

    // 9. Logged-in Studio user can resolve pseudonym via /api/actors/resolve and /actors/:actorId
    const resolveRes = await app.inject({
      method: "GET",
      url: `/api/actors/resolve?keys=${encodeURIComponent(opaqueId)}`,
    });
    assert.equal(resolveRes.statusCode, 200);
    assert.equal(resolveRes.json().actors[opaqueId].displayName, "Owner User");

    const actorPageRes = await app.inject({
      method: "GET",
      url: `/actors/${opaqueId}`,
    });
    assert.equal(actorPageRes.statusCode, 200);
    assert.ok(actorPageRes.body.includes("Owner User"));

    // 10. Export toggle includeIdentities=true includes Tunnus ID, email, and name for authorized human export
    const exportIdentitiesRes = await app.inject({
      method: "GET",
      url: `/api/projects/${project.id}/provenance?includeManifest=true&includeIdentities=true`,
    });
    assert.equal(exportIdentitiesRes.statusCode, 200);
    const exportedActor = exportIdentitiesRes.json().actors.actors[opaqueId];
    assert.equal(exportedActor.userId, "user-owner");
    assert.equal(exportedActor.email, "owner@example.invalid");
    assert.equal(exportedActor.pseudonym, "Owner User");

    // 11. Importing a .wegra project containing contributor PII sanitizes it before storing or exposing to AI/MCP
    const importedRes = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: {
        name: "Imported With PII",
        category: "Poster / Leaflet",
        document: {
          width: 800,
          height: 600,
          background: "#ffffff",
          layers: [{ id: "l1", type: "text", x: 10, y: 10, width: 100, height: 40, text: "Hello" }],
        },
        actors: {
          actors: {
            "human:imported-sub-999": {
              type: "human",
              userId: "imported-sub-999",
              email: "secret.person@example.invalid",
              pseudonym: "Secret Person",
            },
          },
        },
        history: {
          entries: [
            {
              id: "op-import-1",
              timestamp: 1000,
              label: "Edit",
              actor: "human:imported-sub-999",
              operation: { type: "set-layer-property", layerId: "l1", property: "text", from: "A", to: "Hello" },
            },
          ],
          checkpoints: [],
        },
      },
    });
    assert.equal(importedRes.statusCode, 201);
    const importedProject = importedRes.json();
    const mcpImportedProv = await app.inject({
      method: "POST",
      url: "/api/mcp",
      headers: { "x-project-id": importedProject.id },
      payload: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_provenance", arguments: {} },
      },
    });
    assert.equal(mcpImportedProv.statusCode, 200);
    const mcpImportedText = mcpImportedProv.json().result.content[0].text;
    assert.equal(mcpImportedText.includes("imported-sub-999"), false);
    assert.equal(mcpImportedText.includes("secret.person@example.invalid"), false);
    assert.equal(mcpImportedText.includes("Secret Person"), false);

    // 12. Viewers cannot export contributor identities via includeIdentities=true
    const shareRes = await app.inject({
      method: "POST",
      url: `/api/projects/${project.id}/share-links`,
      payload: { role: "viewer" },
    });
    assert.equal(shareRes.statusCode, 201);
    const shareToken = shareRes.json().token;
    const viewerIdentitiesRes = await app.inject({
      method: "GET",
      url: `/api/projects/${project.id}/provenance?includeIdentities=true&shareToken=${encodeURIComponent(shareToken)}`,
      headers: { "x-test-user": "viewer" },
    });
    assert.equal(viewerIdentitiesRes.statusCode, 403);

    // 13. PII-marked layer names are redacted in layer_provenance audit events
    const piiProjectRes = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: {
        name: "PII Provenance Test",
        category: "Poster / Leaflet",
        document: {
          width: 800,
          height: 600,
          background: "#ffffff",
          layers: [
            {
              id: "pii-name-layer",
              name: "Pastor Matti Meikäläinen",
              type: "text",
              x: 10,
              y: 10,
              width: 200,
              height: 40,
              text: "040 123 4567",
              personalInfo: { marked: true, category: "contact" },
            },
          ],
        },
      },
    });
    assert.equal(piiProjectRes.statusCode, 201);
    const piiProvRes = await app.inject({
      method: "GET",
      url: `/api/projects/${piiProjectRes.json().id}/provenance`,
    });
    assert.equal(piiProvRes.statusCode, 200);
    const piiLayerEvents = piiProvRes.json().layers[0].events;
    assert.equal(piiLayerEvents[0].metadata.layerName, "[REDACTED PERSONAL INFO]");
    assert.equal(piiLayerEvents[0].description.includes("Pastor Matti"), false);

    // 14. Actor resolution works within the same parish, but is blocked across parishes
    const sameParishResolve = await app.inject({
      method: "GET",
      url: `/api/actors/resolve?keys=${encodeURIComponent(opaqueId)}`,
      headers: { "x-test-user": "viewer" },
    });
    assert.equal(sameParishResolve.statusCode, 200);
    assert.equal(sameParishResolve.json().actors[opaqueId]?.displayName, "Owner User");

    // Cross-parish user cannot resolve owner's actorId
    const crossParishApp = buildApp({
      config: { publicUrl: "http://localhost:5173" },
      database,
      thumbnailStore: new MemoryThumbnailStore(),
      userForRequest: () => ({
        user: { id: "user-other-parish", name: "Other Parish", email: "other@otherparish.invalid" },
      }),
    });
    try {
      const crossResolve = await crossParishApp.inject({
        method: "GET",
        url: `/api/actors/resolve?keys=${encodeURIComponent(opaqueId)}`,
      });
      assert.equal(crossResolve.statusCode, 200);
      assert.deepEqual(crossResolve.json().actors, {});

      const crossPage = await crossParishApp.inject({
        method: "GET",
        url: `/actors/${opaqueId}`,
      });
      assert.equal(crossPage.statusCode, 404);
    } finally {
      await crossParishApp.close();
    }
  } finally {
    await app.close();
    await database.close();
  }
});
