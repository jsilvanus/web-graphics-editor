import { describe, expect, it } from "vitest";
import {
  buildC2PAProvenanceManifest,
  canonicalizeLayerContent,
  hashLayerContent,
  summarizeDocumentProvenance,
  summarizeLayerProvenance,
  upsertActor,
  type LayerProvenanceRecord,
} from "./provenance";
import { deserializeWegra, serializeWegra } from "./wegra";
import { createHistory, appendHistory } from "./history/store";
import type { GraphicsDocument, Layer } from "./types";

describe("provenance helpers", () => {
  it("normalizes line endings and ignores layer.provenance when hashing", async () => {
    const a: Layer = {
      id: "t1",
      type: "text",
      x: 10,
      y: 20,
      width: 200,
      height: 50,
      text: "Hello\r\nWorld  ",
    };
    const b: Layer = {
      ...a,
      text: "Hello\nWorld",
      provenance: { source: "ai", aiProvider: "openai", reviewStatus: "unreviewed" },
    };
    expect(canonicalizeLayerContent(a)).toBe(canonicalizeLayerContent(b));
    expect(await hashLayerContent(a)).toBe(await hashLayerContent(b));
  });

  it("summarizes AI content percentage, review status, and C2PA manifest", () => {
    const doc: GraphicsDocument = {
      width: 1080,
      height: 1080,
      background: "#ffffff",
      layers: [
        { id: "bg", type: "rectangle", x: 0, y: 0, width: 1080, height: 1080 },
        { id: "title", type: "text", x: 40, y: 40, width: 500, height: 80, text: "Event" },
      ],
    };
    const records: LayerProvenanceRecord[] = [
      {
        layerId: "bg",
        layerType: "rectangle",
        events: [
          {
            layerId: "bg",
            eventType: "human-created",
            source: "user",
            contentHash: "a".repeat(64),
            contentHashAlgorithm: "sha256",
            actorId: "human:u1",
            timestamp: 1000,
          },
        ],
      },
      {
        layerId: "title",
        layerType: "text",
        events: [
          {
            layerId: "title",
            eventType: "ai-generation",
            source: "ai",
            contentHash: "b".repeat(64),
            contentHashAlgorithm: "sha256",
            actorId: "ai:openai:gpt-4o",
            aiProvider: "openai",
            aiModel: "gpt-4o",
            timestamp: 2000,
          },
        ],
      },
    ];
    const summary = summarizeDocumentProvenance(doc, records);
    expect(summary.totalLayers).toBe(2);
    expect(summary.aiGeneratedLayers).toBe(1);
    expect(summary.aiUnreviewedLayers).toBe(1);
    expect(summary.aiContentPercentage).toBe(50);

    const manifest = buildC2PAProvenanceManifest({
      document: doc,
      documentHash: "c".repeat(64),
      records,
    });
    expect(manifest.format).toBe("wegra-provenance-c2pa");
    expect(manifest.layers[1].primaryAction).toBe("c2pa.generated");
    expect(manifest.layers[1].digitalSourceType).toContain("trainedAlgorithmicMedia");

    const accepted: LayerProvenanceRecord = {
      ...records[1],
      events: [
        ...records[1].events,
        {
          layerId: "title",
          eventType: "human-acceptance",
          source: "user",
          contentHash: "b".repeat(64),
          previousHash: "b".repeat(64),
          contentHashAlgorithm: "sha256",
          actorId: "human:u1",
          reviewedBy: "u1",
          reviewedAt: "2026-12-27T00:00:00.000Z",
          timestamp: 3000,
        },
      ],
    };
    const s = summarizeLayerProvenance(accepted);
    expect(s.reviewStatus).toBe("accepted");
    expect(s.hashChainValid).toBe(true);
  });

  it("round-trips history, actors, and C2PA provenance manifest in .wegra", async () => {
    const doc: GraphicsDocument = {
      width: 800,
      height: 600,
      background: "#ffffff",
      layers: [{ id: "l1", type: "text", x: 10, y: 10, width: 100, height: 40, text: "Hi" }],
    };
    const { actorId, vocabulary } = upsertActor(undefined, {
      type: "human",
      userId: "user-1",
      name: "Anna",
    });
    const history = appendHistory(
      createHistory(doc),
      doc,
      { type: "set-layer-property", layerId: "l1", property: "text", from: "Old", to: "Hi" },
      actorId,
      "Edit text",
      undefined,
      { actorType: "human" },
    );
    const provenance = buildC2PAProvenanceManifest({
      document: doc,
      documentHash: "d".repeat(64),
      records: [],
      actors: vocabulary,
    });
    const bytes = await serializeWegra({ document: doc, history, actors: vocabulary, provenance });
    const parsed = deserializeWegra(bytes);
    expect(parsed.history?.entries).toHaveLength(1);
    expect(parsed.actors?.actors[actorId]?.pseudonym).toBe("Anna");
    expect(parsed.provenance?.format).toBe("wegra-provenance-c2pa");
  });
});
