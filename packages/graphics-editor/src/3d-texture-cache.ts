import * as THREE from "three";
import type { GraphicsAsset } from "./types";

export type TexturePurpose = "color" | "data";
type TextureLoader = (url: string) => Promise<THREE.Texture>;

interface TextureEntry {
  key: string;
  texture: THREE.Texture;
  ready: Promise<THREE.Texture>;
  references: number;
}

function textureKey(asset: GraphicsAsset, purpose: TexturePurpose): string {
  return `${asset.id}:${purpose}:${asset.url}`;
}

export class TextureCache {
  private entries = new Map<string, TextureEntry>();

  constructor(private readonly load: TextureLoader = url => new THREE.TextureLoader().loadAsync(url)) {}

  private ensure(asset: GraphicsAsset, purpose: TexturePurpose): TextureEntry {
    const key = textureKey(asset, purpose);
    let entry = this.entries.get(key);
    if (!entry) {
      const texture = new THREE.Texture();
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = purpose === "color" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      const ready = this.load(asset.url).then(loaded => {
        texture.image = loaded.image;
        texture.needsUpdate = true;
        loaded.dispose();
        return texture;
      });
      void ready.catch(error => console.error(`Failed to load 3D texture "${asset.id}".`, error));
      entry = { key, texture, ready, references: 0 };
      this.entries.set(key, entry);
    }
    return entry;
  }

  acquire(asset: GraphicsAsset, purpose: TexturePurpose): THREE.Texture {
    const entry = this.ensure(asset, purpose);
    entry.references++;
    return entry.texture;
  }

  async preload(assets: Iterable<GraphicsAsset>, purpose: TexturePurpose = "color"): Promise<void> {
    const pending: Promise<THREE.Texture>[] = [];
    for (const asset of assets) {
      const entry = this.ensure(asset, purpose);
      pending.push(entry.ready);
    }
    await Promise.all(pending.map(entry => entry.catch(() => undefined)));
  }

  ready(asset: GraphicsAsset, purpose: TexturePurpose): Promise<THREE.Texture> {
    return this.ensure(asset, purpose).ready;
  }

  release(asset: GraphicsAsset, purpose: TexturePurpose): void {
    const entry = this.entries.get(textureKey(asset, purpose));
    if (!entry) return;
    entry.references = Math.max(0, entry.references - 1);
    if (entry.references === 0) {
      entry.texture.dispose();
      this.entries.delete(entry.key);
    }
  }

  dispose(): void {
    for (const entry of this.entries.values()) entry.texture.dispose();
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}

export function textureAssetsForMaterials(
  worldMaterials: Array<{
    textureAssetId?: string;
    normalAssetId?: string;
    roughnessAssetId?: string;
    emissiveAssetId?: string;
  }>,
  assets: GraphicsAsset[],
): Array<{ asset: GraphicsAsset; purpose: TexturePurpose }> {
  const byId = new Map(assets.map(asset => [asset.id, asset]));
  const result: Array<{ asset: GraphicsAsset; purpose: TexturePurpose }> = [];
  for (const material of worldMaterials) {
    if (material.textureAssetId && byId.has(material.textureAssetId))
      result.push({ asset: byId.get(material.textureAssetId)!, purpose: "color" });
    if (material.normalAssetId && byId.has(material.normalAssetId))
      result.push({ asset: byId.get(material.normalAssetId)!, purpose: "data" });
    if (material.roughnessAssetId && byId.has(material.roughnessAssetId))
      result.push({ asset: byId.get(material.roughnessAssetId)!, purpose: "data" });
    if (material.emissiveAssetId && byId.has(material.emissiveAssetId))
      result.push({ asset: byId.get(material.emissiveAssetId)!, purpose: "color" });
  }
  return result;
}
