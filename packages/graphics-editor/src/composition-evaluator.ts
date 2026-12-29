import type {
  AnimationValue,
  Composition,
  EvaluatedVideo,
  EvaluationTime,
  GraphicsDocument,
  Graphics3DView,
  Layer,
  Scene,
} from "./types";
import { evaluateAnimationKeyframes } from "./animation";
import { buildRenderTree, type RenderNode } from "./render-model";
import {
  resolveComposition,
  resolveScene,
  type ResolvedComposition,
  type ResolvedScene,
} from "./presentation";
import { evaluate3DViewAtTime } from "./3d-animation";
import {
  documentAnimationDuration,
  evaluateLayerAnimations,
  evaluateSceneTimelineLayers,
} from "./layer-animations";
import { mapMediaTime } from "./time";

/**
 * The runtime boundary between the persistent document and rendering.
 *
 * Phase 1 deliberately does not change layer properties. It establishes a
 * stable, immutable snapshot that later phases can extend with animation,
 * media-time mapping, 3D evaluation, and compositing.
 */
export interface CompositionEvaluation {
  kind: "composition";
  composition: Composition;
  /** Time in the composition's own time domain. */
  time: number;
  timeDomain: EvaluationTime;
  layers: Layer[];
  renderTree: RenderNode[];
  videos: EvaluatedVideo[];
  views3d: Graphics3DView[];
}

export interface SceneEvaluation {
  kind: "scene";
  composition: Composition;
  scene: Scene;
  /** Time in the outer document/presentation timeline. */
  globalTime: number;
  /** Time relative to the active scene. */
  localTime: number;
  /** Alias for the composition-local evaluation time. */
  time: number;
  timeDomain: EvaluationTime;
  layers: Layer[];
  renderTree: RenderNode[];
  videos: EvaluatedVideo[];
  views3d: Graphics3DView[];
}

function setProperty(target: Record<string, unknown>, property: string, value: AnimationValue): void {
  const parts = property.split(".").filter(Boolean);
  if (!parts.length) return;
  let cursor = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    const next = cursor[part];
    if (!next || typeof next !== "object" || Array.isArray(next)) cursor[part] = {};
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = value;
}

function applyCompositionAnimation(composition: Composition, layers: Layer[], time: number): Layer[] {
  const tracks = composition.timeline?.tracks ?? [];
  const duration = Math.max(0.1, composition.duration ?? 5);

  const byId = new Map(layers.map(layer => [layer.id, layer]));
  for (const track of tracks) {
    const layer = byId.get(track.targetId);
    if (!layer) continue;
    const value = evaluateAnimationKeyframes(track.keyframes, time);
    if (value === undefined) continue;
    setProperty(layer as unknown as Record<string, unknown>, track.property, value);
  }
  return layers.map(layer => {
    const windowStart = Math.max(0, layer.timeOffset ?? 0);
    return evaluateLayerAnimations(layer, time, windowStart, duration);
  });
}

function evaluateVideos(document: GraphicsDocument, layers: Layer[], time: number): EvaluatedVideo[] {
  const assets = new Map((document.assets ?? []).map(asset => [asset.id, asset]));
  return layers.flatMap(layer => {
    if (layer.type !== "video" || !layer.videoAssetId) return [];
    const asset = assets.get(layer.videoAssetId);
    if (!asset || asset.type !== "video") return [];
    // A clip starts at `timeOffset` in composition time and plays its source from `sourceIn`
    // (the same meaning the composition timeline UI uses): media = sourceIn + (t - timeOffset) * rate.
    const start = layer.timeOffset ?? 0;
    const rate = layer.playbackRate ?? 1;
    const sourceIn = layer.sourceIn ?? 0;
    const mediaTime = mapMediaTime(time, {
      offset: sourceIn - start * rate,
      rate,
      loop: layer.loop ?? false,
      inPoint: layer.sourceIn,
      outPoint: layer.sourceOut,
    });
    const unclamped = sourceIn + (time - start) * rate;
    const playing =
      time >= start && (!!layer.loop || layer.sourceOut === undefined || unclamped < layer.sourceOut);
    return [
      {
        layerId: layer.id,
        assetId: asset.id,
        mediaTime,
        playing,
        sourceIn: layer.sourceIn,
        sourceOut: layer.sourceOut,
      },
    ];
  });
}

function evaluateViews3d(document: GraphicsDocument, layers: Layer[], time: number): Graphics3DView[] {
  const ids = new Set(
    layers.filter(layer => layer.type === "3d-view" && layer.view3dId).map(layer => layer.view3dId as string),
  );
  return (document.views3d ?? [])
    .filter(view => ids.has(view.id))
    .map(view => evaluate3DViewAtTime(view, document.timeline, time));
}

function applyViewPresentation(layers: Layer[], views: Graphics3DView[]): Layer[] {
  return layers.map(layer => {
    if (layer.type !== "3d-view") return layer;
    const view = views.find(item => item.id === (layer.view3dId ?? layer.id));
    return view
      ? {
          ...layer,
          x: view.x,
          y: view.y,
          width: view.width,
          height: view.height,
          rotation: view.rotation ?? 0,
          opacity: view.opacity ?? 1,
          visible: view.visible ?? true,
        }
      : layer;
  });
}

function renderTreeForLayers(
  document: GraphicsDocument,
  layers: Layer[],
  time: number,
  stack: string[] = [],
  mainTime = time,
): RenderNode[] {
  const tree = buildRenderTree({ ...document, layers });
  return tree.map(node => {
    if (
      node.layer.type !== "composition" ||
      !node.layer.compositionId ||
      stack.includes(node.layer.compositionId)
    ) {
      return node;
    }
    const composition = (document.compositions ?? []).find(item => item.id === node.layer.compositionId);
    if (!composition) return node;
    const nestedTime = mapNestedCompositionTime(composition, time, node.layer);
    if (nestedTime === undefined) return { ...node, opacity: 0, children: [] };
    const nested = evaluateCompositionInternal(
      document,
      composition.id,
      nestedTime,
      [...stack, composition.id],
      mainTime,
    );
    return nested ? { ...node, children: nested.renderTree } : node;
  });
}

function mapNestedCompositionTime(
  composition: Composition,
  parentTime: number,
  layer: Layer,
): number | undefined {
  const offset = layer.timeOffset ?? 0;
  const rate = Number.isFinite(layer.playbackRate) && (layer.playbackRate ?? 0) > 0 ? layer.playbackRate! : 1;
  const sourceIn = Math.max(0, layer.compositionIn ?? 0);
  const sourceOut = layer.compositionOut ?? composition.duration;
  if (parentTime < offset) return undefined;
  const elapsed = (parentTime - offset) * rate;
  const looping = layer.loop ?? composition.loop;
  if (sourceOut !== undefined && sourceOut > sourceIn && elapsed > sourceOut - sourceIn && !looping)
    return undefined;
  const span = sourceOut !== undefined && sourceOut > sourceIn ? sourceOut - sourceIn : composition.duration;
  if (span && span > 0 && looping) return sourceIn + (elapsed % span);
  const local = sourceIn + elapsed;
  if (sourceOut !== undefined && sourceOut > sourceIn) return Math.min(local, sourceOut);
  if (composition.duration && composition.duration > 0) return Math.min(local, composition.duration);
  return local;
}

function nestedEvaluationSources(
  document: GraphicsDocument,
  layers: Layer[],
  time: number,
  stack: string[],
  mainTime = time,
): { videos: EvaluatedVideo[]; views3d: Graphics3DView[] } {
  const videos: EvaluatedVideo[] = [];
  const views3d: Graphics3DView[] = [];
  for (const layer of layers) {
    if (layer.type !== "composition" || !layer.compositionId || stack.includes(layer.compositionId)) continue;
    const composition = (document.compositions ?? []).find(item => item.id === layer.compositionId);
    if (!composition) continue;
    const nestedTime = mapNestedCompositionTime(composition, time, layer);
    if (nestedTime === undefined) continue;
    const nested = evaluateCompositionInternal(
      document,
      composition.id,
      nestedTime,
      [...stack, composition.id],
      mainTime,
    );
    if (!nested) continue;
    videos.push(...nested.videos);
    views3d.push(...nested.views3d);
  }
  return { videos, views3d };
}

function evaluateCompositionInternal(
  document: GraphicsDocument,
  compositionId: string,
  time: number,
  stack: string[] = [],
  mainTime = time,
): CompositionEvaluation | undefined {
  const resolved = resolveComposition(document, compositionId);
  if (!resolved) return undefined;
  const layers = resolved.layers.map(layer => ({
    ...layer,
    style: layer.style ? { ...layer.style } : layer.style,
    textStyle: layer.textStyle ? { ...layer.textStyle } : layer.textStyle,
    viewportOverrides: layer.viewportOverrides ? { ...layer.viewportOverrides } : layer.viewportOverrides,
  }));
  const requestedTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  const duration = resolved.composition.duration;
  const safeTime =
    duration && duration > 0
      ? resolved.composition.loop
        ? requestedTime % duration
        : Math.min(requestedTime, duration)
      : requestedTime;
  const animatedLayers = applyCompositionAnimation(resolved.composition, layers, safeTime);
  const nestedSources = nestedEvaluationSources(document, animatedLayers, safeTime, stack, mainTime);
  const views3d = [...evaluateViews3d(document, animatedLayers, mainTime), ...nestedSources.views3d];
  const presentedLayers = applyViewPresentation(animatedLayers, views3d);
  return {
    kind: "composition",
    composition: { ...resolved.composition },
    time: safeTime,
    timeDomain: { output: safeTime, composition: safeTime },
    layers: presentedLayers,
    renderTree: renderTreeForLayers(document, presentedLayers, safeTime, stack, mainTime),
    videos: [...evaluateVideos(document, animatedLayers, safeTime), ...nestedSources.videos],
    views3d,
  };
}

/**
 * Evaluate one composition at a specific composition time.
 *
 * This is intentionally a pure function. The document remains the source of
 * truth; callers receive a render-ready snapshot for a single point in time.
 */
export function evaluateCompositionAtTime(
  document: GraphicsDocument,
  compositionId: string,
  time = 0,
): CompositionEvaluation | undefined {
  return evaluateComposition(document, compositionId, time);
}

export function evaluateComposition(
  document: GraphicsDocument,
  compositionId: string,
  time = 0,
): CompositionEvaluation | undefined {
  const resolved = resolveComposition(document, compositionId);
  if (!resolved) return undefined;

  const layers = resolved.layers.map(layer => ({
    ...layer,
    style: layer.style ? { ...layer.style } : layer.style,
    textStyle: layer.textStyle ? { ...layer.textStyle } : layer.textStyle,
    viewportOverrides: layer.viewportOverrides ? { ...layer.viewportOverrides } : layer.viewportOverrides,
  }));
  const requestedTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  const duration = resolved.composition.duration;
  const safeTime =
    duration && duration > 0
      ? resolved.composition.loop
        ? requestedTime % duration
        : Math.min(requestedTime, duration)
      : requestedTime;

  const animatedLayers = applyCompositionAnimation(resolved.composition, layers, safeTime);
  const nestedSources = nestedEvaluationSources(document, animatedLayers, safeTime, [
    resolved.composition.id,
  ]);
  const views3d = [...evaluateViews3d(document, animatedLayers, safeTime), ...nestedSources.views3d];
  const presentedLayers = applyViewPresentation(animatedLayers, views3d);

  return {
    kind: "composition",
    composition: { ...resolved.composition },
    time: safeTime,
    timeDomain: { output: safeTime, composition: safeTime },
    layers: presentedLayers,
    renderTree: renderTreeForLayers(document, presentedLayers, safeTime, [resolved.composition.id], safeTime),
    videos: [...evaluateVideos(document, animatedLayers, safeTime), ...nestedSources.videos],
    views3d,
  };
}

/**
 * Evaluate the active scene at a presentation/document time.
 *
 * Scene selection remains the responsibility of the existing presentation
 * model. This function creates the common runtime snapshot that rendering can
 * consume without knowing how scenes or compositions are stored.
 */
export function evaluateScene(
  document: GraphicsDocument,
  time: number,
  viewportId?: string,
): SceneEvaluation | undefined {
  const resolved = resolveScene(document, time, viewportId);
  if (!resolved) return undefined;

  const layers = resolved.layers.map(layer => ({
    ...layer,
    style: layer.style ? { ...layer.style } : layer.style,
    textStyle: layer.textStyle ? { ...layer.textStyle } : layer.textStyle,
    viewportOverrides: layer.viewportOverrides ? { ...layer.viewportOverrides } : layer.viewportOverrides,
  }));
  const globalTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  const compositionTime =
    resolved.composition.duration && resolved.composition.duration > 0
      ? resolved.composition.loop
        ? resolved.localTime % resolved.composition.duration
        : Math.min(resolved.localTime, resolved.composition.duration)
      : resolved.localTime;
  const animatedLayers = applyCompositionAnimation(resolved.composition, layers, compositionTime);
  const nestedSources = nestedEvaluationSources(
    document,
    animatedLayers,
    compositionTime,
    [resolved.composition.id],
    globalTime,
  );
  const views3d = [...evaluateViews3d(document, animatedLayers, globalTime), ...nestedSources.views3d];
  const presentedLayers = applyViewPresentation(animatedLayers, views3d);

  return {
    kind: "scene",
    composition: { ...resolved.composition },
    scene: { ...resolved.scene },
    globalTime,
    localTime: compositionTime,
    time: compositionTime,
    timeDomain: { output: globalTime, composition: compositionTime },
    layers: presentedLayers,
    renderTree: renderTreeForLayers(
      document,
      presentedLayers,
      compositionTime,
      [resolved.composition.id],
      globalTime,
    ),
    videos: [...evaluateVideos(document, animatedLayers, compositionTime), ...nestedSources.videos],
    views3d,
  };
}

/**
 * Resolve a composition without evaluating it. Useful to callers that need
 * composition metadata before choosing a runtime time.
 */
export function compositionForEvaluation(
  document: GraphicsDocument,
  compositionId: string,
): ResolvedComposition | undefined {
  return resolveComposition(document, compositionId);
}

/**
 * Resolve a scene without constructing a render snapshot.
 *
 * Kept as a small companion API so editor code can distinguish document
 * resolution from runtime evaluation.
 */
export function sceneForEvaluation(
  document: GraphicsDocument,
  time: number,
  viewportId?: string,
): ResolvedScene | undefined {
  return resolveScene(document, time, viewportId);
}

/**
 * Evaluate a full GraphicsDocument at `time` (in seconds), supporting:
 * 1. First composition's timeline + layer animations (when `compositions[0]` exists),
 * 2. Root `document.timeline` (SceneTimeline tracks, clips, scene transitions, and layer in/out/loop animations),
 * 3. Direct layer in/out/loop animations when neither composition nor scene timeline is defined.
 */
export function evaluateDocumentAtTime(
  document: GraphicsDocument,
  time: number,
  fallbackDuration = 5,
): GraphicsDocument {
  const composition = document.compositions?.[0];
  if (composition) {
    const evaluated = evaluateComposition(document, composition.id, time);
    if (evaluated) {
      const evaluatedViews = new Map(evaluated.views3d.map(view => [view.id, view]));
      return {
        ...document,
        layers: evaluated.layers,
        ...(document.views3d
          ? { views3d: document.views3d.map(view => evaluatedViews.get(view.id) ?? view) }
          : {}),
      };
    }
  }
  if (document.timeline) {
    const layers = evaluateSceneTimelineLayers(document, document.timeline, time);
    const views3d = evaluateViews3d(document, layers, time);
    const evaluatedViews = new Map(views3d.map(view => [view.id, view]));
    return {
      ...document,
      layers: applyViewPresentation(layers, views3d),
      ...(document.views3d
        ? { views3d: document.views3d.map(view => evaluatedViews.get(view.id) ?? view) }
        : {}),
    };
  }
  const duration = Math.max(0.1, fallbackDuration);
  return {
    ...document,
    layers: document.layers.map(layer => evaluateLayerAnimations(layer, time, 0, duration)),
  };
}

export { documentAnimationDuration, evaluateSceneTimelineLayers };
