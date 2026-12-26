import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type FC } from "react";
import type { DocumentPage } from "../../types";

export type PresentationKeyboardAction =
  { type: "next" } | { type: "previous" } | { type: "black" } | { type: "exit" } | { type: "none" };

export function presentationKeyboardAction(key: string): PresentationKeyboardAction {
  if (key === "ArrowRight" || key === " " || key === "Space" || key === "PageDown") return { type: "next" };
  if (key === "ArrowLeft" || key === "PageUp") return { type: "previous" };
  if (key.toLowerCase() === "b") return { type: "black" };
  if (key === "Escape" || key === "Esc") return { type: "exit" };
  return { type: "none" };
}

export interface PresentationViewerViewProps {
  pages: readonly DocumentPage[];
  activeIndex: number;
  blackedOut?: boolean;
  notesVisible?: boolean;
  renderSlide?: (page: DocumentPage, index: number) => ReactNode;
  onKey?: (key: string) => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onToggleBlack?: () => void;
  onToggleNotes?: () => void;
  onExit?: () => void;
  onNotesChange?: (pageId: string, notes: string) => void;
}

export const PresentationViewerView: FC<PresentationViewerViewProps> = ({
  pages,
  activeIndex,
  blackedOut = false,
  notesVisible = false,
  renderSlide,
  onKey,
  onPrevious,
  onNext,
  onToggleBlack,
  onToggleNotes,
  onExit,
  onNotesChange,
}) => {
  const page = pages[Math.max(0, Math.min(activeIndex, pages.length - 1))];
  const keyboard = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && (event.target as HTMLElement).tagName === "TEXTAREA") return;
    onKey?.(event.key);
  };
  return (
    <section
      className="ge-presentation-viewer"
      aria-label="Presentation viewer"
      tabIndex={0}
      data-active-index={Math.max(0, activeIndex)}
      data-blacked-out={blackedOut ? "true" : "false"}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "#000",
        color: "#fff",
        outline: "none",
      }}
      onKeyDown={keyboard}
    >
      <div aria-live="polite" style={{ width: "100%", height: "100%" }}>
        {blackedOut ? (
          <div aria-label="Fade to black" style={{ width: "100%", height: "100%" }} />
        ) : page ? (
          <div data-slide-id={page.id} style={{ width: "100%", height: "100%", background: page.background }}>
            {renderSlide ? (
              renderSlide(page, activeIndex)
            ) : (
              <div style={{ padding: 24 }}>
                <h1>{page.name}</h1>
              </div>
            )}
          </div>
        ) : (
          <p>No slides</p>
        )}
      </div>
      <nav
        aria-label="Presentation controls"
        style={{ position: "absolute", left: 12, bottom: 12, display: "flex", gap: 8 }}
      >
        <button type="button" aria-label="Previous slide" disabled={activeIndex <= 0} onClick={onPrevious}>
          Previous
        </button>
        <span>
          {pages.length ? activeIndex + 1 : 0} / {pages.length}
        </span>
        <button
          type="button"
          aria-label="Next slide"
          disabled={activeIndex >= pages.length - 1}
          onClick={onNext}
        >
          Next
        </button>
        <button
          type="button"
          aria-label="Toggle fade to black"
          aria-pressed={blackedOut}
          onClick={onToggleBlack}
        >
          Black
        </button>
        <button
          type="button"
          aria-label="Toggle speaker notes"
          aria-pressed={notesVisible}
          onClick={onToggleNotes}
        >
          Notes
        </button>
        <button type="button" aria-label="Exit presentation" onClick={onExit}>
          Exit
        </button>
      </nav>
      {notesVisible && page ? (
        <aside
          aria-label="Presenter notes"
          style={{ position: "absolute", right: 12, bottom: 12, width: "min(32rem, 40vw)" }}
        >
          <label>
            Speaker notes
            <textarea
              aria-label={`Speaker notes for ${page.name}`}
              value={page.speakerNotes ?? ""}
              onChange={event => onNotesChange?.(page.id, event.currentTarget.value)}
            />
          </label>
        </aside>
      ) : null}
    </section>
  );
};

export interface PresentationViewerProps extends Omit<
  PresentationViewerViewProps,
  | "activeIndex"
  | "blackedOut"
  | "notesVisible"
  | "onKey"
  | "onPrevious"
  | "onNext"
  | "onToggleBlack"
  | "onToggleNotes"
> {
  initialIndex?: number;
  activePageId?: string;
  showPresenterNotes?: boolean;
  onPageChange?: (page: DocumentPage, index: number) => void;
  onSelectPage?: (pageId: string, index: number) => void;
  onBlackChange?: (blackedOut: boolean) => void;
  onFadeToBlack?: (blackedOut: boolean) => void;
  onNotesToggle?: (visible: boolean) => void;
  onSpeakerNotesChange?: (pageId: string, notes: string) => void;
}

export const PresentationViewer: FC<PresentationViewerProps> = ({
  pages,
  initialIndex = 0,
  activePageId,
  showPresenterNotes = false,
  renderSlide,
  onPageChange,
  onSelectPage,
  onBlackChange,
  onFadeToBlack,
  onNotesToggle,
  onExit,
  onNotesChange,
  onSpeakerNotesChange,
}) => {
  const requestedIndex = activePageId ? pages.findIndex(page => page.id === activePageId) : initialIndex;
  const [activeIndex, setActiveIndex] = useState(Math.max(0, Math.min(requestedIndex, pages.length - 1)));
  const [blackedOut, setBlackedOut] = useState(false);
  const [notesVisible, setNotesVisible] = useState(showPresenterNotes);
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activePageId) {
      const next = pages.findIndex(page => page.id === activePageId);
      if (next >= 0) setActiveIndex(next);
    }
  }, [activePageId, pages]);

  useEffect(() => {
    const viewer = root.current;
    const request = viewer?.requestFullscreen?.();
    if (request) void request.catch(() => undefined);
    return () => {
      if (document.fullscreenElement) void document.exitFullscreen?.();
    };
  }, []);

  useEffect(() => {
    const keydown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable
      )
        return;
      if (presentationKeyboardAction(event.key).type !== "none") event.preventDefault();
      handleKey(event.key);
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  const changePage = (next: number) => {
    const bounded = Math.max(0, Math.min(next, pages.length - 1));
    if (bounded === activeIndex) return;
    setActiveIndex(bounded);
    const page = pages[bounded];
    if (page) {
      onPageChange?.(page, bounded);
      onSelectPage?.(page.id, bounded);
    }
  };

  const toggleBlack = () => {
    const next = !blackedOut;
    setBlackedOut(next);
    onBlackChange?.(next);
    onFadeToBlack?.(next);
  };

  const toggleNotes = () => {
    const next = !notesVisible;
    setNotesVisible(next);
    onNotesToggle?.(next);
  };

  const exit = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    onExit?.();
  };

  const handleKey = (key: string) => {
    const action = presentationKeyboardAction(key);
    if (action.type === "next") changePage(activeIndex + 1);
    if (action.type === "previous") changePage(activeIndex - 1);
    if (action.type === "black") toggleBlack();
    if (action.type === "exit") exit();
  };

  return (
    <div ref={root} style={{ position: "fixed", inset: 0 }}>
      <PresentationViewerView
        pages={pages}
        activeIndex={activeIndex}
        blackedOut={blackedOut}
        notesVisible={notesVisible}
        renderSlide={renderSlide}
        onPrevious={() => changePage(activeIndex - 1)}
        onNext={() => changePage(activeIndex + 1)}
        onToggleBlack={toggleBlack}
        onToggleNotes={toggleNotes}
        onExit={exit}
        onNotesChange={(pageId, notes) => {
          onNotesChange?.(pageId, notes);
          onSpeakerNotesChange?.(pageId, notes);
        }}
      />
    </div>
  );
};
