import { describe, expect, it } from "vitest";
import { layerStyle, nodesToD } from "./geometry";
import type { Layer } from "./types";

const layer: Layer = {
  id: "shape",
  type: "rectangle",
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  rotation: 12,
  style: {
    background: "#123456",
    opacity: 0.5,
    "box-shadow": "0 4px 12px #0008",
    border: "2px solid white",
  },
};

describe("layer rendering style", () => {
  it("keeps every segment of an open path", () => {
    expect(
      nodesToD([
        { x: 10, y: 10 },
        { x: 30, y: 30, handleIn: { x: 20, y: 20 } },
        { x: 50, y: 10 },
      ]),
    ).toBe("M 10 10 C 10 10 20 20 30 30 L 50 10");
  });

  it("maps document geometry and transforms to CSS", () => {
    expect(layerStyle(layer, false)).toMatchObject({
      position: "absolute",
      left: 10,
      top: 20,
      width: 100,
      height: 50,
      transform: "rotate(12deg)",
      boxSizing: "border-box",
    });
  });

  it("preserves visual style properties", () => {
    expect(layerStyle(layer, false)).toMatchObject({
      background: "#123456",
      opacity: 0.5,
      boxShadow: "0 4px 12px #0008",
      border: "2px solid white",
    });
  });

  it("converts a document gradient into CSS backgroundImage", () => {
    const gradientLayer: Layer = {
      ...layer,
      gradient: {
        type: "linear",
        angle: 90,
        stops: [
          { offset: 0, color: "#000" },
          { offset: 1, color: "#fff" },
        ],
      },
    };
    expect(layerStyle(gradientLayer, false).backgroundImage).toContain("linear-gradient");
  });

  it("adds the selection outline without replacing visual styling", () => {
    expect(layerStyle(layer, true)).toMatchObject({
      outline: "3px solid #38bdf8",
      background: "#123456",
      opacity: 0.5,
    });
  });
});
