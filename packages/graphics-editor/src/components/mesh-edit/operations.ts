import type { Graphics3DMesh } from "../../types";
import { extrudeFace } from "../../3d-mesh-operations";
import { insetFace as insetFaceLegacy } from "../../3d-mesh-topology";
import { insetGraphicsMeshFace } from "../../mesh/graphics-mesh-inset";
import { bevelMeshEdges } from "../../mesh/graphics-mesh-bevel";
import { extrudeRegion } from "../../mesh/extrude/extrude-region";
import { splitGraphicsMeshEdges } from "../../mesh/graphics-mesh-split-edge";
import { flipFaces, recalculateNormals } from "../../mesh/normals";
import { connectGraphicsMeshEdges } from "../../mesh/graphics-mesh-connect-edges";

export function insetKernel(data: Graphics3DMesh, faces: Set<number>, amount: number): Graphics3DMesh {
  let next = data;
  for (const face of [...faces].sort((a, b) => b - a)) {
    try {
      next = insetGraphicsMeshFace(next, face, amount).mesh;
    } catch (error) {
      console.warn(`Half-edge inset failed for face ${face}; leaving that face unchanged`, error);
    }
  }
  return next;
}

export function insetLegacy(data: Graphics3DMesh, faces: Set<number>, amount: number): Graphics3DMesh {
  let next = data;
  for (const face of faces) next = insetFaceLegacy(next, face, amount);
  return next;
}

export function extrude(data: Graphics3DMesh, faces: Set<number>, distance: number): Graphics3DMesh {
  if (faces.size > 1) return extrudeRegion(data, faces, distance);
  let next = data;
  for (const face of [...faces].sort((a, b) => b - a)) next = extrudeFace(next, face, distance);
  return next;
}

export function bevel(data: Graphics3DMesh, edges: Set<string>, amount: number): Graphics3DMesh {
  return bevelMeshEdges(data, edges, amount);
}

export function splitEdges(data: Graphics3DMesh, edges: Set<string>): Graphics3DMesh {
  return splitGraphicsMeshEdges(data, edges);
}

export function connectEdges(data: Graphics3DMesh, edges: Set<string>): Graphics3DMesh {
  if (edges.size !== 2) return data;
  const [first, second] = [...edges];
  return connectGraphicsMeshEdges(data, first, second).mesh;
}

export function recalculateMeshNormals(data: Graphics3DMesh): Graphics3DMesh {
  const indices = [...data.geometry.indices];
  const edgeFaces = new Map<string, Array<{ face: number; winding: number }>>();
  const faceEdges: Array<Array<{ key: string; winding: number }>> = [];

  for (let face = 0; face < indices.length / 3; face++) {
    const offset = face * 3;
    const ids = [indices[offset], indices[offset + 1], indices[offset + 2]];
    const edges = ids.map((from, index) => {
      const to = ids[(index + 1) % 3];
      const key = from < to ? `${from}:${to}` : `${to}:${from}`;
      const winding = from < to ? 1 : -1;
      edgeFaces.set(key, [...(edgeFaces.get(key) ?? []), { face, winding }]);
      return { key, winding };
    });
    faceEdges.push(edges);
  }

  const flipped = new Map<number, boolean>();
  for (let start = 0; start < faceEdges.length; start++) {
    if (flipped.has(start)) continue;
    flipped.set(start, false);
    const queue = [start];
    const component: number[] = [];
    while (queue.length) {
      const face = queue.shift()!;
      component.push(face);
      for (const edge of faceEdges[face] ?? []) {
        const neighbours = edgeFaces.get(edge.key) ?? [];
        if (neighbours.length !== 2) continue;
        const neighbour = neighbours[0].face === face ? neighbours[1] : neighbours[0];
        if (flipped.has(neighbour.face)) continue;
        const ownWinding = edge.winding * (flipped.get(face) ? -1 : 1);
        const otherEdge = faceEdges[neighbour.face].find(item => item.key === edge.key)!;
        flipped.set(neighbour.face, ownWinding === otherEdge.winding);
        queue.push(neighbour.face);
      }
    }
    const closed = component.every(face =>
      (faceEdges[face] ?? []).every(edge => (edgeFaces.get(edge.key)?.length ?? 0) === 2),
    );
    if (!closed) continue;
    let signedVolume = 0;
    for (const face of component) {
      const offset = face * 3;
      const a = indices.slice(offset, offset + 3);
      let b = a[1];
      let c = a[2];
      if (flipped.get(face)) [b, c] = [c, b];
      const ax = data.geometry.vertices[a[0] * 3];
      const ay = data.geometry.vertices[a[0] * 3 + 1];
      const az = data.geometry.vertices[a[0] * 3 + 2];
      const bx = data.geometry.vertices[b * 3];
      const by = data.geometry.vertices[b * 3 + 1];
      const bz = data.geometry.vertices[b * 3 + 2];
      const cx = data.geometry.vertices[c * 3];
      const cy = data.geometry.vertices[c * 3 + 1];
      const cz = data.geometry.vertices[c * 3 + 2];
      signedVolume += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    }
    if (signedVolume < 0) for (const face of component) flipped.set(face, !flipped.get(face));
  }

  for (const [face, flip] of flipped)
    if (flip) {
      const offset = face * 3;
      [indices[offset + 1], indices[offset + 2]] = [indices[offset + 2], indices[offset + 1]];
    }
  const faceUv = data.geometry.faceUv ? [...data.geometry.faceUv] : undefined;
  for (const [face, flip] of flipped)
    if (flip && faceUv) {
      const offset = face * 6;
      [faceUv[offset + 2], faceUv[offset + 4]] = [faceUv[offset + 4], faceUv[offset + 2]];
      [faceUv[offset + 3], faceUv[offset + 5]] = [faceUv[offset + 5], faceUv[offset + 3]];
    }
  return recalculateNormals({ ...data, geometry: { ...data.geometry, indices, faceUv } });
}

export function flipMeshFaces(data: Graphics3DMesh, faces: Set<number>): Graphics3DMesh {
  return flipFaces(data, faces);
}
