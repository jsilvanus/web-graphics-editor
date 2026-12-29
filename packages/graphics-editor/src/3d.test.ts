import { describe, expect, it } from "vitest";
import {
  add3DCamera,
  add3DMesh,
  create3DView,
  create3DWorld,
  remove3DWorld,
  set3DViewVisibility,
} from "./3d";
import { deserializeGraphicsDocument, serializeGraphicsDocument } from "./serialization";
import type { Graphics3DCamera, Graphics3DMesh, Graphics3DWorld, GraphicsDocument } from "./types";
import {
  createBoxMesh,
  createConeMesh,
  createCylinderMesh,
  createPlaneMesh,
  createSphereMesh,
  createTorusMesh,
} from "./3d-primitives";
import { inspectGraphicsMeshHealth } from "./mesh/validate";
import { recalculateMeshNormals } from "./components/mesh-edit/operations";
import { projectFaceUV, projectUV, transformUV } from "./mesh/uv";
import { splitGraphicsMeshEdges } from "./mesh/graphics-mesh-split-edge";
import { extrudeRegion } from "./mesh/extrude/extrude-region";
import { bevelSelectedEdges } from "./mesh/bevel/bevel-edge";
import { insetGraphicsMeshFace } from "./mesh/graphics-mesh-inset";
import { removeMaterialSlot } from "./mesh/materials";

const camera: Graphics3DCamera = {
  id: "camera-wide",
  position: [0, 0, 10],
  rotation: [0, 0, 0],
  projection: "perspective",
  fov: 50,
};

const mesh: Graphics3DMesh = {
  id: "cube",
  geometry: { vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] },
  transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
  provenance: { source: "generated", createdBy: "cube-generator" },
};

const world: Graphics3DWorld = { id: "kitchen", meshes: [], cameras: [camera] };
const document: GraphicsDocument = { width: 1920, height: 1080, layers: [] };

describe("3D document operations", () => {
  it("creates a world and adds arbitrary mesh geometry", () => {
    const withWorld = create3DWorld(document, world);
    const withMesh = add3DMesh(withWorld, "kitchen", mesh);
    expect(withMesh.worlds3d?.[0].meshes[0]).toEqual(mesh);
    expect(withMesh.worlds3d?.[0].meshes[0].geometry.indices).toEqual([0, 1, 2]);
  });

  it("creates a view and changes its visibility without changing the world", () => {
    const withWorld = create3DWorld(document, world);
    const withView = create3DView(withWorld, {
      id: "kettle-view",
      worldId: "kitchen",
      cameraId: "camera-wide",
      x: 100,
      y: 100,
      width: 800,
      height: 600,
    });
    const filtered = set3DViewVisibility(withView, "kettle-view", { mode: "include", objects: ["cube"] });
    expect(filtered.views3d?.[0].visibility).toEqual({ mode: "include", objects: ["cube"] });
    expect(filtered.worlds3d?.[0]).toEqual(world);
  });

  it("removes a world and its dependent views", () => {
    const withWorld = create3DWorld(document, world);
    const withView = create3DView(withWorld, {
      id: "view",
      worldId: "kitchen",
      cameraId: "camera-wide",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const removed = remove3DWorld(withView, "kitchen");
    expect(removed.worlds3d).toEqual([]);
    expect(removed.views3d).toEqual([]);
  });

  it("serializes and deserializes 3D data and provenance", () => {
    const source = add3DMesh(create3DWorld(document, world), "kitchen", mesh);
    const restored = deserializeGraphicsDocument(serializeGraphicsDocument(source));
    expect(restored.worlds3d).toEqual(source.worlds3d);
    expect(restored.worlds3d?.[0].meshes[0].provenance?.source).toBe("generated");
  });

  it("adds cameras without changing existing meshes", () => {
    const withWorld = create3DWorld(document, world);
    const secondCamera = { ...camera, id: "camera-close", projection: "orthographic" as const };
    const updated = add3DCamera(add3DMesh(withWorld, "kitchen", mesh), "kitchen", secondCamera);
    expect(updated.worlds3d?.[0].meshes).toHaveLength(1);
    expect(updated.worlds3d?.[0].cameras.map(item => item.id)).toEqual(["camera-wide", "camera-close"]);
  });

  it("creates all workspace primitives with usable indexed geometry", () => {
    const primitives = [
      createBoxMesh("box"),
      createSphereMesh("sphere"),
      createCylinderMesh("cylinder"),
      createConeMesh("cone"),
      createPlaneMesh("plane"),
      createTorusMesh("torus"),
    ];
    for (const primitive of primitives) {
      expect(primitive.geometry.vertices.length).toBeGreaterThanOrEqual(9);
      expect(primitive.geometry.indices.length % 3).toBe(0);
      expect(Math.max(...primitive.geometry.indices)).toBeLessThan(primitive.geometry.vertices.length / 3);
      expect(inspectGraphicsMeshHealth(primitive).valid, primitive.id).toBe(true);
      expect(primitive.geometry.uv, primitive.id).toHaveLength((primitive.geometry.vertices.length / 3) * 2);
      expect(primitive.geometry.faceUv, primitive.id).toHaveLength(primitive.geometry.indices.length * 2);
    }
  });

  it("repairs inconsistent face winding before recalculating normals", () => {
    const source: Graphics3DMesh = {
      id: "winding",
      geometry: {
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
        indices: [0, 1, 2, 0, 1, 3],
      },
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    };
    expect(inspectGraphicsMeshHealth(source).windingEdges).toBe(1);
    const repaired = recalculateMeshNormals(source);
    expect(inspectGraphicsMeshHealth(repaired).windingEdges).toBe(0);
    expect(repaired.geometry.normals).toHaveLength(repaired.geometry.vertices.length);
  });

  it("restores outward winding for an entirely inverted closed mesh", () => {
    const source = createBoxMesh("inverted-box");
    const indices = [...source.geometry.indices];
    for (let offset = 0; offset < indices.length; offset += 3)
      [indices[offset + 1], indices[offset + 2]] = [indices[offset + 2], indices[offset + 1]];
    const repaired = recalculateMeshNormals({
      ...source,
      geometry: { ...source.geometry, indices },
    });
    expect(repaired.geometry.indices).toEqual(source.geometry.indices);
  });

  it("projects and transforms UV coordinates without mutating input", () => {
    const vertices = [-1, 0, -1, 1, 0, -1, 0, 1, 1];
    for (const projection of ["box", "planar", "cylindrical", "spherical"] as const)
      expect(projectUV(vertices, projection)).toHaveLength(6);
    expect(projectFaceUV(vertices, [0, 1, 2], "spherical")).toHaveLength(6);
    const original = [0.25, 0.75, 0.5, 0.5];
    const transformed = transformUV(original, [2, 3], [0.1, -0.1], Math.PI / 2);
    expect(transformed).toHaveLength(original.length);
    expect(original).toEqual([0.25, 0.75, 0.5, 0.5]);
    const cylinder = createCylinderMesh("seam", 1, 2, 8);
    const seamUv = projectFaceUV(cylinder.geometry.vertices, cylinder.geometry.indices, "cylindrical");
    const finalSide = seamUv.slice((8 - 1) * 18, (8 - 1) * 18 + 6);
    const u = [finalSide[0], finalSide[2], finalSide[4]];
    expect(Math.max(...u) - Math.min(...u)).toBeLessThan(0.2);
  });

  it("preserves UVs through split and extrusion topology changes", () => {
    const box = createBoxMesh("uv-box");
    const split = splitGraphicsMeshEdges(box, new Set(["0:1"]));
    expect(split.geometry.uv).toHaveLength((split.geometry.vertices.length / 3) * 2);
    expect(split.geometry.faceUv).toHaveLength(split.geometry.indices.length * 2);
    expect(split.geometry.uv?.slice(0, box.geometry.uv?.length)).toEqual(box.geometry.uv);
    const extruded = extrudeRegion(split, new Set([0, 1]), 0.3);
    expect(extruded.geometry.uv).toHaveLength((extruded.geometry.vertices.length / 3) * 2);
    expect(extruded.geometry.faceUv).toHaveLength(extruded.geometry.indices.length * 2);
    expect(extruded.geometry.uv?.every(Number.isFinite)).toBe(true);
  });

  it("preserves UVs and face materials through bevel and inset", () => {
    const box = createBoxMesh("uv-box");
    box.materialSlots = ["a", "b"];
    box.geometry.faceMaterials = box.geometry.indices
      .map((_, index) => (index % 12 < 6 ? 0 : 1))
      .filter((_, index) => index % 3 === 0);
    const bevelled = bevelSelectedEdges(box, new Set(["0:1"]), 0.15);
    expect(bevelled.geometry.uv).toHaveLength((bevelled.geometry.vertices.length / 3) * 2);
    expect(bevelled.geometry.faceUv).toHaveLength(bevelled.geometry.indices.length * 2);
    expect(bevelled.geometry.faceMaterials).toHaveLength(bevelled.geometry.indices.length / 3);
    const inset = insetGraphicsMeshFace(bevelled, 0, 0.1).mesh;
    expect(inset.geometry.uv).toHaveLength((inset.geometry.vertices.length / 3) * 2);
    expect(inset.geometry.faceUv).toHaveLength(inset.geometry.indices.length * 2);
    expect(inset.geometry.faceMaterials).toHaveLength(inset.geometry.indices.length / 3);
  });

  it("remaps face assignments when a material slot is removed", () => {
    expect(removeMaterialSlot(["a", "b", "c"], [0, 1, 2, 2], 1)).toEqual({
      materialSlots: ["a", "c"],
      faceMaterials: [0, 0, 1, 1],
    });
    expect(removeMaterialSlot(["a"], [0, 0], 0)).toEqual({
      materialSlots: [],
      faceMaterials: undefined,
    });
  });
});
