import type { DocumentPage, GraphicsAsset, GraphicsDocument, Layer } from "./types";

export const REDACTED_PERSONAL_INFO = "[REDACTED PERSONAL INFO]";

export function isPersonalInfoLayer(layer: Layer | null | undefined): boolean {
  return Boolean(layer?.personalInfo?.marked);
}

/**
 * Redacts PII-bearing content fields from a marked layer while preserving layout/geometry
 * (`id`, `type`, `x`, `y`, `width`, `height`, `rotation`, `zIndex`, `locked`, `personalInfo`)
 * so AI/MCP tools can reposition, resize, or align the layer by ID without reading PII.
 */
export function redactLayerForAi<T extends Layer>(layer: T): T {
  if (!isPersonalInfoLayer(layer)) {
    return { ...layer };
  }

  const record: Record<string, unknown> = { ...(layer as unknown as Record<string, unknown>) };

  // Replace text & src with redaction placeholder when present or implied by layer type.
  if (layer.text !== undefined || layer.type === "text") {
    record.text = REDACTED_PERSONAL_INFO;
  }
  if (layer.src !== undefined || layer.type === "image") {
    record.src = REDACTED_PERSONAL_INFO;
  }
  if (layer.name !== undefined) {
    record.name = REDACTED_PERSONAL_INFO;
  }

  // Strip rich runs, asset references, event items, QR payloads, and video asset references.
  delete record.textRuns;
  delete record.runs;
  delete record.assetId;
  delete record.eventItems;
  delete record.qrText;
  delete record.videoAssetId;

  // Preserve personalInfo marker as a fresh copy.
  if (layer.personalInfo) {
    record.personalInfo = { ...layer.personalInfo };
  }

  return record as T;
}

function collectPersonalInfoAssetIds(layers: readonly Layer[], target: Set<string>): void {
  for (const layer of layers) {
    if (isPersonalInfoLayer(layer)) {
      if (layer.assetId) target.add(layer.assetId);
      if (layer.videoAssetId) target.add(layer.videoAssetId);
    }
  }
}

function redactAssetForAi(asset: GraphicsAsset, piiAssetIds: ReadonlySet<string>): GraphicsAsset {
  if (!piiAssetIds.has(asset.id)) return { ...asset };
  return {
    id: asset.id,
    type: asset.type,
    name: REDACTED_PERSONAL_INFO,
    url: REDACTED_PERSONAL_INFO,
    mimeType: asset.mimeType,
  };
}

function redactPageForAi(page: DocumentPage): DocumentPage {
  return {
    ...page,
    layers: page.layers.map(layer => redactLayerForAi(layer)),
  };
}

/**
 * Returns a copy of `document` safe to send to AI/MCP tools: any layer with
 * `personalInfo.marked === true` has its content redacted while keeping geometry & IDs intact.
 */
export function redactDocumentForAi(document: GraphicsDocument): GraphicsDocument {
  const piiAssetIds = new Set<string>();
  collectPersonalInfoAssetIds(document.layers, piiAssetIds);
  for (const page of document.pages ?? []) {
    collectPersonalInfoAssetIds(page.layers, piiAssetIds);
  }

  return {
    ...document,
    layers: document.layers.map(layer => redactLayerForAi(layer)),
    pages: document.pages ? document.pages.map(redactPageForAi) : undefined,
    assets: document.assets ? document.assets.map(asset => redactAssetForAi(asset, piiAssetIds)) : undefined,
  };
}
