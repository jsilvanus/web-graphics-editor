import type { GraphicsDocument, Layer } from "./types";
import { assertValidGraphicsDocument } from "./validation";

export const GRAPHICS_DOCUMENT_VERSION = 3;

type SerializedLayer = Omit<Layer, "type"> & { type: Layer["type"] | "rect" };
type SerializedDocument = Omit<GraphicsDocument, "layers"> & { version?: number; layers: SerializedLayer[] };

export function serializeGraphicsDocument(document: GraphicsDocument): string {
  return JSON.stringify({ version: GRAPHICS_DOCUMENT_VERSION, ...document });
}

export function deserializeGraphicsDocument(input: string | SerializedDocument): GraphicsDocument {
  const value: SerializedDocument =
    typeof input === "string" ? (JSON.parse(input) as SerializedDocument) : input;
  if (!value || typeof value !== "object") throw new Error("Invalid graphics document");
  if (!Number.isFinite(value.width) || !Number.isFinite(value.height) || !Array.isArray(value.layers))
    throw new Error("Invalid graphics document shape");
  const normalizeLayer = (layer: SerializedLayer): Layer => ({
    ...layer,
    type: layer.type === "rect" ? "rectangle" : layer.type,
  });
  const document: GraphicsDocument = {
    width: value.width,
    height: value.height,
    background: value.background,
    layers: value.layers.map(normalizeLayer),
    pages: Array.isArray(value.pages)
      ? value.pages.map(page => ({
          ...page,
          layers: Array.isArray(page.layers)
            ? (page.layers as SerializedLayer[]).map(normalizeLayer)
            : [],
        }))
      : undefined,
    print: value.print,
    fields: value.fields,
    compositions: value.compositions,
    viewports: value.viewports,
    timeline: value.timeline,
    assets: value.assets,
    worlds3d: value.worlds3d,
    views3d: value.views3d,
    outputs: value.outputs,
  };
  assertValidGraphicsDocument(document);
  return document;
}
