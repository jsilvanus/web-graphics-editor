import { type ChangeEvent, type FC } from "react";
import { documentPages, reorderPages } from "../../pages";
import type { DocumentPage, GraphicsDocument } from "../../types";

export interface PageStripProps {
  pages?: readonly DocumentPage[];
  document?: GraphicsDocument;
  activePageId?: string;
  kind?: "page" | "slide";
  onSelectPage?: (pageId: string, index: number) => void;
  onPageSelect?: (pageId: string, index: number) => void;
  onAddPage?: (page: DocumentPage) => void;
  onDuplicatePage?: (pageId: string) => void;
  onDeletePage?: (pageId: string) => void;
  onRemovePage?: (pageId: string) => void;
  onReorderPage?: (pageId: string, toIndex: number, fromIndex: number) => void;
  onReorderPages?: (fromIndex: number, toIndex: number) => void;
  onPagesChange?: (pages: DocumentPage[]) => void;
  onDocumentChange?: (document: GraphicsDocument) => void;
  onNotesChange?: (pageId: string, notes: string) => void;
  onPageNotesChange?: (pageId: string, notes: string) => void;
}

function generatedStripPageId(pages: readonly DocumentPage[]): string {
  let number = pages.length + 1;
  let id = `page-${number}`;
  while (pages.some(page => page.id === id)) {
    number += 1;
    id = `page-${number}`;
  }
  return id;
}

export function createStripPage(
  pages: readonly DocumentPage[],
  kind: "page" | "slide",
  source?: DocumentPage,
): DocumentPage {
  const ordinal = pages.length + 1;
  return {
    id: generatedStripPageId(pages),
    name: `${kind === "slide" ? "Slide" : "Page"} ${ordinal}`,
    kind,
    width: source?.width,
    height: source?.height,
    background: source?.background,
    layers: [],
  };
}

export const PageStrip: FC<PageStripProps> = ({
  pages: suppliedPages,
  document,
  activePageId,
  kind: suppliedKind,
  onSelectPage,
  onPageSelect,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onRemovePage,
  onReorderPage,
  onReorderPages,
  onPagesChange,
  onDocumentChange,
  onNotesChange,
  onPageNotesChange,
}) => {
  const pages = suppliedPages ?? (document ? documentPages(document) : []);
  const currentIndex = Math.max(0, activePageId ? pages.findIndex(page => page.id === activePageId) : 0);
  const activePage = pages[currentIndex];
  const kind = suppliedKind ?? activePage?.kind ?? pages.find(page => page.kind)?.kind ?? "page";
  const canDelete = pages.length > 1 && activePage !== undefined;

  const publishDocument = (changedPages: DocumentPage[]) => {
    onPagesChange?.(changedPages);
    if (document && onDocumentChange) onDocumentChange({ ...document, pages: changedPages });
  };

  const add = () => {
    const page = createStripPage(pages, kind, activePage);
    onAddPage?.(page);
    publishDocument([...pages, page]);
  };

  const duplicate = () => {
    if (!activePage) return;
    const sourceIndex = currentIndex;
    const page: DocumentPage = {
      ...activePage,
      id: generatedStripPageId(pages),
      name: `${activePage.name} copy`,
      layers: [...activePage.layers],
    };
    const changed = [...pages];
    changed.splice(sourceIndex + 1, 0, page);
    onDuplicatePage?.(activePage.id);
    publishDocument(changed);
  };

  const remove = () => {
    if (!activePage || !canDelete) return;
    onDeletePage?.(activePage.id);
    onRemovePage?.(activePage.id);
    publishDocument(pages.filter(page => page.id !== activePage.id));
  };

  const reorder = (toIndex: number) => {
    if (!activePage || toIndex < 0 || toIndex >= pages.length || toIndex === currentIndex) return;
    onReorderPage?.(activePage.id, toIndex, currentIndex);
    onReorderPages?.(currentIndex, toIndex);
    if (document) {
      const changed = reorderPages({ ...document, pages: [...pages] }, activePage.id, toIndex);
      publishDocument([...(changed.pages ?? pages)]);
    } else {
      const changed = [...pages];
      const [page] = changed.splice(currentIndex, 1);
      changed.splice(toIndex, 0, page!);
      publishDocument(changed);
    }
  };

  const notesChanged = (event: ChangeEvent<HTMLTextAreaElement>) => {
    if (!activePage) return;
    const notes = event.currentTarget.value;
    onNotesChange?.(activePage.id, notes);
    onPageNotesChange?.(activePage.id, notes);
    publishDocument(pages.map(page => (page.id === activePage.id ? { ...page, speakerNotes: notes } : page)));
  };

  return (
    <section className="ge-page-strip" aria-label={kind === "slide" ? "Slides" : "Pages"}>
      <div role="list" aria-label={kind === "slide" ? "Slide strip" : "Page strip"}>
        {pages.map((page, index) => (
          <button
            role="listitem"
            type="button"
            key={page.id}
            className="ge-page-strip__thumbnail"
            aria-label={`${page.kind === "slide" ? "Select slide" : "Select page"} ${index + 1}: ${page.name}`}
            aria-pressed={page.id === activePage?.id}
            onClick={() => {
              onSelectPage?.(page.id, index);
              onPageSelect?.(page.id, index);
            }}
          >
            <span aria-hidden="true">{index + 1}</span>
            <strong>{page.name}</strong>
            <small>{page.layers.length} layers</small>
          </button>
        ))}
      </div>
      <nav aria-label={kind === "slide" ? "Slide actions" : "Page actions"}>
        <button type="button" aria-label={kind === "slide" ? "Add slide" : "Add page"} onClick={add}>
          Add
        </button>
        <button
          type="button"
          aria-label={kind === "slide" ? "Duplicate slide" : "Duplicate page"}
          disabled={!activePage}
          onClick={duplicate}
        >
          Duplicate
        </button>
        <button
          type="button"
          aria-label="Move page earlier"
          disabled={currentIndex <= 0}
          onClick={() => reorder(currentIndex - 1)}
        >
          Move left
        </button>
        <button
          type="button"
          aria-label="Move page later"
          disabled={currentIndex >= pages.length - 1}
          onClick={() => reorder(currentIndex + 1)}
        >
          Move right
        </button>
        <button
          type="button"
          aria-label={kind === "slide" ? "Delete slide" : "Delete page"}
          disabled={!canDelete}
          onClick={remove}
        >
          Delete
        </button>
      </nav>
      {activePage?.kind === "slide" || (activePage && kind === "slide") ? (
        <details className="ge-page-strip__notes">
          <summary>Speaker notes</summary>
          <label>
            Notes for {activePage.name}
            <textarea
              aria-label={`Speaker notes for ${activePage.name}`}
              value={activePage.speakerNotes ?? ""}
              onChange={notesChanged}
            />
          </label>
        </details>
      ) : null}
    </section>
  );
};
