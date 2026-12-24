import { createContext } from "react";
import type { Layer } from "./types";

/**
 * Shows fill-in values on the editor canvas in place of the placeholders, so a template can be
 * compared with its export. The host turns it on and supplies the values; the document is unchanged.
 */
export interface FillInPreview {
  enabled: boolean;
  /** Values keyed by binding. A missing or empty value shows as nothing, as the export does. */
  values: Record<string, string>;
}

export const FillInPreviewContext = createContext<FillInPreview | undefined>(undefined);

/**
 * The layer as the canvas should draw it while previewing. A bound text layer takes its value and
 * keeps the first run's formatting, the same rule the render service uses. Other layers are unchanged.
 */
export function previewLayer(layer: Layer, preview: FillInPreview): Layer {
  if (layer.type !== "text" || layer.binding === undefined) return layer;
  const value = preview.values[layer.binding] ?? "";
  const firstRun = layer.textRuns?.[0];
  return {
    ...layer,
    text: value,
    textRuns: firstRun ? [{ ...firstRun, text: value }] : undefined,
  };
}
