import type {
  GraphicsAsset,
  MediaLibrary,
  MediaLibraryAsset,
  MediaLibraryAssetPage,
} from "@jsilvanus/graphics-editor";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#16324f"/><circle cx="500" cy="85" r="45" fill="#ffd166"/><path d="M0 310 170 145 300 270 410 180 640 330v30H0z" fill="#2a9d8f"/></svg>`;
const imageUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export const demoAsset: MediaLibraryAsset = {
  id: "demo-landscape",
  title: "Demo landscape",
  format: "svg",
  kind: "graphic",
  mimeType: "image/svg+xml",
  fileName: "demo-landscape.svg",
  fileSizeBytes: String(new TextEncoder().encode(svg).byteLength),
  width: 640,
  height: 360,
  isBrandAsset: true,
  tags: ["demo"],
  status: "published",
  createdAt: "2026-01-01T00:00:00.000Z",
  previewUrl: imageUrl,
  originalDownloadUrl: imageUrl,
};

function graphicsAsset(asset: MediaLibraryAsset): GraphicsAsset {
  return {
    id: `media-library:${asset.id}`,
    name: asset.title,
    url: asset.originalDownloadUrl ?? asset.previewUrl ?? "",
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

function page(): MediaLibraryAssetPage {
  return {
    items: [demoAsset],
    pagination: { page: 1, limit: 24, totalItems: 1, totalPages: 1 },
  };
}

export const demoMediaLibrary: MediaLibrary = {
  toGraphicsAsset: graphicsAsset,
  getBrandKit: async () => ({
    id: "demo-brand",
    name: "Demo brand",
    primaryColors: ["#16324f", "#ffd166", "#2a9d8f"],
    fonts: [],
    assets: [demoAsset],
  }),
  listAssets: async () => page(),
  getAsset: async id => {
    if (id !== demoAsset.id) throw new Error("Demo asset not found.");
    return demoAsset;
  },
  getCollections: async () => [
    {
      id: "demo-collection",
      name: "Demo collection",
      type: "curated",
      assetCount: 1,
    },
  ],
  fetchAsset: async id => {
    if (id !== demoAsset.id) throw new Error("Demo asset not found.");
    return fetch(imageUrl).then(response => response.blob());
  },
};

export const unavailableDemoMediaLibrary: MediaLibrary = {
  ...demoMediaLibrary,
  listAssets: async () => {
    throw new Error("Mock media library unavailable.");
  },
};

export async function uploadDemoImage(file: File): Promise<GraphicsAsset> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(reader.error ?? new Error("Could not read image.")));
    reader.readAsDataURL(file);
  });
  return {
    id: `upload:${Date.now()}:${file.name}`,
    name: file.name,
    url,
    type: "image",
    mimeType: file.type,
    size: file.size,
  };
}
