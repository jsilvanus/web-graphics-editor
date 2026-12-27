import type { GraphicsDocument, Layer } from "../types";
import { REDACTED_PII_PLACEHOLDER, type PersonalInfoAwareLayer, type PersonalInfoMetadata } from "./types";

const SAFE_PII_UPDATE_KEYS = new Set([
  "x",
  "y",
  "width",
  "height",
  "rotation",
  "scaleX",
  "scaleY",
  "skewX",
  "skewY",
  "transformOrigin",
  "opacity",
  "visible",
  "locked",
  "viewportOverrides",
  "columns",
  "columnGap",
  "style",
  "textStyle",
]);

export function getLayerPersonalInfo(
  layer: Layer | Record<string, unknown> | undefined,
): PersonalInfoMetadata | undefined {
  if (!layer || typeof layer !== "object") return undefined;
  const info = (layer as Record<string, unknown>).personalInfo;
  if (!info || typeof info !== "object" || Array.isArray(info)) return undefined;
  return info as PersonalInfoMetadata;
}

export function isPersonalInfoLayer(layer: Layer | Record<string, unknown> | undefined): boolean {
  return getLayerPersonalInfo(layer)?.marked === true;
}

/**
 * Redacts any layer marked as containing personal info (`layer.personalInfo?.marked === true`).
 * Strips `text`, `runs`, `textRuns`, `src`, `assetId`, `eventItems`, and `name` so the AI
 * cannot see personal data while preserving `id`, `type`, `x`, `y`, `width`, `height`,
 * `rotation`, and `personalInfo` so the AI can safely move or resize the layer.
 */
export function redactLayerForAi(layer: Layer): PersonalInfoAwareLayer {
  if (!isPersonalInfoLayer(layer)) {
    return structuredClone(layer) as PersonalInfoAwareLayer;
  }

  const raw = layer as unknown as Record<string, unknown>;
  const personalInfo = getLayerPersonalInfo(layer);

  const redacted: Record<string, unknown> = {
    id: layer.id,
    type: layer.type,
    name: REDACTED_PII_PLACEHOLDER,
    x: layer.x,
    y: layer.y,
    width: layer.width,
    height: layer.height,
    personalInfo: personalInfo ? structuredClone(personalInfo) : { marked: true },
  };

  if (layer.rotation !== undefined) redacted.rotation = layer.rotation;
  if (layer.scaleX !== undefined) redacted.scaleX = layer.scaleX;
  if (layer.scaleY !== undefined) redacted.scaleY = layer.scaleY;
  if (layer.opacity !== undefined) redacted.opacity = layer.opacity;
  if (layer.visible !== undefined) redacted.visible = layer.visible;
  if (layer.locked !== undefined) redacted.locked = layer.locked;
  if (layer.parentId !== undefined) redacted.parentId = layer.parentId;
  if (layer.children !== undefined) redacted.children = [...layer.children];
  if (layer.columns !== undefined) redacted.columns = layer.columns;
  if (layer.columnGap !== undefined) redacted.columnGap = layer.columnGap;
  if (layer.viewportOverrides !== undefined) {
    redacted.viewportOverrides = structuredClone(layer.viewportOverrides);
  }

  if (raw.text !== undefined) redacted.text = REDACTED_PII_PLACEHOLDER;
  if (raw.runs !== undefined) redacted.runs = REDACTED_PII_PLACEHOLDER;
  if (raw.textRuns !== undefined) redacted.textRuns = REDACTED_PII_PLACEHOLDER;
  if (raw.src !== undefined) redacted.src = REDACTED_PII_PLACEHOLDER;
  if (raw.assetId !== undefined) redacted.assetId = REDACTED_PII_PLACEHOLDER;
  if (raw.eventItems !== undefined) redacted.eventItems = REDACTED_PII_PLACEHOLDER;

  return redacted as unknown as PersonalInfoAwareLayer;
}

/**
 * Redacts a full GraphicsDocument for AI inspection, including top-level layers,
 * page layers, and assets referenced by PII-marked layers.
 */
export function redactDocumentForAi(document: GraphicsDocument): GraphicsDocument {
  const cloned = structuredClone(document);
  const redactedAssetIds = new Set<string>();
  const redactedSrcs = new Set<string>();

  const collectAndRedact = (layers: Layer[] | undefined): Layer[] => {
    if (!Array.isArray(layers)) return [];
    return layers.map(layer => {
      if (isPersonalInfoLayer(layer)) {
        if (typeof layer.assetId === "string" && layer.assetId) {
          redactedAssetIds.add(layer.assetId);
        }
        if (typeof layer.videoAssetId === "string" && layer.videoAssetId) {
          redactedAssetIds.add(layer.videoAssetId);
        }
        if (typeof layer.src === "string" && layer.src) {
          redactedSrcs.add(layer.src);
        }
      }
      return redactLayerForAi(layer) as Layer;
    });
  };

  cloned.layers = collectAndRedact(cloned.layers);
  if (Array.isArray(cloned.pages)) {
    cloned.pages = cloned.pages.map(page => ({
      ...page,
      layers: collectAndRedact(page.layers),
    }));
  }

  if (Array.isArray(cloned.assets) && (redactedAssetIds.size > 0 || redactedSrcs.size > 0)) {
    cloned.assets = cloned.assets.map(asset => {
      if (redactedAssetIds.has(asset.id) || redactedSrcs.has(asset.url)) {
        return {
          ...asset,
          name: REDACTED_PII_PLACEHOLDER,
          url: REDACTED_PII_PLACEHOLDER,
          metadata: undefined,
        };
      }
      return asset;
    });
  }

  return cloned;
}

/**
 * Filters a layer update patch when targeting a PII-marked layer so layout/geometry
 * properties (x, y, width, height, rotation, opacity, etc.) can be edited by AI
 * without ever reading or overwriting protected PII content fields.
 */
export function filterPiiSafeLayerPatch(
  existingLayer: Layer,
  patch: Record<string, unknown>,
): { safePatch: Record<string, unknown>; blockedFields: string[] } {
  if (!isPersonalInfoLayer(existingLayer)) {
    return { safePatch: { ...patch }, blockedFields: [] };
  }

  const safePatch: Record<string, unknown> = {};
  const blockedFields: string[] = [];

  for (const [key, value] of Object.entries(patch)) {
    if (key === "id") continue;
    if (SAFE_PII_UPDATE_KEYS.has(key)) {
      safePatch[key] = value;
    } else {
      blockedFields.push(key);
    }
  }

  return { safePatch, blockedFields };
}
