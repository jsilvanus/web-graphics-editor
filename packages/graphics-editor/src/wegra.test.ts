import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  deserializeWegra,
  migrateWegraManifest,
  serializeWegra,
  WEGRA_VERSION,
  readWegraZip,
} from "./wegra";
import { baseDocument } from "./test-fixtures";
import { createBoxMesh } from "./3d-primitives";

const legacyV1Fixture =
  "UEsDBBQAAAAAAOmiKV15IlJQVwAAAFcAAAANAAAAZG9jdW1lbnQuanNvbnsiaWQiOiJsZWdhY3ktdjEiLCJ3aWR0aCI6MTAwLCJoZWlnaHQiOjEwMCwiYmFja2dyb3VuZCI6IiNmZmYiLCJsYXllcnMiOltdLCJhc3NldHMiOltdfVBLAwQUAAAAAADpoildxkccAXsAAAB7AAAADQAAAG1hbmlmZXN0Lmpzb257ImZvcm1hdCI6IndlZ3JhIiwidmVyc2lvbiI6MSwiZG9jdW1lbnQiOiJkb2N1bWVudC5qc29uIiwiaGlzdG9yeSI6ZmFsc2UsInByb3ZlbmFuY2UiOiJwcm92ZW5hbmNlL2FjdG9ycy5qc29uIiwiYXNzZXRzIjpbXX1QSwMEFAAAAAAA6aIpXcBBGpcNAAAADQAAABYAAABwcm92ZW5hbmNlL2FjdG9ycy5qc29ueyJhY3RvcnMiOnt9fVBLAQIUAxQAAAAAAOmiKV15IlJQVwAAAFcAAAANAAAAAAAAAAAAAACAAQAAAABkb2N1bWVudC5qc29uUEsBAhQDFAAAAAAA6aIpXcZHHAF7AAAAewAAAA0AAAAAAAAAAAAAAIABggAAAG1hbmlmZXN0Lmpzb25QSwECFAMUAAAAAADpoildwEEalw0AAAANAAAAFgAAAAAAAAAAAAAAgAEoAQAAcHJvdmVuYW5jZS9hY3RvcnMuanNvblBLBQYAAAAAAwADALoAAABpAQAAAAA=";

function fixtureBytes() {
  return Uint8Array.from(atob(legacyV1Fixture), c => c.charCodeAt(0));
}

describe("WEGRA serialization", () => {
  it("canonicalizes object keys recursively while preserving array order", () => {
    expect(
      canonicalJson({
        z: 1,
        a: { d: 2, b: 1 },
        items: [
          { z: 0, a: 1 },
          { b: 2, a: 3 },
        ],
      }),
    ).toBe('{"a":{"b":1,"d":2},"items":[{"a":1,"z":0},{"a":3,"b":2}],"z":1}');
  });

  it("rejects non-finite values", () => {
    expect(() => canonicalJson({ value: NaN })).toThrow("non-finite");
    expect(() => canonicalJson({ value: Infinity })).toThrow("non-finite");
  });

  it("migrates a v1 manifest to the current version", () => {
    const manifest = migrateWegraManifest({
      format: "wegra",
      version: 1,
      document: "document.json",
      history: true,
      provenance: "provenance/actors.json",
      assets: ["assets/b", "assets/a", "assets/a"],
    });
    expect(manifest.version).toBe(WEGRA_VERSION);
    expect(manifest.assets).toEqual(["assets/a", "assets/a", "assets/b"]);
    expect(manifest.document).toBe("document.json");
  });

  it("rejects future versions", () => {
    expect(() => migrateWegraManifest({ format: "wegra", version: WEGRA_VERSION + 1 })).toThrow(
      "Unsupported WEGRA version",
    );
  });

  it("loads a real legacy v1 package fixture and migrates it on re-save", async () => {
    const legacy = deserializeWegra(fixtureBytes());
    // The v1 fixture carries a document id, which is not part of the current model.
    expect((legacy.document as { id?: string }).id).toBe("legacy-v1");
    const migrated = await serializeWegra(legacy);
    const reopened = deserializeWegra(migrated);
    expect(reopened.document).toEqual(legacy.document);
    expect(reopened.actors).toEqual(legacy.actors);
    expect(migrated).toEqual(await serializeWegra(reopened));
  });

  it("produces byte-identical packages for the same document", async () => {
    const project = { document: baseDocument() };
    const a = await serializeWegra(project);
    const b = await serializeWegra(project);
    expect(a).toEqual(b);
  });

  it("embeds v3 worlds under worlds3d and round-trips their histories", async () => {
    const document = baseDocument();
    document.worlds3d = [
      {
        id: "world-embedded",
        meshes: [createBoxMesh("box")],
        cameras: [
          {
            id: "camera",
            position: [0, 0, 5],
            rotation: [0, 0, 0],
            projection: "perspective",
          },
        ],
      },
    ];
    const history = {
      worldId: "world-embedded",
      entries: [
        {
          id: "op",
          timestamp: 1,
          actor: "editor",
          label: "Add mesh",
          operation: { type: "add-mesh", mesh: document.worlds3d[0].meshes[0] },
        },
      ],
    } as const;
    const bytes = await serializeWegra({ document, worldHistories: [history] as never });
    const files = readWegraZip(bytes);
    expect(JSON.parse(new TextDecoder().decode(files["manifest.json"])).worlds3d).toEqual([
      "worlds3d/world-embedded/",
    ]);
    expect(files["worlds3d/world-embedded/objects/box.json"]).toBeDefined();
    const restored = deserializeWegra(bytes);
    expect(restored.document.worlds3d).toEqual(document.worlds3d);
    expect(restored.worldHistories).toEqual([history]);
    expect("worlds3d" in JSON.parse(new TextDecoder().decode(files["document.json"]))).toBe(false);
  });

  it("preserves semantic 3D world order in v3 manifests", async () => {
    const document = baseDocument();
    document.worlds3d = [
      {
        id: "z",
        meshes: [],
        cameras: [{ id: "z-camera", position: [0, 0, 0], rotation: [0, 0, 0], projection: "perspective" }],
      },
      {
        id: "a",
        meshes: [],
        cameras: [{ id: "a-camera", position: [0, 0, 0], rotation: [0, 0, 0], projection: "perspective" }],
      },
    ];
    const restored = deserializeWegra(await serializeWegra({ document }));
    expect(restored.document.worlds3d?.map(world => world.id)).toEqual(["z", "a"]);
  });
});
