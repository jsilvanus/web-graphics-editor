import * as THREE from "three";
import type { Graphics3DMaterial, GraphicsAsset } from "./types";
import { TextureCache } from "./3d-texture-cache";

export interface ThreeMaterialTextures {
  cache: TextureCache;
  assets: Map<string, GraphicsAsset>;
}

/** Convert the editor material model into a basic Three.js PBR material. */
export function createThreeMaterial(
  material?: Graphics3DMaterial,
  textures?: ThreeMaterialTextures,
): THREE.MeshStandardMaterial {
  const value = material ?? {};
  const opacity = value.opacity ?? 1;
  const result = new THREE.MeshStandardMaterial({
    color: value.color ?? "#ffffff",
    opacity,
    transparent: opacity < 1,
    metalness: value.metalness ?? 0,
    roughness: value.roughness ?? 0.8,
    wireframe: value.wireframe ?? false,
    flatShading: !value.smoothShading,
    emissive: value.emissiveColor ?? "#000000",
    emissiveIntensity: value.emissiveIntensity ?? 1,
  });
  if (!textures) return result;
  const release: Array<() => void> = [];
  const attach = (
    assetId: string | undefined,
    purpose: "color" | "data",
    apply: (texture: THREE.Texture | null) => void,
  ) => {
    if (!assetId) return;
    const asset = textures.assets.get(assetId);
    if (!asset) return;
    const cached = textures.cache.acquire(asset, purpose);
    const texture = cached.clone();
    apply(texture);
    void textures.cache.ready(asset, purpose).catch(() => {
      apply(null);
      texture.dispose();
      result.needsUpdate = true;
    });
    release.push(() => {
      texture.dispose();
      textures.cache.release(asset, purpose);
    });
  };
  attach(value.textureAssetId, "color", texture => {
    result.map = texture;
  });
  attach(value.normalAssetId, "data", texture => {
    result.normalMap = texture;
  });
  attach(value.roughnessAssetId, "data", texture => {
    result.roughnessMap = texture;
  });
  attach(value.emissiveAssetId, "color", texture => {
    result.emissiveMap = texture;
  });
  for (const texture of [result.map, result.normalMap, result.roughnessMap, result.emissiveMap])
    if (texture) {
      texture.offset.set(...(value.uvOffset ?? [0, 0]));
      texture.repeat.set(...(value.uvScale ?? [1, 1]));
      texture.center.set(0.5, 0.5);
      texture.rotation = value.uvRotation ?? 0;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
    }
  const originalDispose = result.dispose.bind(result);
  result.dispose = () => {
    for (const dispose of release) dispose();
    originalDispose();
  };
  return result;
}
