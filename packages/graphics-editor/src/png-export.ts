import type { GraphicsDocument } from "./types";
import type { MediaLibrary } from "./media-library";

const DEFAULT_MAX_LIBRARY_IMAGE_BYTES = 5_000_000;
const SCREEN_DPI = 96;

export type RasterExportFormat = "png" | "jpeg" | "webp";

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
  /** Raster encoding. PNG remains the default for backward compatibility. */
  format?: RasterExportFormat;
  /** JPEG/WebP encoder quality, from 1 to 100. */
  quality?: number;
  /** Physical output scale. Mutually exclusive with `dpi`. */
  scale?: number;
  /** Output DPI. Converted to a scale using the browser's 96 CSS pixels per inch. */
  dpi?: number;
}

export interface PngExportOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  mediaLibrary?: MediaLibrary;
  maxLibraryImageBytes?: number;
  encodeLibraryImage?: LibraryImageEncoder;
}

export function rasterScale(request: Pick<PngExportRequest, "scale" | "dpi">): number {
  if (request.scale !== undefined && request.dpi !== undefined) {
    throw new TypeError("Provide either scale or dpi, not both.");
  }
  const scale = request.scale ?? (request.dpi === undefined ? 1 : request.dpi / SCREEN_DPI);
  if (!Number.isFinite(scale) || scale <= 0) throw new TypeError("Raster scale must be positive.");
  return scale;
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
  const scale = rasterScale(request);
  const document = await embedLibraryImages(request.document, options, scale);
  const base = parseServiceUrl(serviceUrl);
  const doFetch = options.fetch ?? globalThis.fetch;
  const endpoint = new URL("render", base.href.endsWith("/") ? base.href : `${base.href}/`);
  const body: Record<string, unknown> = { document, values: request.values ?? {} };
  if (request.format !== undefined) body.format = request.format;
  if (request.quality !== undefined) body.quality = request.quality;
  if (request.scale !== undefined) body.scale = request.scale;
  if (request.dpi !== undefined) body.dpi = request.dpi;
  const response = await doFetch(endpoint.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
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
  const format = request.format ?? "png";
  const mimeType = format === "jpeg" ? "image/jpeg" : `image/${format}`;
  return blob.type === mimeType ? blob : new Blob([blob], { type: mimeType });
}

export async function embedLibraryImages(
  document: GraphicsDocument,
  options: Pick<PngExportOptions, "mediaLibrary" | "maxLibraryImageBytes" | "encodeLibraryImage">,
  scale = 1,
): Promise<GraphicsDocument> {
  if (!Number.isFinite(scale) || scale <= 0) throw new TypeError("Raster scale must be positive.");
  const libraryAssets = new Map(
    (document.assets ?? [])
      .filter(
        asset =>
          asset.metadata?.source === "media-library" &&
          typeof asset.metadata.mediaLibraryAssetId === "string",
      )
      .map(asset => [asset.id, asset]),
  );
  const textureAssetIds = new Set(
    (document.worlds3d ?? [])
      .flatMap(world => [
        ...(world.materials ?? []).flatMap(material => [
          material.textureAssetId,
          material.normalAssetId,
          material.roughnessAssetId,
          material.emissiveAssetId,
        ]),
        ...world.meshes.flatMap(mesh =>
          mesh.material
            ? [
                mesh.material.textureAssetId,
                mesh.material.normalAssetId,
                mesh.material.roughnessAssetId,
                mesh.material.emissiveAssetId,
              ]
            : [],
        ),
      ])
      .filter((id): id is string => Boolean(id)),
  );
  const libraryLayers = document.layers.filter(layer => {
    if (layer.type !== "image" || layer.src?.startsWith("data:")) return false;
    return Boolean(
      (layer.assetId && libraryAssets.has(layer.assetId)) ||
      [...libraryAssets.values()].some(asset => asset.url === layer.src),
    );
  });
  const textureAssets = [...textureAssetIds]
    .map(id => libraryAssets.get(id))
    .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset));
  if (!libraryLayers.length && !textureAssets.length) return document;
  if (!options.mediaLibrary) {
    throw new Error("The media library is unavailable. Reconnect it before exporting library images.");
  }

  const maxBytes = options.maxLibraryImageBytes ?? DEFAULT_MAX_LIBRARY_IMAGE_BYTES;
  const encode = options.encodeLibraryImage ?? browserEncodeLibraryImage;
  const blobs = new Map<string, Promise<Blob>>();
  const encoded = new Map<string, Promise<string>>();
  const layerSources = new Map<string, string>();
  const assetSources = new Map<string, string>();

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
    const scaledWidth = Math.max(1, Math.round(layer.width * scale));
    const scaledHeight = Math.max(1, Math.round(layer.height * scale));
    const key = `${libraryId}:${scaledWidth}x${scaledHeight}`;
    let dataUrl = encoded.get(key);
    if (!dataUrl) {
      dataUrl = blob.then(image =>
        encode(
          image,
          {
            width: Math.min(Math.max(1, Math.round(document.width * scale)), scaledWidth),
            height: Math.min(Math.max(1, Math.round(document.height * scale)), scaledHeight),
          },
          maxBytes,
        ),
      );
      encoded.set(key, dataUrl);
    }
    layerSources.set(layer.id, await dataUrl);
  }
  const max3DSize = Math.max(
    1,
    ...(document.views3d?.flatMap(view => {
      const settings = view.renderSettings;
      const width =
        settings?.resolutionMode === "custom"
          ? (settings.resolutionWidth ?? view.width)
          : view.width * (settings?.resolutionScale ?? 1);
      const height =
        settings?.resolutionMode === "custom"
          ? (settings.resolutionHeight ?? view.height)
          : view.height * (settings?.resolutionScale ?? 1);
      const pixelRatio = Math.max(0.25, Math.min(2, settings?.maxPixelRatio ?? 2));
      return [Math.round(width * scale * pixelRatio), Math.round(height * scale * pixelRatio)];
    }) ?? [1]),
  );
  for (const asset of textureAssets) {
    const libraryId = asset.metadata?.mediaLibraryAssetId;
    if (typeof libraryId !== "string") continue;
    let blob = blobs.get(libraryId);
    if (!blob) {
      blob = options.mediaLibrary.fetchAsset(libraryId);
      blobs.set(libraryId, blob);
    }
    const key = `${libraryId}:${max3DSize}x${max3DSize}`;
    let dataUrl = encoded.get(key);
    if (!dataUrl) {
      dataUrl = blob.then(image => encode(image, { width: max3DSize, height: max3DSize }, maxBytes));
      encoded.set(key, dataUrl);
    }
    assetSources.set(asset.id, await dataUrl);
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
      const dataUrl =
        assetSources.get(asset.id) ??
        [...libraryLayers]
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
