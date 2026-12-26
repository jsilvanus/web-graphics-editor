import type { FC } from "react";
import { foldLinePositions, mmToPx } from "../../print-units";
import type { PrintSpec } from "../../types";

export interface PrintGuidesOverlayProps {
  width: number;
  height: number;
  print?: PrintSpec;
  kind?: "page" | "slide";
  titleSafeHorizontalPercent?: number;
  titleSafeVerticalPercent?: number;
}

export interface PrintGuideGeometry {
  bleed: { x: number; y: number; width: number; height: number };
  trim: { x: number; y: number; width: number; height: number };
  safe: { x: number; y: number; width: number; height: number };
  folds: number[];
  titleSafe: { x: number; y: number; width: number; height: number };
}

export function printGuideGeometry({
  width,
  height,
  print,
  kind = "page",
  titleSafeHorizontalPercent = 5,
  titleSafeVerticalPercent = 5,
}: PrintGuidesOverlayProps): PrintGuideGeometry {
  const dpi = print?.dpi ?? 96;
  const bleedMm = print?.bleedMm ?? 0;
  const marginMm = print?.marginMm ?? 0;
  const bleed = mmToPx(bleedMm, dpi);
  const margin = mmToPx(marginMm, dpi);
  return {
    bleed: { x: -bleed, y: -bleed, width: width + bleed * 2, height: height + bleed * 2 },
    trim: { x: 0, y: 0, width, height },
    safe: {
      x: margin,
      y: margin,
      width: Math.max(0, width - margin * 2),
      height: Math.max(0, height - margin * 2),
    },
    folds: kind === "page" ? foldLinePositions(width, print?.fold ?? "none") : [],
    titleSafe: {
      x: (width * titleSafeHorizontalPercent) / 100,
      y: (height * titleSafeVerticalPercent) / 100,
      width: (width * (100 - titleSafeHorizontalPercent * 2)) / 100,
      height: (height * (100 - titleSafeVerticalPercent * 2)) / 100,
    },
  };
}

export const PrintGuidesOverlay: FC<PrintGuidesOverlayProps> = props => {
  const geometry = printGuideGeometry(props);
  const slide = props.kind === "slide";
  return (
    <svg
      className="ge-print-guides"
      aria-label={slide ? "Projector safe-area guides" : "Print production guides"}
      viewBox={`0 0 ${props.width} ${props.height}`}
      preserveAspectRatio="none"
      overflow="visible"
      pointerEvents="none"
    >
      {!slide ? (
        <>
          <rect
            data-guide="bleed"
            x={geometry.bleed.x}
            y={geometry.bleed.y}
            width={geometry.bleed.width}
            height={geometry.bleed.height}
            fill="none"
            stroke="#00a6d6"
            strokeWidth="1"
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
          <rect
            data-guide="trim"
            x={0}
            y={0}
            width={props.width}
            height={props.height}
            fill="none"
            stroke="#111111"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          <rect
            data-guide="safe"
            x={geometry.safe.x}
            y={geometry.safe.y}
            width={geometry.safe.width}
            height={geometry.safe.height}
            fill="none"
            stroke="#d0006f"
            strokeWidth="1"
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          {geometry.folds.map((x, index) => (
            <line
              data-guide="fold"
              data-coordinate={x}
              key={`${index}-${x}`}
              x1={x}
              x2={x}
              y1={0}
              y2={props.height}
              stroke="#7c3aed"
              strokeWidth="1"
              strokeDasharray="8 4 2 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </>
      ) : (
        <rect
          data-guide="projector-safe"
          x={geometry.titleSafe.x}
          y={geometry.titleSafe.y}
          width={geometry.titleSafe.width}
          height={geometry.titleSafe.height}
          fill="none"
          stroke="#ffcc00"
          strokeWidth="2"
          strokeDasharray="10 5"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
};
