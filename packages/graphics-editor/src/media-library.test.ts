import { describe, expect, it, vi } from "vitest";
import {
  createMediaLibraryClient,
  mediaLibraryAssetToGraphicsAsset,
  parseMediaLibraryUrl,
} from "./media-library";

const asset = {
  id: "asset-1",
  title: "Parish mark",
  format: "png" as const,
  kind: "logo" as const,
  mimeType: "image/png",
  fileName: "mark.png",
  fileSizeBytes: "24",
  isBrandAsset: true,
  tags: [],
  status: "published",
  createdAt: "2026-01-01T00:00:00.000Z",
  previewUrl: "/api/v1/assets/asset-1/preview",
};

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });
}

describe("media library client", () => {
  it("reads the brand kit, assets and collections with only the person's bearer token", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("brand-kit")) return json({ id: "brand", assets: [asset] });
      if (String(url).includes("collections")) return json([]);
      return json({
        items: [asset],
        pagination: { page: 1, limit: 24, totalItems: 1, totalPages: 1 },
      });
    }) as unknown as typeof fetch;
    const client = createMediaLibraryClient({
      baseUrl: "https://library.example.test/tenant",
      getAccessToken: () => "person-token",
      fetch: fetcher,
    });

    await client.getBrandKit();
    await client.listAssets({ search: "mark", page: 2 });
    await client.getCollections();

    expect(calls.map(call => call.url)).toEqual([
      "https://library.example.test/tenant/api/v1/brand-kit",
      "https://library.example.test/tenant/api/v1/assets?search=mark&page=2",
      "https://library.example.test/tenant/api/v1/collections",
    ]);
    for (const call of calls) {
      expect(call.init?.credentials).toBe("omit");
      expect(call.init?.body).toBeUndefined();
      expect(call.init?.headers).toEqual({
        Accept: "application/json",
        Authorization: "Bearer person-token",
      });
    }
  });

  it("refuses unauthenticated library reads without sending a request", async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    const client = createMediaLibraryClient({
      baseUrl: "https://library.example.test",
      getAccessToken: () => undefined,
      fetch: fetcher,
    });
    await expect(client.listAssets()).rejects.toThrow("signed-in Tunnus");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("maps real library asset fields into an editor asset", () => {
    const mapped = mediaLibraryAssetToGraphicsAsset(asset, "https://library.example.test");
    expect(mapped).toMatchObject({
      id: "media-library:asset-1",
      name: "Parish mark",
      type: "image",
      url: "https://library.example.test/api/v1/assets/asset-1/preview",
      metadata: { source: "media-library", mediaLibraryAssetId: "asset-1" },
    });
  });

  it("keeps SVG list entries with no preview URL selectable for later detail resolution", () => {
    const mapped = mediaLibraryAssetToGraphicsAsset(
      { ...asset, id: "svg", format: "svg", previewUrl: undefined },
      "https://library.example.test",
    );
    expect(mapped).toMatchObject({
      id: "media-library:svg",
      url: "",
      metadata: { mediaLibraryAssetId: "svg", format: "svg" },
    });
  });

  it("rejects relative and non-http library addresses", () => {
    expect(() => parseMediaLibraryUrl("/api")).toThrow(TypeError);
    expect(() => parseMediaLibraryUrl("file:///tmp/library")).toThrow("http or https");
  });
});
