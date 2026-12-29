import { afterEach, describe, expect, it } from "vitest";
import {
  clear3DRenderCache,
  create3DRenderCacheKey,
  get3DRenderCache,
  set3DRenderCache,
  set3DRenderCacheLimit,
} from "./3d-render-cache";
import type { Graphics3DCamera, Graphics3DView, Graphics3DWorld } from "./types";
import { createBoxMesh } from "./3d-primitives";

describe("3D render cache", () => {
  afterEach(() => {
    set3DRenderCacheLimit(120);
    clear3DRenderCache();
  });

  it("keeps recently used animated frames and evicts the oldest frame", () => {
    set3DRenderCacheLimit(2);
    set3DRenderCache("frame-0", "a");
    set3DRenderCache("frame-1", "b");
    expect(get3DRenderCache("frame-0")?.image).toBe("a");

    set3DRenderCache("frame-2", "c");

    expect(get3DRenderCache("frame-0")?.image).toBe("a");
    expect(get3DRenderCache("frame-1")).toBeUndefined();
    expect(get3DRenderCache("frame-2")?.image).toBe("c");
  });

  it("replaces an existing frame without increasing cache size", () => {
    set3DRenderCacheLimit(1);
    set3DRenderCache("frame", "old");
    set3DRenderCache("frame", "new");

    expect(get3DRenderCache("frame")?.image).toBe("new");
  });

  it("hashes geometry structurally while preserving source invalidation", () => {
    const camera: Graphics3DCamera = {
      id: "camera",
      position: [0, 0, 5],
      rotation: [0, 0, 0],
      projection: "perspective",
    };
    const view: Graphics3DView = {
      id: "view",
      worldId: "world",
      cameraId: camera.id,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    };
    const world: Graphics3DWorld = {
      id: "world",
      meshes: [createBoxMesh("box")],
      cameras: [camera],
    };
    const key = create3DRenderCacheKey(world, camera, view, 100, 100, 1);
    const equivalent = create3DRenderCacheKey(
      { ...world, meshes: [{ ...world.meshes[0], geometry: { ...world.meshes[0].geometry } }] },
      camera,
      view,
      100,
      100,
      1,
    );
    expect(key).toBe(equivalent);
    const vertices = [...world.meshes[0].geometry.vertices];
    vertices[0] += 1;
    expect(
      create3DRenderCacheKey(
        {
          ...world,
          meshes: [{ ...world.meshes[0], geometry: { ...world.meshes[0].geometry, vertices } }],
        },
        camera,
        view,
        100,
        100,
        1,
      ),
    ).not.toBe(key);
    world.meshes[0].geometry.vertices[0] += 2;
    expect(create3DRenderCacheKey(world, camera, view, 100, 100, 1)).not.toBe(key);
  });
});
