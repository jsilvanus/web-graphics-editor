export const REDACTED_PERSONAL_INFO = "[REDACTED PERSONAL INFO]";
export const REDACTED_PII_PLACEHOLDER = REDACTED_PERSONAL_INFO;

export const SAFE_PII_UPDATE_KEYS = new Set([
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

export function getLayerPersonalInfo(layer) {
  if (!layer || typeof layer !== "object") return undefined;
  const info = layer.personalInfo;
  if (!info || typeof info !== "object" || Array.isArray(info)) return undefined;
  return info;
}

export function isPersonalInfoLayer(layer) {
  return getLayerPersonalInfo(layer)?.marked === true;
}

/**
 * Redacts PII-bearing content fields from a marked layer while preserving layout/geometry
 * (`id`, `type`, `x`, `y`, `width`, `height`, `rotation`, `personalInfo`, etc.)
 * so AI/MCP tools can reposition, resize, or align the layer by ID without reading PII.
 */
export function redactLayerForAi(layer, { mode = "mcp" } = {}) {
  if (!isPersonalInfoLayer(layer)) {
    return structuredClone(layer);
  }

  const personalInfo = getLayerPersonalInfo(layer);

  if (mode === "document") {
    const record = structuredClone(layer);
    if (layer.text !== undefined || layer.type === "text") {
      record.text = REDACTED_PERSONAL_INFO;
    }
    if (layer.src !== undefined || layer.type === "image") {
      record.src = REDACTED_PERSONAL_INFO;
    }
    if (layer.name !== undefined) {
      record.name = REDACTED_PERSONAL_INFO;
    }
    delete record.textRuns;
    delete record.runs;
    delete record.assetId;
    delete record.eventItems;
    delete record.qrText;
    delete record.videoAssetId;
    if (personalInfo) {
      record.personalInfo = structuredClone(personalInfo);
    }
    return record;
  }

  const redacted = {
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

  if (layer.text !== undefined) redacted.text = REDACTED_PII_PLACEHOLDER;
  if (layer.runs !== undefined) redacted.runs = REDACTED_PII_PLACEHOLDER;
  if (layer.textRuns !== undefined) redacted.textRuns = REDACTED_PII_PLACEHOLDER;
  if (layer.src !== undefined) redacted.src = REDACTED_PII_PLACEHOLDER;
  if (layer.assetId !== undefined) redacted.assetId = REDACTED_PII_PLACEHOLDER;
  if (layer.eventItems !== undefined) redacted.eventItems = REDACTED_PII_PLACEHOLDER;

  return redacted;
}

/**
 * Redacts a full GraphicsDocument for AI inspection, including top-level layers,
 * page layers, and assets referenced by PII-marked layers.
 */
export function redactDocumentForAi(document, options = {}) {
  if (!document || typeof document !== "object") return document;
  const cloned = structuredClone(document);
  const redactedAssetIds = new Set();
  const redactedSrcs = new Set();

  const collectAndRedact = layers => {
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
      return redactLayerForAi(layer, options);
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
export function filterPiiSafeLayerPatch(existingLayer, patch) {
  if (!isPersonalInfoLayer(existingLayer)) {
    return { safePatch: { ...patch }, blockedFields: [] };
  }

  const safePatch = {};
  const blockedFields = [];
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
