import { createHash, randomUUID } from "node:crypto";

function sortJsonValue(value) {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error("Cannot canonicalize non-finite number");
  }
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, sortJsonValue(value[key])]),
    );
  }
  return value;
}

export function canonicalJson(value) {
  return JSON.stringify(sortJsonValue(value));
}

function normalizeText(value) {
  return value.replace(/\r\n?/g, "\n").normalize("NFKC").trim();
}

export function canonicalizeLayerContent(layer) {
  if (!layer || typeof layer !== "object") return "null";
  const { provenance: _omit, ...rest } = layer;
  const normalized = { ...rest };
  if (typeof rest.text === "string") {
    normalized.text = normalizeText(rest.text);
  }
  if (Array.isArray(rest.textRuns)) {
    normalized.textRuns = rest.textRuns.map(run =>
      typeof run?.text === "string" ? { ...run, text: normalizeText(run.text) } : run,
    );
  }
  return canonicalJson(normalized);
}

function sha256Hex(input) {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function hashLayerContent(layer) {
  return sha256Hex(canonicalizeLayerContent(layer));
}

export function hashDocumentContent(document) {
  return sha256Hex(canonicalJson(document ?? {}));
}

export function collectDocumentLayers(document) {
  const result = [];
  if (!document || typeof document !== "object") return result;
  if (Array.isArray(document.pages) && document.pages.length > 0) {
    for (let i = 0; i < document.pages.length; i++) {
      const page = document.pages[i];
      const pageId = page?.id || `page-${i + 1}`;
      const layers = i === 0 && (!page?.layers || page.layers.length === 0)
        ? document.layers ?? []
        : page?.layers ?? [];
      for (const layer of layers) {
        if (layer?.id) result.push({ layer, pageId });
      }
    }
    return result;
  }
  for (const layer of document.layers ?? []) {
    if (layer?.id) result.push({ layer, pageId: undefined });
  }
  return result;
}

export function upsertActorEntry(vocabulary, { actorId, type = "human", userId, pseudonym, source, provider, model }) {
  const current = vocabulary?.actors && typeof vocabulary.actors === "object" ? vocabulary.actors : {};
  return {
    actors: {
      ...current,
      [actorId]: {
        type,
        ...(userId ? { userId } : {}),
        pseudonym: pseudonym || userId || source || actorId,
        ...(source ? { source } : {}),
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
      },
    },
  };
}

export function diffDocumentOperations(beforeDoc, afterDoc) {
  const beforeLayers = beforeDoc?.layers ?? [];
  const afterLayers = afterDoc?.layers ?? [];
  const beforeMap = new Map(beforeLayers.map((l, idx) => [l.id, { layer: l, idx }]));
  const afterMap = new Map(afterLayers.map((l, idx) => [l.id, { layer: l, idx }]));
  const ops = [];

  for (const [id, { layer, idx }] of beforeMap) {
    if (!afterMap.has(id)) {
      ops.push({ type: "remove-layer", layer, index: idx });
    }
  }
  for (const [id, { layer, idx }] of afterMap) {
    const prev = beforeMap.get(id);
    if (!prev) {
      ops.push({ type: "add-layer", layer, index: idx });
    } else if (canonicalJson(prev.layer) !== canonicalJson(layer)) {
      if (prev.layer.x !== layer.x || prev.layer.y !== layer.y) {
        ops.push({
          type: "move-layer",
          layerId: id,
          from: { x: prev.layer.x, y: prev.layer.y },
          to: { x: layer.x, y: layer.y },
        });
      }
      if (prev.layer.width !== layer.width || prev.layer.height !== layer.height) {
        ops.push({
          type: "resize-layer",
          layerId: id,
          from: { x: prev.layer.x, y: prev.layer.y, width: prev.layer.width, height: prev.layer.height },
          to: { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
        });
      }
      if (prev.layer.text !== layer.text) {
        ops.push({
          type: "set-layer-property",
          layerId: id,
          property: "text",
          from: prev.layer.text,
          to: layer.text,
        });
      }
      if (canonicalJson(prev.layer.style) !== canonicalJson(layer.style)) {
        ops.push({
          type: "set-layer-property",
          layerId: id,
          property: "style",
          from: prev.layer.style,
          to: layer.style,
        });
      }
      if (canonicalJson(prev.layer.textStyle) !== canonicalJson(layer.textStyle)) {
        ops.push({
          type: "set-layer-property",
          layerId: id,
          property: "textStyle",
          from: prev.layer.textStyle,
          to: layer.textStyle,
        });
      }
    }
  }
  return ops;
}

export function diffLayerProvenanceEvents(beforeDoc, afterDoc, context = {}) {
  const nowIso = new Date().toISOString();
  const beforeEntries = collectDocumentLayers(beforeDoc);
  const afterEntries = collectDocumentLayers(afterDoc);
  const beforeMap = new Map(beforeEntries.map(item => [item.layer.id, item]));
  const afterMap = new Map(afterEntries.map(item => [item.layer.id, item]));
  const events = [];

  const actorId = context.actorId || (context.userId ? `human:${context.userId}` : "human:system");
  const isAi = context.actorType === "ai";

  for (const [layerId, { layer, pageId }] of afterMap) {
    const prev = beforeMap.get(layerId);
    const nextHash = hashLayerContent(layer);
    const isPiiLayer = Boolean(layer?.personalInfo?.marked);
    const safeLayerName = isPiiLayer ? "[REDACTED PERSONAL INFO]" : (layer.name ?? null);
    const layerLabel = isPiiLayer ? "[REDACTED PERSONAL INFO]" : (layer.name || layerId);
    if (!prev) {
      events.push({
        id: randomUUID(),
        layerId,
        pageId: pageId ?? null,
        eventType: context.createEventType || (isAi ? "ai-generation" : "human-created"),
        source: context.source || (isAi ? "ai" : "user"),
        contentHash: nextHash,
        contentHashAlgorithm: "sha256",
        previousHash: null,
        actorId,
        userId: context.userId ?? null,
        device: context.device || "web",
        aiProvider: context.aiProvider ?? null,
        aiModel: context.aiModel ?? null,
        aiSessionId: context.aiSessionId ?? null,
        aiTurnId: context.aiTurnId ?? null,
        aiPrompt: context.aiPrompt ?? null,
        aiTool: context.aiTool ?? null,
        confidence: context.confidence ?? null,
        historyEntryId: context.historyEntryId ?? null,
        description: context.description || `Created ${layer.type || "layer"} "${layerLabel}"`,
        metadata: { layerName: safeLayerName, layerType: layer.type ?? null },
        createdAt: nowIso,
      });
    } else {
      const prevHash = hashLayerContent(prev.layer);
      if (prevHash !== nextHash) {
        events.push({
          id: randomUUID(),
          layerId,
          pageId: pageId ?? null,
          eventType: context.editEventType || (isAi ? "ai-modification" : "human-edit"),
          source: context.source || (isAi ? "ai" : "user"),
          contentHash: nextHash,
          contentHashAlgorithm: "sha256",
          previousHash: prevHash,
          actorId,
          userId: context.userId ?? null,
          device: context.device || "web",
          aiProvider: context.aiProvider ?? null,
          aiModel: context.aiModel ?? null,
          aiSessionId: context.aiSessionId ?? null,
          aiTurnId: context.aiTurnId ?? null,
          aiPrompt: context.aiPrompt ?? null,
          aiTool: context.aiTool ?? null,
          confidence: context.confidence ?? null,
          historyEntryId: context.historyEntryId ?? null,
          description: context.description || `Edited ${layer.type || "layer"} "${layerLabel}"`,
          metadata: { layerName: safeLayerName, layerType: layer.type ?? null },
          createdAt: nowIso,
        });
      }
    }
  }

  for (const [layerId, { layer, pageId }] of beforeMap) {
    if (!afterMap.has(layerId)) {
      const prevHash = hashLayerContent(layer);
      const isPiiLayer = Boolean(layer?.personalInfo?.marked);
      const safeLayerName = isPiiLayer ? "[REDACTED PERSONAL INFO]" : (layer.name ?? null);
      const layerLabel = isPiiLayer ? "[REDACTED PERSONAL INFO]" : (layer.name || layerId);
      events.push({
        id: randomUUID(),
        layerId,
        pageId: pageId ?? null,
        eventType: isAi ? "ai-modification" : "human-edit",
        source: context.source || (isAi ? "ai" : "user"),
        contentHash: sha256Hex("deleted"),
        contentHashAlgorithm: "sha256",
        previousHash: prevHash,
        actorId,
        userId: context.userId ?? null,
        device: context.device || "web",
        aiProvider: context.aiProvider ?? null,
        aiModel: context.aiModel ?? null,
        aiSessionId: context.aiSessionId ?? null,
        aiTurnId: context.aiTurnId ?? null,
        aiPrompt: context.aiPrompt ?? null,
        aiTool: context.aiTool ?? null,
        historyEntryId: context.historyEntryId ?? null,
        description: `Deleted ${layer.type || "layer"} "${layerLabel}"`,
        metadata: { layerName: safeLayerName, layerType: layer.type ?? null, deleted: true },
        createdAt: nowIso,
      });
    }
  }

  return events;
}

export function summarizeLayerRecord(record) {
  const events = [...(record.events ?? [])].sort((a, b) => a.timestamp - b.timestamp);
  const eventCounts = {};
  let hasAiGeneration = false;
  let hasAiModification = false;
  let lastAiIdx = -1;
  let lastReviewIdx = -1;
  let lastReviewEvent;
  let hashChainValid = true;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    eventCounts[ev.eventType] = (eventCounts[ev.eventType] ?? 0) + 1;
    if (i > 0 && ev.previousHash != null && ev.previousHash !== events[i - 1].contentHash) {
      hashChainValid = false;
    }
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
  const aiOrigin = !hasAiContent ? "none" : hasAiGeneration ? "ai-generated" : "ai-modified";

  let reviewStatus = "not-applicable";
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
    deleted: Boolean(record.deleted),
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
    hashChainValid,
  };
}

export function summarizeProjectProvenance({ document, rows, actors = { actors: {} } }) {
  const activeEntries = collectDocumentLayers(document);
  for (const world of document?.worlds3d ?? []) {
    if (!world?.id) continue;
    activeEntries.push({
      layer: {
        id: `world:${world.id}`,
        name: world.name ?? world.id,
        type: "3d-world",
      },
      pageId: undefined,
    });
  }
  const activeMap = new Map(activeEntries.map(e => [e.layer.id, e]));
  const grouped = new Map();

  for (const row of rows) {
    if (!grouped.has(row.layerId)) {
      const active = activeMap.get(row.layerId);
      grouped.set(row.layerId, {
        layerId: row.layerId,
        layerName: active?.layer?.name ?? row.metadata?.layerName ?? undefined,
        layerType: active?.layer?.type ?? row.metadata?.layerType ?? undefined,
        pageId: active?.pageId ?? row.pageId ?? undefined,
        deleted: !active,
        events: [],
      });
    }
    grouped.get(row.layerId).events.push(row);
  }

  for (const [layerId, { layer, pageId }] of activeMap) {
    if (!grouped.has(layerId)) {
      grouped.set(layerId, {
        layerId,
        layerName: layer.name,
        layerType: layer.type,
        pageId,
        deleted: false,
        events: [],
      });
    }
  }

  const layers = [...grouped.values()].map(record => ({
    ...record,
    summary: summarizeLayerRecord(record),
  }));

  const totalLayers = activeMap.size;
  let aiGeneratedLayers = 0;
  let aiModifiedLayers = 0;
  let aiUnreviewedLayers = 0;
  let aiAcceptedLayers = 0;
  let aiRejectedLayers = 0;

  for (const layer of layers) {
    if (layer.deleted) continue;
    const s = layer.summary;
    if (s.aiOrigin === "ai-generated") aiGeneratedLayers += 1;
    else if (s.aiOrigin === "ai-modified") aiModifiedLayers += 1;
    if (s.reviewStatus === "unreviewed") aiUnreviewedLayers += 1;
    else if (s.reviewStatus === "accepted") aiAcceptedLayers += 1;
    else if (s.reviewStatus === "rejected") aiRejectedLayers += 1;
  }

  const aiLayers = aiGeneratedLayers + aiModifiedLayers;
  const humanLayers = Math.max(0, totalLayers - aiLayers);
  const aiContentRatio = totalLayers === 0 ? 0 : aiLayers / totalLayers;
  const aiContentPercentage = Math.round(aiContentRatio * 1000) / 10;

  return {
    documentHash: hashDocumentContent(document),
    actors,
    summary: {
      totalLayers,
      humanLayers,
      aiGeneratedLayers,
      aiModifiedLayers,
      aiUnreviewedLayers,
      aiAcceptedLayers,
      aiRejectedLayers,
      aiContentRatio,
      aiContentPercentage,
    },
    layers,
  };
}

export function buildC2PAManifest({ documentHash, summary, layers, actors = { actors: {} } }) {
  return {
    schemaVersion: "1.0",
    format: "wegra-provenance-c2pa",
    claimGenerator: "WeGra Studio",
    createdAt: new Date().toISOString(),
    documentHash,
    hashAlgorithm: "sha256",
    summary,
    actors,
    layers: layers.map(layer => {
      const s = layer.summary;
      let primaryAction = "c2pa.created";
      let digitalSourceType = "http://cv.iptc.org/newscodes/digitalsourcetype/digitalCreation";
      if (s.aiOrigin === "ai-generated") {
        primaryAction = "c2pa.generated";
        digitalSourceType = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";
      } else if (s.aiOrigin === "ai-modified") {
        primaryAction = "c2pa.edited";
        digitalSourceType = "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia";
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
    }),
  };
}
