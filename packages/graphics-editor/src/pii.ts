import type { GraphicsDocument, Layer } from "./types";
import {
  REDACTED_PERSONAL_INFO,
  isPersonalInfoLayer as isPersonalInfoLayerCore,
  redactLayerForAi as redactLayerForAiCore,
  redactDocumentForAi as redactDocumentForAiCore,
} from "../pii-redaction.mjs";

export { REDACTED_PERSONAL_INFO };

export function isPersonalInfoLayer(layer: Layer | null | undefined): boolean {
  return isPersonalInfoLayerCore(layer);
}

/**
 * Redacts PII-bearing content fields from a marked layer while preserving layout/geometry
 * (`id`, `type`, `x`, `y`, `width`, `height`, `rotation`, `zIndex`, `locked`, `personalInfo`)
 * so AI/MCP tools can reposition, resize, or align the layer by ID without reading PII.
 */
export function redactLayerForAi<T extends Layer>(layer: T): T {
  return redactLayerForAiCore(layer, { mode: "document" });
}

/**
 * Returns a copy of `document` safe to send to AI/MCP tools: any layer with
 * `personalInfo.marked === true` has its content redacted while keeping geometry & IDs intact.
 */
export function redactDocumentForAi(document: GraphicsDocument): GraphicsDocument {
  return redactDocumentForAiCore(document, { mode: "document" });
}
