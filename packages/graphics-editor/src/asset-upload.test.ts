import { describe, expect, it, vi } from "vitest";
import { uploadImageForLayer } from "./asset-upload";
import type { GraphicsAsset, Layer } from "./types";

describe("uploadImageForLayer", () => {
  it("gives the selected file to the host and applies its returned asset to the layer", async () => {
    const file = new File(["image"], "mark.png", { type: "image/png" });
    const asset: GraphicsAsset = {
      id: "uploaded-1",
      name: "mark.png",
      url: "https://assets.example.test/mark.png",
      type: "image",
    };
    const upload = vi.fn(async () => asset);
    const layer: Layer = {
      id: "image-1",
      type: "image",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    };

    const result = await uploadImageForLayer(layer, file, upload);

    expect(upload).toHaveBeenCalledWith(file);
    expect(result.asset).toBe(asset);
    expect(result.patch).toMatchObject({ src: asset.url, assetId: asset.id });
    expect(result.layer).toMatchObject({ src: asset.url, assetId: asset.id });
  });

  it("refuses a host result that is not an image", async () => {
    await expect(
      uploadImageForLayer(
        { id: "image", type: "image", x: 0, y: 0, width: 1, height: 1 },
        new File(["font"], "font.bin"),
        async () => ({ id: "font", name: "Font", url: "font", type: "font" }),
      ),
    ).rejects.toThrow("did not return an image");
  });
});
