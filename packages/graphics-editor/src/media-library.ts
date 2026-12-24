import type { GraphicsAsset } from "./types";

export type MediaLibraryStatus = "loading" | "available" | "unavailable";

export interface MediaLibraryAssetVariant {
  id?: string;
  variantType: string;
  format: string;
  width: number;
  height: number;
  fileSizeBytes: string;
  s3Key?: string;
  url?: string;
}

export interface MediaLibraryAsset {
  id: string;
  orgId?: string;
  uploaderId?: string;
  title: string;
  description?: string;
  format: "svg" | "png" | "jpeg" | "webp";
  kind: "logo" | "symbol" | "graphic" | "photo" | "badge";
  mimeType: string;
  fileName: string;
  fileSizeBytes: string;
  width?: number;
  height?: number;
  dominantColors?: string[];
  aspectRatio?: string;
  isBrandAsset: boolean;
  isPersonal?: boolean;
  personalGroupId?: string;
  photographer?: string;
  sequenceNumber?: string;
  tags: string[];
  status: string;
  createdAt: string;
  updatedAt?: string;
  previewUrl?: string;
  originalDownloadUrl?: string;
  variants?: MediaLibraryAssetVariant[];
  variantUrls?: Array<{
    type: string;
    format: string;
    width: number;
    height: number;
    url: string;
  }>;
}

export interface MediaLibraryBrandFont {
  name: string;
  family: string;
  style: string;
}

export interface MediaLibraryBrandKit {
  id: string;
  name: string;
  primaryColors: string[];
  fonts: MediaLibraryBrandFont[];
  guidelines?: string;
  assets?: MediaLibraryAsset[];
}

export interface MediaLibraryCollection {
  id: string;
  name: string;
  type: string;
  description?: string | null;
  ownerId?: string | null;
  ownerName?: string | null;
  ownerSub?: string | null;
  isPrivate?: boolean;
  assetCount?: number;
  createdAt?: string;
}

export interface MediaLibraryAssetPage {
  items: MediaLibraryAsset[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface MediaLibraryAssetQuery {
  search?: string;
  kind?: string;
  format?: string;
  isBrandAsset?: boolean;
  collectionId?: string;
  page?: number;
  limit?: number;
}

export interface MediaLibrary {
  toGraphicsAsset(asset: MediaLibraryAsset): GraphicsAsset;
  getBrandKit(): Promise<MediaLibraryBrandKit>;
  listAssets(query?: MediaLibraryAssetQuery): Promise<MediaLibraryAssetPage>;
  getAsset(id: string): Promise<MediaLibraryAsset>;
  getCollections(): Promise<MediaLibraryCollection[]>;
  fetchAsset(id: string): Promise<Blob>;
}

export interface MediaLibraryClientOptions {
  baseUrl: string;
  getAccessToken: () => string | undefined | Promise<string | undefined>;
  fetch?: typeof fetch;
}

export class MediaLibraryRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "MediaLibraryRequestError";
  }
}

export function parseMediaLibraryUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new TypeError("media library URL must be an absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("media library URL must use http or https");
  }
  return url;
}

export function createMediaLibraryClient(options: MediaLibraryClientOptions): MediaLibrary {
  const base = parseMediaLibraryUrl(options.baseUrl);
  const doFetch = options.fetch ?? globalThis.fetch;

  const endpoint = (path: string) => {
    const root = base.href.endsWith("/") ? base.href : `${base.href}/`;
    return new URL(path.replace(/^\//, ""), root);
  };

  const request = async <T>(path: string): Promise<T> => {
    const accessToken = await options.getAccessToken();
    if (!accessToken) throw new Error("The media library requires a signed-in Tunnus account.");
    let response: Response;
    try {
      response = await doFetch(endpoint(path), {
        credentials: "omit",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch (error) {
      throw new Error(
        `The media library is unreachable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      let message = `media library request failed with status ${response.status}`;
      try {
        const body = (await response.json()) as { message?: unknown; error?: unknown };
        if (typeof body.message === "string") message = body.message;
        else if (typeof body.error === "string") message = body.error;
      } catch {
        // Keep the status message when the response is not JSON.
      }
      throw new MediaLibraryRequestError(response.status, message);
    }
    return (await response.json()) as T;
  };

  const getAsset = (id: string) => request<MediaLibraryAsset>(`api/v1/assets/${encodeURIComponent(id)}`);

  return {
    toGraphicsAsset: asset => mediaLibraryAssetToGraphicsAsset(asset, options.baseUrl),
    getBrandKit: () => request<MediaLibraryBrandKit>("api/v1/brand-kit"),
    listAssets: async query => {
      const url = endpoint("api/v1/assets");
      if (query) {
        for (const [key, value] of Object.entries(query)) {
          if (value !== undefined) url.searchParams.set(key, String(value));
        }
      }
      return requestAtUrl<MediaLibraryAssetPage>(url);
    },
    getAsset,
    getCollections: () => request<MediaLibraryCollection[]>("api/v1/collections"),
    fetchAsset: async id => {
      const asset = await getAsset(id);
      if (!asset.originalDownloadUrl) {
        throw new Error(`The media library did not provide a download URL for asset ${id}.`);
      }
      let response: Response;
      try {
        response = await doFetch(asset.originalDownloadUrl, { credentials: "omit" });
      } catch (error) {
        throw new Error(
          `The media image could not be downloaded: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (!response.ok) {
        throw new Error(`The media image could not be downloaded (status ${response.status}).`);
      }
      return response.blob();
    },
  };

  async function requestAtUrl<T>(url: URL): Promise<T> {
    const accessToken = await options.getAccessToken();
    if (!accessToken) throw new Error("The media library requires a signed-in Tunnus account.");
    let response: Response;
    try {
      response = await doFetch(url, {
        credentials: "omit",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch (error) {
      throw new Error(
        `The media library is unreachable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      throw new MediaLibraryRequestError(
        response.status,
        `media library request failed with status ${response.status}`,
      );
    }
    return (await response.json()) as T;
  }
}

export function mediaLibraryAssetToGraphicsAsset(asset: MediaLibraryAsset, baseUrl: string): GraphicsAsset {
  const address = asset.originalDownloadUrl ?? asset.previewUrl;
  return {
    id: `media-library:${asset.id}`,
    name: asset.title,
    // The list endpoint intentionally omits URLs for SVG masters. Resolve the
    // authenticated detail response when the asset is selected.
    url: address ? new URL(address, parseMediaLibraryUrl(baseUrl)).href : "",
    type: "image",
    mimeType: asset.mimeType,
    size: Number(asset.fileSizeBytes),
    metadata: {
      source: "media-library",
      mediaLibraryAssetId: asset.id,
      format: asset.format,
      kind: asset.kind,
    },
  };
}

export function isMediaLibraryAsset(asset: GraphicsAsset): boolean {
  return asset.metadata?.source === "media-library";
}
