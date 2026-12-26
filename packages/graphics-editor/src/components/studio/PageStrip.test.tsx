import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DocumentPage } from "../../types";
import { PageStrip } from "./PageStrip";
import { printGuideGeometry, PrintGuidesOverlay } from "./PrintGuidesOverlay";
import { presentationKeyboardAction, PresentationViewerView } from "./PresentationViewer";

const pages: DocumentPage[] = [
  { id: "one", name: "Opening", kind: "slide", layers: [], speakerNotes: "Welcome" },
  { id: "two", name: "Hymn", kind: "slide", layers: [] },
  { id: "three", name: "Closing", kind: "slide", layers: [] },
];

function elements(node: ReactNode): Array<ReactElement<Record<string, any>>> {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<Record<string, any>>;
  return [element, ...elements(element.props.children as ReactNode)];
}

describe("PageStrip", () => {
  it("switches pages and exposes page operations", () => {
    const onSelect = vi.fn();
    const onPagesChange = vi.fn();
    const onReorder = vi.fn();
    const view = PageStrip({
      pages,
      activePageId: "two",
      onSelectPage: onSelect,
      onPagesChange,
      onReorderPages: onReorder,
    }) as unknown as ReactNode;
    const buttons = elements(view).filter(element => element.type === "button");

    buttons.find(element => element.props["aria-label"] === "Select slide 3: Closing")?.props.onClick();
    expect(onSelect).toHaveBeenCalledWith("three", 2);

    buttons.find(element => element.props["aria-label"] === "Move page later")?.props.onClick();
    expect(onReorder).toHaveBeenCalledWith(1, 2);
    expect(onPagesChange).toHaveBeenLastCalledWith([pages[0], pages[2], pages[1]]);

    buttons.find(element => element.props["aria-label"] === "Add slide")?.props.onClick();
    expect(onPagesChange.mock.lastCall?.[0]).toHaveLength(4);

    const duplicate = buttons.find(element => element.props["aria-label"] === "Duplicate slide");
    duplicate?.props.onClick();
    expect(onPagesChange.mock.lastCall?.[0][2]).toMatchObject({
      name: "Hymn copy",
      layers: [],
    });

    buttons.find(element => element.props["aria-label"] === "Delete slide")?.props.onClick();
    expect(onPagesChange.mock.lastCall?.[0].map((page: DocumentPage) => page.id)).toEqual(["one", "three"]);
  });

  it("renders and updates speaker notes for slides", () => {
    const onNotesChange = vi.fn();
    const onPagesChange = vi.fn();
    const view = PageStrip({ pages, activePageId: "one", onNotesChange, onPagesChange });
    const textarea = elements(view as unknown as ReactNode).find(element => element.type === "textarea");
    textarea?.props.onChange({ currentTarget: { value: "Updated" } });
    expect(onNotesChange).toHaveBeenCalledWith("one", "Updated");
    expect(onPagesChange.mock.calls[0]?.[0][0].speakerNotes).toBe("Updated");

    const html = renderToStaticMarkup(createElement(PageStrip, { pages, activePageId: "one" }));
    expect(html).toContain("Speaker notes");
    expect(html).toContain("Welcome");
  });
});

describe("PrintGuidesOverlay", () => {
  it("positions bi-fold and tri-fold lines from exact panel geometry", () => {
    const bifold = printGuideGeometry({
      width: 210,
      height: 297,
      print: { unit: "mm", dpi: 300, bleedMm: 3, marginMm: 5, fold: "bifold" },
    });
    expect(bifold.folds).toEqual([105]);
    expect(bifold.bleed).toEqual({
      x: -mm(3),
      y: -mm(3),
      width: 210 + mm(6),
      height: 297 + mm(6),
    });
    expect(bifold.safe.x).toBe(mm(5));

    const trifold = printGuideGeometry({
      width: 300,
      height: 200,
      print: { unit: "mm", dpi: 300, fold: "trifold" },
    });
    expect(trifold.folds).toEqual([100, 200]);
    const html = renderToStaticMarkup(
      createElement(PrintGuidesOverlay, {
        width: 300,
        height: 200,
        print: { unit: "mm", dpi: 300, fold: "trifold" },
      }),
    );
    expect(html.match(/data-guide="fold"/g)).toHaveLength(2);
  });

  it("renders projector title-safe guides for slides", () => {
    const geometry = printGuideGeometry({ width: 1920, height: 1080, kind: "slide" });
    expect(geometry.titleSafe).toEqual({ x: 96, y: 54, width: 1728, height: 972 });
    const html = renderToStaticMarkup(
      createElement(PrintGuidesOverlay, { width: 1920, height: 1080, kind: "slide" }),
    );
    expect(html).toContain('data-guide="projector-safe"');
    expect(html).not.toContain('data-guide="trim"');
  });
});

function mm(value: number) {
  return (value * 300) / 25.4;
}

describe("PresentationViewer", () => {
  it("maps keyboard controls and handles navigation, notes and fade-to-black", () => {
    expect(presentationKeyboardAction("ArrowRight")).toEqual({ type: "next" });
    expect(presentationKeyboardAction("Space")).toEqual({ type: "next" });
    expect(presentationKeyboardAction("PageUp")).toEqual({ type: "previous" });
    expect(presentationKeyboardAction("B")).toEqual({ type: "black" });
    expect(presentationKeyboardAction("Escape")).toEqual({ type: "exit" });

    const onKey = vi.fn();
    const onBlack = vi.fn();
    const onNotes = vi.fn();
    const onNotesChange = vi.fn();
    const view = PresentationViewerView({
      pages,
      activeIndex: 1,
      notesVisible: true,
      onKey,
      onToggleBlack: onBlack,
      onToggleNotes: onNotes,
      onNotesChange,
    }) as unknown as ReactNode;
    const root = elements(view).find(element => element.props["aria-label"] === "Presentation viewer");
    root?.props.onKeyDown({ key: "B", target: { tagName: "SECTION" } });
    expect(onKey).toHaveBeenCalledWith("B");
    const buttons = elements(view).filter(element => element.type === "button");
    buttons.find(element => element.props["aria-label"] === "Toggle fade to black")?.props.onClick();
    buttons.find(element => element.props["aria-label"] === "Toggle speaker notes")?.props.onClick();
    expect(onBlack).toHaveBeenCalledOnce();
    expect(onNotes).toHaveBeenCalledOnce();
    const textarea = elements(view).find(element => element.type === "textarea");
    textarea?.props.onChange({ currentTarget: { value: "Presenter note" } });
    expect(onNotesChange).toHaveBeenCalledWith("two", "Presenter note");
  });
});
