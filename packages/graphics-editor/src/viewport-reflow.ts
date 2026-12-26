import type { GraphicsDocument, Layer, Viewport, ViewportOverride } from "./types";

export interface ViewportDimensions {
  width: number;
  height: number;
}

export interface ReflowViewportOptions {
  /**
   * Keep fields already authored for this viewport. Existing values are treated
   * as deliberate tweaks and therefore take precedence over the generated fit.
   */
  preserveOverrides?: boolean;
}

function assertDimensions(viewport: ViewportDimensions, label: string) {
  if (
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    throw new TypeError(`${label} dimensions must be positive finite numbers.`);
  }
}

/**
 * Fit the base artboard into a target artboard without changing its aspect
 * ratio. The resulting offset keeps the composition centred in the target.
 */
export function viewportReflowTransform(source: ViewportDimensions, target: ViewportDimensions) {
  assertDimensions(source, "Source");
  assertDimensions(target, "Target");
  const scale = Math.min(target.width / source.width, target.height / source.height);
  return {
    scale,
    x: (target.width - source.width * scale) / 2,
    y: (target.height - source.height * scale) / 2,
  };
}

export function reflowViewportOverride(
  layer: Layer,
  source: ViewportDimensions,
  target: ViewportDimensions,
): ViewportOverride {
  const transform = viewportReflowTransform(source, target);
  return {
    x: transform.x + layer.x * transform.scale,
    y: transform.y + layer.y * transform.scale,
    width: layer.width * transform.scale,
    height: layer.height * transform.scale,
  };
}

export const reflowLayer = reflowViewportOverride;

export function reflowLayerForViewport(
  layer: Layer,
  source: ViewportDimensions,
  target: Viewport,
  options: ReflowViewportOptions = {},
): Layer {
  const generated = reflowViewportOverride(layer, source, target);
  const existing = options.preserveOverrides === false ? undefined : layer.viewportOverrides?.[target.id];
  return {
    ...layer,
    viewportOverrides: {
      ...(layer.viewportOverrides ?? {}),
      [target.id]: existing ? { ...generated, ...existing } : generated,
    },
  };
}

export function reflowLayersForViewport(
  layers: readonly Layer[],
  source: ViewportDimensions,
  target: Viewport,
  options?: ReflowViewportOptions,
): Layer[] {
  return layers.map(layer => reflowLayerForViewport(layer, source, target, options));
}

/**
 * Apply proportional viewport overrides to a copy of a document. Base layer
 * coordinates are never changed, so the original composition stays canonical.
 */
export function reflowDocumentViewports(
  document: GraphicsDocument,
  targetViewportIds?: readonly string[],
  options?: ReflowViewportOptions,
  source: ViewportDimensions = { width: document.width, height: document.height },
): GraphicsDocument {
  const requested = targetViewportIds === undefined ? undefined : new Set(targetViewportIds);
  let layers = document.layers;
  for (const viewport of document.viewports ?? []) {
    if (requested && !requested.has(viewport.id)) continue;
    layers = reflowLayersForViewport(layers, source, viewport, options);
  }
  return layers === document.layers ? document : { ...document, layers };
}

export const applyViewportReflow = reflowDocumentViewports;
