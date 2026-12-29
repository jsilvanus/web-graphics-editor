import { afterEach, describe, expect, it } from "vitest";
import { createBoxMesh } from "./3d-primitives";
import { deserializeWegra3D, serializeWegra3D } from "./wegra3d";
import { readWegraZip } from "./wegra";
import type { Graphics3DWorld, GraphicsAsset } from "./types";
import type { WorldHistory } from "./history/worldOperations";

const world = (): Graphics3DWorld => ({
  id: "world/portable",
  name: "Portable world",
  meshes: [
    {
      ...createBoxMesh("mesh"),
      materialSlots: ["paint"],
      geometry: {
        ...createBoxMesh("mesh").geometry,
        faceMaterials: Array.from({ length: 12 }, () => 0),
      },
    },
  ],
  materials: [{ id: "paint", name: "Paint", textureAssetId: "texture" }],
  cameras: [
    {
      id: "camera",
      position: [0, 1, 5],
      rotation: [0, 0, 0],
      projection: "perspective",
      fov: 45,
    },
  ],
  lights: [{ id: "key", type: "directional", intensity: 2 }],
  timeline: {
    duration: 4,
    tracks: [
      {
        id: "track",
        targetType: "mesh",
        targetId: "mesh",
        property: "rotationY",
        keyframes: [
          { id: "a", time: 0, value: 0 },
          { id: "b", time: 4, value: 360 },
        ],
      },
    ],
  },
  provenance: { source: "generated", createdBy: "test" },
});

const asset = (): GraphicsAsset => ({
  id: "texture",
  name: "Texture",
  type: "image",
  mimeType: "text/plain",
  url: "data:text/plain;base64,dGV4dHVyZQ==",
});

const history: WorldHistory = {
  worldId: "world/portable",
  entries: [
    {
      id: "operation-1",
      timestamp: 1,
      actor: "editor",
      label: "Rotate mesh",
      operation: {
        type: "set-mesh-transform",
        meshId: "mesh",
        from: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        to: { position: [0, 0, 0], rotation: [0, 1, 0], scale: [1, 1, 1] },
      },
    },
  ],
};

describe("WEGRA3D serialization", () => {
  const urls: string[] = [];
  afterEach(() => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
  });

  it("round-trips world resources, assets, history, and provenance", async () => {
    const bytes = await serializeWegra3D({
      world: world(),
      assets: [asset()],
      history,
      provenance: { source: "portable" },
    });
    const files = readWegraZip(bytes);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        "manifest.json",
        "world.json",
        "objects/mesh.json",
        "materials/paint.json",
        "cameras/camera.json",
        "lights/key.json",
        "assets/payloads/texture",
        "assets/index.json",
        "history/operations.jsonl",
        "provenance/provenance.json",
      ]),
    );
    const restored = deserializeWegra3D(bytes);
    if (restored.assets?.[0].url.startsWith("blob:")) urls.push(restored.assets[0].url);
    expect(restored.world).toEqual(world());
    expect(restored.assets?.[0]).toMatchObject({ id: "texture", name: "Texture" });
    expect(restored.history).toEqual(history);
    expect(restored.provenance).toEqual({ source: "portable" });
  });

  it("is canonical and orders package paths deterministically", async () => {
    const project = { world: world(), assets: [asset()] };
    const first = await serializeWegra3D(project);
    const second = await serializeWegra3D(project);
    expect(first).toEqual(second);
    expect(Object.keys(readWegraZip(first))).toEqual(
      Object.keys(readWegraZip(first)).sort((a, b) => a.localeCompare(b)),
    );
  });

  it("reserves assets/index.json for metadata", async () => {
    const colliding = {
      id: "index.json",
      name: "Index-like asset",
      type: "other" as const,
      url: "data:text/plain;base64,Y29sbGlzaW9u",
    };
    const bytes = await serializeWegra3D({ world: world(), assets: [colliding] });
    const files = readWegraZip(bytes);
    expect(new TextDecoder().decode(files["assets/payloads/index.json"])).toBe("collision");
    expect(() => JSON.parse(new TextDecoder().decode(files["assets/index.json"]))).not.toThrow();
  });
});
