import { useCallback, useRef, useState } from "react";
import type { GraphicsDocument } from "../types";
import { appendHistory, createHistory, type DocumentHistory } from "../history/store";
import {
  applyOperation,
  diffOperations,
  type Actor,
  type DocumentOperation,
  type HistoryEntry,
} from "../history/operations";

export interface EditorOperationOptions {
  actorId?: string;
  actor?: Actor;
  label?: string;
}
export interface UseEditorHistoryOptions {
  initialHistory?: DocumentHistory;
  defaultActorId?: string;
  defaultActor?: Actor;
  onHistoryChange?: (history: DocumentHistory, entry?: HistoryEntry) => void;
}
export interface DocumentCommand {
  document: GraphicsDocument;
  operation?: DocumentOperation;
}

export function useEditorHistory(
  initialDocument: GraphicsDocument,
  hookOptions: UseEditorHistoryOptions = {},
) {
  const [document, setCurrentDocument] = useState(initialDocument);
  const documentRef = useRef(initialDocument);
  const pastRef = useRef<GraphicsDocument[]>([]);
  const futureRef = useRef<GraphicsDocument[]>([]);
  const historyRef = useRef<DocumentHistory>(
    hookOptions.initialHistory?.checkpoints?.length
      ? hookOptions.initialHistory
      : createHistory(initialDocument),
  );
  const defaultActorIdRef = useRef(hookOptions.defaultActorId ?? "ui");
  defaultActorIdRef.current = hookOptions.defaultActorId ?? "ui";
  const defaultActorRef = useRef(hookOptions.defaultActor);
  defaultActorRef.current = hookOptions.defaultActor;
  const onHistoryChangeRef = useRef(hookOptions.onHistoryChange);
  onHistoryChangeRef.current = hookOptions.onHistoryChange;
  const [, forceUpdate] = useState(0);
  const apply = useCallback((next: GraphicsDocument) => {
    documentRef.current = next;
    setCurrentDocument(next);
  }, []);
  const recordOperation = useCallback(
    (operation: DocumentOperation, options: EditorOperationOptions = {}) => {
      const current = documentRef.current;
      const next = applyOperation(current, operation);
      if (next === current) return current;
      pastRef.current = [...pastRef.current.slice(-99), current];
      futureRef.current = [];
      const actorType = options.actor?.type ?? defaultActorRef.current?.type ?? "human";
      historyRef.current = appendHistory(
        historyRef.current,
        next,
        operation,
        options.actorId ?? defaultActorIdRef.current,
        options.label ?? operation.type,
        undefined,
        { actorType },
      );
      onHistoryChangeRef.current?.(
        historyRef.current,
        historyRef.current.entries[historyRef.current.entries.length - 1],
      );
      apply(next);
      forceUpdate(v => v + 1);
      return next;
    },
    [apply],
  );
  const executeCommand = useCallback(
    (command: DocumentCommand, options: EditorOperationOptions = {}) => {
      if (!command.operation || command.document === documentRef.current) return documentRef.current;
      pastRef.current = [...pastRef.current.slice(-99), documentRef.current];
      futureRef.current = [];
      const actorType = options.actor?.type ?? defaultActorRef.current?.type ?? "human";
      historyRef.current = appendHistory(
        historyRef.current,
        command.document,
        command.operation,
        options.actorId ?? defaultActorIdRef.current,
        options.label ?? command.operation.type,
        undefined,
        { actorType },
      );
      onHistoryChangeRef.current?.(
        historyRef.current,
        historyRef.current.entries[historyRef.current.entries.length - 1],
      );
      apply(command.document);
      forceUpdate(v => v + 1);
      return command.document;
    },
    [apply],
  );
  const execute = recordOperation;
  const setDocument = useCallback(
    (
      next: GraphicsDocument | ((current: GraphicsDocument) => GraphicsDocument),
      history = true,
      options: EditorOperationOptions = {},
    ) => {
      const current = documentRef.current;
      const resolved = typeof next === "function" ? next(current) : next;
      if (resolved === current) return;
      if (!history) {
        apply(resolved);
        forceUpdate(v => v + 1);
        return;
      }
      const operations = diffOperations(current, resolved);
      if (!operations.length) return;
      const operation = operations.length === 1 ? operations[0] : { type: "batch" as const, operations };
      executeCommand({ document: resolved, operation }, options);
    },
    [apply, executeCommand],
  );
  /**
   * Record an edit whose intermediate states were already shown transiently (e.g. a drag):
   * one history entry from `before` to the current document.
   */
  const commitFrom = useCallback((before: GraphicsDocument, options: EditorOperationOptions = {}) => {
    const after = documentRef.current;
    if (before === after) return;
    const operations = diffOperations(before, after);
    if (!operations.length) return;
    const operation = operations.length === 1 ? operations[0] : { type: "batch" as const, operations };
    pastRef.current = [...pastRef.current.slice(-99), before];
    futureRef.current = [];
    const actorType = options.actor?.type ?? defaultActorRef.current?.type ?? "human";
    historyRef.current = appendHistory(
      historyRef.current,
      after,
      operation,
      options.actorId ?? defaultActorIdRef.current,
      options.label ?? operation.type,
      undefined,
      { actorType },
    );
    onHistoryChangeRef.current?.(
      historyRef.current,
      historyRef.current.entries[historyRef.current.entries.length - 1],
    );
    forceUpdate(v => v + 1);
  }, []);
  const getDocument = useCallback(() => documentRef.current, []);
  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(documentRef.current);
    apply(previous);
    forceUpdate(v => v + 1);
  }, [apply]);
  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(documentRef.current);
    apply(next);
    forceUpdate(v => v + 1);
  }, [apply]);
  const resetHistory = useCallback(
    (next: GraphicsDocument, nextHistory?: DocumentHistory) => {
      pastRef.current = [];
      futureRef.current = [];
      historyRef.current = nextHistory?.checkpoints?.length ? nextHistory : createHistory(next);
      apply(next);
      forceUpdate(v => v + 1);
    },
    [apply],
  );
  return {
    document,
    setDocument,
    commitFrom,
    getDocument,
    execute,
    executeCommand,
    recordOperation,
    history: historyRef.current,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    resetHistory,
  };
}
