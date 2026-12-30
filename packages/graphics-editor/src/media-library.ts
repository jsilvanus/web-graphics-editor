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
  format: "svg" | "png" | "jpeg" | "webp" | "wegra";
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
  fileUrl?: string;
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
  cssUrl?: string;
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

export interface MediaLibraryAssetUploadMetadata {
  fileName?: string;
  title?: string;
  description?: string;
  kind?: MediaLibraryAsset["kind"];
  tags?: string[];
  collectionId?: string;
  isBrandAsset?: boolean;
  photographer?: string;
}

export interface MediaLibraryAssetUploadRequest extends MediaLibraryAssetUploadMetadata {
  file: Blob;
}

export interface MediaLibrary {
  toGraphicsAsset(asset: MediaLibraryAsset): GraphicsAsset;
  getBrandKit(): Promise<MediaLibraryBrandKit>;
  listAssets(query?: MediaLibraryAssetQuery): Promise<MediaLibraryAssetPage>;
  getAsset(id: string): Promise<MediaLibraryAsset>;
  getCollections(): Promise<MediaLibraryCollection[]>;
  fetchAsset(id: string): Promise<Blob>;
  fetchPreviewUrl?(asset: MediaLibraryAsset): Promise<string | undefined>;
  uploadAsset?(file: Blob, metadata?: MediaLibraryAssetUploadMetadata): Promise<MediaLibraryAsset>;
  uploadAsset?(request: MediaLibraryAssetUploadRequest): Promise<MediaLibraryAsset>;
}

export interface MediaLibraryClient extends MediaLibrary {
  uploadAsset(file: Blob, metadata?: MediaLibraryAssetUploadMetadata): Promise<MediaLibraryAsset>;
  uploadAsset(request: MediaLibraryAssetUploadRequest): Promise<MediaLibraryAsset>;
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

export function createMediaLibraryClient(options: MediaLibraryClientOptions): MediaLibraryClient {
  const base = parseMediaLibraryUrl(options.baseUrl);
  const doFetch = options.fetch ?? globalThis.fetch;

  const endpoint = (path: string) => {
    const root = base.href.endsWith("/") ? base.href : `${base.href}/`;
    return new URL(path.replace(/^\//, ""), root);
  };

  const accessToken = async () => {
    const accessToken = await options.getAccessToken();
    if (!accessToken) throw new Error("The media library requires a signed-in Tunnus account.");
    return accessToken;
  };

  const request = async <T>(path: string): Promise<T> => {
    const token = await accessToken();
    let response: Response;
    try {
      response = await doFetch(endpoint(path), {
        credentials: "omit",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
    } catch (error) {
      throw new Error(
        `The media library is unreachable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      await throwRequestError(response);
    }
    return (await response.json()) as T;
  };

  const getAsset = (id: string) => request<MediaLibraryAsset>(`api/v1/assets/${encodeURIComponent(id)}`);
  const uploadAsset = async (
    fileOrRequest: Blob | MediaLibraryAssetUploadRequest,
    metadata: MediaLibraryAssetUploadMetadata = {},
  ): Promise<MediaLibraryAsset> => {
    const input: MediaLibraryAssetUploadRequest =
      fileOrRequest instanceof Blob ? { file: fileOrRequest, ...metadata } : fileOrRequest;
    if (input.file.size === 0) throw new Error("The media library cannot upload an empty file.");

    const token = await accessToken();
    const form = new FormData();
    form.append(
      "file",
      input.file,
      input.fileName ?? ("name" in input.file ? String(input.file.name) : undefined) ?? "upload",
    );
    appendFormValue(form, "title", input.title);
    appendFormValue(form, "description", input.description);
    appendFormValue(form, "kind", input.kind);
    appendFormValue(form, "collectionId", input.collectionId);
    appendFormValue(form, "photographer", input.photographer);
    if (input.isBrandAsset !== undefined) form.append("isBrandAsset", String(input.isBrandAsset));
    if (input.tags?.length) for (const tag of input.tags) form.append("tags", tag);

    let response: Response;
    try {
      response = await doFetch(endpoint("api/v1/assets"), {
        method: "POST",
        credentials: "omit",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: form,
      });
    } catch (error) {
      throw new Error(
        `The media upload could not reach the media library: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    if (!response.ok) await throwRequestError(response, true);
    return (await response.json()) as MediaLibraryAsset;
  };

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
    uploadAsset,
    fetchPreviewUrl: async asset => {
      if (!asset.previewUrl) return undefined;
      const token = await accessToken();
      const target = endpoint(asset.previewUrl);
      const response = await doFetch(target, {
        credentials: "omit",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return undefined;
      const blob = await response.blob();
      return URL.createObjectURL(blob);
    },
    fetchAsset: async id => {
      const asset = await getAsset(id);
      const fetchWithAuth = async (pathOrUrl: string) => {
        const token = await accessToken();
        return doFetch(endpoint(pathOrUrl), {
          credentials: "omit",
          headers: { Authorization: `Bearer ${token}` },
        });
      };

      if (asset.originalDownloadUrl) {
        try {
          const response = await doFetch(asset.originalDownloadUrl, { credentials: "omit" });
          if (response.ok) return response.blob();
          if (!asset.fileUrl) {
            throw new Error(`The media image could not be downloaded (status ${response.status}).`);
          }
        } catch (error) {
          if (!asset.fileUrl) {
            throw new Error(
              `The media image could not be downloaded: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }

      if (asset.fileUrl) {
        let response: Response;
        try {
          response = await fetchWithAuth(asset.fileUrl);
        } catch (error) {
          throw new Error(
            `The media image could not be downloaded: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        if (!response.ok) {
          throw new Error(`The media image could not be downloaded (status ${response.status}).`);
        }
        return response.blob();
      }

      throw new Error(`The media library did not provide a download URL for asset ${id}.`);
    },
  };

  async function requestAtUrl<T>(url: URL): Promise<T> {
    const token = await accessToken();
    let response: Response;
    try {
      response = await doFetch(url, {
        credentials: "omit",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
    } catch (error) {
      throw new Error(
        `The media library is unreachable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      await throwRequestError(response);
    }
    return (await response.json()) as T;
  }
}

function appendFormValue(form: FormData, name: string, value: string | undefined) {
  if (value !== undefined && value !== "") form.append(name, value);
}

async function throwRequestError(response: Response, upload = false): Promise<never> {
  const fallback = `${upload ? "media library upload" : "media library request"} failed with status ${
    response.status
  }`;
  let message = fallback;
  try {
    const body = (await response.json()) as { message?: unknown; error?: unknown };
    if (typeof body.message === "string") message = body.message;
    else if (typeof body.error === "string") message = body.error;
  } catch {
    // Keep a clear status-based message when the response is not JSON.
  }

  if (response.status === 401) {
    message = `Media library authentication expired or is invalid (status 401): ${message}`;
  } else if (response.status === 403) {
    message = `Permission denied by the media library (status 403): ${message}`;
  } else if (response.status >= 500) {
    message = `The media library service is unavailable (status ${response.status}): ${message}`;
  }
  throw new MediaLibraryRequestError(response.status, message);
}

export function resolveBrandFontFamilies(brandKit: MediaLibraryBrandKit): string[] {
  return [...new Set(brandKit.fonts.map(font => font.family.trim()).filter(Boolean))];
}

export const resolveMediaLibraryBrandFontFamilies = resolveBrandFontFamilies;

export function resolveBrandFontFamily(brandKit: MediaLibraryBrandKit, style: string): string | undefined {
  const normalisedStyle = style.trim().toLocaleLowerCase();
  return brandKit.fonts.find(font => font.style.trim().toLocaleLowerCase() === normalisedStyle)?.family;
}

export function brandFontCss(brandKit: MediaLibraryBrandKit): string {
  const declarations = resolveBrandFontFamilies(brandKit).map((family, index) => {
    const escaped = family.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
    return `--brand-font-${index + 1}: "${escaped}", sans-serif;`;
  });
  return declarations.join("\n");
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
