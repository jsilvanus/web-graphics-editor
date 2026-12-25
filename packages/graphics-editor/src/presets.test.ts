import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentSettingsPanel, customDimensionPatch } from "./components/studio/DocumentSettingsPanel";
import { dimensionsToPixels, documentPresets, presetDocumentPatch, presetPixels } from "./presets";

describe("document presets", () => {
  it("contains every required output channel", () => {
    expect(new Set(documentPresets.map(preset => preset.category))).toEqual(
      new Set(["social", "projector", "presentation", "signage", "print", "newspaper"]),
    );
    expect(documentPresets).toHaveLength(19);
  });

  it("converts millimetres at the selected print resolution", () => {
    expect(dimensionsToPixels(210, 297, "mm", 300)).toEqual({ width: 2480, height: 3508 });
    expect(dimensionsToPixels(254, 365, "mm", 200)).toEqual({ width: 2000, height: 2874 });
  });

  it("keeps pixel presets in pixel units", () => {
    expect(presetPixels(documentPresets.find(preset => preset.id === "instagram-feed-square")!)).toEqual({
      width: 1080,
      height: 1080,
    });
    expect(
      presetDocumentPatch(documentPresets.find(preset => preset.id === "projector-widescreen")!).print,
    ).toBeUndefined();
  });

  it("retains newspaper print requirements", () => {
    const newspaper = documentPresets.find(preset => preset.id === "newspaper-monthly-tabloid")!;
    expect(newspaper.print).toMatchObject({
      unit: "mm",
      dpi: 200,
      colorProfile: "cmyk",
      iccProfile: "WAN-IFRAnewspaper26v5",
      pureBlackText: true,
      maxTacPercent: 240,
    });
  });

  it("emits converted custom dimensions and renders grouped controls accessibly", () => {
    expect(
      customDimensionPatch("width", 420, { width: 2480, height: 3508, print: { unit: "mm", dpi: 300 } }),
    ).toEqual({
      width: 4961,
      height: 3508,
    });
    const html = renderToStaticMarkup(
      createElement(DocumentSettingsPanel, {
        width: 1080,
        height: 1080,
        background: "#ffffff",
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('aria-labelledby="document-settings-title"');
    expect(html).toContain('<optgroup label="Social Media">');
    expect(html).toContain('type="color"');
  });

  it.each([
    [0, 100, "px", 96],
    [100, Number.NaN, "px", 96],
    [100, 100, "mm", 0],
  ] as const)("rejects invalid dimensions and DPI (%s, %s, %s, %s)", (width, height, unit, dpi) => {
    expect(() => dimensionsToPixels(width, height, unit, dpi)).toThrow();
  });
});
