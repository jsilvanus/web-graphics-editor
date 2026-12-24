import type { GraphicsDocument } from "./types";
import type { MediaLibrary } from "./media-library";

const DEFAULT_MAX_LIBRARY_IMAGE_BYTES = 5_000_000;

export type LibraryImageEncoder = (
  blob: Blob,
  dimensions: { width: number; height: number },
  maxBytes: number,
) => Promise<string>;

/**
 * Client for a graphics render service (apps/render-service): sends a document
 * and its fill-in values, gets a PNG back. The service URL is supplied by the
 * host; the package does not know where the service runs.
 */
export interface PngExportRequest {
  document: GraphicsDocument;
  /** Fill-in values, keyed by binding. */
  values?: Record<string, string>;
}

export interface PngExportOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  mediaLibrary?: MediaLibrary;
  maxLibraryImageBytes?: number;
  encodeLibraryImage?: LibraryImageEncoder;
}

/** The service's base URL must be an absolute http or https URL. */
export function parseServiceUrl(serviceUrl: string): URL {
  let url: URL;
  try {
    url = new URL(serviceUrl);
  } catch {
    throw new TypeError("render service URL must be an absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("render service URL must use http or https");
  }
  return url;
}

/** Renders the document to a PNG blob at its own size. Throws with the service's message on failure. */
export async function requestPngExport(
  serviceUrl: string,
  request: PngExportRequest,
  options: PngExportOptions = {},
): Promise<Blob> {
  const document = await embedLibraryImages(request.document, options);
  const base = parseServiceUrl(serviceUrl);
  const doFetch = options.fetch ?? globalThis.fetch;
  const endpoint = new URL("render", base.href.endsWith("/") ? base.href : `${base.href}/`);
  const response = await doFetch(endpoint.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document, values: request.values ?? {} }),
    signal: options.signal,
  });
  if (!response.ok) {
    let message = `render failed with status ${response.status}`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // The body is not JSON; keep the status message.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
}

export async function embedLibraryImages(
  document: GraphicsDocument,
  options: Pick<PngExportOptions, "mediaLibrary" | "maxLibraryImageBytes" | "encodeLibraryImage">,
): Promise<GraphicsDocument> {
  const libraryAssets = new Map(
    (document.assets ?? [])
      .filter(
        asset =>
          asset.metadata?.source === "media-library" &&
          typeof asset.metadata.mediaLibraryAssetId === "string",
      )
      .map(asset => [asset.id, asset]),
  );
  const libraryLayers = document.layers.filter(layer => {
    if (layer.type !== "image" || layer.src?.startsWith("data:")) return false;
    return Boolean(
      (layer.assetId && libraryAssets.has(layer.assetId)) ||
      [...libraryAssets.values()].some(asset => asset.url === layer.src),
    );
  });
  if (!libraryLayers.length) return document;
  if (!options.mediaLibrary) {
    throw new Error("The media library is unavailable. Reconnect it before exporting library images.");
  }

  const maxBytes = options.maxLibraryImageBytes ?? DEFAULT_MAX_LIBRARY_IMAGE_BYTES;
  const encode = options.encodeLibraryImage ?? browserEncodeLibraryImage;
  const blobs = new Map<string, Promise<Blob>>();
  const encoded = new Map<string, Promise<string>>();
  const layerSources = new Map<string, string>();

  for (const layer of libraryLayers) {
    const asset =
      (layer.assetId ? libraryAssets.get(layer.assetId) : undefined) ??
      [...libraryAssets.values()].find(candidate => candidate.url === layer.src);
    const libraryId = asset?.metadata?.mediaLibraryAssetId;
    if (!asset || typeof libraryId !== "string") continue;

    let blob = blobs.get(libraryId);
    if (!blob) {
      blob = options.mediaLibrary.fetchAsset(libraryId);
      blobs.set(libraryId, blob);
    }
    const key = `${libraryId}:${Math.max(1, layer.width)}x${Math.max(1, layer.height)}`;
    let dataUrl = encoded.get(key);
    if (!dataUrl) {
      dataUrl = blob.then(image =>
        encode(
          image,
          {
            width: Math.min(document.width, Math.max(1, Math.round(layer.width))),
            height: Math.min(document.height, Math.max(1, Math.round(layer.height))),
          },
          maxBytes,
        ),
      );
      encoded.set(key, dataUrl);
    }
    layerSources.set(layer.id, await dataUrl);
  }

  return {
    ...document,
    layers: document.layers.map(layer => {
      const src = layerSources.get(layer.id);
      return src ? { ...layer, src } : layer;
    }),
    assets: document.assets?.map(asset => {
      const source = [...libraryAssets.entries()].find(([id]) => id === asset.id)?.[0];
      if (!source) return asset;
      const dataUrl = [...libraryLayers]
        .map(layer => {
          const matches = layer.assetId === asset.id || layer.src === asset.url;
          return matches ? layerSources.get(layer.id) : undefined;
        })
        .find(Boolean);
      return dataUrl ? { ...asset, url: dataUrl } : asset;
    }),
  };
}

async function browserEncodeLibraryImage(
  blob: Blob,
  dimensions: { width: number; height: number },
  maxBytes: number,
): Promise<string> {
  if (typeof document === "undefined") {
    throw new Error("Library image encoding requires a browser canvas.");
  }
  const objectUrl = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = objectUrl;
    await image.decode();
    let scale = Math.min(
      1,
      dimensions.width / Math.max(1, image.naturalWidth),
      dimensions.height / Math.max(1, image.naturalHeight),
    );
    if (scale <= 0) scale = 1;

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The browser could not create an image canvas.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const encoded = await canvasToBlob(canvas, Math.max(0.5, 0.92 - attempt * 0.07));
      if (encoded.size <= maxBytes) return blobToDataUrl(encoded);
      scale *= 0.75;
    }
    throw new Error(`A media image could not be reduced below ${maxBytes} bytes.`);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error("The browser could not encode the image."))),
      "image/webp",
      quality,
    );
  });
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
}
