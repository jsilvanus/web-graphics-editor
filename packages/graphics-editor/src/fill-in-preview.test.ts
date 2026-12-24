import { describe, expect, it } from "vitest";
import { previewLayer } from "./fill-in-preview";
import type { Layer } from "./types";

const bound: Layer = {
  id: "title",
  type: "text",
  binding: "Title",
  x: 0,
  y: 0,
  width: 100,
  height: 40,
  text: "{Title}",
  textStyle: { fontSize: 40 },
  textRuns: [{ text: "{Title}", color: "#ffffff", fontWeight: 700 }],
};

describe("previewLayer", () => {
  it("shows the bound value in place of the placeholder and keeps the first run's formatting", () => {
    const shown = previewLayer(bound, { enabled: true, values: { Title: "Kiitos" } });
    expect(shown.text).toBe("Kiitos");
    expect(shown.textRuns).toEqual([{ text: "Kiitos", color: "#ffffff", fontWeight: 700 }]);
  });

  it("shows nothing for a missing value, as the export does", () => {
    const shown = previewLayer(bound, { enabled: true, values: {} });
    expect(shown.text).toBe("");
    expect(shown.textRuns).toEqual([{ text: "", color: "#ffffff", fontWeight: 700 }]);
  });

  it("leaves unbound and non-text layers unchanged", () => {
    const plain: Layer = { ...bound, binding: undefined, text: "Static" };
    const rect: Layer = { id: "r", type: "rectangle", x: 0, y: 0, width: 10, height: 10 };
    const values = { Title: "x" };
    expect(previewLayer(plain, { enabled: true, values })).toBe(plain);
    expect(previewLayer(rect, { enabled: true, values })).toBe(rect);
  });

  it("does not change the document layer it was given", () => {
    previewLayer(bound, { enabled: true, values: { Title: "Changed" } });
    expect(bound.text).toBe("{Title}");
  });
});
