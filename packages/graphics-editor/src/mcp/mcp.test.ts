import { describe, expect, it } from "vitest";
import type { GraphicsDocument } from "../types";
import {
  REDACTED_PII_PLACEHOLDER,
  createMcpToolExecutor,
  redactDocumentForAi,
  redactLayerForAi,
} from "./index";

describe("MCP tool executor and PII redaction", () => {
  it("redacts personalInfo-marked layers while preserving geometry for AI layout edits", () => {
    const doc: GraphicsDocument = {
      width: 1920,
      height: 1080,
      background: "#ffffff",
      layers: [
        {
          id: "pub-1",
          name: "Heading",
          type: "text",
          x: 10,
          y: 20,
          width: 400,
          height: 80,
          text: "Public heading",
        },
        {
          id: "pii-1",
          name: "Member Name",
          type: "text",
          x: 100,
          y: 200,
          width: 500,
          height: 100,
          rotation: 12,
          text: "Sanna Salainen 040-1112222",
          textRuns: [{ text: "Sanna Salainen" }],
          personalInfo: { marked: true, reason: "Phone number" },
        } as GraphicsDocument["layers"][number],
      ],
    };

    const redacted = redactDocumentForAi(doc);
    const pub = redacted.layers[0];
    const pii = redacted.layers[1] as unknown as Record<string, unknown>;

    expect(pub.text).toBe("Public heading");
    expect(pii.id).toBe("pii-1");
    expect(pii.type).toBe("text");
    expect(pii.x).toBe(100);
    expect(pii.y).toBe(200);
    expect(pii.width).toBe(500);
    expect(pii.height).toBe(100);
    expect(pii.rotation).toBe(12);
    expect(pii.name).toBe(REDACTED_PII_PLACEHOLDER);
    expect(pii.text).toBe(REDACTED_PII_PLACEHOLDER);
    expect(pii.textRuns).toBe(REDACTED_PII_PLACEHOLDER);
    expect((pii.personalInfo as { marked?: boolean }).marked).toBe(true);

    const single = redactLayerForAi(doc.layers[1]);
    expect(single.text).toBe(REDACTED_PII_PLACEHOLDER);
  });

  it("handles JSON-RPC tools/list and update_layer without overwriting PII content", async () => {
    let project = {
      id: "proj-1",
      name: "Test Poster",
      category: "Poster / Leaflet",
      revision: 1,
      document: {
        width: 1000,
        height: 1000,
        layers: [
          {
            id: "pii-box",
            name: "Private info",
            type: "text" as const,
            x: 50,
            y: 50,
            width: 300,
            height: 80,
            text: "Confidential address",
            personalInfo: { marked: true },
          },
        ],
      } as GraphicsDocument,
    };

    const executor = createMcpToolExecutor({
      activeProjectId: project.id,
      getProject: async () => project,
      saveProjectDocument: async (_id, document) => {
        project = { ...project, document, revision: project.revision + 1 };
        return project;
      },
      createProject: async input => ({ id: "new-1", ...input, revision: 1 }),
      listTemplates: async () => [],
      getTemplate: async () => undefined,
    });

    const listResp = await executor.handleJsonRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect((listResp.result as { tools: unknown[] }).tools.length).toBeGreaterThanOrEqual(14);

    const updateResp = await executor.handleJsonRpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "update_layer",
        arguments: { id: "pii-box", x: 180, y: 220, text: "HACKED" },
      },
    });
    const callRes = updateResp.result as {
      isError: boolean;
      structuredContent: { layer: Record<string, unknown> };
    };
    expect(callRes.isError).toBe(false);
    expect(callRes.structuredContent.layer.x).toBe(180);
    expect(callRes.structuredContent.layer.text).toBe(REDACTED_PII_PLACEHOLDER);
    expect(project.document.layers[0].x).toBe(180);
    expect(project.document.layers[0].text).toBe("Confidential address");
  });

  it("redacts videoAssetId assets referenced by personalInfo-marked video layers", () => {
    const doc: GraphicsDocument = {
      width: 1920,
      height: 1080,
      assets: [
        {
          id: "video-pii-1",
          type: "video",
          name: "Confirmand interview.mp4",
          url: "https://private.example.invalid/confirmand.mp4",
        },
        {
          id: "video-pub-1",
          type: "video",
          name: "Church bells.mp4",
          url: "https://public.example.invalid/bells.mp4",
        },
      ],
      layers: [
        {
          id: "vid-1",
          name: "Matti interview",
          type: "video",
          x: 0,
          y: 0,
          width: 640,
          height: 360,
          videoAssetId: "video-pii-1",
          personalInfo: { marked: true, category: "face" },
        },
        {
          id: "vid-2",
          name: "Bells",
          type: "video",
          x: 0,
          y: 400,
          width: 640,
          height: 360,
          videoAssetId: "video-pub-1",
        },
      ],
    };

    const redacted = redactDocumentForAi(doc);
    const piiAsset = redacted.assets?.find(a => a.id === "video-pii-1");
    const pubAsset = redacted.assets?.find(a => a.id === "video-pub-1");

    expect(piiAsset?.name).toBe(REDACTED_PII_PLACEHOLDER);
    expect(piiAsset?.url).toBe(REDACTED_PII_PLACEHOLDER);
    expect(pubAsset?.name).toBe("Church bells.mp4");
    expect(pubAsset?.url).toBe("https://public.example.invalid/bells.mp4");
  });
});
