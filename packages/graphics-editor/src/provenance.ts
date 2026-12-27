import type { Actor, ActorVocabulary, DocumentOperation } from "./history/operations";
import type { GraphicsDocument, Layer } from "./types";
import { canonicalJson } from "./wegra";

export type LayerProvenanceEventType =
  | "human-created"
  | "human-edit"
  | "human-dictated"
  | "ai-generation"
  | "ai-modification"
  | "human-acceptance"
  | "human-rejection"
  | "template-fill";

export interface LayerProvenanceEvent {
  id?: string;
  projectId?: string;
  layerId: string;
  pageId?: string;
  eventType: LayerProvenanceEventType;
  source: "user" | "ai" | "template" | "automation" | string;
  contentHash: string;
  contentHashAlgorithm: "sha256";
  previousHash?: string;
  actorId: string;
  userId?: string;
  device?: string;
  aiProvider?: string;
  aiModel?: string;
  aiSessionId?: string;
  aiTurnId?: string;
  aiPrompt?: string;
  aiTool?: string;
  confidence?: number;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  historyEntryId?: string;
  description?: string;
  metadata?: Record<string, unknown>;
  timestamp: number;
  createdAt?: string;
}

export interface LayerProvenanceRecord {
  layerId: string;
  layerName?: string;
  layerType?: string;
  pageId?: string;
  deleted?: boolean;
  events: LayerProvenanceEvent[];
}

export interface LayerProvenanceSummary {
  layerId: string;
  layerName?: string;
  layerType?: string;
  pageId?: string;
  deleted?: boolean;
  currentContentHash?: string;
  eventCounts: Partial<Record<LayerProvenanceEventType, number>>;
  totalEvents: number;
  hasAiContent: boolean;
  aiOrigin: "none" | "ai-generated" | "ai-modified";
  reviewStatus: "not-applicable" | "unreviewed" | "accepted" | "rejected";
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  lastModified?: number;
  currentSource?: string;
  hashChainValid: boolean;
}

export interface DocumentProvenanceSummary {
  totalLayers: number;
  humanLayers: number;
  aiGeneratedLayers: number;
  aiModifiedLayers: number;
  aiUnreviewedLayers: number;
  aiAcceptedLayers: number;
  aiRejectedLayers: number;
  aiContentRatio: number;
  aiContentPercentage: number;
}

export type C2PAAction = "c2pa.created" | "c2pa.generated" | "c2pa.edited" | "c2pa.reviewed";

export interface LayerC2PAReference {
  layerId: string;
  layerName?: string;
  layerType?: string;
  primaryAction: C2PAAction;
  digitalSourceType: string;
  contentHash: string;
  aiOrigin: "none" | "ai-generated" | "ai-modified";
  reviewStatus: "not-applicable" | "unreviewed" | "accepted" | "rejected";
  relevantEvents: number;
}

export interface DocumentProvenanceManifest {
  schemaVersion: "1.0";
  format: "wegra-provenance-c2pa";
  claimGenerator: string;
  createdAt: string;
  documentHash: string;
  hashAlgorithm: "sha256";
  summary: DocumentProvenanceSummary;
  actors: ActorVocabulary;
  layers: LayerC2PAReference[];
}

function normalizeTextValue(value: string): string {
  return value.replace(/\r\n?/g, "\n").normalize("NFKC").trim();
}

export function canonicalizeLayerContent(layer: Layer): string {
  const { provenance: _omit, ...rest } = layer as Layer & { provenance?: unknown };
  const normalized: Record<string, unknown> = { ...rest };
  if (typeof rest.text === "string") {
    normalized.text = normalizeTextValue(rest.text);
  }
  if (Array.isArray(rest.textRuns)) {
    normalized.textRuns = rest.textRuns.map(run =>
      typeof run?.text === "string" ? { ...run, text: normalizeTextValue(run.text) } : run,
    );
  }
  return canonicalJson(normalized);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export async function hashLayerContent(layer: Layer): Promise<string> {
  return sha256Hex(canonicalizeLayerContent(layer));
}

export async function hashDocumentContent(doc: GraphicsDocument): Promise<string> {
  return sha256Hex(canonicalJson(doc));
}

export function actorIdForActor(actor: Actor): string {
  if (actor.type === "human") {
    return `human:${actor.userId || actor.source || "local"}`;
  }
  if (actor.type === "ai") {
    return `ai:${actor.provider || "ai"}:${actor.model || "default"}`;
  }
  return `automation:${actor.source || "system"}`;
}

export function upsertActor(
  vocabulary: ActorVocabulary | undefined,
  actor: Actor,
): { actorId: string; vocabulary: ActorVocabulary } {
  const actorId = actorIdForActor(actor);
  const existing = vocabulary?.actors ?? {};
  const pseudonym =
    actor.name ||
    (actor.type === "ai"
      ? `${actor.provider || "AI"} (${actor.model || "default"})`
      : actor.userId || actor.source || "Local User");
  return {
    actorId,
    vocabulary: {
      actors: {
        ...existing,
        [actorId]: {
          type: actor.type,
          ...(actor.userId ? { userId: actor.userId } : {}),
          pseudonym,
          ...(actor.source ? { source: actor.source } : {}),
          ...(actor.provider ? { provider: actor.provider } : {}),
          ...(actor.model ? { model: actor.model } : {}),
        },
      },
    },
  };
}

export function extractAffectedLayerIds(operation: DocumentOperation): string[] {
  const ids = new Set<string>();
  const visit = (op: DocumentOperation) => {
    switch (op.type) {
      case "set-layer-property":
      case "set-layer-style":
      case "move-layer":
      case "resize-layer":
      case "rotate-layer":
      case "reorder-layer":
        ids.add(op.layerId);
        break;
      case "add-layer":
      case "remove-layer":
        ids.add(op.layer.id);
        break;
      case "group-layers":
      case "ungroup-layer":
        ids.add(op.group.id);
        for (const child of op.children) ids.add(child.layer.id);
        break;
      case "batch":
        for (const sub of op.operations) visit(sub);
        break;
      default:
        break;
    }
  };
  visit(operation);
  return [...ids];
}

export function verifyHashChain(events: LayerProvenanceEvent[]): boolean {
  if (events.length <= 1) return true;
  for (let i = 1; i < events.length; i++) {
    const prev = events[i - 1];
    const curr = events[i];
    if (curr.previousHash !== undefined && curr.previousHash !== prev.contentHash) {
      return false;
    }
  }
  return true;
}

export function summarizeLayerProvenance(record: LayerProvenanceRecord): LayerProvenanceSummary {
  const events = [...record.events].sort((a, b) => a.timestamp - b.timestamp);
  const eventCounts: Partial<Record<LayerProvenanceEventType, number>> = {};
  let hasAiGeneration = false;
  let hasAiModification = false;
  let lastAiIdx = -1;
  let lastReviewIdx = -1;
  let lastReviewEvent: LayerProvenanceEvent | undefined;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    eventCounts[ev.eventType] = (eventCounts[ev.eventType] ?? 0) + 1;
    if (ev.eventType === "ai-generation") {
      hasAiGeneration = true;
      lastAiIdx = i;
    } else if (ev.eventType === "ai-modification") {
      hasAiModification = true;
      lastAiIdx = i;
    } else if (ev.eventType === "human-acceptance" || ev.eventType === "human-rejection") {
      lastReviewIdx = i;
      lastReviewEvent = ev;
    }
  }

  const revertedAfterReject =
    lastReviewEvent?.eventType === "human-rejection" && lastReviewEvent.metadata?.reverted === true;

  const hasAiContent = (hasAiGeneration || hasAiModification) && !revertedAfterReject;
  const aiOrigin: LayerProvenanceSummary["aiOrigin"] = !hasAiContent
    ? "none"
    : hasAiGeneration
      ? "ai-generated"
      : "ai-modified";

  let reviewStatus: LayerProvenanceSummary["reviewStatus"] = "not-applicable";
  if (hasAiGeneration || hasAiModification) {
    if (lastReviewIdx > lastAiIdx && lastReviewEvent) {
      reviewStatus = lastReviewEvent.eventType === "human-acceptance" ? "accepted" : "rejected";
    } else {
      reviewStatus = "unreviewed";
    }
  }

  const latest = events[events.length - 1];
  return {
    layerId: record.layerId,
    layerName: record.layerName,
    layerType: record.layerType,
    pageId: record.pageId,
    deleted: record.deleted,
    currentContentHash: latest?.contentHash,
    eventCounts,
    totalEvents: events.length,
    hasAiContent,
    aiOrigin,
    reviewStatus,
    reviewedBy: lastReviewEvent?.reviewedBy,
    reviewedByName: lastReviewEvent?.reviewedByName,
    reviewedAt: lastReviewEvent?.reviewedAt,
    lastModified: latest?.timestamp,
    currentSource: latest?.source,
    hashChainValid: verifyHashChain(events),
  };
}

export function summarizeDocumentProvenance(
  document: GraphicsDocument,
  records: LayerProvenanceRecord[],
): DocumentProvenanceSummary {
  const activeLayerIds = new Set<string>();
  for (const layer of document.layers ?? []) activeLayerIds.add(layer.id);
  for (const page of document.pages ?? []) {
    for (const layer of page.layers ?? []) activeLayerIds.add(layer.id);
  }
  const byId = new Map(records.map(r => [r.layerId, summarizeLayerProvenance(r)]));
  const totalLayers = activeLayerIds.size;
  let aiGeneratedLayers = 0;
  let aiModifiedLayers = 0;
  let aiUnreviewedLayers = 0;
  let aiAcceptedLayers = 0;
  let aiRejectedLayers = 0;

  for (const layerId of activeLayerIds) {
    const summary = byId.get(layerId);
    if (!summary) continue;
    if (summary.aiOrigin === "ai-generated") aiGeneratedLayers += 1;
    else if (summary.aiOrigin === "ai-modified") aiModifiedLayers += 1;
    if (summary.reviewStatus === "unreviewed") aiUnreviewedLayers += 1;
    else if (summary.reviewStatus === "accepted") aiAcceptedLayers += 1;
    else if (summary.reviewStatus === "rejected") aiRejectedLayers += 1;
  }

  const aiLayers = aiGeneratedLayers + aiModifiedLayers;
  const humanLayers = Math.max(0, totalLayers - aiLayers);
  const aiContentRatio = totalLayers === 0 ? 0 : aiLayers / totalLayers;
  const aiContentPercentage = Math.round(aiContentRatio * 1000) / 10;

  return {
    totalLayers,
    humanLayers,
    aiGeneratedLayers,
    aiModifiedLayers,
    aiUnreviewedLayers,
    aiAcceptedLayers,
    aiRejectedLayers,
    aiContentRatio,
    aiContentPercentage,
  };
}

export function buildC2PAProvenanceManifest({
  document,
  documentHash,
  records,
  actors = { actors: {} },
  claimGenerator = "WeGra Studio",
}: {
  document: GraphicsDocument;
  documentHash: string;
  records: LayerProvenanceRecord[];
  actors?: ActorVocabulary;
  claimGenerator?: string;
}): DocumentProvenanceManifest {
  const summary = summarizeDocumentProvenance(document, records);
  const layers: LayerC2PAReference[] = records.map(record => {
    const s = summarizeLayerProvenance(record);
    let primaryAction: C2PAAction = "c2pa.created";
    let digitalSourceType = "http://cv.iptc.org/newscodes/digitalsourcetype/digitalCreation";
    if (s.aiOrigin === "ai-generated") {
      primaryAction = "c2pa.generated";
      digitalSourceType = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";
    } else if (s.aiOrigin === "ai-modified") {
      primaryAction = "c2pa.edited";
      digitalSourceType =
        "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia";
    } else if (s.reviewStatus === "accepted" || s.reviewStatus === "rejected") {
      primaryAction = "c2pa.reviewed";
    }
    return {
      layerId: s.layerId,
      ...(s.layerName ? { layerName: s.layerName } : {}),
      ...(s.layerType ? { layerType: s.layerType } : {}),
      primaryAction,
      digitalSourceType,
      contentHash: s.currentContentHash ?? "",
      aiOrigin: s.aiOrigin,
      reviewStatus: s.reviewStatus,
      relevantEvents: s.totalEvents,
    };
  });

  return {
    schemaVersion: "1.0",
    format: "wegra-provenance-c2pa",
    claimGenerator,
    createdAt: new Date().toISOString(),
    documentHash,
    hashAlgorithm: "sha256",
    summary,
    actors,
    layers,
  };
}
