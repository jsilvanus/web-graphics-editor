import type { FC, PointerEvent } from "react";

export interface SceneTimelineRulerProps {
  total: number;
  currentTime?: number;
  onPointerDown?: (event: PointerEvent<HTMLDivElement>) => void;
}

export const SceneTimelineRuler: FC<SceneTimelineRulerProps> = ({ total, currentTime, onPointerDown }) => (
  <div
    className="ge-timeline-ruler"
    style={{
      position: "relative",
      gridTemplateColumns: `repeat(${Math.max(1, Math.ceil(total))}, 1fr)`,
      cursor: onPointerDown ? "ew-resize" : undefined,
      userSelect: "none",
    }}
    onPointerDown={onPointerDown}
  >
    {Array.from({ length: Math.ceil(total) + 1 }, (_, i) => (
      <span key={i}>{i}s</span>
    ))}
    {typeof currentTime === "number" ? (
      <div
        className="ge-playhead"
        style={{ left: `${Math.max(0, Math.min(100, (currentTime / Math.max(0.1, total)) * 100))}%` }}
      />
    ) : null}
  </div>
);
