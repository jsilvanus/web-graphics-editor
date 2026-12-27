import { evaluateAnimationKeyframes } from "./animation";
import { timelineDuration, transitionType } from "./timeline";
import type {
  BasicAnimationPreset,
  Easing,
  GraphicsDocument,
  InterpolationOptions,
  Layer,
  LayerAnimationEffect,
  LayerAnimationPhase,
  LayerAnimations,
  SceneTimeline,
} from "./types";

export interface BasicAnimationDefinition {
  id: BasicAnimationPreset;
  label: string;
  category: "motion" | "emphasis";
  defaultDuration: number;
  defaultLoopDuration: number;
  defaultEasing: Easing;
  description: string;
}

/** At least 10 (16 total) built-in 2D basic animations usable for In, Out, and Loop/Emphasis. */
export const BASIC_ANIMATION_PRESETS: readonly BasicAnimationDefinition[] = [
  {
    id: "fade",
    label: "Fade",
    category: "motion",
    defaultDuration: 0.6,
    defaultLoopDuration: 1.8,
    defaultEasing: "ease-out",
    description: "Smoothly fade opacity in or out.",
  },
  {
    id: "slide-left",
    label: "Slide Left",
    category: "motion",
    defaultDuration: 0.6,
    defaultLoopDuration: 2.0,
    defaultEasing: "ease-out",
    description: "Slide horizontally from/toward the left.",
  },
  {
    id: "slide-right",
    label: "Slide Right",
    category: "motion",
    defaultDuration: 0.6,
    defaultLoopDuration: 2.0,
    defaultEasing: "ease-out",
    description: "Slide horizontally from/toward the right.",
  },
  {
    id: "slide-up",
    label: "Slide Up",
    category: "motion",
    defaultDuration: 0.6,
    defaultLoopDuration: 2.0,
    defaultEasing: "ease-out",
    description: "Rise vertically from below or exit upward.",
  },
  {
    id: "slide-down",
    label: "Slide Down",
    category: "motion",
    defaultDuration: 0.6,
    defaultLoopDuration: 2.0,
    defaultEasing: "ease-out",
    description: "Drop vertically from above or exit downward.",
  },
  {
    id: "zoom-in",
    label: "Zoom In",
    category: "motion",
    defaultDuration: 0.55,
    defaultLoopDuration: 1.8,
    defaultEasing: "ease-out",
    description: "Scale up cleanly with opacity.",
  },
  {
    id: "zoom-out",
    label: "Zoom Out",
    category: "motion",
    defaultDuration: 0.55,
    defaultLoopDuration: 1.8,
    defaultEasing: "ease-out",
    description: "Scale down cleanly with opacity.",
  },
  {
    id: "pop",
    label: "Pop",
    category: "motion",
    defaultDuration: 0.5,
    defaultLoopDuration: 1.4,
    defaultEasing: "ease-out",
    description: "Elastic spring overshoot scale pop.",
  },
  {
    id: "spin",
    label: "Spin",
    category: "motion",
    defaultDuration: 0.7,
    defaultLoopDuration: 3.0,
    defaultEasing: "ease-in-out",
    description: "Rotate into place or spin continuously.",
  },
  {
    id: "blur",
    label: "Blur",
    category: "motion",
    defaultDuration: 0.6,
    defaultLoopDuration: 2.0,
    defaultEasing: "ease-out",
    description: "Soft focus blur transition.",
  },
  {
    id: "wipe-left",
    label: "Wipe Left",
    category: "motion",
    defaultDuration: 0.7,
    defaultLoopDuration: 2.0,
    defaultEasing: "ease-in-out",
    description: "Horizontal reveal wipe from left to right.",
  },
  {
    id: "wipe-right",
    label: "Wipe Right",
    category: "motion",
    defaultDuration: 0.7,
    defaultLoopDuration: 2.0,
    defaultEasing: "ease-in-out",
    description: "Horizontal reveal wipe from right to left.",
  },
  {
    id: "bounce",
    label: "Bounce",
    category: "emphasis",
    defaultDuration: 0.75,
    defaultLoopDuration: 1.4,
    defaultEasing: "ease-out",
    description: "Energetic vertical bounce landing or hop.",
  },
  {
    id: "pulse",
    label: "Pulse",
    category: "emphasis",
    defaultDuration: 0.6,
    defaultLoopDuration: 1.6,
    defaultEasing: "ease-in-out",
    description: "Gentle breathing scale pulse.",
  },
  {
    id: "float",
    label: "Float",
    category: "emphasis",
    defaultDuration: 0.8,
    defaultLoopDuration: 2.6,
    defaultEasing: "ease-in-out",
    description: "Smooth sinusoidal vertical float.",
  },
  {
    id: "shake",
    label: "Shake",
    category: "emphasis",
    defaultDuration: 0.55,
    defaultLoopDuration: 1.2,
    defaultEasing: "ease-in-out",
    description: "Attention-grabbing horizontal wiggle.",
  },
] as const;

export function getAnimationPresetDefinition(preset: BasicAnimationPreset): BasicAnimationDefinition {
  return BASIC_ANIMATION_PRESETS.find(item => item.id === preset) ?? BASIC_ANIMATION_PRESETS[0];
}

export function createLayerAnimationEffect(
  preset: BasicAnimationPreset,
  phase: LayerAnimationPhase = "in",
): LayerAnimationEffect {
  const def = getAnimationPresetDefinition(preset);
  return {
    preset,
    duration: phase === "loop" ? def.defaultLoopDuration : def.defaultDuration,
    delay: 0,
    easing: phase === "out" && def.defaultEasing === "ease-out" ? "ease-in" : def.defaultEasing,
    intensity: 1,
  };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function applyEasing(raw: number, easing: Easing = "ease-out"): number {
  const t = clamp01(raw);
  switch (easing) {
    case "linear":
      return t;
    case "ease-in":
      return t * t;
    case "ease-out":
      return 1 - (1 - t) * (1 - t);
    case "ease-in-out":
      return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
    case "step-start":
      return t > 0 ? 1 : 0;
    case "step-end":
      return t >= 1 ? 1 : 0;
    default:
      return 1 - (1 - t) * (1 - t);
  }
}

interface EffectDelta {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  blurPx: number;
  clipPath?: string;
}

const IDENTITY_DELTA: EffectDelta = {
  dx: 0,
  dy: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  opacity: 1,
  blurPx: 0,
};

function mergeDelta(a: EffectDelta, b: EffectDelta): EffectDelta {
  return {
    dx: a.dx + b.dx,
    dy: a.dy + b.dy,
    scaleX: a.scaleX * b.scaleX,
    scaleY: a.scaleY * b.scaleY,
    rotation: a.rotation + b.rotation,
    opacity: a.opacity * b.opacity,
    blurPx: a.blurPx + b.blurPx,
    clipPath: b.clipPath ?? a.clipPath,
  };
}

/**
 * Evaluate a single transition effect at `amount` where:
 *   - `amount = 0` is resting (visible, normal position/scale)
 *   - `amount = 1` is fully away / hidden (start of In, or end of Out)
 */
function transitionDelta(
  preset: BasicAnimationPreset,
  amount: number,
  phase: "in" | "out",
  layer: Pick<Layer, "width" | "height">,
  intensity = 1,
): EffectDelta {
  const k = clamp01(amount);
  if (k <= 0) return IDENTITY_DELTA;
  const strength = Math.max(0.1, Number.isFinite(intensity) ? intensity : 1);
  const slideX = Math.max(80, Math.min(480, (layer.width || 240) * 0.65)) * strength;
  const slideY = Math.max(60, Math.min(360, (layer.height || 160) * 0.75)) * strength;
  const fade = clamp01(1 - k);

  switch (preset) {
    case "fade":
      return { ...IDENTITY_DELTA, opacity: fade };
    case "slide-left":
      return {
        ...IDENTITY_DELTA,
        dx: -slideX * k,
        opacity: clamp01(1 - k * 0.85),
      };
    case "slide-right":
      return {
        ...IDENTITY_DELTA,
        dx: slideX * k,
        opacity: clamp01(1 - k * 0.85),
      };
    case "slide-up":
      return {
        ...IDENTITY_DELTA,
        dy: (phase === "in" ? slideY : -slideY) * k,
        opacity: clamp01(1 - k * 0.85),
      };
    case "slide-down":
      return {
        ...IDENTITY_DELTA,
        dy: (phase === "in" ? -slideY : slideY) * k,
        opacity: clamp01(1 - k * 0.85),
      };
    case "zoom-in": {
      const s = phase === "in" ? 1 - 0.75 * k : 1 + 0.55 * strength * k;
      return { ...IDENTITY_DELTA, scaleX: Math.max(0.01, s), scaleY: Math.max(0.01, s), opacity: fade };
    }
    case "zoom-out": {
      const s = phase === "in" ? 1 + 0.55 * strength * k : 1 - 0.75 * k;
      return { ...IDENTITY_DELTA, scaleX: Math.max(0.01, s), scaleY: Math.max(0.01, s), opacity: fade };
    }
    case "pop": {
      // Smooth elastic overshoot near resting pose (p = 1 - k).
      const p = 1 - k;
      const overshoot = p <= 0 ? 0 : Math.min(1.22, p + Math.sin(p * Math.PI) * 0.18 * strength);
      return {
        ...IDENTITY_DELTA,
        scaleX: Math.max(0.01, overshoot),
        scaleY: Math.max(0.01, overshoot),
        opacity: clamp01(p * 1.4),
      };
    }
    case "spin": {
      const dir = phase === "in" ? -1 : 1;
      const scale = Math.max(0.05, 1 - 0.65 * k);
      return {
        ...IDENTITY_DELTA,
        rotation: dir * 180 * strength * k,
        scaleX: scale,
        scaleY: scale,
        opacity: fade,
      };
    }
    case "blur":
      return {
        ...IDENTITY_DELTA,
        blurPx: 18 * strength * k,
        opacity: fade,
      };
    case "wipe-left": {
      const pct = +(k * 100).toFixed(2);
      return {
        ...IDENTITY_DELTA,
        clipPath: phase === "in" ? `inset(0% ${pct}% 0% 0%)` : `inset(0% 0% 0% ${pct}%)`,
        opacity: k >= 0.999 ? 0 : 1,
      };
    }
    case "wipe-right": {
      const pct = +(k * 100).toFixed(2);
      return {
        ...IDENTITY_DELTA,
        clipPath: phase === "in" ? `inset(0% 0% 0% ${pct}%)` : `inset(0% ${pct}% 0% 0%)`,
        opacity: k >= 0.999 ? 0 : 1,
      };
    }
    case "bounce": {
      const p = 1 - k;
      const bounceOffset = Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p) * slideY * 0.65;
      const drop = (phase === "in" ? -1 : 1) * (slideY * 0.55 * k + bounceOffset);
      return {
        ...IDENTITY_DELTA,
        dy: drop,
        opacity: clamp01(1 - k * 0.9),
      };
    }
    case "pulse": {
      const s = 1 + Math.sin((1 - k) * Math.PI) * 0.16 * strength - k * 0.25;
      return { ...IDENTITY_DELTA, scaleX: Math.max(0.05, s), scaleY: Math.max(0.05, s), opacity: fade };
    }
    case "float": {
      const wave = Math.sin(k * Math.PI) * 28 * strength;
      return { ...IDENTITY_DELTA, dy: -slideY * 0.4 * k - wave * 0.3, opacity: fade };
    }
    case "shake": {
      const wiggle = Math.sin(k * Math.PI * 5) * 24 * strength * k;
      return {
        ...IDENTITY_DELTA,
        dx: wiggle,
        rotation: Math.sin(k * Math.PI * 5) * 5 * strength * k,
        opacity: fade,
      };
    }
  }
}

/** Evaluate a continuous periodic emphasis/loop animation at `phase` in [0, 1). */
function loopDelta(
  preset: BasicAnimationPreset,
  phase: number,
  layer: Pick<Layer, "width" | "height">,
  intensity = 1,
): EffectDelta {
  const theta = phase * Math.PI * 2;
  const strength = Math.max(0.1, Number.isFinite(intensity) ? intensity : 1);
  const ampY = Math.max(10, Math.min(48, (layer.height || 100) * 0.16)) * strength;
  const ampX = Math.max(10, Math.min(48, (layer.width || 120) * 0.12)) * strength;

  switch (preset) {
    case "pulse": {
      const s = 1 + Math.sin(theta) * 0.08 * strength;
      return { ...IDENTITY_DELTA, scaleX: s, scaleY: s };
    }
    case "float":
      return { ...IDENTITY_DELTA, dy: Math.sin(theta) * ampY };
    case "bounce":
      return { ...IDENTITY_DELTA, dy: -Math.abs(Math.sin(theta)) * ampY * 1.35 };
    case "shake":
      return {
        ...IDENTITY_DELTA,
        dx: Math.sin(theta * 2) * ampX * 0.55,
        rotation: Math.sin(theta * 2) * 3.5 * strength,
      };
    case "spin":
      return { ...IDENTITY_DELTA, rotation: phase * 360 * strength };
    case "fade":
      return { ...IDENTITY_DELTA, opacity: 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(theta)) };
    case "pop": {
      const s = 1 + Math.max(0, Math.sin(theta)) * 0.14 * strength;
      return { ...IDENTITY_DELTA, scaleX: s, scaleY: s };
    }
    case "zoom-in": {
      const s = 1 + (0.5 - 0.5 * Math.cos(theta)) * 0.14 * strength;
      return { ...IDENTITY_DELTA, scaleX: s, scaleY: s };
    }
    case "zoom-out": {
      const s = Math.max(0.2, 1 - (0.5 - 0.5 * Math.cos(theta)) * 0.14 * strength);
      return { ...IDENTITY_DELTA, scaleX: s, scaleY: s };
    }
    case "blur":
      return { ...IDENTITY_DELTA, blurPx: (0.5 - 0.5 * Math.cos(theta)) * 6 * strength };
    case "slide-left":
      return { ...IDENTITY_DELTA, dx: -Math.sin(theta) * ampX };
    case "slide-right":
      return { ...IDENTITY_DELTA, dx: Math.sin(theta) * ampX };
    case "slide-up":
      return { ...IDENTITY_DELTA, dy: -Math.sin(theta) * ampY };
    case "slide-down":
      return { ...IDENTITY_DELTA, dy: Math.sin(theta) * ampY };
    case "wipe-left": {
      const pct = +((0.5 - 0.5 * Math.cos(theta)) * 35 * Math.min(2, strength)).toFixed(2);
      return { ...IDENTITY_DELTA, clipPath: `inset(0% ${pct}% 0% 0%)` };
    }
    case "wipe-right": {
      const pct = +((0.5 - 0.5 * Math.cos(theta)) * 35 * Math.min(2, strength)).toFixed(2);
      return { ...IDENTITY_DELTA, clipPath: `inset(0% 0% 0% ${pct}%)` };
    }
  }
}

const LEGACY_ANIMATION_MAP: Record<string, { phase: LayerAnimationPhase; preset: BasicAnimationPreset }> = {
  "lcyt-fadeIn": { phase: "in", preset: "fade" },
  "lcyt-fadeOut": { phase: "out", preset: "fade" },
  "lcyt-slideInLeft": { phase: "in", preset: "slide-left" },
  "lcyt-slideInRight": { phase: "in", preset: "slide-right" },
  "lcyt-slideInUp": { phase: "in", preset: "slide-up" },
  "lcyt-slideInDown": { phase: "in", preset: "slide-down" },
  "lcyt-zoomIn": { phase: "in", preset: "zoom-in" },
  "lcyt-zoomOut": { phase: "out", preset: "zoom-out" },
  "lcyt-pulse": { phase: "loop", preset: "pulse" },
  "lcyt-blink": { phase: "loop", preset: "fade" },
  "lcyt-typewriter": { phase: "in", preset: "wipe-left" },
};

/** Resolve structured animations, falling back to legacy CSS animation strings when present. */
export function resolveLayerAnimations(
  layer: Pick<Layer, "animations" | "animation">,
): LayerAnimations | undefined {
  if (layer.animations && (layer.animations.in || layer.animations.out || layer.animations.loop)) {
    return layer.animations;
  }
  if (!layer.animation) return undefined;
  const parts = layer.animation.trim().split(/\s+/);
  const mapped = LEGACY_ANIMATION_MAP[parts[0]];
  if (!mapped) return undefined;
  const parsedDuration = Number.parseFloat(parts[1] ?? "");
  const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 1;
  const effect: LayerAnimationEffect = {
    preset: mapped.preset,
    duration,
    delay: 0,
    easing: "ease-out",
    intensity: 1,
  };
  return { [mapped.phase]: effect };
}

function effectiveBaseOpacity(layer: Layer): number {
  const propOpacity = typeof layer.opacity === "number" && Number.isFinite(layer.opacity) ? layer.opacity : 1;
  const styleOpacityRaw = layer.style?.opacity;
  const styleOpacity =
    styleOpacityRaw !== undefined && Number.isFinite(Number(styleOpacityRaw)) ? Number(styleOpacityRaw) : 1;
  return clamp01(propOpacity * styleOpacity);
}

function setEvaluatedOpacity(layer: Layer, opacity: number): Layer {
  const clamped = clamp01(opacity);
  if (!layer.style || layer.style.opacity === undefined) {
    return { ...layer, opacity: clamped };
  }
  const nextStyle = { ...layer.style };
  delete nextStyle.opacity;
  return { ...layer, opacity: clamped, style: nextStyle };
}

/**
 * Evaluate a layer's In, Out, and Loop animations at `time` within its active window `[windowStart, windowEnd)`.
 * Pure: returns a new Layer object when modified, without mutating the source document.
 */
export function evaluateLayerAnimations(layer: Layer, time: number, windowStart = 0, windowEnd = 5): Layer {
  const animations = resolveLayerAnimations(layer);
  if (!animations) return layer;

  let delta: EffectDelta = IDENTITY_DELTA;
  const safeEnd = Math.max(windowStart + 0.01, windowEnd);

  if (animations.in) {
    const { preset, duration, delay = 0, easing = "ease-out", intensity = 1 } = animations.in;
    const dur = Math.max(0.01, duration);
    const start = windowStart + Math.max(0, delay);
    const end = start + dur;
    if (time <= start) {
      delta = mergeDelta(delta, transitionDelta(preset, 1, "in", layer, intensity));
    } else if (time < end) {
      const progress = applyEasing((time - start) / dur, easing);
      delta = mergeDelta(delta, transitionDelta(preset, 1 - progress, "in", layer, intensity));
    }
  }

  if (animations.out) {
    const { preset, duration, delay = 0, easing = "ease-in", intensity = 1 } = animations.out;
    const dur = Math.max(0.01, duration);
    const end = safeEnd - Math.max(0, delay);
    const start = end - dur;
    if (time >= end) {
      delta = mergeDelta(delta, transitionDelta(preset, 1, "out", layer, intensity));
    } else if (time > start) {
      const progress = applyEasing((time - start) / dur, easing);
      delta = mergeDelta(delta, transitionDelta(preset, progress, "out", layer, intensity));
    }
  }

  if (animations.loop) {
    const { preset, duration, delay = 0, intensity = 1 } = animations.loop;
    const period = Math.max(0.1, duration);
    const start = windowStart + Math.max(0, delay);
    if (time >= start && time <= safeEnd) {
      const phase = ((time - start) % period) / period;
      delta = mergeDelta(delta, loopDelta(preset, phase, layer, intensity));
    }
  }

  const baseOpacity = effectiveBaseOpacity(layer);
  let next: Layer = {
    ...layer,
    x: layer.x + delta.dx,
    y: layer.y + delta.dy,
    rotation: (layer.rotation ?? 0) + delta.rotation,
    scaleX: (layer.scaleX ?? 1) * delta.scaleX,
    scaleY: (layer.scaleY ?? 1) * delta.scaleY,
    // Clear raw CSS animation string in evaluated copy so DOM doesn't double-animate via CSS.
    animation: undefined,
  };
  next = setEvaluatedOpacity(next, baseOpacity * delta.opacity);

  if (delta.blurPx > 0.01 || delta.clipPath) {
    const nextStyle: Record<string, string | number> = { ...(next.style ?? {}) };
    if (delta.blurPx > 0.01) {
      const blurExpr = `blur(${delta.blurPx.toFixed(2)}px)`;
      const existingFilter = typeof nextStyle.filter === "string" ? nextStyle.filter.trim() : "";
      nextStyle.filter =
        existingFilter && existingFilter !== "none" ? `${existingFilter} ${blurExpr}` : blurExpr;
    }
    if (delta.clipPath) {
      nextStyle["clip-path"] = delta.clipPath;
    }
    next = { ...next, style: nextStyle };
  }

  return next;
}

function transitionStyle(type: string, progress: number): Record<string, string | number> {
  if (progress <= 0) return {};
  switch (type) {
    case "slide-left":
      return { transform: `translateX(${-100 * progress}%)` };
    case "slide-right":
      return { transform: `translateX(${100 * progress}%)` };
    case "slide-up":
      return { transform: `translateY(${-100 * progress}%)` };
    case "slide-down":
      return { transform: `translateY(${100 * progress}%)` };
    case "dissolve":
      return { opacity: Math.max(0, 1 - progress), filter: `blur(${progress * 2}px)` };
    case "fade":
      return { opacity: Math.max(0, 1 - progress) };
    default:
      return {};
  }
}

/** Early documents stored a bare `easing` on keyframes; the model now uses `interpolation.easing`. */
function legacyEasing(keyframe: object): InterpolationOptions | undefined {
  const easing = (keyframe as { easing?: Easing }).easing;
  return easing ? { easing: { mode: easing } } : undefined;
}

/**
 * Pure evaluator for a document's root SceneTimeline at `time` (defaults to `timeline.currentTime`).
 * Shared between the React editor (`useAnimatedLayers`) and headless `render-service` video export.
 */
export function evaluateSceneTimelineLayers(
  document: Pick<GraphicsDocument, "layers">,
  timeline: SceneTimeline,
  time = timeline.currentTime,
): Layer[] {
  const total = Math.max(0.1, timelineDuration(timeline));
  const rawTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  const effectiveTime = timeline.loop && total > 0 ? rawTime % total : rawTime;

  const active =
    timeline.scenes.find(s => effectiveTime >= s.start && effectiveTime < s.start + s.duration) ??
    timeline.scenes.at(-1);
  const tr = active?.transition;
  const progress =
    tr && active && tr.duration > 0
      ? clamp01((effectiveTime - (active.start + active.duration - tr.duration)) / tr.duration)
      : 0;

  return document.layers.map(layer => {
    let next: Layer = { ...layer, style: layer.style ? { ...layer.style } : layer.style };

    for (const track of timeline.tracks.filter(t => t.layerId === layer.id)) {
      const value = evaluateAnimationKeyframes(
        track.keyframes.map(k => ({
          id: k.id,
          time: k.time,
          value: k.value,
          interpolation: k.interpolation ?? legacyEasing(k),
        })),
        effectiveTime,
      );
      if (typeof value !== "number") continue;
      if (track.property === "opacity") {
        next = setEvaluatedOpacity(next, value);
      } else if (track.property === "rotation") {
        next.rotation = value;
      } else if (track.property === "textPathStartOffset") {
        next.style = { ...(next.style ?? {}), "text-path-start-offset": value };
      } else {
        (next as unknown as Record<string, unknown>)[track.property] = value;
      }
    }

    const clip = timeline.clips?.find(c => c.layerId === layer.id);
    const windowStart = clip ? clip.start : 0;
    const windowEnd = clip ? clip.start + clip.duration : total;

    if (clip && !(effectiveTime >= clip.start && effectiveTime < clip.start + clip.duration)) {
      next = setEvaluatedOpacity(next, 0);
    } else {
      next = evaluateLayerAnimations(next, effectiveTime, windowStart, windowEnd);
    }

    if (tr && progress > 0) {
      const trStyle = transitionStyle(transitionType(tr.type), progress);
      if (typeof trStyle.opacity === "number") {
        const currentOpacity = effectiveBaseOpacity(next);
        next = setEvaluatedOpacity(next, currentOpacity * trStyle.opacity);
        const rest = { ...trStyle };
        delete rest.opacity;
        if (Object.keys(rest).length) next.style = { ...(next.style ?? {}), ...rest };
      } else if (Object.keys(trStyle).length) {
        next.style = { ...(next.style ?? {}), ...trStyle };
      }
    }

    return next;
  });
}

/** Check whether a document contains any 2D timeline, composition, or layer animations. */
export function hasDocumentAnimations(
  document: Pick<GraphicsDocument, "layers" | "timeline" | "compositions">,
): boolean {
  if (document.layers.some(layer => Boolean(resolveLayerAnimations(layer)))) return true;
  if (document.timeline?.tracks?.some(track => track.keyframes.length > 0)) return true;
  if (document.timeline?.clips && document.timeline.clips.length > 0) return true;
  if (document.compositions?.some(comp => (comp.timeline?.tracks?.length ?? 0) > 0)) return true;
  return false;
}

/** Total animation duration of a document across compositions or root scene timeline. */
export function documentAnimationDuration(document: GraphicsDocument, fallback = 5): number {
  const compDuration = document.compositions?.[0]?.duration;
  if (typeof compDuration === "number" && Number.isFinite(compDuration) && compDuration > 0) {
    return compDuration;
  }
  if (document.timeline?.scenes?.length) {
    const td = timelineDuration(document.timeline);
    if (td > 0) return td;
  }
  return fallback;
}
