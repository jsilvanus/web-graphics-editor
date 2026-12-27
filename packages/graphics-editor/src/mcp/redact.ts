import type { GraphicsDocument, Layer } from "../types";
import type { PersonalInfoAwareLayer, PersonalInfoMetadata } from "./types";
import {
  getLayerPersonalInfo as getLayerPersonalInfoCore,
  isPersonalInfoLayer as isPersonalInfoLayerCore,
  redactLayerForAi as redactLayerForAiCore,
  redactDocumentForAi as redactDocumentForAiCore,
  filterPiiSafeLayerPatch as filterPiiSafeLayerPatchCore,
} from "../../pii-redaction.mjs";

export function getLayerPersonalInfo(
  layer: Layer | Record<string, unknown> | undefined,
): PersonalInfoMetadata | undefined {
  return getLayerPersonalInfoCore(layer);
}

export function isPersonalInfoLayer(layer: Layer | Record<string, unknown> | undefined): boolean {
  return isPersonalInfoLayerCore(layer);
}

/**
 * Redacts any layer marked as containing personal info (`layer.personalInfo?.marked === true`).
 * Strips `text`, `runs`, `textRuns`, `src`, `assetId`, `eventItems`, and `name` so the AI
 * cannot see personal data while preserving `id`, `type`, `x`, `y`, `width`, `height`,
 * `rotation`, and `personalInfo` so the AI can safely move or resize the layer.
 */
export function redactLayerForAi(layer: Layer): PersonalInfoAwareLayer {
  return redactLayerForAiCore(layer, { mode: "mcp" }) as PersonalInfoAwareLayer;
}

/**
 * Redacts a full GraphicsDocument for AI inspection, including top-level layers,
 * page layers, and assets referenced by PII-marked layers.
 */
export function redactDocumentForAi(document: GraphicsDocument): GraphicsDocument {
  return redactDocumentForAiCore(document, { mode: "mcp" });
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
  return filterPiiSafeLayerPatchCore(existingLayer, patch);
}
