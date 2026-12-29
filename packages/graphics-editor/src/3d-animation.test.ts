import { describe, expect, it } from "vitest";
import { evaluate3DProperty, evaluate3DViewAtTime, evaluate3DWorldAtTime } from "./3d-animation";
import type { Graphics3DWorld, SceneTimeline } from "./types";

describe("3D animation", () => {
  const world: Graphics3DWorld = {
    id: "world",
    meshes: [
      {
        id: "mesh",
        geometry: { vertices: [0, 0, 0], indices: [0, 0, 0] },
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
    ],
    cameras: [{ id: "camera", position: [0, 0, 5], rotation: [0, 0, 0], projection: "perspective", fov: 50 }],
    timeline: {
      tracks: [
        {
          id: "t",
          targetType: "mesh",
          targetId: "mesh",
          property: "positionX",
          keyframes: [
            { id: "a", time: 0, value: 0 },
            { id: "b", time: 2, value: 10 },
          ],
        },
        {
          id: "c",
          targetType: "camera",
          targetId: "camera",
          property: "fov",
          keyframes: [
            { id: "c1", time: 0, value: 50 },
            { id: "c2", time: 2, value: 70 },
          ],
        },
      ],
    },
  };
  const timeline: SceneTimeline = {
    scenes: [{ id: "s", name: "Scene", compositionId: "c", start: 0, duration: 5 }],
    currentSceneId: "s",
    currentTime: 0,
    tracks: [],
  };
  it("evaluates numeric world properties", () =>
    expect(evaluate3DProperty(world.timeline?.tracks, "mesh", "mesh", "positionX", 1, 0)).toBe(5));
  it("evaluates mesh and camera animation", () => {
    const at = evaluate3DWorldAtTime(world, 1);
    expect(at.meshes[0].transform.position[0]).toBe(5);
    expect(at.cameras[0].fov).toBe(60);
    expect(world.meshes[0].transform.position[0]).toBe(0);
  });
  it("evaluates 3D view composition properties from the main timeline", () => {
    const view = {
      id: "v",
      worldId: "world",
      cameraId: "camera",
      renderAssetId: "asset",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      opacity: 1,
    };
    const t: SceneTimeline = {
      ...timeline,
      tracks: [
        {
          id: "x",
          layerId: "v",
          targetId: "v",
          property: "width" as const,
          keyframes: [
            { id: "a", time: 0, value: 100 },
            { id: "b", time: 1, value: 200 },
          ],
        },
        {
          id: "o",
          layerId: "v",
          targetId: "v",
          property: "opacity" as const,
          keyframes: [
            { id: "c", time: 0, value: 1 },
            { id: "d", time: 1, value: 0.25 },
          ],
        },
      ],
      tracks3d: [
        {
          id: "view-opacity",
          targetType: "view",
          targetId: "v",
          property: "opacity",
          keyframes: [
            { id: "vo0", time: 0, value: 1 },
            { id: "vo1", time: 1, value: 0.5 },
          ],
        },
        {
          id: "view-visibility",
          targetType: "view",
          targetId: "v",
          property: "visibility",
          keyframes: [
            { id: "vv0", time: 0, value: true },
            { id: "vv1", time: 0.4, value: false },
          ],
        },
        {
          id: "view-rate",
          targetType: "view",
          targetId: "v",
          property: "worldTimeRate",
          keyframes: [
            { id: "vr0", time: 0, value: 1 },
            { id: "vr1", time: 1, value: 2 },
          ],
        },
      ],
    };
    const at = evaluate3DViewAtTime(view, t, 0.5);
    expect(at.width).toBe(150);
    expect(at.opacity).toBe(0.75);
    expect(at.visible).toBe(false);
    expect(at.worldTime?.rate).toBe(1.5);
  });
});
