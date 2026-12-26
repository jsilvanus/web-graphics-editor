import { describe, expect, it } from "vitest";
import type { GraphicsDocument } from "./types";
import {
  activePageLayers,
  addPage,
  documentPages,
  duplicatePage,
  removePage,
  reorderPages,
  updatePageNotes,
} from "./pages";

const legacyDocument = (): GraphicsDocument => ({
  width: 800,
  height: 600,
  background: "#fff",
  layers: [{ id: "legacy", type: "rectangle", x: 0, y: 0, width: 20, height: 20 }],
});

describe("page helpers", () => {
  it("migrates a single-page document only when a page is added", () => {
    const source = legacyDocument();
    const changed = addPage(source, { id: "two", name: "Two", kind: "page" });

    expect(source.pages).toBeUndefined();
    expect(changed.layers).toBe(source.layers);
    expect(changed.pages).toHaveLength(2);
    expect(changed.pages?.[0]).toMatchObject({
      id: "page-1",
      name: "Page 1",
      layers: source.layers,
      width: 800,
      height: 600,
    });
    expect(changed.pages?.[1]).toMatchObject({ id: "two", name: "Two", layers: [] });
    expect(documentPages(source)[0]?.layers).toBe(source.layers);
  });

  it("duplicates, reorders and removes pages immutably", () => {
    const document = addPage(addPage(legacyDocument(), { id: "two", name: "Two" }), {
      id: "three",
      name: "Three",
    });
    const duplicated = duplicatePage(document, "two", "two-copy");
    expect(document.pages?.map(page => page.id)).toEqual(["page-1", "two", "three"]);
    expect(duplicated.pages?.map(page => page.id)).toEqual(["page-1", "two", "two-copy", "three"]);
    expect(duplicated.pages?.[2]).not.toBe(document.pages?.[1]);
    expect(duplicated.pages?.[2]?.layers).not.toBe(document.pages?.[1]?.layers);

    const reordered = reorderPages(duplicated, "two-copy", 0);
    expect(reordered.pages?.map(page => page.id)).toEqual(["two-copy", "page-1", "two", "three"]);
    expect(removePage(reordered, "two").pages?.map(page => page.id)).toEqual(["two-copy", "page-1", "three"]);
  });

  it("updates speaker notes and resolves active layers for pages and slides", () => {
    const source = addPage(legacyDocument(), {
      id: "slide",
      name: "Opening",
      kind: "slide",
      layers: [{ id: "slide-layer", type: "rectangle", x: 1, y: 2, width: 3, height: 4 }],
    });
    const changed = updatePageNotes(source, "slide", "Welcome everyone");

    expect(source.pages?.[1]?.speakerNotes).toBeUndefined();
    expect(changed.pages?.[1]?.speakerNotes).toBe("Welcome everyone");
    expect(activePageLayers(changed, "slide")).toBe(changed.pages?.[1]?.layers);
    expect(activePageLayers(changed, "missing")).toEqual([]);
    expect(activePageLayers(legacyDocument())).toEqual(legacyDocument().layers);
  });
});
