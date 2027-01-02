import type { FC, PointerEvent as ReactPointerEvent } from "react";
import type { Layer } from "../../types";

export const RotateHandle: FC<{
  layer: Layer;
  onPointerDown: (event: ReactPointerEvent) => void;
  onDoubleClick?: () => void;
}> = ({ layer, onPointerDown, onDoubleClick }) => (
  <span
    className="ge-rotate"
    title="Drag to rotate (Shift snaps 15° · Double-click to reset)"
    style={{ left: layer.width / 2, top: "calc(-28px / var(--ge-zoom, 1))" }}
    onPointerDown={onPointerDown}
    onDoubleClick={event => {
      event.stopPropagation();
      onDoubleClick?.();
    }}
  />
);
