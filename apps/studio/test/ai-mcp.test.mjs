import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../server/app.mjs";
import { readConfig } from "../server/config.mjs";
import { StudioDatabase } from "../server/database.mjs";
import { REDACTED_PII_PLACEHOLDER } from "../server/mcp.mjs";
import { MemoryThumbnailStore } from "../server/thumbnails.mjs";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function binaryResponse(bytes, contentType, status = 200) {
  return new Response(bytes, {
    status,
    headers: { "content-type": contentType },
  });
}

test("MCP JSON-RPC endpoint enforces auth, redacts PII layers, and allows safe PII layer repositioning", async t => {
  const database = new StudioDatabase();
  const thumbnailStore = new MemoryThumbnailStore();
  const config = readConfig({
    STUDIO_MCP_BEARER_TOKEN: "secret-mcp-token",
    STUDIO_SIEVE_URL: "https://sieve.example.org",
    STUDIO_ANNO_URL: "https://anno.example.org",
    STUDIO_RENDER_SERVICE_URL: "https://render.example.org",
    STUDIO_VALOPANKKI_URL: "https://valopankki.example.org",
    STUDIO_SISSI_URL: "https://sissi.example.org",
    STUDIO_PIGATEWAY_URL: "https://pigateway.example.org",
    STUDIO_SIPSI_URL: "https://sipsi.example.org",
  });

  const externalCalls = [];
  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    externalCalls.push({ href, method: init.method || "GET", headers: init.headers });
    if (href.startsWith("https://sieve.example.org/api/v1/events")) {
      return jsonResponse({
        events: [
          {
            id: "ev-1",
            date: "2027-02-07",
            time: "10:00",
            title: "Sunday Mass",
            venue: "Central Church",
            category: "Worship",
          },
        ],
      });
    }
    if (href.startsWith("https://anno.example.org/api/v1/date/2027-02-07")) {
      return jsonResponse({
        date: "2027-02-07",
        holyDayName: "Laskiaissunnuntai",
        liturgicalColor: "green",
      });
    }
    if (href.startsWith("https://sissi.example.org/api/v1/screens")) {
      return jsonResponse({
        screens: [{ id: "lobby-1", name: "Parish Lobby Screen", width: 1920, height: 1080, writable: true }],
      });
    }
    if (href.startsWith("https://render.example.org/render")) {
      return binaryResponse(Buffer.from("PNGDATA"), "image/png");
    }
    if (href.startsWith("https://render.example.org/pdf")) {
      return binaryResponse(Buffer.from("%PDF-1.7"), "application/pdf");
    }
    if (href.startsWith("https://valopankki.example.org/api/v1/assets")) {
      return jsonResponse({
        id: "asset-99",
        originalDownloadUrl: "https://valopankki.example.org/files/asset-99.png",
      });
    }
    if (href.startsWith("https://sissi.example.org/api/v1/push")) {
      return jsonResponse({ id: "push-1", status: "published" });
    }
    if (href.startsWith("https://pigateway.example.org/api/v1/canva/push")) {
      return jsonResponse({ taskId: "task-42", status: "completed" });
    }
    if (href.startsWith("https://sipsi.example.org/api/v1")) {
      return jsonResponse({ id: "sipsi-7", status: "published", url: "https://sipsi.example.org/doc/7" });
    }
    throw new Error(`Unexpected fetch URL: ${href}`);
  };

  const app = buildApp({
    config,
    database,
    thumbnailStore,
    fetchImpl,
    userForRequest: request => {
      const id = request.headers["x-test-user"];
      return id ? { user: { id, name: id }, tokens: { accessToken: "tunnus-token" } } : undefined;
    },
  });
  t.after(async () => {
    await app.close();
    await database.close();
  });

  // Unauthenticated MCP request rejected
  const unauth = await app.inject({
    method: "POST",
    url: "/api/mcp",
    payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  assert.equal(unauth.statusCode, 401);

  // Authenticated via Bearer token
  const toolsRes = await app.inject({
    method: "POST",
    url: "/api/mcp",
    headers: { authorization: "Bearer secret-mcp-token" },
    payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  assert.equal(toolsRes.statusCode, 200);
  const toolNames = toolsRes.json().result.tools.map(tool => tool.name);
  for (const requiredTool of [
    "get_document",
    "list_templates",
    "list_sissi_screens",
    "fetch_events",
    "create_from_template",
    "add_layer",
    "update_layer",
    "delete_layer",
    "create_event_list_from_template",
    "list_3d_worlds",
    "add_3d_view",
    "add_3d_mesh",
    "update_3d_transform",
    "set_3d_keyframe",
    "export_png",
    "export_pdf",
    "export_to_sissi",
    "push_to_pigateway",
    "publish_to_sipsi",
  ]) {
    assert.ok(toolNames.includes(requiredTool), `Missing MCP tool ${requiredTool}`);
  }

  // Create a project containing both PII-marked and public layers
  const created = await app.inject({
    method: "POST",
    url: "/api/projects",
    headers: { "x-test-user": "alice" },
    payload: {
      name: "Parish Confirmation Roster",
      category: "Poster / Leaflet",
      document: {
        width: 1920,
        height: 1080,
        background: "#ffffff",
        assets: [
          { id: "asset-pii", name: "portrait-matti.jpg", url: "https://cdn.example/matti.jpg", type: "image" },
          { id: "asset-pub", name: "logo.png", url: "https://cdn.example/logo.png", type: "image" },
        ],
        layers: [
          {
            id: "public-title",
            name: "Public Heading",
            type: "text",
            x: 100,
            y: 80,
            width: 800,
            height: 120,
            text: "Welcome to Riihimäki Parish",
          },
          {
            id: "pii-text",
            name: "Matti Meikäläinen Phone",
            type: "text",
            x: 100,
            y: 260,
            width: 600,
            height: 90,
            rotation: 5,
            text: "Matti Meikäläinen, +358 40 123 4567",
            runs: [{ text: "Matti Meikäläinen" }],
            textRuns: [{ text: "Matti Meikäläinen" }],
            personalInfo: { marked: true, reason: "Contact phone number" },
          },
          {
            id: "pii-photo",
            name: "Youth Portrait",
            type: "image",
            x: 900,
            y: 200,
            width: 400,
            height: 400,
            src: "https://cdn.example/matti.jpg",
            assetId: "asset-pii",
            personalInfo: { marked: true },
          },
          {
            id: "pii-events",
            name: "Private pastoral visits",
            type: "event-list",
            x: 100,
            y: 400,
            width: 600,
            height: 300,
            eventItems: [{ id: "pe-1", date: "2027-02-10", title: "Home visit Maija" }],
            personalInfo: { marked: true },
          },
        ],
      },
    },
  });
  assert.equal(created.statusCode, 201);
  const project = created.json();

  const mcpCall = async (name, args = {}) => {
    const res = await app.inject({
      method: "POST",
      url: "/api/mcp",
      headers: { "x-test-user": "alice", "x-project-id": project.id },
      payload: { jsonrpc: "2.0", id: name, method: "tools/call", params: { name, arguments: args } },
    });
    assert.equal(res.statusCode, 200);
    return res.json().result;
  };

  // get_document must redact PII layers and referenced assets
  const inspected = await mcpCall("get_document");
  assert.equal(inspected.isError, false);
  const inspectedJson = JSON.stringify(inspected.structuredContent);
  assert.ok(!inspectedJson.includes("Matti Meikäläinen"), "PII text leaked!");
  assert.ok(!inspectedJson.includes("+358 40 123 4567"), "PII phone leaked!");
  assert.ok(!inspectedJson.includes("portrait-matti.jpg"), "PII asset name leaked!");
  assert.ok(!inspectedJson.includes("Home visit Maija"), "PII eventItem leaked!");
  assert.ok(inspectedJson.includes("Welcome to Riihimäki Parish"), "Public text should remain visible");

  const redactedTextLayer = inspected.structuredContent.document.layers.find(l => l.id === "pii-text");
  assert.equal(redactedTextLayer.name, REDACTED_PII_PLACEHOLDER);
  assert.equal(redactedTextLayer.text, REDACTED_PII_PLACEHOLDER);
  assert.equal(redactedTextLayer.runs, REDACTED_PII_PLACEHOLDER);
  assert.equal(redactedTextLayer.x, 100);
  assert.equal(redactedTextLayer.y, 260);
  assert.equal(redactedTextLayer.width, 600);
  assert.equal(redactedTextLayer.height, 90);
  assert.equal(redactedTextLayer.rotation, 5);
  assert.equal(redactedTextLayer.personalInfo.marked, true);

  const redactedPhotoLayer = inspected.structuredContent.document.layers.find(l => l.id === "pii-photo");
  assert.equal(redactedPhotoLayer.src, REDACTED_PII_PLACEHOLDER);
  assert.equal(redactedPhotoLayer.assetId, REDACTED_PII_PLACEHOLDER);

  // update_layer can move/resize PII layer by id WITHOUT overwriting redacted content
  const moved = await mcpCall("update_layer", {
    id: "pii-text",
    x: 240,
    y: 310,
    width: 720,
    height: 110,
    rotation: 0,
    text: "[REDACTED PERSONAL INFO]",
    name: "Attempted Overwrite",
  });
  assert.equal(moved.isError, false);
  assert.equal(moved.structuredContent.piiProtected, true);
  assert.equal(moved.structuredContent.layer.x, 240);
  assert.equal(moved.structuredContent.layer.y, 310);
  assert.equal(moved.structuredContent.layer.text, REDACTED_PII_PLACEHOLDER);

  // Verify DB still holds the original uncorrupted PII text while geometry updated!
  const persisted = (
    await app.inject({ url: `/api/projects/${project.id}`, headers: { "x-test-user": "alice" } })
  ).json();
  const realPiiLayer = persisted.document.layers.find(l => l.id === "pii-text");
  assert.equal(realPiiLayer.x, 240);
  assert.equal(realPiiLayer.y, 310);
  assert.equal(realPiiLayer.width, 720);
  assert.equal(realPiiLayer.text, "Matti Meikäläinen, +358 40 123 4567");
  assert.equal(realPiiLayer.name, "Matti Meikäläinen Phone");

  // add_layer + delete_layer
  const added = await mcpCall("add_layer", {
    id: "ai-banner",
    type: "rectangle",
    x: 0,
    y: 0,
    width: 1920,
    height: 100,
    style: { fill: "#175b4c" },
  });
  assert.equal(added.isError, false);
  assert.equal(added.structuredContent.layer.id, "ai-banner");

  const deleted = await mcpCall("delete_layer", { id: "ai-banner" });
  assert.equal(deleted.isError, false);
  assert.equal(deleted.structuredContent.deletedLayerId, "ai-banner");

  const viewAdded = await mcpCall("add_3d_view", {
    id: "mcp-view",
    name: "MCP 3D",
    x: 100,
    y: 100,
    width: 640,
    height: 360,
  });
  assert.equal(viewAdded.isError, false, JSON.stringify(viewAdded));
  assert.equal(viewAdded.structuredContent.view.id, "mcp-view");
  const worldId = viewAdded.structuredContent.world.id;
  const meshAdded = await mcpCall("add_3d_mesh", {
    worldId,
    id: "mcp-mesh",
    primitive: "sphere",
    position: [2, 1, 0],
    color: "#00ff00",
  });
  assert.equal(meshAdded.isError, false);
  assert.equal(meshAdded.structuredContent.mesh.id, "mcp-mesh");
  const transformed = await mcpCall("update_3d_transform", {
    worldId,
    meshId: "mcp-mesh",
    position: [3, 2, 1],
  });
  assert.deepEqual(transformed.structuredContent.mesh.transform.position, [3, 2, 1]);
  assert.equal(
    transformed.structuredContent.mesh.provenance.createdAt,
    meshAdded.structuredContent.mesh.provenance.createdAt,
  );
  assert.equal(typeof transformed.structuredContent.mesh.provenance.lastModifiedAt, "string");
  const keyed = await mcpCall("set_3d_keyframe", {
    worldId,
    targetType: "mesh",
    targetId: "mcp-mesh",
    property: "rotationY",
    time: 2,
    value: 1.57,
  });
  assert.equal(keyed.structuredContent.keyframe.value, 1.57);
  const invalidKey = await mcpCall("set_3d_keyframe", {
    worldId,
    targetType: "camera",
    targetId: viewAdded.structuredContent.view.cameraId,
    property: "intensity",
    time: 1,
    value: 2,
  });
  assert.equal(invalidKey.isError, true);
  const listed = await mcpCall("list_3d_worlds");
  assert.equal(listed.structuredContent.worlds[0].id, worldId);
  assert.ok(listed.structuredContent.views.some(view => view.id === "mcp-view"));
  const worldProvenance = await mcpCall("get_provenance");
  assert.ok(
    worldProvenance.structuredContent.layers.some(
      layer => layer.layerId === `world:${worldId}` && layer.events.length >= 4,
    ),
  );
  const duplicateMesh = await mcpCall("add_3d_mesh", {
    worldId,
    id: "mcp-mesh",
    primitive: "box",
  });
  assert.equal(duplicateMesh.isError, true);

  // fetch_events (SiEvE + Anno)
  const fetchedEvents = await mcpCall("fetch_events", { from: "2027-02-01", to: "2027-02-28" });
  assert.equal(fetchedEvents.isError, false);
  assert.equal(fetchedEvents.structuredContent.count, 1);
  assert.equal(fetchedEvents.structuredContent.annoEnriched, true);
  assert.equal(fetchedEvents.structuredContent.events[0].holyDayName, "Laskiaissunnuntai");

  // create_event_list_from_template
  const eventListRes = await mcpCall("create_event_list_from_template", {
    templateName: "Monthly Newspaper",
    title: "February Parish Events",
    from: "2027-02-01",
    to: "2027-02-28",
  });
  assert.equal(eventListRes.isError, false);
  assert.equal(eventListRes.structuredContent.eventCount, 1);
  assert.equal(eventListRes.structuredContent.annoEnriched, true);

  // list_sissi_screens + export_png + export_pdf + export_to_sissi + push_to_pigateway + publish_to_sipsi
  const screensRes = await mcpCall("list_sissi_screens");
  assert.equal(screensRes.structuredContent.screens[0].id, "lobby-1");

  const pngRes = await mcpCall("export_png");
  assert.equal(pngRes.structuredContent.ok, true);
  assert.equal(pngRes.structuredContent.mimeType, "image/png");

  const pdfRes = await mcpCall("export_pdf", { bleedMm: 3, colorProfile: "cmyk" });
  assert.equal(pdfRes.structuredContent.ok, true);
  assert.equal(pdfRes.structuredContent.mimeType, "application/pdf");

  const sissiRes = await mcpCall("export_to_sissi", { screenId: "lobby-1", title: "February Events" });
  assert.equal(sissiRes.structuredContent.ok, true);
  assert.equal(sissiRes.structuredContent.sissi.status, "published");

  const piRes = await mcpCall("push_to_pigateway", { useDate: "2027-02-07" });
  assert.equal(piRes.structuredContent.ok, true);
  assert.equal(piRes.structuredContent.task.taskId, "task-42");

  const sipsiRes = await mcpCall("publish_to_sipsi", { title: "February Parish Leaflet" });
  assert.equal(sipsiRes.structuredContent.ok, true);
  assert.equal(sipsiRes.structuredContent.sipsi.id, "sipsi-7");
});

test("Admin AI config persists providers without leaking API keys and enforces admin permissions", async t => {
  const database = new StudioDatabase();
  const config = readConfig({
    STUDIO_ADMIN_USERS: "admin-user",
    OPENAI_API_KEY: "sk-env-secret-key",
  });

  const app = buildApp({
    config,
    database,
    thumbnailStore: new MemoryThumbnailStore(),
    userForRequest: request => {
      const id = request.headers["x-test-user"];
      return id ? { user: { id, name: id } } : undefined;
    },
  });
  t.after(async () => {
    await app.close();
    await database.close();
  });

  // Regular user can read sanitized AI config without seeing API keys
  const readRes = await app.inject({
    url: "/api/ai/config",
    headers: { "x-test-user": "regular-user" },
  });
  assert.equal(readRes.statusCode, 200);
  const readBody = readRes.json();
  assert.equal(readBody.canConfigureAi, false);
  assert.equal(readBody.providers.openai.hasApiKey, true);
  assert.equal(readBody.providers.openai.apiKey, undefined);
  assert.ok(!JSON.stringify(readBody).includes("sk-env-secret-key"), "API key leaked in GET /api/ai/config!");

  // Regular user cannot update admin config
  const forbiddenRes = await app.inject({
    method: "PUT",
    url: "/api/admin/ai/config",
    headers: { "x-test-user": "regular-user" },
    payload: { allowUserProviderToggle: false },
  });
  assert.equal(forbiddenRes.statusCode, 403);

  // Admin can configure all 4 providers & toggle policy
  const updateRes = await app.inject({
    method: "PUT",
    url: "/api/admin/ai/config",
    headers: { "x-test-user": "admin-user" },
    payload: {
      defaultProvider: "claude",
      allowUserProviderToggle: false,
      providers: {
        claude: {
          enabled: true,
          apiKey: "sk-ant-top-secret",
          model: "claude-3-7-sonnet-latest",
        },
        copilot: {
          enabled: true,
          apiKey: "ghu_secret_copilot",
          model: "gpt-4o",
        },
        local: {
          enabled: true,
          baseUrl: "http://localhost:11434",
          protocol: "ollama",
          model: "llama3.2",
        },
      },
    },
  });
  assert.equal(updateRes.statusCode, 200);
  const updated = updateRes.json();
  assert.equal(updated.defaultProvider, "claude");
  assert.equal(updated.allowUserProviderToggle, false);
  assert.equal(updated.providers.claude.enabled, true);
  assert.equal(updated.providers.claude.hasApiKey, true);
  assert.equal(updated.providers.copilot.hasApiKey, true);
  assert.equal(updated.providers.local.enabled, true);
  assert.ok(!JSON.stringify(updated).includes("sk-ant-top-secret"), "Claude API key leaked!");
  assert.ok(!JSON.stringify(updated).includes("ghu_secret_copilot"), "Copilot API key leaked!");

  // Updating without apiKey keeps existing secret
  const updateAgain = await app.inject({
    method: "PUT",
    url: "/api/admin/ai/config",
    headers: { "x-test-user": "admin-user" },
    payload: {
      providers: {
        claude: { model: "claude-sonnet-4-20250514" },
      },
    },
  });
  assert.equal(updateAgain.statusCode, 200);
  assert.equal(updateAgain.json().providers.claude.model, "claude-sonnet-4-20250514");
  assert.equal(updateAgain.json().providers.claude.hasApiKey, true);
});

test("AI Chat executes agentic MCP tool loops across OpenAI, Copilot, Claude, and Local Ollama providers", async t => {
  const database = new StudioDatabase();
  const thumbnailStore = new MemoryThumbnailStore();
  const config = readConfig({
    STUDIO_RENDER_SERVICE_URL: "https://render.example.org",
    STUDIO_VALOPANKKI_URL: "https://valopankki.example.org",
    STUDIO_SISSI_URL: "https://sissi.example.org",
    STUDIO_SIEVE_URL: "https://sieve.example.org",
    STUDIO_ANNO_URL: "https://anno.example.org",
    OPENAI_API_KEY: "sk-openai-test",
    GITHUB_COPILOT_TOKEN: "ghu-copilot-test",
    ANTHROPIC_API_KEY: "sk-claude-test",
    STUDIO_AI_LOCAL_ENABLED: "true",
    STUDIO_AI_LOCAL_BASE_URL: "http://localhost:11434",
  });

  let openaiStep = 0;
  let claudeStep = 0;
  let copilotStep = 0;
  let ollamaStep = 0;

  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;

    // 1. OpenAI: create_event_list_from_template -> export_to_sissi -> reply
    if (href.startsWith("https://api.openai.com/v1/chat/completions")) {
      openaiStep += 1;
      if (openaiStep === 1) {
        return jsonResponse({
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: {
                      name: "create_event_list_from_template",
                      arguments: JSON.stringify({
                        templateName: "Infoscreen 16:9",
                        title: "March Parish Events",
                        from: "2027-03-01",
                        to: "2027-03-31",
                      }),
                    },
                  },
                ],
              },
            },
          ],
        });
      }
      if (openaiStep === 2) {
        return jsonResponse({
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "call_2",
                    type: "function",
                    function: {
                      name: "export_to_sissi",
                      arguments: JSON.stringify({ screenId: "main-screen", title: "March Parish Events" }),
                    },
                  },
                ],
              },
            },
          ],
        });
      }
      return jsonResponse({
        choices: [{ message: { role: "assistant", content: "Created event list and published it to SiSSi." } }],
      });
    }

    // 2. Claude: get_document (PII redacted) -> update_layer (move PII layer) -> reply
    if (href.startsWith("https://api.anthropic.com/v1/messages")) {
      claudeStep += 1;
      if (claudeStep === 1) {
        return jsonResponse({
          content: [{ type: "tool_use", id: "toolu_1", name: "get_document", input: {} }],
        });
      }
      if (claudeStep === 2) {
        // Verify tool_result sent to Claude did NOT contain raw PII
        const serializedReq = JSON.stringify(body);
        assert.ok(!serializedReq.includes("Secret Parishioner"), "Raw PII must never reach Claude!");
        assert.ok(serializedReq.includes(REDACTED_PII_PLACEHOLDER));
        return jsonResponse({
          content: [
            {
              type: "tool_use",
              id: "toolu_2",
              name: "update_layer",
              input: { id: "pii-note", x: 500, y: 400 },
            },
          ],
        });
      }
      return jsonResponse({
        content: [{ type: "text", text: "Moved the protected layer to (500, 400) without accessing its content." }],
      });
    }

    // 3. GitHub Copilot: list_templates -> reply
    if (href.startsWith("https://models.inference.ai.azure.com/chat/completions")) {
      copilotStep += 1;
      if (copilotStep === 1) {
        return jsonResponse({
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "cop_1",
                    type: "function",
                    function: { name: "list_templates", arguments: "{}" },
                  },
                ],
              },
            },
          ],
        });
      }
      return jsonResponse({
        choices: [{ message: { role: "assistant", content: "Listed all parish templates via Copilot." } }],
      });
    }

    // 4. Local Ollama: add_layer -> reply
    if (href.startsWith("http://localhost:11434/api/chat")) {
      ollamaStep += 1;
      if (ollamaStep === 1) {
        return jsonResponse({
          message: {
            role: "assistant",
            content: "",
            tool_calls: [
              {
                function: {
                  name: "add_layer",
                  arguments: {
                    id: "ollama-badge",
                    type: "text",
                    x: 40,
                    y: 40,
                    width: 300,
                    height: 60,
                    text: "Added by Local Ollama",
                  },
                },
              },
            ],
          },
        });
      }
      return jsonResponse({
        message: { role: "assistant", content: "Added a text badge using local Ollama." },
      });
    }

    // Studio external connectors
    if (href.startsWith("https://sieve.example.org/api/v1/events")) {
      return jsonResponse({
        events: [{ id: "e-mar-1", date: "2027-03-14", time: "18:00", title: "Evening Vespers", venue: "Chapel" }],
      });
    }
    if (href.startsWith("https://anno.example.org/api/v1/date/2027-03-14")) {
      return jsonResponse({ date: "2027-03-14", holyDayName: "3. paastonajan sunnuntai", liturgicalColor: "violet" });
    }
    if (href.startsWith("https://render.example.org/render")) {
      return binaryResponse(Buffer.from("PNG"), "image/png");
    }
    if (href.startsWith("https://valopankki.example.org/api/v1/assets")) {
      return jsonResponse({ originalDownloadUrl: "https://valopankki.example.org/media/events.png" });
    }
    if (href.startsWith("https://sissi.example.org/api/v1/push")) {
      return jsonResponse({ id: "sissi-pub-1", status: "ok" });
    }
    throw new Error(`Unhandled fetch URL in AI chat test: ${href}`);
  };

  const app = buildApp({
    config,
    database,
    thumbnailStore,
    fetchImpl,
    userForRequest: () => ({ user: { id: "alice", name: "Alice" }, tokens: { accessToken: "tunnus-token" } }),
  });
  t.after(async () => {
    await app.close();
    await database.close();
  });

  // Create active project with a PII layer
  const project = (
    await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: {
        name: "Active Design",
        category: "Infoscreen",
        document: {
          width: 1920,
          height: 1080,
          background: "#18322b",
          layers: [
            {
              id: "pii-note",
              name: "Pastoral Contact",
              type: "text",
              x: 50,
              y: 50,
              width: 400,
              height: 80,
              text: "Secret Parishioner Contact",
              personalInfo: { marked: true },
            },
          ],
        },
      },
    })
  ).json();

  // 1. Test Claude provider (inspect redacted PII + move PII layer)
  const claudeRes = await app.inject({
    method: "POST",
    url: "/api/ai/chat",
    payload: {
      projectId: project.id,
      provider: "claude",
      messages: [{ role: "user", content: "Move the protected layer to x=500, y=400" }],
    },
  });
  assert.equal(claudeRes.statusCode, 200);
  const claudeData = claudeRes.json();
  assert.equal(claudeData.provider, "claude");
  assert.equal(claudeData.toolCalls.length, 2);
  assert.equal(claudeData.toolCalls[0].name, "get_document");
  assert.equal(claudeData.toolCalls[1].name, "update_layer");
  const movedLayer = claudeData.updatedProject.document.layers.find(l => l.id === "pii-note");
  assert.equal(movedLayer.x, 500);
  assert.equal(movedLayer.y, 400);
  assert.equal(movedLayer.text, "Secret Parishioner Contact");

  // 2. Test OpenAI provider (create event list from template + export to SiSSi)
  const openaiRes = await app.inject({
    method: "POST",
    url: "/api/ai/chat",
    payload: {
      projectId: project.id,
      provider: "openai",
      messages: [{ role: "user", content: "Create March event list per Infoscreen 16:9 and export to SiSSi" }],
    },
  });
  assert.equal(openaiRes.statusCode, 200);
  const openaiData = openaiRes.json();
  assert.equal(openaiData.provider, "openai");
  assert.deepEqual(
    openaiData.toolCalls.map(c => c.name),
    ["create_event_list_from_template", "export_to_sissi"],
  );
  assert.ok(openaiData.updatedProject.document.layers.some(l => l.type === "event-list"));
  assert.equal(openaiData.exports.length, 1);
  assert.equal(openaiData.exports[0].kind, "sissi");

  // 3. Test GitHub Copilot provider
  const copilotRes = await app.inject({
    method: "POST",
    url: "/api/ai/chat",
    payload: {
      projectId: project.id,
      provider: "copilot",
      messages: [{ role: "user", content: "What templates do we have?" }],
    },
  });
  assert.equal(copilotRes.statusCode, 200);
  assert.equal(copilotRes.json().provider, "copilot");
  assert.equal(copilotRes.json().toolCalls[0].name, "list_templates");

  // 4. Test Local Ollama provider
  const localRes = await app.inject({
    method: "POST",
    url: "/api/ai/chat",
    payload: {
      projectId: project.id,
      provider: "local",
      messages: [{ role: "user", content: "Add a badge" }],
    },
  });
  assert.equal(localRes.statusCode, 200);
  const localData = localRes.json();
  assert.equal(localData.provider, "local");
  assert.ok(localData.updatedProject.document.layers.some(l => l.id === "ollama-badge"));

  // 5. Disabling allowUserProviderToggle blocks switching away from defaultProvider
  await app.inject({
    method: "PUT",
    url: "/api/admin/ai/config",
    payload: { defaultProvider: "openai", allowUserProviderToggle: false },
  });
  const blockedSwitch = await app.inject({
    method: "POST",
    url: "/api/ai/chat",
    payload: {
      projectId: project.id,
      provider: "claude",
      messages: [{ role: "user", content: "Hello" }],
    },
  });
  assert.equal(blockedSwitch.statusCode, 403);
});

test("Speech-to-text endpoint enforces auth, handles unconfigured state, and forwards audio to liturgos-auditor", async t => {
  const database = new StudioDatabase();
  const thumbnailStore = new MemoryThumbnailStore();

  const unconfiguredApp = buildApp({
    config: readConfig({}),
    database,
    thumbnailStore,
    userForRequest: request => {
      const id = request.headers["x-test-user"];
      return id ? { user: { id, name: id } } : undefined;
    },
  });
  t.after(async () => {
    await unconfiguredApp.close();
  });

  // 1. Unauthenticated request rejected with 401
  const unauthRes = await unconfiguredApp.inject({
    method: "POST",
    url: "/api/ai/transcribe",
    payload: { audioBase64: Buffer.from("RIFF").toString("base64") },
  });
  assert.equal(unauthRes.statusCode, 401);

  // 2. GET /api/ai/config reports sttEnabled: false when STUDIO_STT_URL is unset
  const unconfiguredCfg = await unconfiguredApp.inject({
    url: "/api/ai/config",
    headers: { "x-test-user": "alice" },
  });
  assert.equal(unconfiguredCfg.statusCode, 200);
  assert.equal(unconfiguredCfg.json().sttEnabled, false);
  assert.equal(unconfiguredCfg.json().sttLanguage, "fi");

  // 3. POST /api/ai/transcribe returns 503 when STUDIO_STT_URL is unset
  const unavailableRes = await unconfiguredApp.inject({
    method: "POST",
    url: "/api/ai/transcribe",
    headers: { "x-test-user": "alice" },
    payload: { audioBase64: Buffer.from("RIFF").toString("base64") },
  });
  assert.equal(unavailableRes.statusCode, 503);

  // 4. Configured liturgos-auditor forwarding
  const sttRequests = [];
  const configuredApp = buildApp({
    config: readConfig({
      STUDIO_STT_URL: "https://auditor.example.org/",
      STUDIO_STT_API_KEY: "auditor-secret-key",
      STUDIO_STT_LANGUAGE: "fi",
    }),
    database,
    thumbnailStore,
    fetchImpl: async (url, init = {}) => {
      const href = String(url);
      if (href === "https://auditor.example.org/v1/audio/transcriptions") {
        const form = init.body;
        assert.ok(form instanceof FormData, "Expected FormData body");
        const uploadedFile = form.get("file");
        assert.ok(uploadedFile instanceof Blob, "Expected Blob file field");
        sttRequests.push({
          href,
          method: init.method,
          authorization: init.headers?.authorization,
          language: form.get("language"),
          filename: uploadedFile.name,
          mimeType: uploadedFile.type,
          byteLength: uploadedFile.size,
        });
        return jsonResponse({
          text: "Lisää sunnuntain jumalanpalvelus etusivulle",
          language: "fi",
        });
      }
      throw new Error(`Unexpected fetch URL in STT test: ${href}`);
    },
    userForRequest: request => {
      const id = request.headers["x-test-user"];
      return id ? { user: { id, name: id } } : undefined;
    },
  });
  t.after(async () => {
    await configuredApp.close();
    await database.close();
  });

  const configuredCfg = await configuredApp.inject({
    url: "/api/ai/config",
    headers: { "x-test-user": "alice" },
  });
  assert.equal(configuredCfg.statusCode, 200);
  assert.equal(configuredCfg.json().sttEnabled, true);
  assert.equal(configuredCfg.json().sttLanguage, "fi");

  // Missing audio returns 400
  const missingAudioRes = await configuredApp.inject({
    method: "POST",
    url: "/api/ai/transcribe",
    headers: { "x-test-user": "alice" },
    payload: { audioBase64: "" },
  });
  assert.equal(missingAudioRes.statusCode, 400);

  // Valid audio is forwarded to /v1/audio/transcriptions with Bearer auth and language=fi
  const audioBytes = Buffer.from("WEBM-TEST-AUDIO-BYTES");
  const okRes = await configuredApp.inject({
    method: "POST",
    url: "/api/ai/transcribe",
    headers: { "x-test-user": "alice" },
    payload: {
      audioBase64: audioBytes.toString("base64"),
      mimeType: "audio/webm",
    },
  });
  assert.equal(okRes.statusCode, 200);
  assert.deepEqual(okRes.json(), {
    text: "Lisää sunnuntain jumalanpalvelus etusivulle",
    language: "fi",
  });
  assert.equal(sttRequests.length, 1);
  assert.equal(sttRequests[0].method, "POST");
  assert.equal(sttRequests[0].authorization, "Bearer auditor-secret-key");
  assert.equal(sttRequests[0].language, "fi");
  assert.equal(sttRequests[0].filename, "recording.webm");
  assert.equal(sttRequests[0].byteLength, audioBytes.length);
});
