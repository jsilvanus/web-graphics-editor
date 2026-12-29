import type { Graphics3DMesh } from "../types";
import { faceVertexIndices } from "../3d-mesh-operations";

/**
 * Extract selected faces into a separate mesh while preserving their current
 * vertex positions. Shared vertices are duplicated only inside the extracted
 * mesh; the source mesh is left unchanged.
 */
export function extractFaces(source: Graphics3DMesh, faceIds: Set<number>): Graphics3DMesh | null {
  if (!faceIds.size) return null;

  const vertices: number[] = [];
  const indices: number[] = [];
  const remap = new Map<number, number>();
  const uv: number[] = [];
  const normals: number[] = [];
  const faceMaterials: number[] = [];
  const faceUv: number[] = [];

  for (const faceId of [...faceIds].sort((a, b) => a - b)) {
    const ids = faceVertexIndices(source, faceId);
    if (!ids || ids.length < 3) continue;
    const mapped = ids.map(id => {
      const existing = remap.get(id);
      if (existing !== undefined) return existing;
      const next = vertices.length / 3;
      vertices.push(
        source.geometry.vertices[id * 3],
        source.geometry.vertices[id * 3 + 1],
        source.geometry.vertices[id * 3 + 2],
      );
      remap.set(id, next);
      if (source.geometry.uv) uv.push(source.geometry.uv[id * 2], source.geometry.uv[id * 2 + 1]);
      if (source.geometry.normals)
        normals.push(
          source.geometry.normals[id * 3],
          source.geometry.normals[id * 3 + 1],
          source.geometry.normals[id * 3 + 2],
        );
      return next;
    });
    for (let i = 1; i < mapped.length - 1; i++) {
      indices.push(mapped[0], mapped[i], mapped[i + 1]);
      faceMaterials.push(source.geometry.faceMaterials?.[faceId] ?? 0);
      if (source.geometry.faceUv)
        faceUv.push(
          ...source.geometry.faceUv.slice(faceId * 6 + (i - 1) * 3 * 2, faceId * 6 + (i - 1) * 3 * 2 + 6),
        );
    }
  }

  if (!indices.length) return null;
  return {
    ...source,
    id: `${source.id}-extract`,
    geometry: {
      vertices,
      indices,
      normals: normals.length ? normals : undefined,
      uv: uv.length ? uv : undefined,
      faceMaterials: source.geometry.faceMaterials ? faceMaterials : undefined,
      faceUv: source.geometry.faceUv ? faceUv : undefined,
    },
  };
}

export function duplicateFaces(source: Graphics3DMesh, faceIds: Set<number>): Graphics3DMesh {
  if (!faceIds.size) return source;

  const vertices = [...source.geometry.vertices];
  const indices = [...source.geometry.indices];
  const remap = new Map<number, number>();
  const uv = source.geometry.uv ? [...source.geometry.uv] : undefined;
  const normals = source.geometry.normals ? [...source.geometry.normals] : undefined;
  const faceMaterials = source.geometry.faceMaterials ? [...source.geometry.faceMaterials] : undefined;
  const faceUv = source.geometry.faceUv ? [...source.geometry.faceUv] : undefined;

  for (const faceId of [...faceIds].sort((a, b) => a - b)) {
    const ids = faceVertexIndices(source, faceId);
    if (!ids || ids.length < 3) continue;
    const mapped = ids.map(id => {
      const existing = remap.get(id);
      if (existing !== undefined) return existing;
      const next = vertices.length / 3;
      vertices.push(
        source.geometry.vertices[id * 3],
        source.geometry.vertices[id * 3 + 1],
        source.geometry.vertices[id * 3 + 2],
      );
      remap.set(id, next);
      if (uv) uv.push(source.geometry.uv![id * 2], source.geometry.uv![id * 2 + 1]);
      if (normals)
        normals.push(
          source.geometry.normals![id * 3],
          source.geometry.normals![id * 3 + 1],
          source.geometry.normals![id * 3 + 2],
        );
      return next;
    });
    for (let i = 1; i < mapped.length - 1; i++) {
      indices.push(mapped[0], mapped[i], mapped[i + 1]);
      faceMaterials?.push(source.geometry.faceMaterials?.[faceId] ?? 0);
      if (faceUv)
        faceUv.push(...source.geometry.faceUv!.slice(faceId * 6 + (i - 1) * 6, faceId * 6 + (i - 1) * 6 + 6));
    }
  }

  return { ...source, geometry: { vertices, indices, normals, uv, faceMaterials, faceUv } };
}
