import type { DocumentPage, GraphicsDocument } from "./types";

export type PageReference = string | number | DocumentPage;

let generatedPageSequence = 0;

function pageKindOf(document: GraphicsDocument, supplied?: DocumentPage["kind"]): "page" | "slide" {
  return supplied ?? document.pages?.find(page => page.kind)?.kind ?? "page";
}

function nextPageId(pages: readonly DocumentPage[]): string {
  let id: string;
  do {
    generatedPageSequence += 1;
    id = `page-${generatedPageSequence}`;
  } while (pages.some(page => page.id === id));
  return id;
}

function pageIndex(pages: readonly DocumentPage[], reference: PageReference): number {
  if (typeof reference === "number") return reference;
  const id = typeof reference === "string" ? reference : reference.id;
  return pages.findIndex(page => page.id === id);
}

function originalPage(document: GraphicsDocument, kind: "page" | "slide"): DocumentPage {
  return {
    id: "page-1",
    name: kind === "slide" ? "Slide 1" : "Page 1",
    kind,
    width: document.width,
    height: document.height,
    background: document.background,
    layers: document.layers,
  };
}

function pagesWithLegacyPage(document: GraphicsDocument, kind: "page" | "slide"): readonly DocumentPage[] {
  if (document.pages !== undefined) return document.pages;
  return [originalPage(document, kind)];
}

function replacePages(document: GraphicsDocument, pages: DocumentPage[]): GraphicsDocument {
  return { ...document, pages };
}

function createPage(
  document: GraphicsDocument,
  existing: readonly DocumentPage[],
  values: Partial<DocumentPage> = {},
): DocumentPage {
  const kind = pageKindOf(document, values.kind);
  const ordinal = existing.length + 1;
  return {
    id: values.id ?? nextPageId(existing),
    name: values.name ?? `${kind === "slide" ? "Slide" : "Page"} ${ordinal}`,
    kind: values.kind ?? kind,
    width: values.width,
    height: values.height,
    background: values.background,
    layers: values.layers ? [...values.layers] : [],
    speakerNotes: values.speakerNotes,
    transition: values.transition,
  };
}

/**
 * Append a page. A single-page document is represented as the first item before
 * the new page so the old top-level layers remain backward compatible.
 */
export function addPage(document: GraphicsDocument, values: Partial<DocumentPage> = {}): GraphicsDocument {
  const kind = pageKindOf(document, values.kind);
  const current = pagesWithLegacyPage(document, kind);
  const next = createPage(document, current, values);
  return replacePages(document, [...current, next]);
}

/** Duplicate a page immediately after the source page. */
export function duplicatePage(
  document: GraphicsDocument,
  reference: PageReference = 0,
  id = "",
): GraphicsDocument {
  const kind = pageKindOf(document);
  const current = pagesWithLegacyPage(document, kind);
  const index = pageIndex(current, reference);
  if (index < 0 || index >= current.length) return document;
  const source = current[index]!;
  const duplicate: DocumentPage = {
    ...source,
    id: id || nextPageId(current),
    name: `${source.name} copy`,
    layers: [...source.layers],
  };
  const pages = [...current];
  pages.splice(index + 1, 0, duplicate);
  return replacePages(document, pages);
}

/** Remove a page while leaving the source document and all page objects untouched. */
export function removePage(document: GraphicsDocument, reference: PageReference): GraphicsDocument {
  const current = pagesWithLegacyPage(document, pageKindOf(document));
  const index = pageIndex(current, reference);
  if (index < 0 || index >= current.length) return document;
  return replacePages(
    document,
    current.filter((_, pageNumber) => pageNumber !== index),
  );
}

/** Move a page, accepting either zero-based indices or page IDs for the source. */
export function reorderPages(document: GraphicsDocument, from: PageReference, to: number): GraphicsDocument {
  const current = pagesWithLegacyPage(document, pageKindOf(document));
  const fromIndex = pageIndex(current, from);
  const toIndex = Math.max(0, Math.min(to, current.length - 1));
  if (fromIndex < 0 || fromIndex >= current.length || current.length < 2 || fromIndex === toIndex) {
    return document;
  }
  const pages = [...current];
  const [moved] = pages.splice(fromIndex, 1);
  pages.splice(toIndex, 0, moved!);
  return replacePages(document, pages);
}

export function updatePageNotes(
  document: GraphicsDocument,
  reference: PageReference,
  speakerNotes: string,
): GraphicsDocument {
  const current = pagesWithLegacyPage(document, pageKindOf(document));
  const index = pageIndex(current, reference);
  if (index < 0 || index >= current.length) return document;
  const pages = current.map((page, pageNumber) => (pageNumber === index ? { ...page, speakerNotes } : page));
  return replacePages(document, pages);
}

export function activePageLayers(
  document: GraphicsDocument,
  reference?: PageReference,
): readonly DocumentPage["layers"][number][] {
  if (document.pages === undefined) return document.layers;
  if (document.pages.length === 0) return [];
  const index = reference === undefined ? 0 : pageIndex(document.pages, reference);
  return index >= 0 && index < document.pages.length ? document.pages[index]!.layers : [];
}

export function documentPages(document: GraphicsDocument): readonly DocumentPage[] {
  return pagesWithLegacyPage(document, pageKindOf(document));
}
