import type {
  AnimatedProperty,
  AnimationKeyframe,
  Graphics3DAnimatedProperty,
  Graphics3DAnimationTarget,
  Graphics3DTrack,
  Graphics3DView,
  Graphics3DWorld,
  SceneTimeline,
  Track,
} from "./types";
import { evaluateAnimationKeyframes } from "./animation";
import { evaluateWorldAtTime } from "./world-animation";

export function evaluate3DProperty(
  tracks: Graphics3DTrack[] | undefined,
  targetType: Graphics3DAnimationTarget,
  targetId: string,
  property: Graphics3DAnimatedProperty,
  time: number,
  base: number,
): number {
  const track = tracks?.find(
    t => t.targetType === targetType && t.targetId === targetId && t.property === property,
  );
  return (
    evaluateAnimationKeyframes<number>((track?.keyframes as AnimationKeyframe<number>[]) ?? [], time) ?? base
  );
}
export function evaluate2DProperty(
  tracks: Track[] | undefined,
  layerId: string,
  property: AnimatedProperty,
  time: number,
  base: number,
): number {
  const track = tracks?.find(t => t.layerId === layerId && t.property === property);
  return evaluateAnimationKeyframes<number>(track?.keyframes ?? [], time) ?? base;
}

export function evaluate3DWorldAtTime(world: Graphics3DWorld, time: number): Graphics3DWorld {
  const evaluated = evaluateWorldAtTime(world, time, { offset: 0, rate: 1 });
  return {
    ...world,
    meshes: evaluated.meshes,
    cameras: evaluated.cameras,
    lights: evaluated.lights,
  };
}
export function evaluate3DViewAtTime(
  view: Graphics3DView,
  timeline: SceneTimeline | undefined,
  time: number,
): Graphics3DView {
  const tracks = timeline?.tracks;
  const viewTracks = timeline?.tracks3d?.filter(
    track => track.targetType === "view" && track.targetId === view.id,
  );
  const visibility = evaluateAnimationKeyframes<boolean>(
    (viewTracks?.find(track => track.property === "visibility")?.keyframes as AnimationKeyframe<boolean>[]) ??
      [],
    time,
  );
  const worldTime = view.worldTime ?? { offset: 0, rate: 1 };
  const next = {
    ...view,
    x: evaluate2DProperty(tracks, view.id, "x", time, view.x),
    y: evaluate2DProperty(tracks, view.id, "y", time, view.y),
    width: evaluate2DProperty(tracks, view.id, "width", time, view.width),
    height: evaluate2DProperty(tracks, view.id, "height", time, view.height),
    rotation: evaluate2DProperty(tracks, view.id, "rotation", time, view.rotation ?? 0),
    opacity:
      evaluateAnimationKeyframes<number>(
        (viewTracks?.find(track => track.property === "opacity")?.keyframes as AnimationKeyframe<number>[]) ??
          [],
        time,
      ) ?? evaluate2DProperty(tracks, view.id, "opacity", time, view.opacity ?? 1),
    visible: visibility ?? view.visible ?? true,
    worldTime: {
      ...worldTime,
      offset: evaluate3DProperty(viewTracks, "view", view.id, "worldTimeOffset", time, worldTime.offset),
      rate: evaluate3DProperty(viewTracks, "view", view.id, "worldTimeRate", time, worldTime.rate),
    },
  };
  return next;
}
