import type { GraphicsDocument } from "../types";
import type { DocumentOperation, HistoryEntry } from "./operations";
import { applyOperation } from "./operations";

export interface HistoryCheckpoint {
  id: string;
  timestamp: number;
  operationIndex: number;
  document: GraphicsDocument;
}
export interface DocumentHistory {
  entries: HistoryEntry[];
  checkpoints: HistoryCheckpoint[];
}
export const DEFAULT_CHECKPOINT_INTERVAL = 50;

let operationSequence = 0;

/** Generate a process-local globally unique operation ID. */
export function createOperationId(prefix = "op"): string {
  operationSequence += 1;
  return `${prefix}-${Date.now()}-${operationSequence}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createHistory(document: GraphicsDocument): DocumentHistory {
  return {
    entries: [],
    checkpoints: [{ id: "checkpoint-0", timestamp: Date.now(), operationIndex: 0, document }],
  };
}

export function appendHistory(
  history: DocumentHistory,
  document: GraphicsDocument,
  operation: DocumentOperation,
  actor: string,
  label: string,
  checkpointInterval = DEFAULT_CHECKPOINT_INTERVAL,
  meta?: Pick<HistoryEntry, "actorType" | "provenance">,
): DocumentHistory {
  const entry: HistoryEntry = {
    id: createOperationId(),
    timestamp: Date.now(),
    label,
    actor,
    ...(meta?.actorType ? { actorType: meta.actorType } : {}),
    operation,
    ...(meta?.provenance ? { provenance: meta.provenance } : {}),
  };
  const entries = [...history.entries, entry];
  const checkpoints =
    entries.length % checkpointInterval === 0
      ? [
          ...history.checkpoints,
          {
            id: `checkpoint-${entries.length}`,
            timestamp: Date.now(),
            operationIndex: entries.length,
            document,
          },
        ]
      : history.checkpoints;
  return { entries, checkpoints };
}

/** Rebuild a historical document from the nearest checkpoint and subsequent operations. */
export function reconstructVersion(history: DocumentHistory, operationIndex: number): GraphicsDocument {
  const target = Math.max(0, Math.min(operationIndex, history.entries.length));
  const checkpoint =
    [...history.checkpoints].reverse().find(c => c.operationIndex <= target) ?? history.checkpoints[0];
  let document = checkpoint.document;
  for (let i = checkpoint.operationIndex; i < target; i++)
    document = applyOperation(document, history.entries[i].operation);
  return document;
}

export function mergeDocumentHistory(
  base: DocumentHistory | undefined,
  incoming: DocumentHistory | undefined,
): DocumentHistory {
  if (!base && !incoming) {
    return { entries: [], checkpoints: [] };
  }
  if (!base) return structuredClone(incoming!);
  if (!incoming) return structuredClone(base);
  const seen = new Set(base.entries.map(e => e.id));
  const mergedEntries = [...base.entries];
  for (const entry of incoming.entries) {
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      mergedEntries.push(entry);
    }
  }
  mergedEntries.sort((a, b) => a.timestamp - b.timestamp);
  const cpMap = new Map<string, HistoryCheckpoint>();
  for (const cp of base.checkpoints) cpMap.set(cp.id, cp);
  for (const cp of incoming.checkpoints) {
    if (!cpMap.has(cp.id)) cpMap.set(cp.id, cp);
  }
  const checkpoints = [...cpMap.values()].sort((a, b) => a.operationIndex - b.operationIndex);
  return { entries: mergedEntries, checkpoints };
}
