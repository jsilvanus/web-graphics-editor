import { describe, expect, it } from "vitest";
import {
  deserializeGraphicsDocument,
  GRAPHICS_DOCUMENT_VERSION,
  serializeGraphicsDocument,
} from "./serialization";
import { baseDocument } from "./test-fixtures";

describe("document serialization", () => {
  it("writes the current version", () =>
    expect(JSON.parse(serializeGraphicsDocument(baseDocument())).version).toBe(GRAPHICS_DOCUMENT_VERSION));
  it("round-trips the architectural collections", () => {
    const doc = baseDocument();
    const out = deserializeGraphicsDocument(serializeGraphicsDocument(doc));
    expect(out.compositions).toEqual(doc.compositions);
    expect(out.viewports).toEqual(doc.viewports);
    expect(out.timeline).toEqual(doc.timeline);
    expect(out.outputs).toEqual(doc.outputs);
  });
  it("round-trips layer hierarchy and viewport overrides", () => {
    const doc = baseDocument();
    doc.layers[1].parentId = "background";
    doc.layers[1].viewportOverrides = { venue: { visible: false, x: 20 } };
    const out = deserializeGraphicsDocument(serializeGraphicsDocument(doc));
    expect(out.layers[1].parentId).toBe("background");
    expect(out.layers[1].viewportOverrides?.venue).toEqual({ visible: false, x: 20 });
  });
  it("produces deterministic serialization across a round-trip", () => {
    const doc = baseDocument();
    const first = serializeGraphicsDocument(doc);
    const roundTripped = deserializeGraphicsDocument(first);
    expect(serializeGraphicsDocument(roundTripped)).toBe(first);
  });
  it("normalizes legacy rect layers", () => {
    const out = deserializeGraphicsDocument(
      JSON.stringify({
        width: 100,
        height: 100,
        layers: [{ id: "r", type: "rect", x: 0, y: 0, width: 10, height: 10 }],
      }),
    );
    expect(out.layers[0].type).toBe("rectangle");
  });
  it("rejects malformed documents", () => {
    expect(() => deserializeGraphicsDocument(JSON.stringify({ width: 100, height: 100 }))).toThrow(
      "Invalid graphics document shape",
    );
    expect(() => deserializeGraphicsDocument("null")).toThrow("Invalid graphics document");
  });
  it("round-trips pages, print spec, viewport metadata, and event-list layers", () => {
    const doc = baseDocument();
    doc.viewports = [
      {
        id: "ig-square",
        name: "IG Square",
        width: 1080,
        height: 1080,
        platform: "instagram",
        category: "social",
      },
    ];
    doc.print = {
      unit: "mm",
      dpi: 200,
      bleedMm: 0,
      marginMm: 10,
      fold: "none",
      colorProfile: "cmyk",
      iccProfile: "WAN-IFRAnewspaper26v5",
      pureBlackText: true,
      maxTacPercent: 240,
    };
    doc.pages = [
      {
        id: "slide-1",
        name: "Opening Slide",
        kind: "slide",
        speakerNotes: "Welcome congregation",
        layers: [
          {
            id: "events-1",
            type: "event-list",
            x: 40,
            y: 40,
            width: 800,
            height: 600,
            columns: 4,
            columnGap: 16,
            linkedNextLayerId: "events-2",
            eventItems: [
              { id: "ev-1", date: "2026-12-27", time: "10:00", title: "Messu", venue: "Keskuskirkko" },
            ],
          },
        ],
      },
    ];
    const out = deserializeGraphicsDocument(serializeGraphicsDocument(doc));
    expect(out.viewports).toEqual(doc.viewports);
    expect(out.print).toEqual(doc.print);
    expect(out.pages).toEqual(doc.pages);
  });
});
