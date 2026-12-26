import { describe, expect, it } from "vitest";
import type { GraphicsDocument, Layer, Viewport } from "./types";
import {
  reflowDocumentViewports,
  reflowLayerForViewport,
  reflowViewportOverride,
  viewportReflowTransform,
} from "./viewport-reflow";

const source = { width: 1080, height: 1080 };
const layer: Layer = {
  id: "title",
  type: "text",
  x: 90,
  y: 120,
  width: 900,
  height: 120,
  textStyle: { fontSize: 48 },
};

describe("viewport reflow", () => {
  it.each([
    ["portrait", { id: "portrait", width: 1080, height: 1350 }, { x: 90, y: 255, width: 900, height: 120 }],
    ["story", { id: "story", width: 1080, height: 1920 }, { x: 90, y: 540, width: 900, height: 120 }],
    ["wide", { id: "wide", width: 1920, height: 1080 }, { x: 510, y: 120, width: 900, height: 120 }],
  ] as const)("centres proportionally for %s", (_name, target, expected) => {
    expect(reflowViewportOverride(layer, source, target)).toEqual(expected);
  });

  it("preserves scaled margins and does not distort the layer", () => {
    const override = reflowViewportOverride(
      { ...layer, x: 80, y: 120, width: 920, height: 300 },
      { width: 1080, height: 1080 },
      { width: 540, height: 960 },
    );
    expect(override).toEqual({ x: 40, y: 270, width: 460, height: 150 });
    expect((override.height ?? 0) / (override.width ?? 1)).toBeCloseTo(300 / 920);
  });

  it("retains text sizing by using geometry-only overrides", () => {
    const target: Viewport = { id: "wide", width: 1920, height: 1080 };
    const reflowed = reflowLayerForViewport(layer, source, target);
    expect(reflowed.textStyle).toEqual({ fontSize: 48 });
    expect(reflowed.viewportOverrides?.wide).not.toHaveProperty("textStyle");
  });

  it("keeps authored per-viewport tweaks without mutating the base layer", () => {
    const original: Layer = {
      ...layer,
      viewportOverrides: { story: { x: 120, visible: false } },
    };
    const target: Viewport = { id: "story", width: 1080, height: 1920 };
    const reflowed = reflowLayerForViewport(original, source, target);
    expect(original.viewportOverrides?.story).toEqual({ x: 120, visible: false });
    expect(original.x).toBe(90);
    expect(reflowed.viewportOverrides?.story).toEqual({
      x: 120,
      y: 540,
      width: 900,
      height: 120,
      visible: false,
    });
  });

  it("only writes selected target overrides and rejects invalid dimensions", () => {
    const document: GraphicsDocument = {
      ...source,
      layers: [layer],
      viewports: [
        { id: "portrait", width: 1080, height: 1350 },
        { id: "story", width: 1080, height: 1920 },
      ],
    };
    const next = reflowDocumentViewports(document, ["portrait"]);
    expect(next.layers[0].viewportOverrides?.portrait).toBeDefined();
    expect(next.layers[0].viewportOverrides?.story).toBeUndefined();
    expect(document.layers[0].viewportOverrides).toBeUndefined();
    expect(() => viewportReflowTransform({ width: 0, height: 1 }, source)).toThrow();
  });
});
