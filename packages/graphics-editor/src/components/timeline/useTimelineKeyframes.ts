import { useCallback, useState } from "react";
import type {
  AnimationKeyframe,
  AnimationValue,
  AnimatedProperty,
  Graphics3DAnimatedProperty,
  Graphics3DAnimationTarget,
  Keyframe,
  Layer,
} from "../../types";
import type { SceneTimeline as Timeline } from "../../types";
import {
  addScene3DTrack,
  moveScene3DKeyframe,
  removeScene3DKeyframe,
  upsertScene3DKeyframe,
} from "../../3d-timeline";
import {
  createKeyframe,
  createTrack,
  keyframeAtTime,
  moveKeyframe,
  removeKeyframe,
  setKeyframeAtTime,
} from "../../timeline";

export type Timeline2DProperty = AnimatedProperty | "textPathStartOffset";
export type SelectedKey = { kind: "2d" | "3d"; trackId: string; keyId: string };
export const useTimelineKeyframes = (timeline: Timeline, onChange: (timeline: Timeline) => void) => {
  const [selectedKey, setSelectedKey] = useState<SelectedKey | null>(null);
  const addTrack = useCallback(
    (layerId: string, property: Timeline2DProperty) => {
      if (timeline.tracks.some(t => t.layerId === layerId && t.property === property)) return;
      onChange({
        ...timeline,
        tracks: [...timeline.tracks, createTrack(layerId, property as AnimatedProperty)],
      });
    },
    [timeline, onChange],
  );
  const add2DKey = useCallback(
    (layer: Layer, property: Timeline2DProperty) => {
      const track = timeline.tracks.find(t => t.layerId === layer.id && t.property === property);
      if (!track) return;
      const value =
        property === "rotation"
          ? (layer.rotation ?? 0)
          : property === "opacity"
            ? (layer.opacity ?? 1)
            : property === "textPathStartOffset"
              ? Number.parseFloat(String(layer.style?.["text-path-start-offset"] ?? 0))
              : Number(layer[property]);
      const safeValue = Number.isFinite(value) ? value : 0;
      const scene =
        timeline.scenes.find(
          s => timeline.currentTime >= s.start && timeline.currentTime < s.start + s.duration,
        ) ?? timeline.scenes[0];
      const time = scene
        ? Math.max(scene.start, Math.min(timeline.currentTime, scene.start + scene.duration))
        : timeline.currentTime;
      const existing = keyframeAtTime(track, time);
      const nextTrack = setKeyframeAtTime(track, time, safeValue);
      onChange({ ...timeline, tracks: timeline.tracks.map(t => (t.id === track.id ? nextTrack : t)) });
      setSelectedKey({
        kind: "2d",
        trackId: track.id,
        keyId: existing?.id ?? nextTrack.keyframes.find(k => Math.abs(k.time - time) <= 0.0001)!.id,
      });
    },
    [timeline, onChange],
  );
  const add3DKey = useCallback(
    (
      targetType: Graphics3DAnimationTarget,
      targetId: string,
      property: Graphics3DAnimatedProperty,
      base: AnimationValue = 0,
    ) => {
      let next = timeline;
      let track = timeline.tracks3d?.find(
        t => t.targetType === targetType && t.targetId === targetId && t.property === property,
      );
      if (!track) {
        next = addScene3DTrack(timeline, targetType, targetId, property);
        track = next.tracks3d?.find(
          t => t.targetType === targetType && t.targetId === targetId && t.property === property,
        );
      }
      if (!track) return;
      const key = {
        id: `3d-keyframe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        time: next.currentTime,
        value: base,
      };
      next = upsertScene3DKeyframe(next, track.id, key);
      onChange(next);
      setSelectedKey({ kind: "3d", trackId: track.id, keyId: key.id });
    },
    [timeline, onChange],
  );
  const move = useCallback(
    (kind: SelectedKey["kind"], trackId: string, keyId: string, time: number) =>
      onChange(
        kind === "2d"
          ? {
              ...timeline,
              tracks: timeline.tracks.map(t => (t.id === trackId ? moveKeyframe(t, keyId, time) : t)),
            }
          : moveScene3DKeyframe(timeline, trackId, keyId, time),
      ),
    [timeline, onChange],
  );
  const remove = useCallback(
    (kind: SelectedKey["kind"], trackId: string, keyId: string) => {
      onChange(
        kind === "2d"
          ? {
              ...timeline,
              tracks: timeline.tracks.map(t => (t.id === trackId ? removeKeyframe(t, keyId) : t)),
            }
          : removeScene3DKeyframe(timeline, trackId, keyId),
      );
      setSelectedKey(current => (current?.keyId === keyId ? null : current));
    },
    [timeline, onChange],
  );
  const patch = useCallback(
    (
      kind: SelectedKey["kind"],
      trackId: string,
      keyId: string,
      changes: Partial<Pick<AnimationKeyframe, "value" | "interpolation">>,
    ) =>
      onChange(
        kind === "2d"
          ? {
              ...timeline,
              tracks: timeline.tracks.map(t =>
                t.id === trackId
                  ? {
                      ...t,
                      keyframes: t.keyframes.map(k =>
                        k.id === keyId
                          ? { ...k, ...(changes as Partial<Pick<Keyframe, "value" | "interpolation">>) }
                          : k,
                      ),
                    }
                  : t,
              ),
            }
          : {
              ...timeline,
              tracks3d: (timeline.tracks3d ?? []).map(t =>
                t.id === trackId
                  ? { ...t, keyframes: t.keyframes.map(k => (k.id === keyId ? { ...k, ...changes } : k)) }
                  : t,
              ),
            },
      ),
    [timeline, onChange],
  );
  return { selectedKey, setSelectedKey, addTrack, add2DKey, add3DKey, move, remove, patch };
};
