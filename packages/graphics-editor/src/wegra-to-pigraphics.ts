import type { GraphicsDocument, Layer } from "./types";
import { placeholderKey } from "./template-fields";

/**
 * Converts a WEGRA template document into the body of pigraphics'
 * POST /api/v1/graphics/templates/import-canva (see pigraphics src/canva/import-template.ts).
 * Pure: the host supplies the background picture as a PNG, JPEG or WebP data URL,
 * because WEGRA's own background is a colour and pigraphics needs an image.
 *
 * Nothing is dropped silently: layers that cannot be carried over are listed in `skipped`.
 */

export interface PigraphicsFieldBody {
  key: string;
  sample?: string;
  top: number;
  left: number;
  width: number;
  height: number;
  rotation?: number;
  fontSize: number;
  color?: string;
  fontWeight?: number;
  textAlign?: string;
}

export interface PigraphicsImportBody {
  name: string;
  description?: string;
  width: number;
  height: number;
  background: string;
  fields: PigraphicsFieldBody[];
}

export interface SkippedLayer {
  layerId: string;
  reason: string;
}

export type WegraToPigraphicsResult =
  | { ok: true; body: PigraphicsImportBody; skipped: SkippedLayer[] }
  | { ok: false; errors: string[]; skipped: SkippedLayer[] };

const DEFAULT_FONT_SIZE = 72;
const TEXT_ALIGNS = new Set(["left", "center", "right", "justify", "start", "end"]);

function numericWeight(weight: number | string | undefined): number | undefined {
  const value = typeof weight === "string" ? Number(weight) : weight;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function colourOf(layer: Layer): string | undefined {
  const textColour = (layer.textStyle as { color?: unknown } | undefined)?.color;
  const styleColour = layer.style?.color;
  const candidate =
    typeof textColour === "string" ? textColour : typeof styleColour === "string" ? styleColour : undefined;
  return candidate && /^#[0-9a-fA-F]{3,8}$/.test(candidate) ? candidate : undefined;
}

function unsupportedReason(layer: Layer): string | undefined {
  if (layer.type !== "text") return `layer type "${layer.type}" has no pigraphics field equivalent`;
  if (layer.visible === false) return "hidden layers are not part of the template";
  if (layer.binding === undefined) return "text layer is not bound to a field";
  if ((layer.rotation ?? 0) !== 0 && layer.scaleX !== undefined && layer.scaleX !== 1)
    return "scaled rotated text is not supported";
  return undefined;
}

export function wegraToPigraphics(
  document: GraphicsDocument,
  options: { name: string; description?: string; backgroundDataUrl: string },
): WegraToPigraphicsResult {
  const errors: string[] = [];
  const skipped: SkippedLayer[] = [];
  const fieldKeys = new Set((document.fields ?? []).map(field => field.key));
  const fields: PigraphicsFieldBody[] = [];

  for (const layer of document.layers) {
    if (layer.binding !== undefined && !fieldKeys.has(layer.binding)) {
      errors.push(`layer ${layer.id} is bound to "${layer.binding}", which is not a template field`);
      continue;
    }
    const reason = unsupportedReason(layer);
    if (reason) {
      if (layer.binding !== undefined || layer.type !== "text" || layer.visible !== false) {
        skipped.push({ layerId: layer.id, reason });
      }
      continue;
    }
    const field = document.fields?.find(candidate => candidate.key === layer.binding);
    const fontSize = layer.textStyle?.fontSize ?? DEFAULT_FONT_SIZE;
    const textAlign = layer.textStyle?.textAlign;
    const sample =
      layer.text !== undefined && placeholderKey(layer.text) === undefined ? layer.text : field?.placeholder;
    fields.push({
      key: layer.binding!,
      ...(sample !== undefined && sample !== "" ? { sample } : {}),
      top: layer.y,
      left: layer.x,
      width: layer.width,
      height: layer.height,
      ...((layer.rotation ?? 0) !== 0 ? { rotation: layer.rotation } : {}),
      fontSize,
      ...(colourOf(layer) ? { color: colourOf(layer) } : {}),
      ...(numericWeight(layer.textStyle?.fontWeight) !== undefined
        ? { fontWeight: numericWeight(layer.textStyle?.fontWeight) }
        : {}),
      ...(textAlign && TEXT_ALIGNS.has(textAlign) ? { textAlign } : {}),
    });
  }

  for (const field of document.fields ?? []) {
    if (!fields.some(candidate => candidate.key === field.key)) {
      errors.push(`field "${field.key}" has no text layer bound to it`);
    }
  }
  if (fields.length === 0) errors.push("the template has no bound text layers to import");
  if (!options.name.trim()) errors.push("name is required");
  if (!/^data:image\/(png|jpeg|webp);base64,/i.test(options.backgroundDataUrl)) {
    errors.push("background must be a PNG, JPEG or WebP data URL");
  }
  if (errors.length > 0) return { ok: false, errors, skipped };

  return {
    ok: true,
    body: {
      name: options.name.trim(),
      ...(options.description !== undefined ? { description: options.description } : {}),
      width: document.width,
      height: document.height,
      background: options.backgroundDataUrl,
      fields,
    },
    skipped,
  };
}
