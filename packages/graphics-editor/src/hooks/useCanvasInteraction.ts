import { useCallback, useRef } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { WIDTH } from "../constants";
import { snap } from "../geometry";
import { referenceSnap } from "../referenceSnapping";
import { getReferenceId } from "../referenceStore";
import { getLayerTreeIds } from "../document";
import { getLayerBounds, type LayerBounds } from "../layer-bounds";
import { interpolateKeyframes, createKeyframe, upsertKeyframe } from "../timeline";
import type { GraphicsDocument, Layer, AnimatedProperty } from "../types";

export type CanvasDrag = {
  kind: string;
  layerId: string;
  selectedIds: string[];
  handle?: string;
  startX: number;
  startY: number;
  layers: Layer[];
  scale: number;
  left: number;
  top: number;
  centerX: number;
  centerY: number;
  startBounds: LayerBounds;
};
function bounds(layers: Layer[]) {
  const x = Math.min(...layers.map(l => l.x)),
    y = Math.min(...layers.map(l => l.y)),
    r = Math.max(...layers.map(l => l.x + l.width)),
    b = Math.max(...layers.map(l => l.y + l.height));
  return { x, y, width: r - x, height: b - y };
}
function selectionBounds(document: GraphicsDocument, layers: Layer[]) {
  const boxes = layers
    .map(layer => (layer.type === "group" ? getLayerBounds(document.layers, layer.id) : null))
    .map((box, i) => box ?? bounds([layers[i]]));
  const x = Math.min(...boxes.map(b => b.x)),
    y = Math.min(...boxes.map(b => b.y)),
    r = Math.max(...boxes.map(b => b.x + b.width)),
    b = Math.max(...boxes.map(b => b.y + b.height));
  return { x, y, width: r - x, height: b - y };
}
function rotatePoint(x: number, y: number, cx: number, cy: number, a: number) {
  const r = (a * Math.PI) / 180,
    dx = x - cx,
    dy = y - cy;
  return { x: cx + dx * Math.cos(r) - dy * Math.sin(r), y: cy + dx * Math.sin(r) + dy * Math.cos(r) };
}
/** Transform properties a canvas drag can change (and keyframe, when they are animated). */
const animatedProperties = [
  "x",
  "y",
  "width",
  "height",
  "rotation",
] as const satisfies readonly AnimatedProperty[];
function applyAnimatedTransforms(
  document: GraphicsDocument,
  startLayers: Layer[],
  nextLayers: Layer[],
  time: number,
): GraphicsDocument {
  const timeline = document.timeline;
  if (!timeline)
    return { ...document, layers: document.layers.map(l => nextLayers.find(n => n.id === l.id) ?? l) };
  const nextTracks = timeline.tracks.map(track => ({ ...track, keyframes: [...track.keyframes] }));
  const layers = document.layers.map(layer => {
    const next = nextLayers.find(n => n.id === layer.id),
      start = startLayers.find(n => n.id === layer.id);
    if (!next || !start) return layer;
    const result = { ...layer };
    for (const property of animatedProperties) {
      const track = nextTracks.find(t => t.layerId === layer.id && t.property === property);
      if (!track) {
        (result as Record<string, unknown>)[property] =
          property === "rotation" ? (next.rotation ?? 0) : next[property];
        continue;
      }
      let startValue = interpolateKeyframes(track.keyframes, time);
      if (startValue === undefined) startValue = Number(start[property]);
      let value = startValue;
      if (property === "x" || property === "y")
        value = startValue + (Number(next[property]) - Number(start[property]));
      else if (property === "width" || property === "height") {
        const base = Number(start[property]);
        value = base === 0 ? Number(next[property]) : startValue * (Number(next[property]) / base);
      } else if (property === "rotation")
        value = startValue + (Number(next.rotation ?? 0) - Number(start.rotation ?? 0));
      if (!Number.isFinite(value)) continue;
      const existing = track.keyframes.find(k => Math.abs(k.time - time) <= 0.0001);
      const key = existing ? { ...existing, value } : createKeyframe(time, value);
      nextTracks[nextTracks.indexOf(track)] = upsertKeyframe(track, key);
    }
    return result;
  });
  return { ...document, layers, timeline: { ...timeline, tracks: nextTracks } };
}
export function useCanvasInteraction(
  document: GraphicsDocument,
  artboardRef: RefObject<HTMLDivElement | null>,
  grid: boolean,
  aspectLock: boolean,
  onChange: (next: GraphicsDocument) => void,
  selectedIds: Set<string> = new Set(),
  currentTime = 0,
) {
  const dragRef = useRef<CanvasDrag | null>(null);
  const pointerDown = useCallback(
    (
      event: ReactPointerEvent,
      id: string,
      kind: string,
      handle?: string,
      override?: { document?: GraphicsDocument; selectedIds?: Set<string> },
    ) => {
      event.stopPropagation();
      const activeDoc = override?.document ?? document;
      const activeSelectedIds = override?.selectedIds ?? selectedIds;
      const layer = activeDoc.layers.find(x => x.id === id),
        rect = artboardRef.current?.getBoundingClientRect();
      if (!layer || layer.locked || layer.visible === false || !rect?.width) return;
      const selected = activeDoc.layers.filter(x => activeSelectedIds.has(x.id)),
        layers = selected.length > 1 && activeSelectedIds.has(id) ? selected : [layer],
        b = selectionBounds(activeDoc, layers);
      const dragIds = new Set<string>();
      layers.forEach(l => getLayerTreeIds(activeDoc, l.id).forEach(childId => dragIds.add(childId)));
      const dragLayers = activeDoc.layers.filter(l => dragIds.has(l.id));
      dragRef.current = {
        kind,
        layerId: id,
        selectedIds: [...dragIds],
        handle,
        startX: event.clientX,
        startY: event.clientY,
        layers: dragLayers.map(x => ({ ...x })),
        scale: rect.width / (activeDoc.width || WIDTH),
        left: rect.left,
        top: rect.top,
        centerX: b.x + b.width / 2,
        centerY: b.y + b.height / 2,
        startBounds: b,
      };
      try {
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic test events.
      }
    },
    [artboardRef, document, selectedIds],
  );
  const pointerMove = useCallback(
    (event: ReactPointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (event.clientX - d.startX) / d.scale,
        dy = (event.clientY - d.startY) / d.scale;
      let next = d.layers.map(l => ({ ...l }));
      if (d.kind === "move") {
        let mx = dx,
          my = dy;
        if (event.shiftKey) {
          const absX = Math.abs(mx);
          const absY = Math.abs(my);
          if (absX > absY * 2) my = 0;
          else if (absY > absX * 2) mx = 0;
          else {
            const diag = Math.max(absX, absY);
            mx = Math.sign(mx) * diag;
            my = Math.sign(my) * diag;
          }
        }
        if (grid && !event.altKey) {
          mx = snap(d.layers[0].x + mx) - d.layers[0].x;
          my = snap(d.layers[0].y + my) - d.layers[0].y;
        }
        const referenceId = getReferenceId(),
          referenceLayer = referenceId ? document.layers.find(l => l.id === referenceId) : null;
        if (referenceLayer && !event.altKey && !d.selectedIds.includes(referenceLayer.id)) {
          const moved = { ...d.layers[0], x: d.layers[0].x + mx, y: d.layers[0].y + my };
          const s = referenceSnap(moved, referenceLayer, {
            edges: true,
            centers: true,
            angle: true,
            threshold: 10,
          });
          mx = s.x - d.layers[0].x;
          my = s.y - d.layers[0].y;
        }
        next = next.map(l => ({ ...l, x: Math.round(l.x + mx), y: Math.round(l.y + my) }));
      } else if (d.kind === "resize") {
        const h = d.handle ?? "se",
          start = d.startBounds,
          alt = event.altKey,
          isCorner = h.length === 2;
        let sx = 1,
          sy = 1,
          ax = d.centerX,
          ay = d.centerY;
        if (h.includes("e")) sx = (start.width + dx) / Math.max(1, start.width);
        else if (h.includes("w")) {
          sx = (start.width - dx) / Math.max(1, start.width);
          ax = alt ? d.centerX : start.x + start.width;
        }
        if (h.includes("s")) sy = (start.height + dy) / Math.max(1, start.height);
        else if (h.includes("n")) {
          sy = (start.height - dy) / Math.max(1, start.height);
          ay = alt ? d.centerY : start.y + start.height;
        }
        if (!alt) {
          if (h.includes("e")) ax = start.x;
          if (h.includes("w")) ax = start.x + start.width;
          if (h.includes("s")) ay = start.y;
          if (h.includes("n")) ay = start.y + start.height;
        }
        const uniform = (isCorner && (event.shiftKey || aspectLock)) || (!isCorner && event.shiftKey);
        if (uniform) {
          const s = Math.max(0.05, Math.abs(Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy));
          sx = (sx < 0 ? -1 : 1) * s;
          sy = (sy < 0 ? -1 : 1) * s;
        }
        next = next.map(l => {
          const x = Math.round(ax + (l.x - ax) * sx),
            y = Math.round(ay + (l.y - ay) * sy);
          return {
            ...l,
            x,
            y,
            width: Math.max(20, Math.round(l.width * Math.abs(sx))),
            height: Math.max(20, Math.round(l.height * Math.abs(sy))),
          };
        });
      } else {
        const px = (event.clientX - d.left) / d.scale,
          py = (event.clientY - d.top) / d.scale,
          startA =
            (Math.atan2((d.startY - d.top) / d.scale - d.centerY, (d.startX - d.left) / d.scale - d.centerX) *
              180) /
            Math.PI;
        let delta = (Math.atan2(py - d.centerY, px - d.centerX) * 180) / Math.PI - startA;
        if ((grid && !event.altKey) || event.shiftKey) delta = Math.round(delta / 15) * 15;
        next = next.map(l => {
          const p = rotatePoint(l.x + l.width / 2, l.y + l.height / 2, d.centerX, d.centerY, delta);
          return {
            ...l,
            x: Math.round(p.x - l.width / 2),
            y: Math.round(p.y - l.height / 2),
            rotation: (l.rotation ?? 0) + delta,
          };
        });
      }
      const ids = new Set(d.selectedIds);
      const changed = applyAnimatedTransforms(document, d.layers, next, currentTime);
      onChange({
        ...changed,
        layers: changed.layers.map(l =>
          ids.has(l.id) ? l : (document.layers.find(x => x.id === l.id) ?? l),
        ),
      });
    },
    [document, grid, aspectLock, onChange, currentTime],
  );
  const pointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);
  return { pointerDown, pointerMove, pointerUp };
}
