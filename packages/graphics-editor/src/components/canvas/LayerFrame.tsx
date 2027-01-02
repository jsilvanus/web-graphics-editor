import type { FC, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { ResizeHandles } from "./ResizeHandles";
import { RotateHandle } from "./RotateHandle";
import { layerStyle } from "../../geometry";
import { isPersonalInfoLayer } from "../../pii";
import type { Layer } from "../../types";

export const LayerFrame: FC<{
  layer: Layer;
  frameLayer?: Layer;
  selected: boolean;
  multiSelected: boolean;
  hideHandles?: boolean;
  children: ReactNode;
  onPointerDown: (event: ReactPointerEvent, kind: "move" | "resize" | "rotate", handle?: string) => void;
  /** The frame captures the pointer while dragging, so double-clicks land here rather than on the content. */
  onDoubleClick?: () => void;
  onContextMenu?: (event: ReactMouseEvent) => void;
  onResetRotation?: () => void;
}> = ({
  layer,
  frameLayer = layer,
  selected,
  multiSelected,
  hideHandles = false,
  children,
  onPointerDown,
  onDoubleClick,
  onContextMenu,
  onResetRotation,
}) => {
  const piiMarked = isPersonalInfoLayer(layer);
  return (
    <div
      style={layerStyle(frameLayer, selected)}
      data-pii={piiMarked ? "true" : undefined}
      onPointerDown={event => {
        if (event.button === 2) return;
        onPointerDown(event, "move");
      }}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      {children}
      {piiMarked ? (
        <span
          className="ge-canvas-pii-badge"
          aria-label={`Personal info: ${layer.personalInfo?.category ?? "other"}`}
          title={`Personal info (${layer.personalInfo?.category ?? "other"}) — redacted from AI`}
        >
          PII{layer.personalInfo?.category ? ` · ${layer.personalInfo.category}` : ""}
        </span>
      ) : null}
      {selected && !multiSelected && !hideHandles && (
        <>
          <ResizeHandles
            layer={frameLayer}
            onPointerDown={(event, handle) => onPointerDown(event, "resize", handle)}
          />
          <RotateHandle
            layer={frameLayer}
            onPointerDown={event => onPointerDown(event, "rotate")}
            onDoubleClick={onResetRotation}
          />
        </>
      )}
    </div>
  );
};
