import type { Graphics3DMeshGeometry } from "../types";

type Vec2 = [number, number];
type Vec3 = [number, number, number];

export type UVProjection = "box" | "planar" | "cylindrical" | "spherical";

function bounds(vertices: number[]) {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < vertices.length; i += 3)
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], vertices[i + axis]);
      max[axis] = Math.max(max[axis], vertices[i + axis]);
    }
  return { min, max };
}

function normalize(value: number, min: number, max: number): number {
  const span = max - min;
  return span > 1e-8 ? (value - min) / span : 0.5;
}

export function projectPlanarUV(vertices: number[]): number[] {
  const { min, max } = bounds(vertices);
  const uv: number[] = [];
  for (let i = 0; i + 2 < vertices.length; i += 3)
    uv.push(normalize(vertices[i], min[0], max[0]), normalize(vertices[i + 2], min[2], max[2]));
  return uv;
}

export function projectBoxUV(vertices: number[]): number[] {
  const { min, max } = bounds(vertices);
  const span = max.map((value, index) => Math.max(value - min[index], 1e-8)) as Vec3;
  const uv: number[] = [];
  for (let i = 0; i + 2 < vertices.length; i += 3) {
    const point: Vec3 = [vertices[i], vertices[i + 1], vertices[i + 2]];
    const normalized = point.map((value, axis) =>
      Math.abs((value - (min[axis] + max[axis]) / 2) / span[axis]),
    );
    const dominant = normalized.indexOf(Math.max(...normalized));
    if (dominant === 0) uv.push(normalize(point[2], min[2], max[2]), normalize(point[1], min[1], max[1]));
    else if (dominant === 1)
      uv.push(normalize(point[0], min[0], max[0]), normalize(point[2], min[2], max[2]));
    else uv.push(normalize(point[0], min[0], max[0]), normalize(point[1], min[1], max[1]));
  }
  return uv;
}

export function projectCylindricalUV(vertices: number[]): number[] {
  const { min, max } = bounds(vertices);
  const uv: number[] = [];
  for (let i = 0; i + 2 < vertices.length; i += 3) {
    const angle = Math.atan2(vertices[i + 2], vertices[i]);
    uv.push((angle + Math.PI) / (Math.PI * 2), normalize(vertices[i + 1], min[1], max[1]));
  }
  return uv;
}

export function projectSphericalUV(vertices: number[]): number[] {
  const { min, max } = bounds(vertices);
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const uv: number[] = [];
  for (let i = 0; i + 2 < vertices.length; i += 3) {
    const x = vertices[i] - center[0];
    const y = vertices[i + 1] - center[1];
    const z = vertices[i + 2] - center[2];
    const length = Math.hypot(x, y, z);
    uv.push((Math.atan2(z, x) + Math.PI) / (Math.PI * 2), 1 - Math.acos(y / length || 0) / Math.PI);
  }
  return uv;
}

export function projectUV(vertices: number[], projection: UVProjection): number[] {
  if (projection === "box") return projectBoxUV(vertices);
  if (projection === "cylindrical") return projectCylindricalUV(vertices);
  if (projection === "spherical") return projectSphericalUV(vertices);
  return projectPlanarUV(vertices);
}

export function projectFaceUV(vertices: number[], indices: number[], projection: UVProjection): number[] {
  const shared = projectUV(vertices, projection);
  const result: number[] = [];
  for (let offset = 0; offset + 2 < indices.length; offset += 3) {
    const ids = [indices[offset], indices[offset + 1], indices[offset + 2]];
    if (projection === "box") {
      const points = ids.map(id => [vertices[id * 3], vertices[id * 3 + 1], vertices[id * 3 + 2]] as Vec3);
      const normal = cross(
        [points[1][0] - points[0][0], points[1][1] - points[0][1], points[1][2] - points[0][2]],
        [points[2][0] - points[0][0], points[2][1] - points[0][1], points[2][2] - points[0][2]],
      );
      const dominant = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
      const coordinates = dominant === 0 ? [2, 1] : dominant === 1 ? [0, 2] : [0, 1];
      for (const point of points) {
        result.push(
          normalizeAxis(vertices, point, coordinates[0]),
          normalizeAxis(vertices, point, coordinates[1]),
        );
      }
      continue;
    }
    const coordinates = ids.flatMap(id => [shared[id * 2], shared[id * 2 + 1]]);
    if (projection === "cylindrical" || projection === "spherical") {
      const u = [coordinates[0], coordinates[2], coordinates[4]];
      if (Math.max(...u) - Math.min(...u) > 0.5)
        for (let corner = 0; corner < 3; corner++) if (u[corner] < 0.5) u[corner] += 1;
      result.push(u[0], coordinates[1], u[1], coordinates[3], u[2], coordinates[5]);
    } else result.push(...coordinates);
  }
  return result;
}

export function transformUV(
  uv: readonly number[],
  scale: readonly [number, number] = [1, 1],
  offset: readonly [number, number] = [0, 0],
  rotation = 0,
): number[] {
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const result: number[] = [];
  for (let i = 0; i + 1 < uv.length; i += 2) {
    const x = (uv[i] - 0.5) * scale[0];
    const y = (uv[i + 1] - 0.5) * scale[1];
    result.push(x * cosine - y * sine + 0.5 + offset[0], x * sine + y * cosine + 0.5 + offset[1]);
  }
  return result;
}

/** Keep existing UVs and assign new vertices from the closest old triangle. */
export function preserveUV(
  before: Graphics3DMeshGeometry,
  vertices: number[],
  fallback: UVProjection = "planar",
): number[] | undefined {
  if (!before.uv?.length) return projectUV(vertices, fallback);
  const preserved = [...before.uv];
  const projected = projectUV(vertices, fallback);
  for (let vertex = preserved.length / 2; vertex < vertices.length / 3; vertex++) {
    const point: Vec3 = [vertices[vertex * 3], vertices[vertex * 3 + 1], vertices[vertex * 3 + 2]];
    const nearest = nearestTriangleUV(before, point);
    preserved.push(nearest?.[0] ?? projected[vertex * 2], nearest?.[1] ?? projected[vertex * 2 + 1]);
  }
  return preserved;
}

export function preserveFaceMaterials(
  before: Graphics3DMeshGeometry,
  after: Graphics3DMeshGeometry,
): number[] | undefined {
  if (!before.faceMaterials?.length) return after.faceMaterials;
  const result: number[] = [];
  const oldCentroids: Vec3[] = [];
  for (let offset = 0; offset + 2 < before.indices.length; offset += 3)
    oldCentroids.push(triangleCentroid(before.vertices, before.indices, offset));
  for (let offset = 0; offset + 2 < after.indices.length; offset += 3) {
    const center = triangleCentroid(after.vertices, after.indices, offset);
    let nearest = 0;
    let distance = Infinity;
    for (let face = 0; face < oldCentroids.length; face++) {
      const nextDistance = distanceSquared(center, oldCentroids[face]);
      if (nextDistance < distance) {
        distance = nextDistance;
        nearest = face;
      }
    }
    result.push(before.faceMaterials[nearest] ?? 0);
  }
  return result;
}

export function preserveFaceUV(
  before: Graphics3DMeshGeometry,
  after: Graphics3DMeshGeometry,
): number[] | undefined {
  if (!before.faceUv || before.faceUv.length !== before.indices.length * 2) return after.faceUv;
  const result: number[] = [];
  for (let indexOffset = 0; indexOffset + 2 < after.indices.length; indexOffset += 3) {
    const face = indexOffset / 3;
    const afterTriangle = [0, 1, 2].map(corner => {
      const index = after.indices[indexOffset + corner];
      return [
        after.vertices[index * 3],
        after.vertices[index * 3 + 1],
        after.vertices[index * 3 + 2],
      ] as Vec3;
    });
    for (let corner = 0; corner < 3; corner++) {
      let best: { distance: number; uv: Vec2 } | undefined;
      for (let beforeOffset = 0; beforeOffset + 2 < before.indices.length; beforeOffset += 3) {
        const ids = [
          before.indices[beforeOffset],
          before.indices[beforeOffset + 1],
          before.indices[beforeOffset + 2],
        ];
        const positions = ids.map(
          id => [before.vertices[id * 3], before.vertices[id * 3 + 1], before.vertices[id * 3 + 2]] as Vec3,
        );
        const coordinates = barycentric(afterTriangle[corner], positions[0], positions[1], positions[2]);
        const delta = Math.max(0, -coordinates[0], -coordinates[1], -coordinates[2]);
        const distance =
          Math.min(...positions.map(position => distanceSquared(afterTriangle[corner], position))) + delta;
        if (!best || distance < best.distance) {
          const uvOffset = beforeOffset * 2;
          best = {
            distance,
            uv: [
              [0, 1, 2].reduce(
                (value, oldCorner) =>
                  value + coordinates[oldCorner] * before.faceUv![uvOffset + oldCorner * 2],
                0,
              ),
              [0, 1, 2].reduce(
                (value, oldCorner) =>
                  value + coordinates[oldCorner] * before.faceUv![uvOffset + oldCorner * 2 + 1],
                0,
              ),
            ],
          };
        }
      }
      result.push(best?.uv[0] ?? after.indices[face * 3 + corner] % 2, best?.uv[1] ?? 0);
    }
  }
  return result;
}

function nearestTriangleUV(geometry: Graphics3DMeshGeometry, point: Vec3): Vec2 | null {
  if (!geometry.uv || geometry.vertices.length !== (geometry.uv.length / 2) * 3) return null;
  let closest = Infinity;
  let result: Vec2 | null = null;
  for (let offset = 0; offset + 2 < geometry.indices.length; offset += 3) {
    const ids = [geometry.indices[offset], geometry.indices[offset + 1], geometry.indices[offset + 2]];
    const positions = ids.map(
      id => [geometry.vertices[id * 3], geometry.vertices[id * 3 + 1], geometry.vertices[id * 3 + 2]] as Vec3,
    );
    const coordinates = barycentric(point, positions[0], positions[1], positions[2]);
    const delta = Math.max(0, -coordinates[0], -coordinates[1], -coordinates[2]);
    const distance = Math.min(...positions.map(position => distanceSquared(point, position))) + delta;
    if (distance >= closest) continue;
    closest = distance;
    result = [
      coordinates[0] * geometry.uv[ids[0] * 2] +
        coordinates[1] * geometry.uv[ids[1] * 2] +
        coordinates[2] * geometry.uv[ids[2] * 2],
      coordinates[0] * geometry.uv[ids[0] * 2 + 1] +
        coordinates[1] * geometry.uv[ids[1] * 2 + 1] +
        coordinates[2] * geometry.uv[ids[2] * 2 + 1],
    ];
  }
  return result;
}

function barycentric(point: Vec3, a: Vec3, b: Vec3, c: Vec3): [number, number, number] {
  const v0: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v1: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const v2: Vec3 = [point[0] - a[0], point[1] - a[1], point[2] - a[2]];
  const d00 = dot(v0, v0);
  const d01 = dot(v0, v1);
  const d11 = dot(v1, v1);
  const d20 = dot(v2, v0);
  const d21 = dot(v2, v1);
  const denominator = d00 * d11 - d01 * d01;
  if (Math.abs(denominator) < 1e-12) return [1, 0, 0];
  const v = (d11 * d20 - d01 * d21) / denominator;
  const w = (d00 * d21 - d01 * d20) / denominator;
  return [1 - v - w, v, w];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function distanceSquared(a: Vec3, b: Vec3): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalizeAxis(vertices: number[], point: Vec3, axis: number): number {
  const { min, max } = bounds(vertices);
  return normalize(point[axis], min[axis], max[axis]);
}

function triangleCentroid(vertices: number[], indices: number[], offset: number): Vec3 {
  const ids = [indices[offset], indices[offset + 1], indices[offset + 2]];
  return [0, 1, 2].map(axis => ids.reduce((sum, id) => sum + vertices[id * 3 + axis], 0) / 3) as Vec3;
}
