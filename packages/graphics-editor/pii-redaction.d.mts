import type { GraphicsDocument, Layer } from "./src/types";
import type { PersonalInfoAwareLayer, PersonalInfoMetadata } from "./src/mcp/types";

export const REDACTED_PERSONAL_INFO: "[REDACTED PERSONAL INFO]";
export const REDACTED_PII_PLACEHOLDER: "[REDACTED PERSONAL INFO]";
export const SAFE_PII_UPDATE_KEYS: ReadonlySet<string>;

export interface RedactOptions {
  mode?: "mcp" | "document";
}

export function getLayerPersonalInfo(
  layer: Layer | Record<string, unknown> | null | undefined,
): PersonalInfoMetadata | undefined;

export function isPersonalInfoLayer(
  layer: Layer | Record<string, unknown> | null | undefined,
): boolean;

export function redactLayerForAi<T extends Layer>(layer: T, options?: RedactOptions): T;
export function redactLayerForAi(layer: Layer, options?: RedactOptions): PersonalInfoAwareLayer;

export function redactDocumentForAi(document: GraphicsDocument, options?: RedactOptions): GraphicsDocument;

export function filterPiiSafeLayerPatch(
  existingLayer: Layer,
  patch: Record<string, unknown>,
): { safePatch: Record<string, unknown>; blockedFields: string[] };
