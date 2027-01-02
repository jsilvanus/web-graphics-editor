import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export interface Viewport {
  zoom: number;
  panX: number;
  panY: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
/** Size of the rulers along the left and top edges; the artboard area starts after them. */
export const RULER_LEFT = 20;
export const RULER_TOP = 16;
const FIT_MARGIN = 24;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.matches("input, textarea, select, [contenteditable='true']");
}

function normalizeWheelDelta(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * 16; // DOM_DELTA_LINE
  if (deltaMode === 2) return delta * 400; // DOM_DELTA_PAGE
  return delta;
}

/**
 * Pan/zoom state for the 2D canvas. Pan is measured in screen pixels from the top-left of the
 * artboard area (inside the rulers); zoom scales document pixels to screen pixels.
 *
 * Zoom: mouse wheel / trackpad pinch (towards the cursor), two-finger touch pinch.
 * Pan: middle-drag, space + left-drag, shift + wheel (horizontal), trackpad 2D scroll, two-finger touch drag.
 */
export function useCanvasViewport(width: number, height: number) {
  const [viewport, setViewport] = useState<Viewport>({ zoom: 1, panX: 0, panY: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef<{ pointerId: number; x: number; y: number; startX: number; startY: number } | null>(
    null,
  );
  const spaceRef = useRef(false);
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    distance: number;
    midX: number;
    midY: number;
    zoom: number;
    panX: number;
    panY: number;
  } | null>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      if (isEditableTarget(event.target)) return;
      if (!spaceRef.current) {
        spaceRef.current = true;
        setSpacePressed(true);
      }
      // Prevent page scroll when holding Space over the editor.
      if (hostRef.current?.contains(document.activeElement) || document.activeElement === document.body) {
        event.preventDefault();
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      if (spaceRef.current) {
        spaceRef.current = false;
        setSpacePressed(false);
      }
    };
    const resetSpace = () => {
      if (spaceRef.current) {
        spaceRef.current = false;
        setSpacePressed(false);
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", resetSpace);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", resetSpace);
    };
  }, []);

  /** Zoom keeping the document point under (clientX, clientY) fixed; zooms about the centre otherwise. */
  const setZoomAt = useCallback(
    (zoom: number | ((current: number) => number), clientX?: number, clientY?: number) => {
      setViewport(current => {
        const nextZoom = clamp(typeof zoom === "function" ? zoom(current.zoom) : zoom, MIN_ZOOM, MAX_ZOOM);
        const rect = hostRef.current?.getBoundingClientRect();
        if (!rect) return { ...current, zoom: nextZoom };
        const x = clientX === undefined ? (rect.width - RULER_LEFT) / 2 : clientX - rect.left - RULER_LEFT;
        const y = clientY === undefined ? (rect.height - RULER_TOP) / 2 : clientY - rect.top - RULER_TOP;
        const documentX = (x - current.panX) / current.zoom;
        const documentY = (y - current.panY) / current.zoom;
        return { zoom: nextZoom, panX: x - documentX * nextZoom, panY: y - documentY * nextZoom };
      });
    },
    [],
  );

  // React registers wheel listeners as passive, so preventDefault() would be ignored and the page
  // would scroll while zooming. Attach a native, non-passive listener instead.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const dx = normalizeWheelDelta(event.deltaX, event.deltaMode);
      const dy = normalizeWheelDelta(event.deltaY, event.deltaMode);

      // Ctrl/Meta + wheel (including trackpad pinch-to-zoom): zoom smoothly towards cursor.
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-dy * 0.008);
        setZoomAt(current => current * factor, event.clientX, event.clientY);
        return;
      }

      // Shift + wheel: pan horizontally.
      if (event.shiftKey) {
        const delta = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
        setViewport(current => ({ ...current, panX: current.panX - delta }));
        return;
      }

      // Horizontal/diagonal trackpad two-finger scroll: pan in 2D.
      if (Math.abs(dx) > 0 && Math.abs(dx) >= Math.abs(dy) * 0.5) {
        setViewport(current => ({ ...current, panX: current.panX - dx, panY: current.panY - dy }));
        return;
      }

      // Default mouse wheel: zoom towards cursor.
      const factor = Math.exp(-dy * 0.0018);
      setZoomAt(current => current * factor, event.clientX, event.clientY);
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, [setZoomAt]);

  const onPointerDown = useCallback((event: ReactPointerEvent) => {
    // Track touch pointers for two-finger pinch-to-zoom & pan.
    if (event.pointerType === "touch") {
      touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointsRef.current.size === 2) {
        const [p1, p2] = [...touchPointsRef.current.values()];
        const distance = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
        const cur = viewportRef.current;
        pinchRef.current = {
          distance,
          midX: (p1.x + p2.x) / 2,
          midY: (p1.y + p2.y) / 2,
          zoom: cur.zoom,
          panX: cur.panX,
          panY: cur.panY,
        };
        panRef.current = null;
        setIsPanning(true);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    if (event.button !== 1 && !(event.button === 0 && spaceRef.current)) return;
    event.preventDefault();
    event.stopPropagation();
    const cur = viewportRef.current;
    panRef.current = {
      pointerId: event.pointerId,
      x: cur.panX,
      y: cur.panY,
      startX: event.clientX,
      startY: event.clientY,
    };
    setIsPanning(true);
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported in test environments.
    }
  }, []);

  const onPointerMove = useCallback((event: ReactPointerEvent) => {
    if (event.pointerType === "touch" && touchPointsRef.current.has(event.pointerId)) {
      touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const pinch = pinchRef.current;
      if (pinch && touchPointsRef.current.size === 2) {
        const [p1, p2] = [...touchPointsRef.current.values()];
        const distance = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const rect = hostRef.current?.getBoundingClientRect();
        const nextZoom = clamp(pinch.zoom * (distance / pinch.distance), MIN_ZOOM, MAX_ZOOM);
        if (rect) {
          const startLocalX = pinch.midX - rect.left - RULER_LEFT;
          const startLocalY = pinch.midY - rect.top - RULER_TOP;
          const curLocalX = midX - rect.left - RULER_LEFT;
          const curLocalY = midY - rect.top - RULER_TOP;
          const docX = (startLocalX - pinch.panX) / pinch.zoom;
          const docY = (startLocalY - pinch.panY) / pinch.zoom;
          setViewport({
            zoom: nextZoom,
            panX: curLocalX - docX * nextZoom,
            panY: curLocalY - docY * nextZoom,
          });
        } else {
          setViewport(current => ({ ...current, zoom: nextZoom }));
        }
        return;
      }
    }

    const pan = panRef.current;
    if (pan) {
      setViewport(current => ({
        ...current,
        panX: pan.x + event.clientX - pan.startX,
        panY: pan.y + event.clientY - pan.startY,
      }));
    }
  }, []);

  const onPointerUp = useCallback((event?: ReactPointerEvent) => {
    if (event?.pointerType === "touch") {
      touchPointsRef.current.delete(event.pointerId);
      if (touchPointsRef.current.size < 2) {
        pinchRef.current = null;
      }
    }
    if (!event || !panRef.current || panRef.current.pointerId === event.pointerId) {
      panRef.current = null;
    }
    if (!panRef.current && !pinchRef.current) {
      setIsPanning(false);
    }
  }, []);

  const fit = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    const availableWidth = host.clientWidth - RULER_LEFT;
    const availableHeight = host.clientHeight - RULER_TOP;
    if (availableWidth <= 0 || availableHeight <= 0) return;
    const zoom = clamp(
      Math.min((availableWidth - FIT_MARGIN * 2) / width, (availableHeight - FIT_MARGIN * 2) / height),
      MIN_ZOOM,
      MAX_ZOOM,
    );
    setViewport({
      zoom,
      panX: (availableWidth - width * zoom) / 2,
      panY: (availableHeight - height * zoom) / 2,
    });
  }, [width, height]);

  // Fit the document once the viewport first has a size (and again if the document size changes).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let fitted = false;
    const observer = new ResizeObserver(() => {
      if (fitted || host.clientWidth === 0) return;
      fitted = true;
      fit();
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [fit]);

  return {
    viewport,
    spacePressed,
    isPanning,
    hostRef,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    setZoom: (zoom: number) => setZoomAt(zoom),
    zoomIn: () => setZoomAt(current => current * 1.25),
    zoomOut: () => setZoomAt(current => current / 1.25),
    fit,
    reset: fit,
  };
}
