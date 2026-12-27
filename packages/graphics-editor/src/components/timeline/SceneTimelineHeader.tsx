import type { FC } from "react";

export interface SceneTimelineHeaderProps {
  currentTime: number;
  total: number;
  loop: boolean;
  playing?: boolean;
  snapStep?: number;
  zoom?: number;
  onSeek: (time: number) => void;
  onTogglePlay?: () => void;
  onLoopChange: (value: boolean) => void;
  onSnapChange?: (step: number) => void;
  onZoomChange?: (zoom: number) => void;
  onAddScene?: () => void;
  onDuplicate: () => void;
}

export const SceneTimelineHeader: FC<SceneTimelineHeaderProps> = ({
  currentTime,
  total,
  loop,
  playing = false,
  snapStep = 0.1,
  zoom = 1,
  onSeek,
  onTogglePlay,
  onLoopChange,
  onSnapChange,
  onZoomChange,
  onAddScene,
  onDuplicate,
}) => (
  <div className="ge-timeline-head">
    <b>Timeline</b>
    {onTogglePlay ? (
      <button type="button" onClick={onTogglePlay} aria-label={playing ? "Pause timeline" : "Play timeline"}>
        {playing ? "⏸" : "▶"}
      </button>
    ) : null}
    <button type="button" onClick={() => onSeek(0)} title="Rewind to 0s">
      ⏮ 0
    </button>
    <button type="button" onClick={() => onSeek(Math.max(0, currentTime - 0.5))} title="Back 0.5s">
      ◀
    </button>
    <button type="button" onClick={() => onSeek(Math.min(total, currentTime + 0.5))} title="Forward 0.5s">
      ▶
    </button>
    <label>
      <input type="checkbox" checked={loop} onChange={e => onLoopChange(e.target.checked)} /> Loop
    </label>
    {onSnapChange ? (
      <label>
        Snap{" "}
        <select
          aria-label="Timeline snap"
          value={String(snapStep)}
          onChange={e => onSnapChange(Number(e.currentTarget.value))}
        >
          <option value="0">Off</option>
          <option value="0.1">0.1s</option>
          <option value="0.25">0.25s</option>
          <option value="0.5">0.5s</option>
        </select>
      </label>
    ) : null}
    {onZoomChange ? (
      <label>
        Zoom{" "}
        <select
          aria-label="Timeline zoom"
          value={String(zoom)}
          onChange={e => onZoomChange(Number(e.currentTarget.value))}
        >
          <option value="1">1×</option>
          <option value="1.5">1.5×</option>
          <option value="2">2×</option>
          <option value="3">3×</option>
        </select>
      </label>
    ) : null}
    {onAddScene ? (
      <button type="button" onClick={onAddScene} title="Add a new scene to the end of the timeline">
        + Scene
      </button>
    ) : null}
    <button type="button" title="Duplicate the complete timeline after itself" onClick={onDuplicate}>
      ⧉ Duplicate timeline
    </button>
    <span>
      {currentTime.toFixed(2)}s / {total.toFixed(2)}s
    </span>
  </div>
);
