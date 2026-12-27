import { describe, expect, it } from "vitest";
import { createBoxMesh } from "../3d-primitives";
import { deleteVertices } from "./delete-vertices";

describe("deleteVertices", () => {
  it("removes incident triangles and compacts indices", () => {
    const mesh = {
      ...createBoxMesh("box"),
      geometry: {
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
        // Only the first triangle touches vertex 0, so the second one survives.
        indices: [0, 1, 2, 1, 2, 3],
        uv: [0, 0, 1, 0, 0, 1, 0, 0],
        faceUv: Array.from({ length: 12 }, (_, index) => index / 12),
        faceMaterials: [0, 1],
        normals: [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0],
      },
    };
    const result = deleteVertices(mesh, [0]);
    expect(result.geometry.vertices).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(result.geometry.indices).toEqual([0, 1, 2]);
    expect(result.geometry.uv).toEqual([1, 0, 0, 1, 0, 0]);
    expect(result.geometry.faceUv).toEqual(Array.from({ length: 6 }, (_, index) => (index + 6) / 12));
    expect(result.geometry.faceMaterials).toEqual([1]);
    expect(result.geometry.normals).toBeUndefined();
  });

  it("does nothing for invalid or empty selection", () => {
    const mesh = createBoxMesh("box");
    expect(deleteVertices(mesh, [-1, 999])).toBe(mesh);
  });
});
