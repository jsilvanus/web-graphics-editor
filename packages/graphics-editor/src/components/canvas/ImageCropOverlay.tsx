import { useEffect, useRef, useState, type FC, type PointerEvent as ReactPointerEvent } from "react";
import type { ImageCrop, Layer } from "../../types";

export const DEFAULT_IMAGE_CROP: ImageCrop = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  panX: 0,
  panY: 0,
  zoom: 1,
};

export function normalizeImageCrop(crop: Partial<ImageCrop> | undefined): ImageCrop {
  const top = clamp(crop?.top ?? 0, 0, 45);
  const bottom = clamp(crop?.bottom ?? 0, 0, 45);
  const left = clamp(crop?.left ?? 0, 0, 45);
  const right = clamp(crop?.right ?? 0, 0, 45);
  const maxVert = top + bottom > 90 ? 90 / (top + bottom) : 1;
  const maxHoriz = left + right > 90 ? 90 / (left + right) : 1;
  return {
    top: Math.round(top * maxVert * 10) / 10,
    bottom: Math.round(bottom * maxVert * 10) / 10,
    left: Math.round(left * maxHoriz * 10) / 10,
    right: Math.round(right * maxHoriz * 10) / 10,
    panX: Math.round(clamp(crop?.panX ?? 0, -50, 50) * 10) / 10,
    panY: Math.round(clamp(crop?.panY ?? 0, -50, 50) * 10) / 10,
    zoom: Math.round(clamp(crop?.zoom ?? 1, 1, 3) * 100) / 100,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}

type CropHandle = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se" | "pan";

export interface ImageCropOverlayProps {
  layer: Layer;
  zoom?: number;
  onChange: (crop: ImageCrop) => void;
  onCommit: (crop: ImageCrop) => void;
}

const HANDLES: ReadonlyArray<{ id: Exclude<CropHandle, "pan">; left: string; top: string; cursor: string }> =
  [
    { id: "nw", left: "0%", top: "0%", cursor: "nwse-resize" },
    { id: "n", left: "50%", top: "0%", cursor: "ns-resize" },
    { id: "ne", left: "100%", top: "0%", cursor: "nesw-resize" },
    { id: "e", left: "100%", top: "50%", cursor: "ew-resize" },
    { id: "se", left: "100%", top: "100%", cursor: "nwse-resize" },
    { id: "s", left: "50%", top: "100%", cursor: "ns-resize" },
    { id: "sw", left: "0%", top: "100%", cursor: "nesw-resize" },
    { id: "w", left: "0%", top: "50%", cursor: "ew-resize" },
  ];

export const ImageCropOverlay: FC<ImageCropOverlayProps> = ({ layer, zoom = 1, onChange, onCommit }) => {
  const [draft, setDraft] = useState<ImageCrop>(() => normalizeImageCrop(layer.crop));
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const dragRef = useRef<{
    handle: CropHandle;
    startX: number;
    startY: number;
    initial: ImageCrop;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCommit(draftRef.current);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCommit]);

  const updateDraft = (next: ImageCrop) => {
    const normalized = normalizeImageCrop(next);
    draftRef.current = normalized;
    setDraft(normalized);
    onChange(normalized);
  };

  const beginDrag = (event: ReactPointerEvent, handle: CropHandle) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      handle,
      startX: event.clientX,
      startY: event.clientY,
      initial: draftRef.current,
    };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  };

  const moveDrag = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.stopPropagation();
    const dxPct = ((event.clientX - drag.startX) / Math.max(layer.width * zoom, 1)) * 100;
    const dyPct = ((event.clientY - drag.startY) / Math.max(layer.height * zoom, 1)) * 100;
    const init = drag.initial;

    if (drag.handle === "pan") {
      updateDraft({
        ...init,
        panX: clamp((init.panX ?? 0) + dxPct, -50, 50),
        panY: clamp((init.panY ?? 0) + dyPct, -50, 50),
      });
      return;
    }

    let { top, right, bottom, left } = init;
    if (drag.handle.includes("n")) top = clamp(init.top + dyPct, 0, 90 - init.bottom);
    if (drag.handle.includes("s")) bottom = clamp(init.bottom - dyPct, 0, 90 - init.top);
    if (drag.handle.includes("w")) left = clamp(init.left + dxPct, 0, 90 - init.right);
    if (drag.handle.includes("e")) right = clamp(init.right - dxPct, 0, 90 - init.left);
    updateDraft({ ...init, top, right, bottom, left });
  };

  const endDrag = (event: ReactPointerEvent) => {
    if (!dragRef.current) return;
    event.stopPropagation();
    dragRef.current = null;
  };

  return (
    <div
      className="ge-crop-overlay"
      role="region"
      aria-label="Image crop mode"
      data-crop-layer-id={layer.id}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 30,
        pointerEvents: "auto",
      }}
      onPointerDown={event => event.stopPropagation()}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onDoubleClick={event => {
        event.stopPropagation();
        onCommit(draftRef.current);
      }}
    >
      {/* Dimmed exterior masks */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          height: `${draft.top}%`,
          background: "rgba(0,0,0,0.55)",
          pointerEvents: "none",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: `${draft.bottom}%`,
          background: "rgba(0,0,0,0.55)",
          pointerEvents: "none",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 0,
          top: `${draft.top}%`,
          bottom: `${draft.bottom}%`,
          width: `${draft.left}%`,
          background: "rgba(0,0,0,0.55)",
          pointerEvents: "none",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          right: 0,
          top: `${draft.top}%`,
          bottom: `${draft.bottom}%`,
          width: `${draft.right}%`,
          background: "rgba(0,0,0,0.55)",
          pointerEvents: "none",
        }}
      />

      {/* Interactive crop & pan box */}
      <div
        aria-label="Pan image inside frame"
        style={{
          position: "absolute",
          top: `${draft.top}%`,
          right: `${draft.right}%`,
          bottom: `${draft.bottom}%`,
          left: `${draft.left}%`,
          border: `calc(2px / var(--ge-zoom, 1)) solid #38bdf8`,
          boxSizing: "border-box",
          cursor: "grab",
        }}
        onPointerDown={event => beginDrag(event, "pan")}
      >
        {HANDLES.map(handle => (
          <div
            key={handle.id}
            role="slider"
            tabIndex={0}
            aria-label={`Crop handle ${handle.id}`}
            data-crop-handle={handle.id}
            style={{
              position: "absolute",
              left: handle.left,
              top: handle.top,
              width: "calc(12px / var(--ge-zoom, 1))",
              height: "calc(12px / var(--ge-zoom, 1))",
              transform: "translate(-50%, -50%)",
              background: "#fff",
              border: "calc(2px / var(--ge-zoom, 1)) solid #38bdf8",
              borderRadius: 2,
              cursor: handle.cursor,
              zIndex: 2,
            }}
            onPointerDown={event => beginDrag(event, handle.id)}
          />
        ))}
      </div>

      {/* Compact inline crop controls */}
      <div
        className="ge-crop-toolbar"
        role="toolbar"
        aria-label="Crop controls"
        style={{
          position: "absolute",
          left: 0,
          bottom: "calc(100% + 8px / var(--ge-zoom, 1))",
          transformOrigin: "bottom left",
          transform: "scale(calc(1 / var(--ge-zoom, 1)))",
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 8px",
          background: "rgba(15, 23, 42, 0.96)",
          border: "1px solid #38bdf8",
          borderRadius: 6,
          color: "#e5e7eb",
          whiteSpace: "nowrap",
          zIndex: 40,
        }}
        onPointerDown={event => event.stopPropagation()}
      >
        <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}>
          Zoom
          <input
            aria-label="Crop zoom"
            type="range"
            min="1"
            max="3"
            step="0.05"
            value={draft.zoom ?? 1}
            onChange={event => updateDraft({ ...draftRef.current, zoom: Number(event.currentTarget.value) })}
            style={{ width: 64 }}
          />
        </label>
        <button
          type="button"
          onClick={() => updateDraft(DEFAULT_IMAGE_CROP)}
          style={{ padding: "2px 6px", fontSize: 11 }}
        >
          Reset
        </button>
        <button
          type="button"
          onClick={() => onCommit(draftRef.current)}
          style={{ padding: "2px 8px", fontSize: 11, background: "#0284c7", borderColor: "#38bdf8" }}
        >
          Done
        </button>
      </div>
    </div>
  );
};
