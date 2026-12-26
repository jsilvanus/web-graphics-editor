import { describe, expect, it } from "vitest";
import { foldLinePositions, foldPanelGeometry, mmToPx, pxToMm } from "./print-units";

describe("print units", () => {
  it.each([
    ["A4", 210, 2480.314960629921],
    ["A5", 148, 1748.0314960629921],
    ["tabloid width", 279.4, 3300],
  ])("converts %s exactly at 300 DPI", (_name, millimetres, pixels) => {
    expect(mmToPx(millimetres, 300)).toBeCloseTo(pixels, 12);
    expect(pxToMm(pixels, 300)).toBeCloseTo(millimetres, 12);
  });

  it("converts common print dimensions in both directions", () => {
    expect(mmToPx(0, 300)).toBe(0);
    expect(pxToMm(0, 300)).toBe(0);
    expect(pxToMm(mmToPx(297, 300), 300)).toBeCloseTo(297, 12);
    expect(mmToPx(pxToMm(3300, 300), 300)).toBeCloseTo(3300, 12);
  });

  it("calculates exact bifold and trifold panel geometry", () => {
    expect(foldLinePositions(210, "bifold")).toEqual([105]);
    expect(foldLinePositions(297, "trifold")).toEqual([99, 198]);
    expect(foldPanelGeometry(210, "bifold")).toEqual([
      { index: 0, x: 0, start: 0, end: 105, width: 105 },
      { index: 1, x: 105, start: 105, end: 210, width: 105 },
    ]);
    expect(foldPanelGeometry(300, "trifold").map(panel => panel.width)).toEqual([100, 100, 100]);
    expect(foldPanelGeometry(210, "none")).toEqual([{ index: 0, x: 0, start: 0, end: 210, width: 210 }]);
  });

  it("rejects invalid physical values", () => {
    expect(() => mmToPx(-1, 300)).toThrow("non-negative finite");
    expect(() => pxToMm(10, 0)).toThrow("positive finite");
    expect(() => foldPanelGeometry(Number.NaN, "bifold")).toThrow("positive finite");
  });
});
