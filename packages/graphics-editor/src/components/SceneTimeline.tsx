import { useRef, useState, type FC, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type {
  AnimationValue,
  AnimatedProperty,
  Graphics3DAnimatedProperty,
  Graphics3DAnimationTarget,
  Graphics3DView,
  Graphics3DWorld,
  Layer,
  LayerClip,
  Scene,
} from "../types";
import type { SceneTimeline as Timeline } from "../types";
import {
  addScene,
  createClip,
  duplicateScene,
  duplicateTimeline,
  insertEmptyScene,
  moveClip,
  removeClip,
  removeScene,
  reorderScene,
  resizeClip,
  setClip,
  setLoop,
  setSceneDuration,
  setSceneTransition,
  timelineDuration,
} from "../timeline";
import { getAnimationPresetDefinition, resolveLayerAnimations } from "../layer-animations";
import { SceneTimelineHeader } from "./timeline/SceneTimelineHeader";
import { SceneTimelineRuler } from "./timeline/SceneTimelineRuler";
import { SceneTimeline2DTree, DEFAULT_2D_PROPERTIES } from "./timeline/SceneTimeline2DTree";
import { SceneTransitionControls } from "./timeline/SceneTransitionControls";
import { TimelineKeyMarkers } from "./timeline/TimelineKeyMarkers";
import { TimelineKeyframeEditor } from "./timeline/TimelineKeyframeEditor";
import { TimelineTrackRow } from "./timeline/TimelineTrackRow";
import { ThreeDTimelineTree } from "./ThreeDTimelineTree";
import { useTimelineKeyframes } from "./timeline/useTimelineKeyframes";

export interface SceneTimelinePanelProps {
  timeline: Timeline;
  layers: Layer[];
  worlds3d?: Graphics3DWorld[];
  views3d?: Graphics3DView[];
  playing?: boolean;
  onTogglePlay?: () => void;
  onChange: (timeline: Timeline) => void;
  onSeek: (time: number) => void;
  onEditWorldAnimation?: (worldId: string) => void;
}

function snapTime(value: number, step: number): number {
  if (!step || step <= 0) return Math.round(value * 100) / 100;
  return Math.round(Math.round(value / step) * step * 100) / 100;
}

export const SceneTimelinePanel: FC<SceneTimelinePanelProps> = ({
  timeline,
  layers,
  worlds3d = [],
  views3d = [],
  playing = false,
  onTogglePlay,
  onChange,
  onSeek,
  onEditWorldAnimation,
}) => {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [snapStep, setSnapStep] = useState<number>(0.1);
  const [zoom, setZoom] = useState<number>(1);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const latestTimelineRef = useRef(timeline);
  latestTimelineRef.current = timeline;

  const total = Math.max(1, timelineDuration(timeline));
  const { selectedKey, setSelectedKey, addTrack, add2DKey, add3DKey, move, remove, patch } =
    useTimelineKeyframes(timeline, onChange);

  const selected = selectedKey
    ? selectedKey.kind === "2d"
      ? timeline.tracks
          .find(t => t.id === selectedKey.trackId)
          ?.keyframes.find(k => k.id === selectedKey.keyId)
      : timeline.tracks3d
          ?.find(t => t.id === selectedKey.trackId)
          ?.keyframes.find(k => k.id === selectedKey.keyId)
    : undefined;

  const toggle = (id: string) =>
    setExpanded(s => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const selectScene = (id: string) => {
    const scene = timeline.scenes.find(s => s.id === id);
    if (scene) onSeek(scene.start);
  };

  const clipFor = (id: string) => timeline.clips?.find(c => c.layerId === id);
  const addClip = (id: string, start = 0, duration = total) =>
    onChange(setClip(timeline, createClip(id, start, duration)));
  const updateClip = (id: string, start: number, duration: number) =>
    onChange(resizeClip(timeline, id, start, duration));

  const seekFromClientX = (clientX: number, container: HTMLElement) => {
    const rect = container.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    const raw = Math.max(0, Math.min(total, ratio * total));
    onSeek(snapStep > 0 ? Math.min(total, snapTime(raw, snapStep)) : raw);
  };

  const startScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    const container = event.currentTarget;
    container.setPointerCapture?.(event.pointerId);
    seekFromClientX(event.clientX, container);
    const onMove = (moveEvent: PointerEvent) => seekFromClientX(moveEvent.clientX, container);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const startClipDrag = (
    event: ReactPointerEvent<HTMLElement>,
    layerId: string,
    existingClip: LayerClip | undefined,
    kind: "move" | "trim-start" | "trim-end",
    laneElement: HTMLElement | null,
  ) => {
    if (!laneElement) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);

    const activeClip = existingClip ?? createClip(layerId, 0, total);
    const baseTimeline = existingClip
      ? latestTimelineRef.current
      : setClip(latestTimelineRef.current, activeClip);
    if (!existingClip) onChange(baseTimeline);

    const initialStart = activeClip.start;
    const initialDuration = activeClip.duration;
    const initialEnd = initialStart + initialDuration;
    const startX = event.clientX;
    const laneWidth = Math.max(1, laneElement.getBoundingClientRect().width);
    setDraggingId(activeClip.id);

    const applyDrag = (clientX: number) => {
      const deltaSeconds = ((clientX - startX) / laneWidth) * total;
      const currentTl = latestTimelineRef.current;
      const ensured = currentTl.clips?.some(c => c.id === activeClip.id)
        ? currentTl
        : setClip(currentTl, activeClip);

      if (kind === "move") {
        const nextStart = Math.max(0, snapTime(initialStart + deltaSeconds, snapStep));
        onChange(moveClip(ensured, activeClip.id, nextStart));
      } else if (kind === "trim-start") {
        const rawStart = Math.max(
          0,
          Math.min(initialEnd - 0.1, snapTime(initialStart + deltaSeconds, snapStep)),
        );
        const nextDuration = Math.max(0.1, Math.round((initialEnd - rawStart) * 100) / 100);
        onChange(resizeClip(ensured, activeClip.id, rawStart, nextDuration));
      } else {
        const nextDuration = Math.max(0.1, snapTime(initialDuration + deltaSeconds, snapStep));
        onChange(resizeClip(ensured, activeClip.id, initialStart, nextDuration));
      }
    };

    const onMove = (moveEvent: PointerEvent) => applyDrag(moveEvent.clientX);
    const onUp = () => {
      setDraggingId(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const startSceneResize = (
    event: ReactPointerEvent<HTMLElement>,
    scene: Scene,
    bodyElement: HTMLElement | null,
  ) => {
    if (!bodyElement) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);

    const startX = event.clientX;
    const initialDuration = scene.duration;
    const trackWidth = Math.max(1, bodyElement.getBoundingClientRect().width);
    setDraggingId(scene.id);

    const onMove = (moveEvent: PointerEvent) => {
      const deltaSeconds = ((moveEvent.clientX - startX) / trackWidth) * total;
      const nextDuration = Math.max(0.2, snapTime(initialDuration + deltaSeconds, snapStep));
      onChange(setSceneDuration(latestTimelineRef.current, scene.id, nextDuration));
    };
    const onUp = () => {
      setDraggingId(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const base3D = (
    targetType: Graphics3DAnimationTarget,
    targetId: string,
    p: Graphics3DAnimatedProperty,
  ): AnimationValue => {
    if (targetType === "view") {
      const view = views3d.find(v => v.id === targetId);
      if (p === "visibility") return view?.visible ?? true;
      return p === "opacity" ? (view?.opacity ?? 1) : 0;
    }
    const world = worlds3d.find(
      w => w.meshes.some(m => m.id === targetId) || w.cameras.some(c => c.id === targetId),
    );
    if (targetType === "mesh") {
      const m = world?.meshes.find(x => x.id === targetId);
      if (!m) return 0;
      const i: { [k: string]: number } = {
        positionX: 0,
        positionY: 1,
        positionZ: 2,
        rotationX: 0,
        rotationY: 1,
        rotationZ: 2,
        scaleX: 0,
        scaleY: 1,
        scaleZ: 2,
      };
      return p.startsWith("position")
        ? m.transform.position[i[p]]
        : p.startsWith("rotation")
          ? m.transform.rotation[i[p]]
          : m.transform.scale[i[p]];
    }
    const c = world?.cameras.find(x => x.id === targetId);
    if (!c) return 0;
    if (p === "fov") return c.fov ?? 50;
    const i: { [k: string]: number } = {
      positionX: 0,
      positionY: 1,
      positionZ: 2,
      rotationX: 0,
      rotationY: 1,
      rotationZ: 2,
    };
    return p.startsWith("position") ? c.position[i[p]] : c.rotation[i[p]];
  };

  const render3DTrack = (
    targetType: Graphics3DAnimationTarget,
    targetId: string,
    p: Graphics3DAnimatedProperty,
  ): ReactNode => {
    const t = timeline.tracks3d?.find(
      x => x.targetType === targetType && x.targetId === targetId && x.property === p,
    );
    return (
      <TimelineTrackRow
        label={p}
        keyframeCount={t?.keyframes.length ?? 0}
        onAdd={() => add3DKey(targetType, targetId, p, base3D(targetType, targetId, p))}
      >
        {t && (
          <div className="ge-track-key-area">
            <TimelineKeyMarkers
              keyframes={t.keyframes}
              total={total}
              selectedKeyId={selectedKey?.keyId}
              onSelect={keyId => setSelectedKey({ kind: "3d", trackId: t.id, keyId })}
              onMove={(keyId, time) => move("3d", t.id, keyId, time)}
              onDelete={keyId => remove("3d", t.id, keyId)}
            />
          </div>
        )}
      </TimelineTrackRow>
    );
  };

  const renderClipBar = (layer: Layer, clip: LayerClip | undefined) => {
    const label = layer.name || layer.text || layer.id;
    const animations = resolveLayerAnimations(layer);
    const clipStart = clip ? clip.start : 0;
    const clipDuration = clip ? clip.duration : total;
    const leftPct = Math.max(0, Math.min(100, (clipStart / total) * 100));
    const widthPct = Math.max(2, Math.min(100 - leftPct, (clipDuration / total) * 100));
    const inPct = animations?.in
      ? Math.min(100, (Math.max(0.01, animations.in.duration) / Math.max(0.1, clipDuration)) * 100)
      : 0;
    const outPct = animations?.out
      ? Math.min(100, (Math.max(0.01, animations.out.duration) / Math.max(0.1, clipDuration)) * 100)
      : 0;

    return (
      <div className="ge-clip-lane" key={`lane:${layer.id}`}>
        <div className="ge-clip-lane-label" title={label}>
          <span className="ge-clip-lane-name">{label}</span>
          <span className="ge-clip-lane-badges">
            {animations?.in ? (
              <span className="ge-anim-dot ge-anim-dot-in">
                In: {getAnimationPresetDefinition(animations.in.preset).label}
              </span>
            ) : null}
            {animations?.out ? (
              <span className="ge-anim-dot ge-anim-dot-out">
                Out: {getAnimationPresetDefinition(animations.out.preset).label}
              </span>
            ) : null}
            {animations?.loop ? (
              <span className="ge-anim-dot ge-anim-dot-loop">
                ↻ {getAnimationPresetDefinition(animations.loop.preset).label}
              </span>
            ) : null}
          </span>
        </div>
        <div className="ge-clip-lane-track" onPointerDown={startScrub}>
          <div
            className="ge-playhead"
            style={{ left: `${Math.max(0, Math.min(100, (timeline.currentTime / total) * 100))}%` }}
          />
          <div
            className={`ge-clip-bar${clip ? "" : " ge-clip-bar-implicit"}${draggingId === clip?.id ? " ge-clip-bar-dragging" : ""}`}
            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
            data-layer-id={layer.id}
            data-clip-start={clipStart.toFixed(2)}
            data-clip-duration={clipDuration.toFixed(2)}
          >
            {inPct > 0 ? (
              <span
                className="ge-clip-in-zone"
                style={{ width: `${inPct}%` }}
                title={`In: ${animations?.in?.preset} (${animations?.in?.duration}s)`}
              />
            ) : null}
            {outPct > 0 ? (
              <span
                className="ge-clip-out-zone"
                style={{ width: `${outPct}%` }}
                title={`Out: ${animations?.out?.preset} (${animations?.out?.duration}s)`}
              />
            ) : null}
            <button
              type="button"
              className="ge-clip-handle ge-clip-handle-start"
              aria-label={`Trim clip start for ${label}`}
              title="Drag to trim clip start"
              onPointerDown={e =>
                startClipDrag(e, layer.id, clip, "trim-start", e.currentTarget.closest(".ge-clip-lane-track"))
              }
            />
            <button
              type="button"
              className="ge-clip-move-handle"
              aria-label={`Move clip for ${label}`}
              title={`Drag to move clip (${clipStart.toFixed(2)}s – ${(clipStart + clipDuration).toFixed(2)}s)`}
              onPointerDown={e =>
                startClipDrag(e, layer.id, clip, "move", e.currentTarget.closest(".ge-clip-lane-track"))
              }
            >
              <span>
                {clipStart.toFixed(1)}s–{(clipStart + clipDuration).toFixed(1)}s
              </span>
            </button>
            <button
              type="button"
              className="ge-clip-handle ge-clip-handle-end"
              aria-label={`Trim clip end for ${label}`}
              title="Drag to trim clip end"
              onPointerDown={e =>
                startClipDrag(e, layer.id, clip, "trim-end", e.currentTarget.closest(".ge-clip-lane-track"))
              }
            />
          </div>
        </div>
        <div className="ge-clip-lane-actions">
          {clip ? (
            <>
              <input
                aria-label={`Clip start for ${label}`}
                type="number"
                min="0"
                step="0.1"
                value={clip.start}
                onChange={e => updateClip(clip.id, Number(e.target.value) || 0, clip.duration)}
              />
              <input
                aria-label={`Clip duration for ${label}`}
                type="number"
                min="0.1"
                step="0.1"
                value={clip.duration}
                onChange={e => updateClip(clip.id, clip.start, Number(e.target.value) || 0.1)}
              />
              <button
                type="button"
                aria-label={`Remove clip for ${label}`}
                title="Reset to full timeline"
                onClick={() => onChange(removeClip(timeline, clip.id))}
              >
                ×
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => addClip(layer.id, 0, Math.min(total, Math.max(1, total * 0.6)))}
            >
              + clip
            </button>
          )}
        </div>
      </div>
    );
  };

  const render2D = (layer: Layer, scene: { id: string }) => {
    const clip = clipFor(layer.id);
    return (
      <div className="ge-tree-object" key={`${scene.id}:${layer.id}`}>
        <b>{layer.name || layer.text || layer.id}</b>
        <div className="ge-clip-cell">
          {clip ? (
            <div
              className="ge-clip"
              style={{
                left: `${(clip.start / total) * 100}%`,
                width: `${Math.min(100 - (clip.start / total) * 100, (clip.duration / total) * 100)}%`,
              }}
            >
              <span>clip</span>
              <button
                type="button"
                onClick={() => onChange(moveClip(timeline, clip.id, Math.max(0, clip.start - 0.25)))}
              >
                ◀
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange(
                    moveClip(
                      timeline,
                      clip.id,
                      Math.min(Math.max(0, total - clip.duration), clip.start + 0.25),
                    ),
                  )
                }
              >
                ▶
              </button>
              <input
                aria-label="Clip start"
                type="number"
                step=".1"
                value={clip.start}
                onChange={e => updateClip(clip.id, Number(e.target.value) || 0, clip.duration)}
              />
              <input
                aria-label="Clip duration"
                type="number"
                min=".1"
                step=".1"
                value={clip.duration}
                onChange={e => updateClip(clip.id, clip.start, Number(e.target.value) || 0.1)}
              />
              <button type="button" onClick={() => onChange(removeClip(timeline, clip.id))}>
                ×
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => addClip(layer.id)}>
              + clip
            </button>
          )}
        </div>
        <div className="ge-property-buttons">
          {DEFAULT_2D_PROPERTIES.map(p => {
            const t = timeline.tracks.find(x => x.layerId === layer.id && x.property === p);
            return (
              <TimelineTrackRow
                key={p}
                label={p}
                keyframeCount={t?.keyframes.length ?? 0}
                onAdd={() => (t ? add2DKey(layer, p) : addTrack(layer.id, p))}
              >
                {t && (
                  <div className="ge-track-key-area">
                    <TimelineKeyMarkers
                      keyframes={t.keyframes}
                      total={total}
                      selectedKeyId={selectedKey?.keyId}
                      onSelect={keyId => setSelectedKey({ kind: "2d", trackId: t.id, keyId })}
                      onMove={(keyId, time) => move("2d", t.id, keyId, time)}
                      onDelete={keyId => remove("2d", t.id, keyId)}
                    />
                  </div>
                )}
              </TimelineTrackRow>
            );
          })}
        </div>
      </div>
    );
  };

  const trackLayers = layers.filter(layer => layer.type !== "group");

  return (
    <section className="ge-timeline" aria-label="Scene timeline">
      <SceneTimelineHeader
        currentTime={timeline.currentTime}
        total={total}
        loop={!!timeline.loop}
        playing={playing}
        snapStep={snapStep}
        zoom={zoom}
        onSeek={onSeek}
        onTogglePlay={onTogglePlay}
        onLoopChange={v => onChange(setLoop(timeline, v))}
        onSnapChange={setSnapStep}
        onZoomChange={setZoom}
        onAddScene={() => onChange(addScene(timeline))}
        onDuplicate={() => onChange(duplicateTimeline(timeline, total))}
      />
      <div className="ge-timeline-scroll">
        <div style={{ minWidth: `${zoom * 100}%` }}>
          <SceneTimelineRuler total={total} currentTime={timeline.currentTime} onPointerDown={startScrub} />
          <div className="ge-timeline-body" onPointerDown={startScrub}>
            {timeline.scenes.map((s, sceneIndex) => (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                className="ge-scene"
                style={{ left: `${(s.start / total) * 100}%`, width: `${(s.duration / total) * 100}%` }}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => {
                  e.stopPropagation();
                  selectScene(s.id);
                }}
                onKeyDown={e => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    selectScene(s.id);
                  }
                }}
              >
                <span>
                  {s.name} ({s.duration.toFixed(1)}s)
                </span>
                <span className="ge-scene-actions">
                  {sceneIndex > 0 ? (
                    <button
                      type="button"
                      title="Move scene earlier"
                      aria-label={`Move ${s.name} left`}
                      onClick={e => {
                        e.stopPropagation();
                        onChange(reorderScene(timeline, sceneIndex, sceneIndex - 1));
                      }}
                    >
                      ◀
                    </button>
                  ) : null}
                  {sceneIndex < timeline.scenes.length - 1 ? (
                    <button
                      type="button"
                      title="Move scene later"
                      aria-label={`Move ${s.name} right`}
                      onClick={e => {
                        e.stopPropagation();
                        onChange(reorderScene(timeline, sceneIndex, sceneIndex + 1));
                      }}
                    >
                      ▶
                    </button>
                  ) : null}
                  <button
                    type="button"
                    title="Duplicate scene"
                    onClick={e => {
                      e.stopPropagation();
                      onChange(duplicateScene(timeline, s.id));
                    }}
                  >
                    ⧉
                  </button>
                  <button
                    type="button"
                    title="Insert empty scene after"
                    onClick={e => {
                      e.stopPropagation();
                      onChange(insertEmptyScene(timeline, sceneIndex + 1));
                    }}
                  >
                    ＋
                  </button>
                  {timeline.scenes.length > 1 ? (
                    <button
                      type="button"
                      title="Delete scene"
                      aria-label={`Delete ${s.name}`}
                      onClick={e => {
                        e.stopPropagation();
                        onChange(removeScene(timeline, s.id));
                      }}
                    >
                      ×
                    </button>
                  ) : null}
                </span>
                <button
                  type="button"
                  className="ge-scene-resize"
                  aria-label={`Resize scene ${s.name}`}
                  title="Drag to resize scene duration"
                  onPointerDown={e => startSceneResize(e, s, e.currentTarget.closest(".ge-timeline-body"))}
                />
              </div>
            ))}
            <div
              className="ge-playhead"
              style={{ left: `${Math.min(100, (timeline.currentTime / total) * 100)}%` }}
            />
          </div>

          {trackLayers.length > 0 ? (
            <div className="ge-clip-lanes" aria-label="Layer timeline clips">
              <div className="ge-timeline-subhead">
                Layer timing &amp; animations (drag clips or edges to move/trim)
              </div>
              {trackLayers.map(layer => renderClipBar(layer, clipFor(layer.id)))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="ge-track-list">
        <div className="ge-timeline-subhead">Scenes &amp; keyframe tracks</div>
        <SceneTimeline2DTree
          scenes={timeline.scenes}
          layers={layers.filter(layer => layer.type !== "3d-view")}
          expanded={expanded}
          onToggle={toggle}
          onSelectScene={selectScene}
          renderLayer={render2D}
        />
        <ThreeDTimelineTree
          views={layers.filter(l => l.type === "3d-view")}
          viewData={views3d}
          worlds={worlds3d}
          expanded={expanded}
          toggle={toggle}
          renderTrack={render3DTrack}
          onEditWorldAnimation={onEditWorldAnimation}
        />
      </div>
      <SceneTransitionControls
        scenes={timeline.scenes}
        onChange={(id, type, duration) => onChange(setSceneTransition(timeline, id, type, duration))}
      />
      {selected && selectedKey && (
        <TimelineKeyframeEditor
          value={selected}
          onTimeChange={time => move(selectedKey.kind, selectedKey.trackId, selectedKey.keyId, time)}
          onValueChange={value => patch(selectedKey.kind, selectedKey.trackId, selectedKey.keyId, { value })}
          onEasingChange={easing =>
            patch(selectedKey.kind, selectedKey.trackId, selectedKey.keyId, {
              interpolation: { ...selected.interpolation, easing: { mode: easing } },
            })
          }
          onDelete={() => remove(selectedKey.kind, selectedKey.trackId, selectedKey.keyId)}
        />
      )}
    </section>
  );
};
