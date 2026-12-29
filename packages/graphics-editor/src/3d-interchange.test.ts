import { describe, expect, it } from "vitest";
import { createBoxMesh } from "./3d-primitives";
import { export3DWorld, import3DWorldDetailed } from "./3d-interchange";
import type { Graphics3DWorld } from "./types";

const world = (): Graphics3DWorld => {
  const mesh = createBoxMesh("box", 2, 2, 2, {
    position: [1, 2, 3],
    rotation: [0.1, 0.2, 0.3],
    scale: [1.5, 0.5, 2],
  });
  mesh.materialSlots = ["red", "blue"];
  mesh.geometry.faceMaterials = Array.from({ length: 12 }, (_, index) => (index < 6 ? 0 : 1));
  return {
    id: "world",
    name: "Interchange world",
    meshes: [mesh],
    materials: [
      { id: "red", name: "Red", color: "#ff0000", roughness: 0.3 },
      { id: "blue", name: "Blue", color: "#0000ff", metalness: 0.4 },
    ],
    cameras: [
      {
        id: "camera",
        name: "Main",
        position: [4, 3, 8],
        rotation: [0.1, 0.2, 0],
        projection: "perspective",
        fov: 42,
        near: 0.2,
        far: 500,
      },
    ],
    lights: [
      {
        id: "key",
        type: "point",
        position: [2, 5, 4],
        rotation: [0.1, 0.2, 0],
        color: "#fff0e0",
        intensity: 3,
        distance: 20,
      },
    ],
    timeline: {
      duration: 4,
      loop: true,
      tracks: [
        {
          id: "mesh-y",
          targetType: "mesh",
          targetId: "box",
          property: "rotationY",
          keyframes: [
            { id: "start", time: 0, value: 0 },
            { id: "end", time: 4, value: 6.28 },
          ],
        },
        {
          id: "light-intensity",
          targetType: "light",
          targetId: "key",
          property: "intensity",
          keyframes: [
            { id: "low", time: 0, value: 1 },
            { id: "high", time: 4, value: 5 },
          ],
        },
      ],
    },
    provenance: { source: "generated", createdBy: "test" },
  };
};

describe("3D glTF/GLB interchange", () => {
  it("round-trips meshes, material groups, cameras, lights, and WEGRA animation", async () => {
    const exported = await export3DWorld(world(), true);
    expect(exported.data).toBeInstanceOf(ArrayBuffer);
    const imported = await import3DWorldDetailed(exported.data as ArrayBuffer, "imported");
    expect(imported.world.id).toBe("world");
    expect(imported.world.meshes[0].transform.position).toEqual([1, 2, 3]);
    expect(imported.world.meshes[0].materialSlots).toHaveLength(2);
    expect(imported.world.meshes[0].geometry.faceMaterials).toEqual(expect.arrayContaining([0, 1]));
    expect(imported.world.materials).toHaveLength(2);
    expect(imported.world.materials?.every(material => material.smoothShading)).toBe(true);
    expect(imported.world.cameras[0]).toMatchObject({
      id: "camera",
      fov: 42,
      near: 0.2,
      far: 500,
    });
    expect(imported.world.lights?.[0]).toMatchObject({
      id: "key",
      type: "point",
      intensity: 3,
      distance: 20,
    });
    expect(imported.world.timeline).toEqual(world().timeline);
    expect(imported.world.provenance).toEqual(world().provenance);
    expect(imported.warnings).toEqual([]);
  });

  it("reports unsupported ambient lights instead of silently dropping them", async () => {
    const source = world();
    source.lights = [{ id: "ambient", type: "ambient", intensity: 0.5 }];
    const exported = await export3DWorld(source, true);
    expect(exported.warnings).toContain('Ambient light "ambient" is editor-only in glTF.');
  });

  it("preserves hidden meshes and rejects external-resource glTF clearly", async () => {
    const source = world();
    source.meshes[0].visible = false;
    const exported = await export3DWorld(source, true);
    const imported = await import3DWorldDetailed(exported.data as ArrayBuffer, "imported");
    expect(imported.world.meshes).toHaveLength(1);
    expect(imported.world.meshes[0].visible).toBe(false);
    await expect(
      import3DWorldDetailed(
        JSON.stringify({
          asset: { version: "2.0" },
          buffers: [{ uri: "model.bin", byteLength: 4 }],
        }),
        "external",
      ),
    ).rejects.toThrow("external buffers or images");
  });

  it("remaps standard glTF animation names to imported node IDs", async () => {
    const exported = await export3DWorld(world(), true);
    const standard = stripWegraExtras(exported.data as ArrayBuffer);
    const imported = await import3DWorldDetailed(standard, "standard");
    const animatedId = imported.world.meshes[0].id;
    expect(
      imported.world.timeline?.tracks.some(
        track => track.targetType === "mesh" && track.targetId === animatedId,
      ),
    ).toBe(true);
  });

  it("samples ancestor animations into flattened descendant mesh tracks", async () => {
    const exported = await export3DWorld(world(), true);
    const imported = await import3DWorldDetailed(
      stripWegraExtras(exported.data as ArrayBuffer, true),
      "hierarchy",
    );
    const animatedId = imported.world.meshes[0].id;
    expect(
      imported.world.timeline?.tracks.some(
        track => track.targetType === "mesh" && track.targetId === animatedId,
      ),
    ).toBe(true);
  });
});

function stripWegraExtras(glb: ArrayBuffer, wrapAnimatedRoot = false): ArrayBuffer {
  const view = new DataView(glb);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength))) as {
    scenes?: Array<{
      extras?: Record<string, unknown>;
      nodes?: number[];
    }>;
    nodes?: Array<{
      extras?: Record<string, unknown>;
      name?: string;
      children?: number[];
    }>;
    animations?: Array<{
      channels: Array<{ target: { node?: number } }>;
    }>;
  };
  for (const scene of json.scenes ?? []) if (scene.extras) delete scene.extras.wegraTimeline;
  for (const node of json.nodes ?? []) if (node.extras) delete node.extras.graphics3DId;
  if (wrapAnimatedRoot && json.nodes?.length && json.scenes?.length) {
    const meshIndex = json.scenes[0].nodes?.find(
      index => json.nodes![index].extras?.wegraMaterialSlots !== undefined,
    );
    if (meshIndex !== undefined) {
      const parentIndex = json.nodes.length;
      json.nodes.push({ name: "animated-parent", children: [meshIndex] });
      json.scenes[0].nodes = [
        ...(json.scenes[0].nodes ?? []).filter(index => index !== meshIndex),
        parentIndex,
      ];
      for (const animation of json.animations ?? [])
        for (const channel of animation.channels)
          if (channel.target.node === meshIndex) channel.target.node = parentIndex;
    }
  }
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedLength = Math.ceil(jsonBytes.length / 4) * 4;
  const binary = new Uint8Array(glb, 20 + jsonLength);
  const result = new ArrayBuffer(20 + paddedLength + binary.byteLength);
  const resultView = new DataView(result);
  resultView.setUint32(0, view.getUint32(0, true), true);
  resultView.setUint32(4, view.getUint32(4, true), true);
  resultView.setUint32(8, 20 + paddedLength + binary.byteLength, true);
  resultView.setUint32(12, paddedLength, true);
  resultView.setUint32(16, view.getUint32(16, true), true);
  const target = new Uint8Array(result);
  target.fill(0x20, 20, 20 + paddedLength);
  target.set(jsonBytes, 20);
  target.set(binary, 20 + paddedLength);
  return result;
}
