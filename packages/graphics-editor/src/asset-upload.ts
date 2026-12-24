import type { GraphicsAsset, Layer } from "./types";

export type AssetUploadHost = (file: File) => Promise<GraphicsAsset>;

export async function uploadImageForLayer(
  layer: Layer,
  file: File,
  upload: AssetUploadHost,
): Promise<{ asset: GraphicsAsset; patch: Partial<Layer>; layer: Layer }> {
  const asset = await upload(file);
  if (asset.type !== "image") {
    throw new Error("The upload host did not return an image asset.");
  }
  const patch = { src: asset.url, assetId: asset.id };
  return {
    asset,
    patch,
    layer: { ...layer, ...patch },
  };
}
