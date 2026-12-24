import { describe, expect, it } from "vitest";
import { imageLayerStyle } from "./ImageLayerRenderer";
import { layerStyle } from "../../../geometry";
import type { Layer } from "../../../types";

const image: Layer = {
  id: "image",
  type: "image",
  x: 0,
  y: 0,
  width: 320,
  height: 180,
  src: "data:image/png;base64,AAAA",
  style: {
    filter: "brightness(0.8) blur(6px)",
    "clip-path": "ellipse(50% 45% at 50% 50%)",
  },
};

describe("ImageLayerRenderer styles", () => {
  it("renders blur and a mask on the image content", () => {
    expect(imageLayerStyle(image)).toMatchObject({
      filter: "brightness(0.8) blur(6px)",
      clipPath: "ellipse(50% 45% at 50% 50%)",
    });
  });

  it("keeps image content effects off the layer frame", () => {
    const frame = layerStyle(image, true);
    expect(frame).not.toHaveProperty("filter");
    expect(frame).not.toHaveProperty("clipPath");
  });
});
