import { describe, expect, it, vi } from "vitest";
import {
  brandFontCss,
  createMediaLibraryClient,
  mediaLibraryAssetToGraphicsAsset,
  parseMediaLibraryUrl,
  resolveBrandFontFamilies,
  resolveBrandFontFamily,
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

  it("uploads an asset as multipart data with the person's bearer token", async () => {
    const fetchMock = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      const form = init?.body;
      expect(form).toBeInstanceOf(FormData);
      expect((form as FormData).get("title")).toBe("Choir portrait");
      expect((form as FormData).get("kind")).toBe("photo");
      expect((form as FormData).get("collectionId")).toBe("choir");
      expect((form as FormData).getAll("tags")).toEqual(["choir", "sunday"]);
      const uploaded = (form as FormData).get("file") as File;
      expect(uploaded.name).toBe("choir.png");
      expect(uploaded.type).toBe("image/png");
      expect(init?.headers).toEqual({
        Accept: "application/json",
        Authorization: "Bearer person-token",
      });
      return json(asset);
    });
    const fetcher = fetchMock as unknown as typeof fetch;
    const client = createMediaLibraryClient({
      baseUrl: "https://library.example.test/tenant",
      getAccessToken: () => "person-token",
      fetch: fetcher,
    });

    const uploaded = await client.uploadAsset(new Blob(["png"], { type: "image/png" }), {
      title: "Choir portrait",
      fileName: "choir.png",
      kind: "photo",
      collectionId: "choir",
      tags: ["choir", "sunday"],
    });

    expect(uploaded.id).toBe("asset-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://library.example.test/tenant/api/v1/assets");
    expect(init?.method).toBe("POST");
  });

  it.each([
    [401, "authentication expired"],
    [403, "Permission denied"],
    [503, "service is unavailable"],
  ])("reports clear upload errors for status %i", async (status, expected) => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ message: "denied" }), { status }));
    const client = createMediaLibraryClient({
      baseUrl: "https://library.example.test",
      getAccessToken: () => "person-token",
      fetch: fetcher as unknown as typeof fetch,
    });

    await expect(
      client.uploadAsset({
        file: new Blob(["png"], { type: "image/png" }),
        fileName: "image.png",
      }),
    ).rejects.toThrow(expected);
  });

  it("resolves de-duplicated brand font families and CSS variables by role", () => {
    const kit = {
      id: "brand",
      name: "Parish",
      primaryColors: ["#123456"],
      assets: [],
      fonts: [
        { name: "Martti Display", family: "Martti", style: "display" },
        { name: "Martti Body", family: "Martti", style: "body" },
        { name: "Aptos Body", family: "Aptos", style: "caption" },
      ],
    };

    expect(resolveBrandFontFamilies(kit)).toEqual(["Martti", "Aptos"]);
    expect(resolveBrandFontFamily(kit, "BODY")).toBe("Martti");
    expect(resolveBrandFontFamily(kit, "missing")).toBeUndefined();
    expect(brandFontCss(kit)).toContain('--brand-font-1: "Martti", sans-serif;');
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

  it("fetches authenticated preview URLs and falls back to fileUrl when originalDownloadUrl is unreachable", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview-1");
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      const href = String(url);
      if (href.endsWith("/api/v1/assets/asset-1")) {
        expect(init?.headers).toEqual({
          Accept: "application/json",
          Authorization: "Bearer person-token",
        });
        return json({
          ...asset,
          originalDownloadUrl: "http://s3.shared.local:7070/bucket/original.png",
          fileUrl: "/api/v1/assets/asset-1/file",
        });
      }
      if (href.startsWith("http://s3.shared.local:7070/")) {
        throw new TypeError("Failed to fetch");
      }
      if (href === "https://library.example.test/api/v1/assets/asset-1/file") {
        expect(init?.headers).toEqual({ Authorization: "Bearer person-token" });
        return new Response(new Blob(["png-bytes"], { type: "image/png" }), { status: 200 });
      }
      if (href === "https://library.example.test/api/v1/assets/asset-1/preview") {
        expect(init?.headers).toEqual({ Authorization: "Bearer person-token" });
        return new Response(new Blob(["thumb-bytes"], { type: "image/webp" }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    try {
      const client = createMediaLibraryClient({
        baseUrl: "https://library.example.test",
        getAccessToken: () => "person-token",
        fetch: fetcher,
      });

      const previewObjectUrl = await client.fetchPreviewUrl?.(asset);
      expect(previewObjectUrl).toBe("blob:preview-1");

      const downloaded = await client.fetchAsset("asset-1");
      expect(await downloaded.text()).toBe("png-bytes");
    } finally {
      createObjectUrlSpy.mockRestore();
    }
  });
});
