import { describe, expect, it } from "vitest";
import { replaceTextRunContent, textPropertyValue, toggleTextRunDecoration } from "./TextProperties";
import type { Layer } from "../../types";

const layer: Layer = {
  id: "title",
  type: "text",
  x: 0,
  y: 0,
  width: 200,
  height: 50,
  text: "Styled text",
  textRuns: [
    { text: "Styled ", color: "#ff0000" },
    { text: "text", fontWeight: 700, textDecoration: "underline" },
  ],
};

describe("text run decoration", () => {
  it("toggles decoration on only the selected run", () => {
    const runs = toggleTextRunDecoration(layer, 1, "line-through");
    expect(runs[0]).toEqual(layer.textRuns?.[0]);
    expect(runs[1]).toEqual({
      text: "text",
      fontWeight: 700,
      textDecoration: "line-through",
    });
  });

  it("turns the selected decoration off", () => {
    expect(toggleTextRunDecoration(layer, 1, "underline")[1]?.textDecoration).toBe("none");
  });

  it("creates a run for text without explicit runs", () => {
    expect(toggleTextRunDecoration({ ...layer, textRuns: undefined }, 0, "underline")).toEqual([
      { text: "Styled text", textDecoration: "underline" },
    ]);
  });

  it("migrates inherited decoration before changing a run", () => {
    const legacy: Layer = {
      ...layer,
      style: { "text-decoration": "line-through" },
      textRuns: [{ text: "One" }, { text: "Two" }],
    };
    expect(toggleTextRunDecoration(legacy, 1, "underline")).toEqual([
      { text: "One", textDecoration: "line-through" },
      { text: "Two", textDecoration: "underline" },
    ]);
  });

  it("keeps rich run content in sync with a full text replacement", () => {
    expect(textPropertyValue(layer)).toBe("Styled text");
    expect(replaceTextRunContent(layer, "Replacement")).toEqual([{ text: "Replacement", color: "#ff0000" }]);
    expect(replaceTextRunContent({ ...layer, textRuns: undefined }, "Plain")).toBeUndefined();
  });
});
