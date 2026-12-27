import type { GraphicsDocument, Layer, SceneTimeline, Track, Keyframe, LayerClip } from "../types";
export type ActorType = "human" | "ai" | "automation";
export interface Actor {
  type: ActorType;
  userId?: string;
  name?: string;
  source?: string;
  provider?: string;
  model?: string;
}
export interface ActorVocabularyEntry {
  type: ActorType;
  userId?: string;
  pseudonym: string;
  source?: string;
  provider?: string;
  model?: string;
}
export interface ActorVocabulary {
  actors: Record<string, ActorVocabularyEntry>;
}
export interface WorldOperationReference {
  type: "world-operation";
  worldId: string;
  operationId: string;
}
/** A layer and its index in `document.layers`, captured so grouping can be undone exactly. */
export interface GroupChildSnapshot {
  layer: Layer;
  index: number;
}
export type DocumentOperation =
  | { type: "set-layer-property"; layerId: string; property: string; from: unknown; to: unknown }
  | { type: "set-layer-style"; layerId: string; property: string; from: unknown; to: unknown }
  | { type: "move-layer"; layerId: string; from: { x: number; y: number }; to: { x: number; y: number } }
  | {
      type: "resize-layer";
      layerId: string;
      from: { x: number; y: number; width: number; height: number };
      to: { x: number; y: number; width: number; height: number };
    }
  | { type: "rotate-layer"; layerId: string; from: number; to: number }
  | { type: "add-layer"; layer: Layer; index?: number }
  | { type: "remove-layer"; layer: Layer; index: number }
  | { type: "reorder-layer"; layerId: string; fromIndex: number; toIndex: number }
  | { type: "group-layers"; group: Layer; children: GroupChildSnapshot[]; index: number }
  | { type: "ungroup-layer"; group: Layer; children: GroupChildSnapshot[]; index: number }
  | { type: "set-timeline"; from?: SceneTimeline; to?: SceneTimeline }
  | { type: "add-keyframe"; track: Track; keyframe: Keyframe; createdTrack?: boolean }
  | { type: "update-keyframe"; trackId: string; keyframeId: string; fromValue: number; toValue: number }
  | { type: "delete-keyframe"; track: Track; keyframe: Keyframe }
  | { type: "move-keyframe"; trackId: string; keyframeId: string; fromTime: number; toTime: number }
  | {
      type: "set-clip-timing";
      clipId: string;
      from: Pick<LayerClip, "start" | "duration">;
      to: Pick<LayerClip, "start" | "duration">;
    }
  | { type: "batch"; operations: DocumentOperation[] }
  | { type: "world-operation"; worldId: string; operationId: string };
export interface HistoryEntry {
  id: string;
  timestamp: number;
  label: string;
  actor: string;
  actorType?: ActorType;
  operation: DocumentOperation;
  provenance?: {
    eventType?: string;
    aiProvider?: string;
    aiModel?: string;
    aiSessionId?: string;
    aiTurnId?: string;
    aiTool?: string;
  };
}
function moveAtIndex(document: GraphicsDocument, id: string, targetIndex: number): GraphicsDocument {
  const index = document.layers.findIndex(layer => layer.id === id);
  if (index < 0) return document;
  const layers = [...document.layers],
    [layer] = layers.splice(index, 1);
  layers.splice(Math.max(0, Math.min(targetIndex, layers.length)), 0, layer);
  return { ...document, layers };
}
function restoreChildren(
  document: GraphicsDocument,
  snapshots: { layer: Layer; index: number }[],
): GraphicsDocument {
  const ids = new Set(snapshots.map(s => s.layer.id)),
    layers = document.layers.filter(layer => !ids.has(layer.id));
  for (const s of [...snapshots].sort((a, b) => a.index - b.index))
    layers.splice(Math.max(0, Math.min(s.index, layers.length)), 0, s.layer);
  return { ...document, layers };
}
function groupedChildren(snapshots: { layer: Layer; index: number }[], groupId: string): Layer[] {
  return snapshots.map(s => ({ ...s.layer, parentId: groupId }));
}
function updateTrack(
  document: GraphicsDocument,
  trackId: string,
  updater: (track: Track) => Track,
): GraphicsDocument {
  const timeline = document.timeline;
  if (!timeline) return document;
  return {
    ...document,
    timeline: {
      ...timeline,
      tracks: timeline.tracks.map(track => (track.id === trackId ? updater(track) : track)),
    },
  };
}
function replaceKeyframe(track: Track, keyframe: Keyframe): Track {
  return {
    ...track,
    keyframes: [
      ...track.keyframes.filter(k => k.id !== keyframe.id && Math.abs(k.time - keyframe.time) > 0.0001),
      keyframe,
    ].sort((a, b) => a.time - b.time),
  };
}
function updateClip(
  document: GraphicsDocument,
  clipId: string,
  value: Pick<LayerClip, "start" | "duration">,
): GraphicsDocument {
  const timeline = document.timeline;
  if (!timeline) return document;
  return {
    ...document,
    timeline: {
      ...timeline,
      clips: (timeline.clips ?? []).map(clip => (clip.id === clipId ? { ...clip, ...value } : clip)),
    },
  };
}
export function applyOperation(
  document: GraphicsDocument,
  operation: DocumentOperation,
  reverse = false,
): GraphicsDocument {
  if (operation.type === "batch")
    return [...(reverse ? [...operation.operations].reverse() : operation.operations)].reduce(
      (c, item) => applyOperation(c, item, reverse),
      document,
    );
  if (operation.type === "world-operation") return document;
  if (operation.type === "set-timeline")
    return { ...document, timeline: reverse ? operation.from : operation.to };
  if (operation.type === "add-keyframe") {
    if (reverse) {
      if (operation.createdTrack)
        return {
          ...document,
          timeline: document.timeline
            ? {
                ...document.timeline,
                tracks: document.timeline.tracks.filter(track => track.id !== operation.track.id),
              }
            : document.timeline,
        };
      return updateTrack(document, operation.track.id, track => ({
        ...track,
        keyframes: track.keyframes.filter(k => k.id !== operation.keyframe.id),
      }));
    }
    return document.timeline
      ? {
          ...document,
          timeline: {
            ...document.timeline,
            tracks: document.timeline.tracks.some(track => track.id === operation.track.id)
              ? document.timeline.tracks.map(track =>
                  track.id === operation.track.id ? replaceKeyframe(track, operation.keyframe) : track,
                )
              : [...document.timeline.tracks, { ...operation.track, keyframes: [operation.keyframe] }],
          },
        }
      : document;
  }
  if (operation.type === "update-keyframe")
    return updateTrack(document, operation.trackId, track => {
      const k = track.keyframes.find(keyframe => keyframe.id === operation.keyframeId);
      return k
        ? replaceKeyframe(track, { ...k, value: reverse ? operation.fromValue : operation.toValue })
        : track;
    });
  if (operation.type === "delete-keyframe")
    return updateTrack(document, operation.track.id, track =>
      reverse
        ? replaceKeyframe(track, operation.keyframe)
        : { ...track, keyframes: track.keyframes.filter(k => k.id !== operation.keyframe.id) },
    );
  if (operation.type === "move-keyframe")
    return updateTrack(document, operation.trackId, track => {
      const k = track.keyframes.find(keyframe => keyframe.id === operation.keyframeId);
      return k
        ? replaceKeyframe(track, { ...k, time: reverse ? operation.fromTime : operation.toTime })
        : track;
    });
  if (operation.type === "set-clip-timing")
    return updateClip(document, operation.clipId, reverse ? operation.from : operation.to);
  if (operation.type === "add-layer") {
    if (reverse)
      return { ...document, layers: document.layers.filter(layer => layer.id !== operation.layer.id) };
    const layers = [...document.layers];
    layers.splice(Math.max(0, Math.min(operation.index ?? layers.length, layers.length)), 0, operation.layer);
    return { ...document, layers };
  }
  if (operation.type === "remove-layer")
    return reverse
      ? applyOperation(document, { type: "add-layer", layer: operation.layer, index: operation.index })
      : { ...document, layers: document.layers.filter(layer => layer.id !== operation.layer.id) };
  if (operation.type === "reorder-layer")
    return moveAtIndex(document, operation.layerId, reverse ? operation.fromIndex : operation.toIndex);
  if (operation.type === "group-layers") {
    if (reverse)
      return restoreChildren(
        { ...document, layers: document.layers.filter(layer => layer.id !== operation.group.id) },
        operation.children,
      );
    const ids = new Set(operation.children.map(s => s.layer.id)),
      layers = document.layers.filter(layer => !ids.has(layer.id) && layer.id !== operation.group.id);
    layers.splice(Math.max(0, Math.min(operation.index, layers.length)), 0, operation.group);
    return { ...document, layers: [...layers, ...groupedChildren(operation.children, operation.group.id)] };
  }
  if (operation.type === "ungroup-layer") {
    if (reverse) {
      const without = document.layers.filter(
        layer => !operation.children.some(s => s.layer.id === layer.id) && layer.id !== operation.group.id,
      );
      without.splice(Math.max(0, Math.min(operation.index, without.length)), 0, operation.group);
      return {
        ...document,
        layers: [...without, ...groupedChildren(operation.children, operation.group.id)],
      };
    }
    // Ungrouped children return to their snapshot positions, without a parent. This is the same
    // state that undoing a "group-layers" produces, so the two operations are exact inverses.
    return restoreChildren(
      { ...document, layers: document.layers.filter(layer => layer.id !== operation.group.id) },
      operation.children.map(s => ({ ...s, layer: { ...s.layer, parentId: undefined } })),
    );
  }
  const value = reverse ? operation.from : operation.to;
  return {
    ...document,
    layers: document.layers.map(layer => {
      if (layer.id !== operation.layerId) return layer;
      if (operation.type === "set-layer-style") {
        const style = { ...(layer.style ?? {}) };
        if (value === undefined || value === "") delete style[operation.property];
        else style[operation.property] = value as string | number;
        // An empty style is the same as none; dropping it lets undo restore the layer exactly.
        if (!Object.keys(style).length) {
          const { style: _removed, ...rest } = layer;
          return rest;
        }
        return { ...layer, style };
      }
      if (operation.type === "move-layer") return { ...layer, ...(value as { x: number; y: number }) };
      if (operation.type === "resize-layer")
        return { ...layer, ...(value as { x: number; y: number; width: number; height: number }) };
      if (operation.type === "rotate-layer") return { ...layer, rotation: value as number };
      if (operation.type === "set-layer-property") return { ...layer, [operation.property]: value };
      return layer;
    }),
  };
}
export function invertOperation(operation: DocumentOperation): DocumentOperation {
  if (operation.type === "batch")
    return { type: "batch", operations: [...operation.operations].reverse().map(invertOperation) };
  if (operation.type === "world-operation") return operation;
  if (operation.type === "add-layer")
    return { type: "remove-layer", layer: operation.layer, index: operation.index ?? 0 };
  if (operation.type === "remove-layer")
    return { type: "add-layer", layer: operation.layer, index: operation.index };
  if (operation.type === "reorder-layer")
    return { ...operation, fromIndex: operation.toIndex, toIndex: operation.fromIndex };
  if (operation.type === "group-layers")
    return {
      type: "ungroup-layer",
      group: operation.group,
      children: operation.children,
      index: operation.index,
    };
  if (operation.type === "ungroup-layer")
    return {
      type: "group-layers",
      group: operation.group,
      children: operation.children,
      index: operation.index,
    };
  if (operation.type === "set-timeline")
    return { type: "set-timeline", from: operation.to, to: operation.from };
  if (operation.type === "add-keyframe")
    return { type: "delete-keyframe", track: operation.track, keyframe: operation.keyframe };
  if (operation.type === "delete-keyframe")
    return { type: "add-keyframe", track: operation.track, keyframe: operation.keyframe };
  if (operation.type === "update-keyframe")
    return { ...operation, fromValue: operation.toValue, toValue: operation.fromValue };
  if (operation.type === "move-keyframe")
    return { ...operation, fromTime: operation.toTime, toTime: operation.fromTime };
  if (operation.type === "set-clip-timing") return { ...operation, from: operation.to, to: operation.from };
  // The remaining variants all carry `from`/`to` of the same type, so swapping keeps the variant.
  return { ...operation, from: operation.to, to: operation.from } as DocumentOperation;
}
export function diffOperations(before: GraphicsDocument, after: GraphicsDocument): DocumentOperation[] {
  const ops: DocumentOperation[] = [];
  if (JSON.stringify(before.timeline) !== JSON.stringify(after.timeline))
    ops.push({ type: "set-timeline", from: before.timeline, to: after.timeline });
  const beforeById = new Map(before.layers.map((layer, index) => [layer.id, { layer, index }])),
    afterById = new Map(after.layers.map((layer, index) => [layer.id, { layer, index }]));
  for (const [id, { layer, index }] of beforeById)
    if (!afterById.has(id)) ops.push({ type: "remove-layer", layer, index });
  for (const [id, { layer, index }] of afterById)
    if (!beforeById.has(id)) ops.push({ type: "add-layer", layer, index });
  for (const [id, { layer: beforeLayer, index: beforeIndex }] of beforeById) {
    const afterEntry = afterById.get(id);
    if (!afterEntry) continue;
    const { layer: afterLayer, index: afterIndex } = afterEntry;
    if (beforeIndex !== afterIndex)
      ops.push({ type: "reorder-layer", layerId: id, fromIndex: beforeIndex, toIndex: afterIndex });
    if (beforeLayer.x !== afterLayer.x || beforeLayer.y !== afterLayer.y)
      ops.push({
        type: "move-layer",
        layerId: id,
        from: { x: beforeLayer.x, y: beforeLayer.y },
        to: { x: afterLayer.x, y: afterLayer.y },
      });
    if (beforeLayer.width !== afterLayer.width || beforeLayer.height !== afterLayer.height)
      ops.push({
        type: "resize-layer",
        layerId: id,
        from: { x: beforeLayer.x, y: beforeLayer.y, width: beforeLayer.width, height: beforeLayer.height },
        to: { x: afterLayer.x, y: afterLayer.y, width: afterLayer.width, height: afterLayer.height },
      });
    if ((beforeLayer.rotation ?? 0) !== (afterLayer.rotation ?? 0))
      ops.push({
        type: "rotate-layer",
        layerId: id,
        from: beforeLayer.rotation ?? 0,
        to: afterLayer.rotation ?? 0,
      });
    const keys = new Set([...Object.keys(beforeLayer.style ?? {}), ...Object.keys(afterLayer.style ?? {})]);
    for (const key of keys) {
      const from = beforeLayer.style?.[key],
        to = afterLayer.style?.[key];
      if (!Object.is(from, to)) ops.push({ type: "set-layer-style", layerId: id, property: key, from, to });
    }
    for (const key of Object.keys(afterLayer) as (keyof Layer)[]) {
      if (["id", "type", "x", "y", "width", "height", "rotation", "style"].includes(key as string)) continue;
      const from = beforeLayer[key],
        to = afterLayer[key];
      if (!Object.is(from, to))
        ops.push({ type: "set-layer-property", layerId: id, property: key as string, from, to });
    }
  }
  return ops;
}
