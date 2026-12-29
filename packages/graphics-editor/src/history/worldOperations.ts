import type {
  Graphics3DCamera,
  Graphics3DLight,
  Graphics3DMaterial,
  Graphics3DMesh,
  Graphics3DTrack,
  Graphics3DWorld,
  Keyframe,
} from "../types";

export type WorldOperation =
  | { type: "batch"; operations: WorldOperation[] }
  | { type: "add-mesh"; mesh: Graphics3DMesh; index?: number }
  | { type: "remove-mesh"; mesh: Graphics3DMesh; index: number }
  | { type: "update-mesh"; meshId: string; from: Partial<Graphics3DMesh>; to: Partial<Graphics3DMesh> }
  | {
      type: "set-mesh-transform";
      meshId: string;
      from: Graphics3DMesh["transform"];
      to: Graphics3DMesh["transform"];
    }
  | { type: "add-camera"; camera: Graphics3DCamera; index?: number }
  | { type: "remove-camera"; camera: Graphics3DCamera; index: number }
  | {
      type: "update-camera";
      cameraId: string;
      from: Partial<Graphics3DCamera>;
      to: Partial<Graphics3DCamera>;
    }
  | {
      type: "set-camera-transform";
      cameraId: string;
      from: Pick<Graphics3DCamera, "position" | "rotation">;
      to: Pick<Graphics3DCamera, "position" | "rotation">;
    }
  | { type: "add-light"; light: Graphics3DLight; index?: number }
  | { type: "remove-light"; light: Graphics3DLight; index: number }
  | { type: "update-light"; lightId: string; from: Partial<Graphics3DLight>; to: Partial<Graphics3DLight> }
  | { type: "add-material"; meshId: string; material: Graphics3DMaterial }
  | { type: "remove-material"; meshId: string; material: Graphics3DMaterial }
  | { type: "update-material"; meshId: string; from?: Graphics3DMaterial; to?: Graphics3DMaterial }
  | { type: "add-world-material"; material: Graphics3DMaterial; index?: number }
  | { type: "remove-world-material"; material: Graphics3DMaterial; index: number }
  | {
      type: "update-world-material";
      materialId: string;
      from: Partial<Graphics3DMaterial>;
      to: Partial<Graphics3DMaterial>;
    }
  | { type: "add-3d-track"; track: Graphics3DTrack; index?: number }
  | { type: "remove-3d-track"; track: Graphics3DTrack; index: number }
  | { type: "update-3d-track"; trackId: string; from: Partial<Graphics3DTrack>; to: Partial<Graphics3DTrack> }
  | { type: "add-3d-keyframe"; trackId: string; keyframe: Keyframe; index?: number }
  | { type: "remove-3d-keyframe"; trackId: string; keyframe: Keyframe; index: number }
  | {
      type: "update-3d-keyframe";
      trackId: string;
      keyframeId: string;
      from: Partial<Keyframe>;
      to: Partial<Keyframe>;
    }
  | { type: "move-3d-keyframe"; trackId: string; keyframeId: string; fromTime: number; toTime: number };

export interface WorldHistoryEntry {
  id: string;
  timestamp: number;
  label: string;
  actor: string;
  operation: WorldOperation;
}
export interface WorldHistory {
  worldId: string;
  entries: WorldHistoryEntry[];
}

function insert<T>(items: T[], value: T, index?: number): T[] {
  const next = [...items];
  next.splice(Math.max(0, Math.min(index ?? next.length, next.length)), 0, value);
  return next;
}
function remove<T extends { id: string }>(items: T[], id: string): T[] {
  return items.filter(item => item.id !== id);
}
function updateById<T extends { id: string }>(items: T[], id: string, patch: Partial<T>): T[] {
  return items.map(item => (item.id === id ? { ...item, ...patch } : item));
}
function worldTracks(world: Graphics3DWorld): Graphics3DTrack[] {
  return world.timeline?.tracks ?? [];
}
/** Replace a world's tracks, keeping its other timeline settings (duration, loop). */
function withTracks(world: Graphics3DWorld, value: Graphics3DTrack[]): Graphics3DWorld {
  const timeline = { ...world.timeline, tracks: value };
  // A timeline with nothing in it is the same as no timeline; dropping it lets undo restore exactly.
  if (!value.length && timeline.duration === undefined && timeline.loop === undefined) {
    const { timeline: _removed, ...rest } = world;
    return rest;
  }
  return { ...world, timeline };
}
function withMaterials(world: Graphics3DWorld, value: Graphics3DMaterial[]): Graphics3DWorld {
  if (!value.length && world.materials === undefined) return world;
  if (!value.length) {
    const { materials: _removed, ...rest } = world;
    return rest;
  }
  return { ...world, materials: value };
}
function updateTrack(
  world: Graphics3DWorld,
  id: string,
  fn: (track: Graphics3DTrack) => Graphics3DTrack,
): Graphics3DWorld {
  return withTracks(
    world,
    worldTracks(world).map(track => (track.id === id ? fn(track) : track)),
  );
}

export function applyWorldOperation(
  world: Graphics3DWorld,
  operation: WorldOperation,
  reverse = false,
): Graphics3DWorld {
  if (operation.type === "batch") {
    const operations = reverse ? [...operation.operations].reverse() : operation.operations;
    return operations.reduce((current, child) => applyWorldOperation(current, child, reverse), world);
  }
  if (operation.type === "add-mesh")
    return {
      ...world,
      meshes: reverse
        ? remove(world.meshes, operation.mesh.id)
        : insert(world.meshes, operation.mesh, operation.index),
    };
  if (operation.type === "remove-mesh")
    return {
      ...world,
      meshes: reverse
        ? insert(world.meshes, operation.mesh, operation.index)
        : remove(world.meshes, operation.mesh.id),
    };
  if (operation.type === "update-mesh")
    return {
      ...world,
      meshes: updateById(world.meshes, operation.meshId, reverse ? operation.from : operation.to),
    };
  if (operation.type === "set-mesh-transform")
    return {
      ...world,
      meshes: world.meshes.map(mesh =>
        mesh.id === operation.meshId ? { ...mesh, transform: reverse ? operation.from : operation.to } : mesh,
      ),
    };
  if (operation.type === "add-camera")
    return {
      ...world,
      cameras: reverse
        ? remove(world.cameras, operation.camera.id)
        : insert(world.cameras, operation.camera, operation.index),
    };
  if (operation.type === "remove-camera")
    return {
      ...world,
      cameras: reverse
        ? insert(world.cameras, operation.camera, operation.index)
        : remove(world.cameras, operation.camera.id),
    };
  if (operation.type === "update-camera")
    return {
      ...world,
      cameras: updateById(world.cameras, operation.cameraId, reverse ? operation.from : operation.to),
    };
  if (operation.type === "set-camera-transform")
    return {
      ...world,
      cameras: world.cameras.map(camera =>
        camera.id === operation.cameraId
          ? { ...camera, ...(reverse ? operation.from : operation.to) }
          : camera,
      ),
    };
  if (operation.type === "add-light")
    return {
      ...world,
      lights: reverse
        ? remove(world.lights ?? [], operation.light.id)
        : insert(world.lights ?? [], operation.light, operation.index),
    };
  if (operation.type === "remove-light")
    return {
      ...world,
      lights: reverse
        ? insert(world.lights ?? [], operation.light, operation.index)
        : remove(world.lights ?? [], operation.light.id),
    };
  if (operation.type === "update-light")
    return {
      ...world,
      lights: updateById(world.lights ?? [], operation.lightId, reverse ? operation.from : operation.to),
    };
  if (operation.type === "add-material")
    return {
      ...world,
      meshes: world.meshes.map(m =>
        m.id === operation.meshId ? { ...m, material: reverse ? undefined : operation.material } : m,
      ),
    };
  if (operation.type === "remove-material")
    return {
      ...world,
      meshes: world.meshes.map(m =>
        m.id === operation.meshId ? { ...m, material: reverse ? operation.material : undefined } : m,
      ),
    };
  if (operation.type === "update-material")
    return {
      ...world,
      meshes: world.meshes.map(m =>
        m.id === operation.meshId ? { ...m, material: reverse ? operation.from : operation.to } : m,
      ),
    };
  if (operation.type === "add-world-material")
    return withMaterials(
      world,
      reverse
        ? (world.materials ?? []).filter(material => material.id !== operation.material.id)
        : insert(world.materials ?? [], operation.material, operation.index),
    );
  if (operation.type === "remove-world-material")
    return withMaterials(
      world,
      reverse
        ? insert(world.materials ?? [], operation.material, operation.index)
        : (world.materials ?? []).filter(material => material.id !== operation.material.id),
    );
  if (operation.type === "update-world-material")
    return {
      ...world,
      materials: (world.materials ?? []).map(material =>
        material.id === operation.materialId
          ? { ...material, ...(reverse ? operation.from : operation.to) }
          : material,
      ),
    };
  if (operation.type === "add-3d-track")
    return withTracks(
      world,
      reverse
        ? remove(worldTracks(world), operation.track.id)
        : insert(worldTracks(world), operation.track, operation.index),
    );
  if (operation.type === "remove-3d-track")
    return withTracks(
      world,
      reverse
        ? insert(worldTracks(world), operation.track, operation.index)
        : remove(worldTracks(world), operation.track.id),
    );
  if (operation.type === "update-3d-track")
    return withTracks(
      world,
      updateById(worldTracks(world), operation.trackId, reverse ? operation.from : operation.to),
    );
  if (operation.type === "add-3d-keyframe")
    return updateTrack(world, operation.trackId, track => ({
      ...track,
      keyframes: reverse
        ? remove(track.keyframes, operation.keyframe.id)
        : insert(track.keyframes, operation.keyframe, operation.index),
    }));
  if (operation.type === "remove-3d-keyframe")
    return updateTrack(world, operation.trackId, track => ({
      ...track,
      keyframes: reverse
        ? insert(track.keyframes, operation.keyframe, operation.index)
        : remove(track.keyframes, operation.keyframe.id),
    }));
  if (operation.type === "update-3d-keyframe")
    return updateTrack(world, operation.trackId, track => ({
      ...track,
      keyframes: updateById(track.keyframes, operation.keyframeId, reverse ? operation.from : operation.to),
    }));
  return updateTrack(world, operation.trackId, track => ({
    ...track,
    keyframes: track.keyframes
      .map(k =>
        k.id === operation.keyframeId ? { ...k, time: reverse ? operation.fromTime : operation.toTime } : k,
      )
      .sort((a, b) => a.time - b.time),
  }));
}

export function invertWorldOperation(operation: WorldOperation): WorldOperation {
  switch (operation.type) {
    case "batch":
      return {
        type: "batch",
        operations: [...operation.operations].reverse().map(invertWorldOperation),
      };
    case "add-mesh":
      return { type: "remove-mesh", mesh: operation.mesh, index: operation.index ?? 0 };
    case "remove-mesh":
      return { type: "add-mesh", mesh: operation.mesh, index: operation.index };
    case "add-camera":
      return { type: "remove-camera", camera: operation.camera, index: operation.index ?? 0 };
    case "remove-camera":
      return { type: "add-camera", camera: operation.camera, index: operation.index };
    case "add-light":
      return { type: "remove-light", light: operation.light, index: operation.index ?? 0 };
    case "remove-light":
      return { type: "add-light", light: operation.light, index: operation.index };
    case "add-material":
      return { type: "remove-material", meshId: operation.meshId, material: operation.material };
    case "remove-material":
      return { type: "add-material", meshId: operation.meshId, material: operation.material };
    case "update-material":
      return { ...operation, from: operation.to, to: operation.from };
    case "add-world-material":
      return {
        type: "remove-world-material",
        material: operation.material,
        index: operation.index ?? 0,
      };
    case "remove-world-material":
      return {
        type: "add-world-material",
        material: operation.material,
        index: operation.index,
      };
    case "update-world-material":
      return { ...operation, from: operation.to, to: operation.from };
    case "update-mesh":
      return { ...operation, from: operation.to, to: operation.from };
    case "update-camera":
      return { ...operation, from: operation.to, to: operation.from };
    case "update-light":
      return { ...operation, from: operation.to, to: operation.from };
    case "set-mesh-transform":
      return { ...operation, from: operation.to, to: operation.from };
    case "set-camera-transform":
      return { ...operation, from: operation.to, to: operation.from };
    case "add-3d-track":
      return { type: "remove-3d-track", track: operation.track, index: operation.index ?? 0 };
    case "remove-3d-track":
      return { type: "add-3d-track", track: operation.track, index: operation.index };
    case "update-3d-track":
      return { ...operation, from: operation.to, to: operation.from };
    case "add-3d-keyframe":
      return {
        type: "remove-3d-keyframe",
        trackId: operation.trackId,
        keyframe: operation.keyframe,
        index: operation.index ?? 0,
      };
    case "remove-3d-keyframe":
      return {
        type: "add-3d-keyframe",
        trackId: operation.trackId,
        keyframe: operation.keyframe,
        index: operation.index,
      };
    case "update-3d-keyframe":
      return { ...operation, from: operation.to, to: operation.from };
    case "move-3d-keyframe":
      return { ...operation, fromTime: operation.toTime, toTime: operation.fromTime };
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function updatePatch<T extends { id: string }>(previous: T, next: T): T {
  const patch = { ...next };
  for (const key of Object.keys(previous))
    if (!Object.prototype.hasOwnProperty.call(next, key)) Reflect.set(patch, key, undefined);
  return patch;
}

function changesForItems<T extends { id: string }>(
  from: T[],
  to: T[],
  createOperation: {
    add: (item: T, index: number) => WorldOperation;
    remove: (item: T, index: number) => WorldOperation;
    update: (id: string, from: T, to: T) => WorldOperation;
  },
): WorldOperation[] {
  const operations: WorldOperation[] = [];
  const previous = new Map(from.map(item => [item.id, item]));
  const next = new Map(to.map(item => [item.id, item]));

  for (const [index, item] of from.entries())
    if (!next.has(item.id)) operations.push(createOperation.remove(item, index));

  for (const [index, item] of to.entries()) {
    const old = previous.get(item.id);
    if (!old) operations.push(createOperation.add(item, index));
    else if (!sameValue(old, item)) operations.push(createOperation.update(item.id, old, item));
  }
  return operations;
}

/** Build one reversible operation for changes made by a workspace edit transaction. */
export function createWorldChangeOperation(
  from: Graphics3DWorld,
  to: Graphics3DWorld,
): WorldOperation | null {
  if (sameValue(from, to)) return null;
  const operations = [
    ...changesForItems(from.meshes, to.meshes, {
      add: (mesh, index) => ({ type: "add-mesh", mesh, index }),
      remove: (mesh, index) => ({ type: "remove-mesh", mesh, index }),
      update: (meshId, previous, next) => {
        return {
          type: "update-mesh",
          meshId,
          from: updatePatch(next, previous),
          to: updatePatch(previous, next),
        };
      },
    }),
    ...changesForItems(from.lights ?? [], to.lights ?? [], {
      add: (light, index) => ({ type: "add-light", light, index }),
      remove: (light, index) => ({ type: "remove-light", light, index }),
      update: (lightId, previous, next) => {
        return {
          type: "update-light",
          lightId,
          from: updatePatch(next, previous),
          to: updatePatch(previous, next),
        };
      },
    }),
    ...changesForItems(from.cameras, to.cameras, {
      add: (camera, index) => ({ type: "add-camera", camera, index }),
      remove: (camera, index) => ({ type: "remove-camera", camera, index }),
      update: (cameraId, previous, next) => {
        return {
          type: "update-camera",
          cameraId,
          from: updatePatch(next, previous),
          to: updatePatch(previous, next),
        };
      },
    }),
    ...(from.materials || to.materials
      ? changesForItems(
          (from.materials ?? []).map(material => ({ ...material, id: material.id ?? "" })),
          (to.materials ?? []).map(material => ({ ...material, id: material.id ?? "" })),
          {
            add: (material, index) => ({ type: "add-world-material", material, index }),
            remove: (material, index) => ({ type: "remove-world-material", material, index }),
            update: (materialId, previous, next) => ({
              type: "update-world-material",
              materialId,
              from: updatePatch(next, previous),
              to: updatePatch(previous, next),
            }),
          },
        )
      : []),
  ];
  return operations.length === 1 ? operations[0] : operations.length ? { type: "batch", operations } : null;
}
