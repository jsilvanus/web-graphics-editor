import { useEffect, useMemo, useRef, useState, type FC } from "react";
import type {
  AnimationValue,
  Graphics3DAnimatedProperty,
  Graphics3DAnimationTarget,
  Graphics3DWorld,
  Graphics3DWorldTimeline,
} from "../types";
import { evaluateWorldAtTime } from "../world-animation";
import { TimelineKeyframeEditor } from "./timeline/TimelineKeyframeEditor";

export interface WorldTimelinePanelProps {
  world: Graphics3DWorld;
  timeline: Graphics3DWorldTimeline;
  currentTime: number;
  playing?: boolean;
  onTogglePlaying?: () => void;
  onSeek: (time: number) => void;
  onChange: (timeline: Graphics3DWorldTimeline) => void;
  onExit: () => void;
}

type WorldTarget = Exclude<Graphics3DAnimationTarget, "view">;

const PROPERTIES: Record<WorldTarget, Graphics3DAnimatedProperty[]> = {
  mesh: [
    "positionX",
    "positionY",
    "positionZ",
    "rotationX",
    "rotationY",
    "rotationZ",
    "scaleX",
    "scaleY",
    "scaleZ",
    "opacity",
    "visibility",
    "materialOpacity",
    "materialColor",
  ],
  camera: ["positionX", "positionY", "positionZ", "rotationX", "rotationY", "rotationZ", "fov"],
  light: [
    "positionX",
    "positionY",
    "positionZ",
    "rotationX",
    "rotationY",
    "rotationZ",
    "intensity",
    "distance",
    "angle",
    "penumbra",
    "materialColor",
  ],
};

export const WorldTimelinePanel: FC<WorldTimelinePanelProps> = ({
  world,
  timeline,
  currentTime,
  playing,
  onTogglePlaying,
  onSeek,
  onChange,
  onExit,
}) => {
  const duration = Math.max(0.1, timeline.duration ?? 10);
  const evaluated = evaluateWorldAtTime(world, currentTime, { offset: 0, rate: 1 });
  const [newTargetType, setNewTargetType] = useState<WorldTarget>("mesh");
  const [newTargetId, setNewTargetId] = useState("");
  const [newProperty, setNewProperty] = useState<Graphics3DAnimatedProperty>("positionX");
  const [selected, setSelected] = useState<{ trackId: string; keyId: string } | null>(null);
  const [internalPlaying, setInternalPlaying] = useState(false);
  const isPlaying = playing ?? internalPlaying;
  const playback = useRef({ currentTime, duration, loop: timeline.loop, onSeek });
  playback.current = { currentTime, duration, loop: timeline.loop, onSeek };
  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    let previous: number | null = null;
    const tick = (now: number) => {
      const delta = previous === null ? 0 : (now - previous) / 1000;
      previous = now;
      const state = playback.current;
      const next = state.currentTime + delta;
      if (next >= state.duration) {
        if (state.loop) state.onSeek(next % state.duration);
        else {
          state.onSeek(state.duration);
          if (onTogglePlaying) onTogglePlaying();
          else setInternalPlaying(false);
          return;
        }
      } else if (delta > 0) state.onSeek(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, onTogglePlaying]);
  const targets = useMemo(
    () => [
      ...world.meshes.map(item => ({ type: "mesh" as const, id: item.id, name: item.name ?? item.id })),
      ...world.cameras.map(item => ({
        type: "camera" as const,
        id: item.id,
        name: item.name ?? item.id,
      })),
      ...(world.lights ?? []).map(item => ({ type: "light" as const, id: item.id, name: item.id })),
    ],
    [world],
  );
  const selectedTarget = targets.find(target => target.type === newTargetType && target.id === newTargetId);
  const effectiveTargetId =
    selectedTarget?.id ?? targets.find(target => target.type === newTargetType)?.id ?? "";
  const rows = useMemo(
    () =>
      timeline.tracks
        .filter(track => track.targetType !== "view")
        .map(track => {
          const target = targets.find(item => item.type === track.targetType && item.id === track.targetId);
          return {
            ...track,
            label: `${track.targetType}: ${target?.name ?? track.targetId} · ${track.property}`,
          };
        }),
    [targets, timeline.tracks],
  );
  const selectedTrack = selected ? timeline.tracks.find(track => track.id === selected.trackId) : undefined;
  const selectedKey = selectedTrack?.keyframes.find(key => key.id === selected?.keyId);

  const currentValue = (
    targetType: WorldTarget,
    targetId: string,
    property: Graphics3DAnimatedProperty,
  ): AnimationValue =>
    worldPropertyValue(
      targetType,
      property,
      targetType === "mesh"
        ? (evaluated.meshes.find(item => item.id === targetId) as unknown as
            { [key: string]: unknown } | undefined)
        : targetType === "camera"
          ? (evaluated.cameras.find(item => item.id === targetId) as unknown as
              { [key: string]: unknown } | undefined)
          : (evaluated.lights.find(item => item.id === targetId) as unknown as
              { [key: string]: unknown } | undefined),
    );

  const addTrack = () => {
    if (!effectiveTargetId) return;
    const exists = timeline.tracks.some(
      track =>
        track.targetType === newTargetType &&
        track.targetId === effectiveTargetId &&
        track.property === newProperty,
    );
    if (exists) return;
    onChange({
      ...timeline,
      tracks: [
        ...timeline.tracks,
        {
          id: `3d-track-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          targetType: newTargetType,
          targetId: effectiveTargetId,
          property: newProperty,
          keyframes: [],
        },
      ],
    });
  };
  const addKey = (trackId: string) => {
    const track = timeline.tracks.find(item => item.id === trackId);
    if (!track || track.targetType === "view") return;
    const time = Math.max(0, Math.min(duration, currentTime));
    const existing = track.keyframes.find(key => Math.abs(key.time - time) < 0.0001);
    const keyframe = {
      id: existing?.id ?? `3d-keyframe-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      time,
      value: currentValue(track.targetType, track.targetId, track.property),
    };
    onChange({
      ...timeline,
      tracks: timeline.tracks.map(item =>
        item.id === trackId
          ? {
              ...item,
              keyframes: [...item.keyframes.filter(key => key.id !== keyframe.id), keyframe].sort(
                (a, b) => a.time - b.time,
              ),
            }
          : item,
      ),
    });
    setSelected({ trackId, keyId: keyframe.id });
  };
  const patchKey = (trackId: string, keyId: string, patch: Record<string, unknown>) =>
    onChange({
      ...timeline,
      tracks: timeline.tracks.map(track =>
        track.id === trackId
          ? {
              ...track,
              keyframes: track.keyframes
                .map(key => (key.id === keyId ? { ...key, ...patch } : key))
                .sort((a, b) => a.time - b.time),
            }
          : track,
      ),
    });
  const removeKey = (trackId: string, keyId: string) => {
    onChange({
      ...timeline,
      tracks: timeline.tracks.map(track =>
        track.id === trackId
          ? { ...track, keyframes: track.keyframes.filter(key => key.id !== keyId) }
          : track,
      ),
    });
    setSelected(null);
  };

  return (
    <section className="ge-timeline" aria-label="World timeline">
      <div
        className="ge-timeline-subhead"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
      >
        <span>World Timeline · {world.name ?? world.id}</span>
        <button type="button" onClick={onExit}>
          Close World Timeline
        </button>
      </div>
      <div style={{ padding: "8px 12px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" onClick={() => onSeek(0)}>
          ⏮
        </button>
        <button type="button" onClick={onTogglePlaying ?? (() => setInternalPlaying(value => !value))}>
          {isPlaying ? "⏸" : "▶"}
        </button>
        <span>
          {currentTime.toFixed(2)}s / {duration.toFixed(2)}s
        </span>
        <label>
          <input
            type="checkbox"
            checked={!!timeline.loop}
            onChange={event => onChange({ ...timeline, loop: event.target.checked })}
          />{" "}
          Loop
        </label>
        <label>
          Duration{" "}
          <input
            aria-label="World timeline duration"
            type="number"
            min="0.1"
            step="0.1"
            value={timeline.duration ?? 10}
            onChange={event =>
              onChange({ ...timeline, duration: Math.max(0.1, Number(event.target.value) || 0.1) })
            }
          />
        </label>
        <label>
          Target{" "}
          <select
            aria-label="World timeline target type"
            value={newTargetType}
            onChange={event => {
              setNewTargetType(event.target.value as WorldTarget);
              setNewTargetId("");
              setNewProperty(PROPERTIES[event.target.value as WorldTarget][0]);
            }}
          >
            <option value="mesh">Mesh</option>
            <option value="camera">Camera</option>
            <option value="light">Light</option>
          </select>
        </label>
        <label>
          Object{" "}
          <select
            aria-label="World timeline target"
            value={effectiveTargetId}
            onChange={event => setNewTargetId(event.target.value)}
          >
            {targets
              .filter(target => target.type === newTargetType)
              .map(target => (
                <option key={target.id} value={target.id}>
                  {target.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Property{" "}
          <select
            aria-label="World timeline property"
            value={newProperty}
            onChange={event => setNewProperty(event.target.value as Graphics3DAnimatedProperty)}
          >
            {PROPERTIES[newTargetType].map(property => (
              <option key={property} value={property}>
                {property}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!effectiveTargetId} onClick={addTrack}>
          + Add track
        </button>
      </div>
      <input
        aria-label="World timeline scrubber"
        type="range"
        min="0"
        max={duration}
        step="0.01"
        value={Math.min(currentTime, duration)}
        onChange={event => onSeek(Number(event.target.value))}
        style={{ width: "calc(100% - 24px)", margin: "0 12px 8px" }}
      />
      <div className="ge-timeline-body">
        {rows.map(track => (
          <div key={track.id} className="ge-tree-object" style={{ padding: "8px 12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <b>{track.label}</b>
              <div>
                <button type="button" onClick={() => addKey(track.id)}>
                  + keyframe
                </button>{" "}
                <button
                  type="button"
                  onClick={() =>
                    onChange({ ...timeline, tracks: timeline.tracks.filter(item => item.id !== track.id) })
                  }
                >
                  Remove track
                </button>
              </div>
            </div>
            <div style={{ position: "relative", height: 28, marginTop: 4, borderTop: "1px solid #444" }}>
              {track.keyframes.map(key => (
                <button
                  key={key.id}
                  type="button"
                  title={`${key.time}s = ${String(key.value)}`}
                  style={{
                    position: "absolute",
                    left: `${(key.time / duration) * 100}%`,
                    transform: "translateX(-50%)",
                  }}
                  onClick={event => {
                    event.stopPropagation();
                    onSeek(key.time);
                    setSelected({ trackId: track.id, keyId: key.id });
                  }}
                >
                  ◆
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {selected && selectedTrack && selectedKey && (
        <TimelineKeyframeEditor
          value={selectedKey}
          onTimeChange={time => patchKey(selectedTrack.id, selectedKey.id, { time })}
          onValueChange={value => patchKey(selectedTrack.id, selectedKey.id, { value })}
          onEasingChange={easing =>
            patchKey(selectedTrack.id, selectedKey.id, {
              interpolation: { ...selectedKey.interpolation, easing: { mode: easing } },
            })
          }
          onDelete={() => removeKey(selectedTrack.id, selectedKey.id)}
        />
      )}
    </section>
  );
};

function worldPropertyValue(
  targetType: WorldTarget,
  property: Graphics3DAnimatedProperty,
  target: { [key: string]: unknown } | undefined,
): AnimationValue {
  if (!target) return property === "visibility" ? true : 0;
  const axis = property.endsWith("X") ? 0 : property.endsWith("Y") ? 1 : property.endsWith("Z") ? 2 : -1;
  if (property.startsWith("position") && axis >= 0)
    return (
      (((targetType === "mesh"
        ? (target.transform as { position?: number[] })?.position
        : (target.position as number[])) ?? [0, 0, 0])?.[axis] as number) ?? 0
    );
  if (property.startsWith("rotation") && axis >= 0)
    return (
      (((targetType === "mesh"
        ? (target.transform as { rotation?: number[] })?.rotation
        : (target.rotation as number[])) ?? [0, 0, 0])?.[axis] as number) ?? 0
    );
  if (property.startsWith("scale") && axis >= 0)
    return ((target.transform as { scale?: number[] })?.scale?.[axis] as number) ?? 1;
  if (targetType === "mesh" && property === "opacity") return Number(target.opacity ?? 1);
  if (targetType === "mesh" && property === "visibility") return Boolean(target.visible ?? true);
  if (targetType === "mesh" && property === "materialOpacity")
    return Number((target.material as { opacity?: number })?.opacity ?? 1);
  if (property === "materialColor")
    return String(
      (target.material as { color?: string })?.color ?? (target as { color?: string }).color ?? "#ffffff",
    );
  return typeof target[property] === "number" ? Number(target[property]) : 0;
}
