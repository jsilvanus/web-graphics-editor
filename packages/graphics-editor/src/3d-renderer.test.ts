import { describe, expect, it, vi } from "vitest";
import { createBoxMesh } from "./3d-primitives";
import { createThreeCamera, createThreeGeometry, createThreeScene } from "./3d-renderer";
import { disposeThreeScene } from "./3d-renderer-scene";
import { TextureCache } from "./3d-texture-cache";
import type { Graphics3DCamera, Graphics3DWorld, GraphicsAsset } from "./types";
import * as THREE from "three";

const camera: Graphics3DCamera = {
  id: "camera",
  position: [0, 0, 10],
  rotation: [0, 0, 0],
  projection: "perspective",
  fov: 60,
};

describe("Three.js 3D renderer", () => {
  it("maps arbitrary mesh geometry to BufferGeometry", () => {
    const mesh = createBoxMesh("box", 2, 4, 6);
    const geometry = createThreeGeometry(mesh);
    expect(geometry.getAttribute("position").count).toBe(36);
    expect(geometry.getIndex()).toBeNull();
    expect(geometry.getAttribute("normal")).toBeDefined();
    const normals = geometry.getAttribute("normal");
    const sourcePositions = mesh.geometry.vertices;
    const firstCorner = [sourcePositions[0], sourcePositions[1], sourcePositions[2]];
    const positions = geometry.getAttribute("position");
    const matches: number[] = [];
    for (let index = 0; index < positions.count; index++)
      if (
        positions.getX(index) === firstCorner[0] &&
        positions.getY(index) === firstCorner[1] &&
        positions.getZ(index) === firstCorner[2]
      )
        matches.push(index);
    expect(matches.length).toBeGreaterThan(1);
    for (const index of matches.slice(1))
      expect([normals.getX(index), normals.getY(index), normals.getZ(index)]).toEqual([
        normals.getX(matches[0]),
        normals.getY(matches[0]),
        normals.getZ(matches[0]),
      ]);
    geometry.dispose();
  });

  it("creates a scene with transformed mesh and lights", () => {
    const mesh = createBoxMesh("box", 2, 4, 6, {
      position: [1, 2, 3],
      rotation: [0.1, 0.2, 0.3],
      scale: [2, 1, 0.5],
    });
    const world: Graphics3DWorld = {
      id: "world",
      meshes: [mesh],
      cameras: [camera],
      lights: [{ id: "light", type: "ambient", intensity: 0.5 }],
    };
    const scene = createThreeScene(world);
    const object = scene.getObjectByName("box");
    expect(object).toBeDefined();
    expect(object?.position.toArray()).toEqual([1, 2, 3]);
    expect(object?.scale.toArray()).toEqual([2, 1, 0.5]);
    expect(scene.children).toHaveLength(2);
  });

  it("applies include and exclude visibility filters", () => {
    const world: Graphics3DWorld = {
      id: "world",
      meshes: [createBoxMesh("one"), createBoxMesh("two")],
      cameras: [camera],
    };
    expect(
      createThreeScene(world, { visibility: { mode: "include", objects: ["one"] } }).getObjectByName("one"),
    ).toBeDefined();
    expect(
      createThreeScene(world, { visibility: { mode: "include", objects: ["one"] } }).getObjectByName("two"),
    ).toBeUndefined();
    expect(
      createThreeScene(world, { visibility: { mode: "exclude", objects: ["one"] } }).getObjectByName("one"),
    ).toBeUndefined();
  });

  it("creates both perspective and orthographic cameras", () => {
    const perspective = createThreeCamera(camera, 2);
    const orthographic = createThreeCamera({ ...camera, projection: "orthographic", zoom: 2 }, 2);
    expect(perspective.type).toBe("PerspectiveCamera");
    expect(orthographic.type).toBe("OrthographicCamera");
  });

  it("uses mesh opacity for the Three.js material", () => {
    const mesh = { ...createBoxMesh("faded"), opacity: 0.25 };
    const scene = createThreeScene({ id: "world", meshes: [mesh], cameras: [camera] });
    const material = (scene.getObjectByName("faded") as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(material.opacity).toBe(0.25);
    expect(material.transparent).toBe(true);
    disposeThreeScene(scene);
  });

  it("builds per-face material groups for multi-material meshes", () => {
    const mesh = createBoxMesh("multi");
    mesh.materialSlots = ["red", "blue"];
    mesh.geometry.faceMaterials = [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1];
    const geometry = createThreeGeometry(mesh);
    expect(geometry.groups).toHaveLength(6);
    expect(geometry.groups[0]).toEqual({ start: 0, count: 6, materialIndex: 0 });
    expect(geometry.groups[1]).toEqual({ start: 6, count: 6, materialIndex: 1 });
    geometry.dispose();
  });

  it("loads PBR texture maps with UV transforms", async () => {
    const asset: GraphicsAsset = {
      id: "texture",
      name: "Texture",
      type: "image",
      url: "data:image/png;base64,AA==",
    };
    const cache = new TextureCache(async () => new THREE.Texture());
    const mesh = createBoxMesh("textured");
    mesh.material = {
      textureAssetId: asset.id,
      normalAssetId: asset.id,
      roughnessAssetId: asset.id,
      emissiveAssetId: asset.id,
      uvScale: [2, 3],
      uvOffset: [0.1, 0.2],
      uvRotation: 0.25,
    };
    const world: Graphics3DWorld = { id: "world", meshes: [mesh], cameras: [camera] };
    await cache.preload([asset], "color");
    const scene = createThreeScene(world, undefined, {
      assets: [asset],
      textureCache: cache,
    });
    const object = scene.getObjectByName("textured") as THREE.Mesh;
    const material = object.material as THREE.MeshStandardMaterial;
    expect(material.map).toBeDefined();
    expect(material.normalMap).toBeDefined();
    expect(material.roughnessMap).toBeDefined();
    expect(material.emissiveMap).toBeDefined();
    expect(material.map?.repeat.toArray()).toEqual([2, 3]);
    expect(material.map?.offset.toArray()).toEqual([0.1, 0.2]);
    expect(material.map?.rotation).toBe(0.25);
    disposeThreeScene(scene);
    cache.dispose();
  });

  it("reference-counts cached textures and disposes after release", async () => {
    const asset: GraphicsAsset = { id: "cached", name: "Cached", type: "image", url: "data:image/png,x" };
    let loads = 0;
    const cache = new TextureCache(async () => {
      loads++;
      return new THREE.Texture();
    });
    const first = cache.acquire(asset, "color");
    const second = cache.acquire(asset, "color");
    const dispose = vi.spyOn(first, "dispose");
    await Promise.resolve();
    expect(first).toBe(second);
    expect(loads).toBe(1);
    cache.release(asset, "color");
    expect(cache.size()).toBe(1);
    cache.release(asset, "color");
    expect(cache.size()).toBe(0);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("updates material clones when an in-flight texture finishes loading", async () => {
    const asset: GraphicsAsset = { id: "late", name: "Late", type: "image", url: "data:image/png,late" };
    let finish!: (texture: THREE.Texture) => void;
    const cache = new TextureCache(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const mesh = createBoxMesh("late-texture");
    mesh.material = { textureAssetId: asset.id };
    const scene = createThreeScene({ id: "world", meshes: [mesh], cameras: [camera] }, undefined, {
      assets: [asset],
      textureCache: cache,
    });
    const material = (scene.getObjectByName("late-texture") as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    const image = { width: 1, height: 1 };
    finish(new THREE.Texture(image as never));
    await Promise.resolve();
    await Promise.resolve();
    expect(material.map?.image).toBe(image);
    disposeThreeScene(scene);
    cache.dispose();
  });

  it("does not reuse a cached texture when the asset URL changes", () => {
    const cache = new TextureCache(async () => new Promise(() => undefined));
    const first = { id: "same", name: "Same", type: "image" as const, url: "data:image/png,one" };
    const second = { ...first, url: "data:image/png,two" };
    const a = cache.acquire(first, "color");
    const b = cache.acquire(second, "color");
    expect(a).not.toBe(b);
    expect(cache.size()).toBe(2);
    cache.release(first, "color");
    cache.release(second, "color");
  });

  it("renders materials without a failed texture map", async () => {
    const asset: GraphicsAsset = {
      id: "missing",
      name: "Missing",
      type: "image",
      url: "data:image/png,missing",
    };
    const cache = new TextureCache(async () => {
      throw new Error("missing texture");
    });
    await cache.preload([asset]);
    const mesh = createBoxMesh("fallback");
    mesh.material = { color: "#ff0000", textureAssetId: asset.id };
    const scene = createThreeScene({ id: "world", meshes: [mesh], cameras: [camera] }, undefined, {
      assets: [asset],
      textureCache: cache,
    });
    await Promise.resolve();
    const material = (scene.getObjectByName("fallback") as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(material.map).toBeNull();
    expect(material.color.getHexString()).toBe("ff0000");
    disposeThreeScene(scene);
    cache.dispose();
  });
});
