import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TextLayerRenderer, textRunLines, textRunText } from "./TextLayerRenderer";
import type { Layer, TextRun } from "../../../types";

describe("text list rendering", () => {
  it("splits rich runs into lines without losing formatting", () => {
    const runs: TextRun[] = [
      { text: "First\nSec", fontWeight: 700 },
      { text: "ond\nThird", color: "#f00" },
    ];
    expect(textRunLines(runs)).toEqual([
      [{ text: "First", fontWeight: 700 }],
      [
        { text: "Sec", fontWeight: 700 },
        { text: "ond", color: "#f00" },
      ],
      [{ text: "Third", color: "#f00" }],
    ]);
    expect(textRunText(runs)).toBe("First\nSecond\nThird");
  });

  it.each([
    ["bullet", "ul"],
    ["number", "ol"],
  ] as const)("renders %s text as a %s list", (listStyle, tag) => {
    const layer: Layer = {
      id: "list",
      type: "text",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      text: "One\nTwo",
      textStyle: { listStyle },
    };
    const html = renderToStaticMarkup(<TextLayerRenderer layer={layer} />);
    expect(html).toContain(`<${tag}`);
    expect(html).toContain("<li>One</li><li>Two</li>");
  });
});
