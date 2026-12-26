import type { EditorMode, GraphicsDocument, Layer } from "./types";

export type TemplateEditAction = "transform" | "style" | "delete";

export function isLayerTemplateLocked(layer: Layer, mode?: EditorMode): boolean {
  return mode === "template-fill" && layer.locked === true;
}

export function canEditTemplateLayer(layer: Layer, mode?: EditorMode, _action?: TemplateEditAction): boolean {
  return !isLayerTemplateLocked(layer, mode);
}

function layerFirst(first: Layer | EditorMode, second?: Layer | EditorMode): [Layer, EditorMode | undefined] {
  return typeof first === "string"
    ? [second as Layer, first]
    : [first, typeof second === "string" ? second : undefined];
}

export function canTransformLayer(layer: Layer, mode?: EditorMode): boolean;
export function canTransformLayer(mode: EditorMode, layer: Layer): boolean;
export function canTransformLayer(first: Layer | EditorMode, second?: Layer | EditorMode): boolean {
  const [layer, mode] = layerFirst(first, second);
  return canEditTemplateLayer(layer, mode, "transform");
}

export function canStyleLayer(layer: Layer, mode?: EditorMode): boolean;
export function canStyleLayer(mode: EditorMode, layer: Layer): boolean;
export function canStyleLayer(first: Layer | EditorMode, second?: Layer | EditorMode): boolean {
  const [layer, mode] = layerFirst(first, second);
  return canEditTemplateLayer(layer, mode, "style");
}

export function canDeleteLayer(layer: Layer, mode?: EditorMode): boolean;
export function canDeleteLayer(mode: EditorMode, layer: Layer): boolean;
export function canDeleteLayer(first: Layer | EditorMode, second?: Layer | EditorMode): boolean {
  const [layer, mode] = layerFirst(first, second);
  return canEditTemplateLayer(layer, mode, "delete");
}

export function guardTemplateLayerCommand<T>(
  document: GraphicsDocument,
  layerId: string,
  mode: EditorMode | undefined,
  action: TemplateEditAction,
  command: () => T,
  fallback: T,
): T {
  const layer = document.layers.find(item => item.id === layerId);
  return layer && canEditTemplateLayer(layer, mode, action) ? command() : fallback;
}
