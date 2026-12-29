import * as THREE from "three";
import type { Graphics3DMesh } from "./types";

/** Convert renderer-independent mesh geometry into a disposable Three.js geometry. */
export function createThreeGeometry(mesh: Graphics3DMesh): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const faceUv = mesh.geometry.faceUv;
  if (faceUv?.length === mesh.geometry.indices.length * 2) {
    const positions: number[] = [];
    const normals: number[] = [];
    let normalValues = mesh.geometry.normals;
    if (!normalValues?.length) {
      const indexed = new THREE.BufferGeometry();
      indexed.setAttribute("position", new THREE.Float32BufferAttribute(mesh.geometry.vertices, 3));
      indexed.setIndex(mesh.geometry.indices);
      indexed.computeVertexNormals();
      const attribute = indexed.getAttribute("normal");
      normalValues = Array.from(attribute.array);
      indexed.dispose();
    }
    for (const index of mesh.geometry.indices) {
      positions.push(
        mesh.geometry.vertices[index * 3],
        mesh.geometry.vertices[index * 3 + 1],
        mesh.geometry.vertices[index * 3 + 2],
      );
      if (normalValues?.length)
        normals.push(normalValues[index * 3], normalValues[index * 3 + 1], normalValues[index * 3 + 2]);
    }
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(faceUv, 2));
  } else {
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(mesh.geometry.vertices, 3));
    geometry.setIndex(mesh.geometry.indices);
    if (mesh.geometry.normals?.length)
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(mesh.geometry.normals, 3));
    else geometry.computeVertexNormals();
    if (mesh.geometry.uv?.length)
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(mesh.geometry.uv, 2));
  }
  addMaterialGroups(geometry, mesh.geometry.faceMaterials, mesh.materialSlots?.length);
  geometry.computeBoundingSphere();
  return geometry;
}

export function addMaterialGroups(
  geometry: THREE.BufferGeometry,
  faceMaterials?: number[],
  slotCount = 0,
): void {
  geometry.clearGroups();
  if (!faceMaterials?.length || slotCount === 0) return;
  let start = 0;
  let current = Math.max(0, Math.min(slotCount - 1, faceMaterials[0] ?? 0));
  for (let face = 1; face < faceMaterials.length; face++) {
    const materialIndex = Math.max(0, Math.min(slotCount - 1, faceMaterials[face] ?? 0));
    if (materialIndex === current) continue;
    geometry.addGroup(start * 3, (face - start) * 3, current);
    start = face;
    current = materialIndex;
  }
  geometry.addGroup(start * 3, (faceMaterials.length - start) * 3, current);
}
