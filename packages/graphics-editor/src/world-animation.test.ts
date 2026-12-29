import { describe, expect, it } from "vitest";
import type { Graphics3DWorld } from "./types";
import { evaluateWorldAtTime } from "./world-animation";

const world: Graphics3DWorld = {
  id: "logo",
  meshes: [
    {
      id: "logo-mesh",
      geometry: { vertices: [], indices: [] },
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    },
  ],
  cameras: [{ id: "camera", position: [0, 0, 5], rotation: [0, 0, 0], projection: "perspective", fov: 60 }],
  lights: [{ id: "key", type: "point", intensity: 1 }],
  timeline: {
    duration: 10,
    tracks: [
      {
        id: "rx",
        targetType: "mesh",
        targetId: "logo-mesh",
        property: "rotationY",
        keyframes: [
          { id: "a", time: 0, value: 0 },
          { id: "b", time: 10, value: 360 },
        ],
      },
      {
        id: "light-intensity",
        targetType: "light",
        targetId: "key",
        property: "intensity",
        keyframes: [
          { id: "l0", time: 0, value: 1 },
          { id: "l1", time: 10, value: 11 },
        ],
      },
      {
        id: "x",
        targetType: "mesh",
        targetId: "logo-mesh",
        property: "positionX",
        keyframes: [
          { id: "e", time: 0, value: 0 },
          { id: "f", time: 10, value: 100 },
        ],
      },
      {
        id: "fov",
        targetType: "camera",
        targetId: "camera",
        property: "fov",
        keyframes: [
          { id: "c", time: 0, value: 60 },
          { id: "d", time: 10, value: 90 },
        ],
      },
    ],
  },
};

describe("evaluateWorldAtTime", () => {
  it("evaluates intrinsic world animation at mapped world time", () => {
    const result = evaluateWorldAtTime(world, 2, { offset: 0, rate: 1 });
    expect(result.worldTime).toBe(2);
    expect(result.meshes[0].transform.rotation[1]).toBe(72);
    expect(result.cameras[0].fov).toBe(66);
    expect(result.lights[0].intensity).toBe(3);
  });
  it("uses the view's offset and playback rate", () => {
    const result = evaluateWorldAtTime(world, 2, { offset: 1, rate: 2 });
    expect(result.worldTime).toBe(5);
    expect(result.meshes[0].transform.rotation[1]).toBe(180);
    expect(result.meshes[0].transform.position[0]).toBe(50);
  });
  it("allows two views to observe the same world at different world times", () => {
    const a = evaluateWorldAtTime(world, 2, { offset: 0, rate: 1 });
    const b = evaluateWorldAtTime(world, 2, { offset: 6, rate: 1 });
    expect(a.worldTime).toBe(2);
    expect(b.worldTime).toBe(8);
    expect(a.meshes[0].transform.position[0]).toBe(20);
    expect(b.meshes[0].transform.position[0]).toBe(80);
  });
  it("evaluates a looped world through mapped time", () => {
    const result = evaluateWorldAtTime(world, 12, {
      offset: 0,
      rate: 1,
      loop: true,
      inPoint: 0,
      outPoint: 10,
    });
    expect(result.worldTime).toBe(2);
    expect(result.meshes[0].transform.rotation[1]).toBe(72);
  });
  it("does not mutate the source world while evaluating", () => {
    const before = JSON.stringify(world);
    const first = evaluateWorldAtTime(world, 5, { offset: 0, rate: 1 });
    first.meshes[0].transform.position[0] = 999;
    first.meshes[0].transform.rotation[1] = 999;
    first.cameras[0].position[0] = 999;
    expect(JSON.stringify(world)).toBe(before);
    const second = evaluateWorldAtTime(world, 5, { offset: 0, rate: 1 });
    expect(second.meshes[0].transform.position[0]).toBe(50);
    expect(second.meshes[0].transform.rotation[1]).toBe(180);
    expect(second.cameras[0].position[0]).toBe(0);
  });
});
