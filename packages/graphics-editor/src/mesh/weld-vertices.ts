import type { Graphics3DMesh } from "../types";

type Vec3 = [number, number, number];

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Weld selected vertices to nearby vertices, or all vertices when no selection is supplied. */
export function weldVertices(mesh: Graphics3DMesh, vertexIds?: number[], tolerance = 1e-6): Graphics3DMesh {
  const count = mesh.geometry.vertices.length / 3;
  const selected = vertexIds
    ? new Set(vertexIds.filter(id => Number.isInteger(id) && id >= 0 && id < count))
    : null;
  const representatives = Array.from({ length: count }, (_, id) => id);
  const limit = Math.max(0, tolerance);

  for (let i = 0; i < count; i++) {
    if (selected && !selected.has(i)) continue;
    const a: Vec3 = [
      mesh.geometry.vertices[i * 3],
      mesh.geometry.vertices[i * 3 + 1],
      mesh.geometry.vertices[i * 3 + 2],
    ];
    for (let j = 0; j < i; j++) {
      const b: Vec3 = [
        mesh.geometry.vertices[j * 3],
        mesh.geometry.vertices[j * 3 + 1],
        mesh.geometry.vertices[j * 3 + 2],
      ];
      const uvMatches =
        mesh.geometry.faceUv ||
        !mesh.geometry.uv ||
        (mesh.geometry.uv[i * 2] === mesh.geometry.uv[j * 2] &&
          mesh.geometry.uv[i * 2 + 1] === mesh.geometry.uv[j * 2 + 1]);
      if (distance(a, b) <= limit && uvMatches) {
        representatives[i] = representatives[j];
        break;
      }
    }
  }

  const used = [...new Set(representatives)];
  const remap = new Map(used.map((old, next) => [old, next]));
  const vertices: number[] = [];
  const uv: number[] = [];
  const normals: number[] = [];
  for (const old of used) {
    vertices.push(
      mesh.geometry.vertices[old * 3],
      mesh.geometry.vertices[old * 3 + 1],
      mesh.geometry.vertices[old * 3 + 2],
    );
    if (mesh.geometry.uv) uv.push(mesh.geometry.uv[old * 2], mesh.geometry.uv[old * 2 + 1]);
    if (mesh.geometry.normals)
      normals.push(
        mesh.geometry.normals[old * 3],
        mesh.geometry.normals[old * 3 + 1],
        mesh.geometry.normals[old * 3 + 2],
      );
  }
  const indexMap = representatives.map(old => remap.get(old)!);
  return {
    ...mesh,
    geometry: {
      ...mesh.geometry,
      vertices,
      indices: mesh.geometry.indices.map(index => indexMap[index]),
      uv: uv.length ? uv : undefined,
      normals: normals.length ? normals : undefined,
      faceUv: mesh.geometry.faceUv,
    },
  };
}
