import {
  useState,
  type FC,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
  type RefObject,
} from "react";
import { WIDTH, HEIGHT } from "../constants";
import type {
  Graphics3DView,
  Graphics3DWorld,
  GraphicsAsset,
  ImageCrop,
  Layer,
  PathNode,
  PrintSpec,
  TextRun,
} from "../types";
import { CanvasLayerStack, CanvasSelectionOverlay } from "./canvas/CanvasLayerStack";
import { PrintGuidesOverlay } from "./studio/PrintGuidesOverlay";
import type { CompositorFrame } from "../compositor";

export interface DrawingPreview {
  tool: "line" | "path" | "orthogonal" | "polygon" | "star" | "freehand";
  points: Array<{ x: number; y: number }>;
}

const rulerStep = (zoom: number) => {
  const target = 100 / Math.max(zoom, 0.01);
  const steps = [10, 20, 50, 100, 200, 500, 1000];
  return steps.find(step => step >= target) ?? 1000;
};

export const GraphicsEditorCanvas: FC<{
  frame?: CompositorFrame;
  marquee?: { x: number; y: number; width: number; height: number };
  artboardRef: RefObject<HTMLDivElement | null>;
  layers: Layer[];
  selectedIds: Set<string>;
  grid: boolean;
  safe: boolean;
  background: string;
  /** Document size in document pixels. */
  width?: number;
  height?: number;
  zoom?: number;
  panX?: number;
  panY?: number;
  spacePressed?: boolean;
  isPanning?: boolean;
  viewportRef?: RefObject<HTMLDivElement | null>;
  onViewportPointerDown?: (event: ReactPointerEvent) => void;
  onViewportPointerMove?: (event: ReactPointerEvent) => void;
  onViewportPointerUp?: (event?: ReactPointerEvent) => void;
  onFit?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  onPointerMove: (event: ReactPointerEvent) => void;
  onPointerUp: () => void;
  onCanvasPointerDown: (event: ReactPointerEvent) => void;
  onCanvasContextMenu?: (event: ReactMouseEvent) => void;
  onLayerPointerDown: (
    event: ReactPointerEvent,
    id: string,
    kind: "move" | "resize" | "rotate",
    handle?: string,
  ) => void;
  onSelectLayer?: (id: string, additive?: boolean) => void;
  onPathNodes?: (id: string, nodes: PathNode[]) => void;
  onTextCommit?: (id: string, text: string) => void;
  onTextRunsCommit?: (id: string, runs: TextRun[] | undefined) => void;
  brandColors?: readonly string[];
  croppingLayerId?: string | null;
  onStartImageCrop?: (id: string) => void;
  onImageCropChange?: (id: string, crop: ImageCrop) => void;
  onImageCropCommit?: (id: string, crop: ImageCrop) => void;
  onLayerContextMenu?: (event: ReactMouseEvent, id: string) => void;
  onResetRotation?: (id: string) => void;
  drawing?: DrawingPreview | null;
  onDrawingDoubleClick?: () => void;
  worlds3d?: Graphics3DWorld[];
  views3d?: Graphics3DView[];
  assets?: GraphicsAsset[];
  currentTime?: number;
  print?: PrintSpec;
  guideKind?: "page" | "slide";
  showPrintGuides?: boolean;
}> = ({
  artboardRef,
  frame,
  marquee,
  layers,
  selectedIds,
  grid,
  safe,
  background,
  width = WIDTH,
  height = HEIGHT,
  zoom = 1,
  panX = 0,
  panY = 0,
  spacePressed = false,
  isPanning = false,
  viewportRef,
  onViewportPointerDown,
  onViewportPointerMove,
  onViewportPointerUp,
  onFit,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onPointerMove,
  onPointerUp,
  onCanvasPointerDown,
  onCanvasContextMenu,
  onLayerPointerDown,
  onSelectLayer,
  onPathNodes,
  onTextCommit,
  onTextRunsCommit,
  brandColors,
  croppingLayerId,
  onStartImageCrop,
  onImageCropChange,
  onImageCropCommit,
  onLayerContextMenu,
  onResetRotation,
  drawing,
  onDrawingDoubleClick,
  worlds3d = [],
  views3d = [],
  assets = [],
  currentTime = 0,
  print,
  guideKind,
  showPrintGuides,
}) => {
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const step = rulerStep(zoom);
  const ticks = Array.from({ length: Math.ceil(width / step) + 2 }, (_, i) => i * step);
  const yticks = Array.from({ length: Math.ceil(height / step) + 2 }, (_, i) => i * step);
  const handleMove = (event: ReactPointerEvent) => {
    const rect = artboardRef.current?.getBoundingClientRect();
    if (rect) setCursor({ x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom });
    onPointerMove(event);
  };
  const viewportCursor = isPanning ? "grabbing" : spacePressed ? "grab" : undefined;

  return (
    <div className="ge-canvas-wrap">
      <div
        className="ge-viewport"
        ref={viewportRef}
        onPointerDownCapture={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={onViewportPointerUp}
        onPointerCancel={onViewportPointerUp}
        style={{ position: "relative", overflow: "hidden", touchAction: "none", cursor: viewportCursor }}
      >
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: 20,
            height: 16,
            zIndex: 900,
            background: "#171717",
            borderRight: "1px solid #444",
            borderBottom: "1px solid #444",
          }}
        />
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 20,
            right: 0,
            top: 0,
            height: 16,
            zIndex: 15,
            overflow: "hidden",
            background: "#171717",
            borderBottom: "1px solid #444",
            color: "#aaa",
            fontSize: 8,
            pointerEvents: "none",
          }}
        >
          {ticks.map(x => (
            <span
              key={x}
              style={{
                position: "absolute",
                left: panX + x * zoom,
                top: 2,
                transform: "translateX(-50%)",
                whiteSpace: "nowrap",
              }}
            >
              {x}
            </span>
          ))}
        </div>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            top: 16,
            bottom: 0,
            width: 20,
            zIndex: 15,
            overflow: "hidden",
            background: "#171717",
            borderRight: "1px solid #444",
            color: "#aaa",
            fontSize: 8,
            pointerEvents: "none",
          }}
        >
          {yticks.map(y => (
            <span
              key={y}
              style={{
                position: "absolute",
                left: 2,
                top: panY + y * zoom,
                transform: "translateY(-50%)",
                whiteSpace: "nowrap",
              }}
            >
              {y}
            </span>
          ))}
        </div>
        <div className="ge-viewport-controls" role="group" aria-label="Zoom controls">
          <button onClick={onZoomOut} type="button" aria-label="Zoom out" title="Zoom out (Ctrl+-)">
            −
          </button>
          <button
            onClick={onZoomReset}
            type="button"
            className="ge-zoom-readout"
            aria-label={`Zoom ${Math.round(zoom * 100)}%, reset to 100%`}
            title="Reset zoom to 100% (Ctrl+1)"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={onZoomIn} type="button" aria-label="Zoom in" title="Zoom in (Ctrl++)">
            +
          </button>
          <button onClick={onFit} type="button" title="Fit canvas to view (Ctrl+0)">
            Fit
          </button>
        </div>
        <div
          className="ge-canvas"
          style={{ position: "absolute", inset: "16px 0 0 20px" }}
          onPointerDown={onCanvasPointerDown}
          onPointerMove={handleMove}
          onPointerUp={onPointerUp}
          onContextMenu={onCanvasContextMenu}
          onDoubleClick={event => {
            if (drawing) {
              onDrawingDoubleClick?.();
              return;
            }
            if (event.target === event.currentTarget) {
              onFit?.();
            }
          }}
          onPointerLeave={() => {
            setCursor(null);
            onPointerUp();
          }}
        >
          <div
            ref={artboardRef}
            className="ge-artboard"
            style={
              {
                background,
                width,
                height,
                transform: `translate(${panX}px,${panY}px) scale(${zoom})`,
                transformOrigin: "0 0",
                "--ge-zoom": zoom,
              } as CSSProperties
            }
          >
            {grid && <div className="ge-grid" />}
            <div className="ge-guide ge-guide-v" />
            <div className="ge-guide ge-guide-h" />
            <CanvasLayerStack
              layers={layers}
              frame={frame}
              selectedIds={selectedIds}
              worlds3d={worlds3d}
              views3d={views3d}
              assets={assets}
              currentTime={currentTime}
              zoom={zoom}
              brandColors={brandColors}
              croppingLayerId={croppingLayerId}
              onStartImageCrop={onStartImageCrop}
              onImageCropChange={onImageCropChange}
              onImageCropCommit={onImageCropCommit}
              onLayerContextMenu={onLayerContextMenu}
              onLayerPointerDown={onLayerPointerDown}
              onResetRotation={onResetRotation}
              onSelectLayer={onSelectLayer}
              onPathNodes={onPathNodes}
              onTextCommit={onTextCommit}
              onTextRunsCommit={onTextRunsCommit}
            />
            {drawing && drawing.points.length > 0 && (
              <svg
                className="ge-drawing-preview"
                width="100%"
                height="100%"
                viewBox={`0 0 ${width} ${height}`}
                style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 200 }}
                onDoubleClick={onDrawingDoubleClick}
              >
                <polyline
                  points={drawing.points.map(point => `${point.x},${point.y}`).join(" ")}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="4"
                  strokeDasharray="8 6"
                />
                {drawing.points.map((point, index) => (
                  <circle
                    key={index}
                    cx={point.x}
                    cy={point.y}
                    r="6"
                    fill="#fff"
                    stroke="#38bdf8"
                    strokeWidth="3"
                  />
                ))}
              </svg>
            )}
            <CanvasSelectionOverlay
              layers={frame?.layers ?? layers}
              selectedIds={selectedIds}
              onPointerDown={(event, kind, handle) => {
                // The multi-selection box acts on the whole selection; any selected id identifies it.
                const [anyId] = selectedIds;
                if (anyId) onLayerPointerDown(event, anyId, kind, handle);
              }}
            />
            {marquee && (
              <div
                aria-label="Selection marquee"
                style={{
                  position: "absolute",
                  left: marquee.x,
                  top: marquee.y,
                  width: marquee.width,
                  height: marquee.height,
                  border: "calc(1px / var(--ge-zoom, 1)) dashed #38bdf8",
                  background: "rgba(56,189,248,.12)",
                  pointerEvents: "none",
                  zIndex: 400,
                  boxSizing: "border-box",
                }}
              />
            )}
            {safe && (
              <>
                <div className="ge-safe safe90" />
                <div className="ge-safe safe80" />
              </>
            )}
            {(showPrintGuides ?? (Boolean(print) || guideKind === "slide")) && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  pointerEvents: "none",
                  zIndex: 999,
                }}
              >
                <PrintGuidesOverlay
                  width={width}
                  height={height}
                  print={print}
                  kind={guideKind ?? (print && guideKind !== "slide" ? "page" : "slide")}
                />
              </div>
            )}
          </div>
        </div>
        <div
          className="ge-canvas-status"
          aria-live="polite"
          style={{
            position: "absolute",
            left: 26,
            bottom: 8,
            zIndex: 25,
            padding: "3px 7px",
            borderRadius: 3,
            background: "rgba(20,20,20,.85)",
            color: "#aaa",
            fontSize: 11,
            pointerEvents: "none",
          }}
        >
          {cursor ? `X ${Math.round(cursor.x)}  Y ${Math.round(cursor.y)}` : "Move over canvas"} ·{" "}
          {Math.round(zoom * 100)}%
        </div>
      </div>
    </div>
  );
};

export const canvasAspectRatio = `${WIDTH}/${HEIGHT}`;
