import { useEffect } from "react";

export interface EditorKeyboardHandlers {
  undo: () => void;
  redo: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onSelectAll?: () => void;
  onGroup?: () => void;
  onUngroup?: () => void;
  onEscape?: () => void;
  onSelectTool?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  onZoomFit?: () => void;
}

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName ?? "");
}

export function useEditorKeyboard(
  undoOrHandlers: (() => void) | EditorKeyboardHandlers,
  redoArg?: () => void,
) {
  const handlers: EditorKeyboardHandlers =
    typeof undoOrHandlers === "function"
      ? { undo: undoOrHandlers, redo: redoArg ?? (() => undefined) }
      : undoOrHandlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditable(event.target)) return;
      const key = event.key.toLowerCase();
      const mod = event.ctrlKey || event.metaKey;

      if (mod) {
        if (key === "z") {
          event.preventDefault();
          if (event.shiftKey) handlers.redo();
          else handlers.undo();
          return;
        }
        if (key === "y") {
          event.preventDefault();
          handlers.redo();
          return;
        }
        if (key === "d" && handlers.onDuplicate) {
          event.preventDefault();
          handlers.onDuplicate();
          return;
        }
        if (key === "a" && handlers.onSelectAll) {
          event.preventDefault();
          handlers.onSelectAll();
          return;
        }
        if (key === "g") {
          if (event.shiftKey && handlers.onUngroup) {
            event.preventDefault();
            handlers.onUngroup();
            return;
          }
          if (!event.shiftKey && handlers.onGroup) {
            event.preventDefault();
            handlers.onGroup();
            return;
          }
        }
        if ((key === "=" || key === "+") && handlers.onZoomIn) {
          event.preventDefault();
          handlers.onZoomIn();
          return;
        }
        if (key === "-" && handlers.onZoomOut) {
          event.preventDefault();
          handlers.onZoomOut();
          return;
        }
        if (key === "0" && handlers.onZoomFit) {
          event.preventDefault();
          handlers.onZoomFit();
          return;
        }
        if (key === "1" && handlers.onZoomReset) {
          event.preventDefault();
          handlers.onZoomReset();
          return;
        }
        return;
      }

      if ((event.key === "Delete" || event.key === "Backspace") && handlers.onDelete) {
        event.preventDefault();
        handlers.onDelete();
        return;
      }
      if (event.key === "Escape" && handlers.onEscape) {
        event.preventDefault();
        handlers.onEscape();
        return;
      }
      if (key === "v" && !event.altKey && !event.shiftKey && handlers.onSelectTool) {
        event.preventDefault();
        handlers.onSelectTool();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
