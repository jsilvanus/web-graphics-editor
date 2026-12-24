import type { GraphicsDocument, Layer, TemplateField, TemplateFieldKind } from "./types";

/**
 * Fill-in fields of a template document. A field is one value a template takes
 * at fill time (Title, Description, ...). Keys match a layer's `binding`.
 *
 * The rules match pigraphics (src/templates/fields.ts) so that a template made
 * in either place is the same data.
 */
export const FIELD_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9 _-]{0,31}$/;
export const FIELD_KINDS: readonly TemplateFieldKind[] = ["text", "hymn", "person", "multiline"];
export const FIELD_KIND_DEFAULT: TemplateFieldKind = "text";

/** A text box whose whole content is `{Key}` is a field placeholder. */
const PLACEHOLDER_PATTERN = /^\{([^{}]+)\}$/;

/** The key a text box's placeholder names, or undefined when the text is not a placeholder. */
export function placeholderKey(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const match = PLACEHOLDER_PATTERN.exec(text.trim());
  if (!match) return undefined;
  const key = match[1]!.trim();
  return FIELD_KEY_PATTERN.test(key) ? key : undefined;
}

/**
 * Binds every text layer whose text is a `{Key}` placeholder to that key.
 * A layer that already has a binding keeps it. Returns new layer objects; the input is not changed.
 */
export function bindPlaceholders(layers: Layer[]): Layer[] {
  return layers.map(layer => {
    if (layer.binding !== undefined || layer.type !== "text") return layer;
    const key = placeholderKey(layer.text);
    return key === undefined ? layer : { ...layer, binding: key };
  });
}

/** Fields implied by the layers: one per distinct binding, in layer order. */
export function deriveFields(layers: Layer[]): TemplateField[] {
  const seen = new Set<string>();
  const out: TemplateField[] = [];
  for (const layer of layers) {
    const key = layer.binding;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label: key, kind: FIELD_KIND_DEFAULT });
  }
  return out;
}

/** Fields of a document: the stored list when it has one, otherwise the fields its layers imply. */
export function fieldsOf(document: GraphicsDocument): TemplateField[] {
  return document.fields ?? deriveFields(document.layers);
}

/** Binding keys used by layers that no field declares. An empty list means the fields cover the layers. */
export function unboundFieldKeys(document: GraphicsDocument): string[] {
  const declared = new Set(fieldsOf(document).map(field => field.key));
  const missing = new Set<string>();
  for (const layer of document.layers) {
    if (layer.binding && !declared.has(layer.binding)) missing.add(layer.binding);
  }
  return [...missing];
}

export interface FieldIssue {
  path: string;
  message: string;
}

/** Checks a `fields` array. Returns the issues, or an empty list when it is valid. */
export function validateFields(input: unknown): FieldIssue[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 32) {
    return [{ path: "fields", message: "fields must be an array of up to 32 items" }];
  }
  const issues: FieldIssue[] = [];
  const seen = new Set<string>();
  input.forEach((raw, i) => {
    const at = `fields[${i}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      issues.push({ path: at, message: "field must be an object" });
      return;
    }
    const f = raw as Record<string, unknown>;
    if (typeof f.key !== "string" || !FIELD_KEY_PATTERN.test(f.key)) {
      issues.push({ path: `${at}.key`, message: "key must match ^[A-Za-z][A-Za-z0-9 _-]{0,31}$" });
    } else if (seen.has(f.key)) {
      issues.push({ path: `${at}.key`, message: `duplicate key "${f.key}"` });
    } else {
      seen.add(f.key);
    }
    if (f.label !== undefined && (typeof f.label !== "string" || f.label.length > 60)) {
      issues.push({ path: `${at}.label`, message: "label must be a string up to 60 characters" });
    }
    if (f.kind !== undefined && !(FIELD_KINDS as readonly unknown[]).includes(f.kind)) {
      issues.push({ path: `${at}.kind`, message: `kind must be one of ${FIELD_KINDS.join(", ")}` });
    }
    if (f.placeholder !== undefined && (typeof f.placeholder !== "string" || f.placeholder.length > 120)) {
      issues.push({
        path: `${at}.placeholder`,
        message: "placeholder must be a string up to 120 characters",
      });
    }
    if (f.required !== undefined && typeof f.required !== "boolean") {
      issues.push({ path: `${at}.required`, message: "required must be true or false" });
    }
  });
  return issues;
}

/** Normalises a validated `fields` array: label defaults to the key, kind to text. */
export function normaliseFields(input: unknown): TemplateField[] | undefined {
  if (!Array.isArray(input)) return undefined;
  return input.map(raw => {
    const f = raw as Record<string, unknown>;
    const key = f.key as string;
    const out: TemplateField = {
      key,
      label: typeof f.label === "string" && f.label ? f.label : key,
      kind: (f.kind as TemplateFieldKind | undefined) ?? FIELD_KIND_DEFAULT,
    };
    if (typeof f.placeholder === "string") out.placeholder = f.placeholder;
    if (typeof f.required === "boolean") out.required = f.required;
    return out;
  });
}
