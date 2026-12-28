import { describe, expect, it, vi } from "vitest";
import { parseServiceUrl, requestPngExport } from "./png-export";
import { baseDocument } from "./test-fixtures";
import type { GraphicsAsset, GraphicsDocument } from "./types";
import type { MediaLibrary } from "./media-library";

const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

function fakeFetch(respond: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond(url, init);
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe("parseServiceUrl", () => {
  it("accepts http and https absolute URLs", () => {
    expect(parseServiceUrl("https://render.example.org/").protocol).toBe("https:");
    expect(parseServiceUrl("http://localhost:3420").protocol).toBe("http:");
  });

  it("refuses relative URLs and other schemes", () => {
    expect(() => parseServiceUrl("/render")).toThrow(TypeError);
    expect(() => parseServiceUrl("file:///etc/passwd")).toThrow(TypeError);
  });
});

describe("requestPngExport", () => {
  it("posts the document and values to /render and returns a PNG blob", async () => {
    const { fn, calls } = fakeFetch(
      () => new Response(pngBytes, { status: 200, headers: { "content-type": "image/png" } }),
    );
    const doc = baseDocument();
    const blob = await requestPngExport(
      "http://render.test",
      { document: doc, values: { Title: "Ann" } },
      { fetch: fn },
    );
    expect(blob.type).toBe("image/png");
    expect(calls[0]!.url).toBe("http://render.test/render");
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ document: doc, values: { Title: "Ann" } });
  });

  it("keeps the base path when the service is mounted under one", async () => {
    const { fn, calls } = fakeFetch(() => new Response(pngBytes, { status: 200 }));
    await requestPngExport("https://host.test/graphics", { document: baseDocument() }, { fetch: fn });
    expect(calls[0]!.url).toBe("https://host.test/graphics/render");
  });

  it("passes raster format, quality and scale and returns its MIME type", async () => {
    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const { fn, calls } = fakeFetch(
      () => new Response(webpBytes, { status: 200, headers: { "content-type": "image/webp" } }),
    );
    const blob = await requestPngExport(
      "http://render.test",
      {
        document: baseDocument(),
        format: "webp",
        quality: 80,
        scale: 2,
      },
      { fetch: fn },
    );
    expect(blob.type).toBe("image/webp");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      document: baseDocument(),
      values: {},
      format: "webp",
      quality: 80,
      scale: 2,
    });
  });

  it("throws the service's error message on failure", async () => {
    const { fn } = fakeFetch(
      () => new Response(JSON.stringify({ error: "request body too large" }), { status: 413 }),
    );
    await expect(
      requestPngExport("http://render.test", { document: baseDocument() }, { fetch: fn }),
    ).rejects.toThrow("request body too large");
  });

  it("falls back to the status when the failure body is not JSON", async () => {
    const { fn } = fakeFetch(() => new Response("oops", { status: 502 }));
    await expect(
      requestPngExport("http://render.test", { document: baseDocument() }, { fetch: fn }),
    ).rejects.toThrow("status 502");
  });

  it("fetches a library image and sends it as a scaled data URL", async () => {
    const image = new Blob([new Uint8Array(20)], { type: "image/png" });
    const asset: GraphicsAsset = {
      id: "media-library:large-photo",
      name: "Large photo",
      type: "image",
      url: "https://library.example.test/expired-presigned-url",
      metadata: { source: "media-library", mediaLibraryAssetId: "large-photo" },
    };
    const document: GraphicsDocument = {
      ...baseDocument(),
      width: 320,
      height: 180,
      assets: [asset],
      layers: [
        {
          id: "photo",
          type: "image",
          x: 0,
          y: 0,
          width: 120,
          height: 80,
          assetId: asset.id,
          src: asset.url,
        },
      ],
    };
    const mediaLibrary = {
      fetchAsset: vi.fn(async () => image),
    } as unknown as MediaLibrary;
    const encodeLibraryImage = vi.fn(async (_blob: Blob, dimensions, maxBytes: number) => {
      expect(dimensions).toEqual({ width: 120, height: 80 });
      expect(maxBytes).toBe(10);
      return "data:image/webp;base64,dGlueQ==";
    });
    const { fn, calls } = fakeFetch(
      () => new Response(pngBytes, { status: 200, headers: { "content-type": "image/png" } }),
    );

    await requestPngExport(
      "http://render.test",
      { document },
      {
        fetch: fn,
        mediaLibrary,
        maxLibraryImageBytes: 10,
        encodeLibraryImage,
      },
    );

    expect(mediaLibrary.fetchAsset).toHaveBeenCalledWith("large-photo");
    expect(encodeLibraryImage).toHaveBeenCalledWith(image, { width: 120, height: 80 }, 10);
    const sent = JSON.parse(String(calls[0]!.init.body)) as { document: GraphicsDocument };
    expect(sent.document.layers[0]?.src).toBe("data:image/webp;base64,dGlueQ==");
    expect(sent.document.assets?.[0]?.url).toBe("data:image/webp;base64,dGlueQ==");
  });

  it("scales embedded library-image dimensions for high-DPI output", async () => {
    const image = new Blob([new Uint8Array(20)], { type: "image/png" });
    const document: GraphicsDocument = {
      ...baseDocument(),
      width: 320,
      height: 180,
      assets: [
        {
          id: "photo",
          name: "Photo",
          type: "image",
          url: "https://library.example.test/photo",
          metadata: { source: "media-library", mediaLibraryAssetId: "photo" },
        },
      ],
      layers: [
        {
          id: "photo-layer",
          type: "image",
          x: 0,
          y: 0,
          width: 120,
          height: 80,
          assetId: "photo",
          src: "https://library.example.test/photo",
        },
      ],
    };
    const encodeLibraryImage = vi.fn(async () => "data:image/webp;base64,eA==");
    const { fn } = fakeFetch(() => new Response(pngBytes));
    await requestPngExport(
      "http://render.test",
      { document, dpi: 192 },
      {
        fetch: fn,
        mediaLibrary: {
          fetchAsset: vi.fn(async () => image),
        } as unknown as MediaLibrary,
        encodeLibraryImage,
      },
    );
    expect(encodeLibraryImage).toHaveBeenCalledWith(image, { width: 240, height: 160 }, 5_000_000);
  });

  it("does not send a remote library URL when the library is unavailable", async () => {
    const document: GraphicsDocument = {
      ...baseDocument(),
      assets: [
        {
          id: "media-library:photo",
          name: "Photo",
          type: "image",
          url: "https://library.example.test/private",
          metadata: { source: "media-library", mediaLibraryAssetId: "photo" },
        },
      ],
      layers: [
        {
          id: "photo",
          type: "image",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          assetId: "media-library:photo",
          src: "https://library.example.test/private",
        },
      ],
    };
    const fetcher = vi.fn();
    await expect(requestPngExport("http://render.test", { document }, { fetch: fetcher })).rejects.toThrow(
      "unavailable",
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("embeds media-library textures referenced by 3D worlds", async () => {
    const image = new Blob([new Uint8Array(20)], { type: "image/png" });
    const document: GraphicsDocument = {
      ...baseDocument(),
      assets: [
        {
          id: "world-texture",
          name: "World texture",
          type: "image",
          url: "https://library.example.test/texture",
          metadata: { source: "media-library", mediaLibraryAssetId: "texture" },
        },
      ],
      worlds3d: [
        {
          id: "world",
          materials: [{ id: "material", textureAssetId: "world-texture" }],
          meshes: [
            {
              id: "mesh",
              geometry: { vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] },
              transform: {
                position: [0, 0, 0],
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
              },
              materialSlots: ["material"],
            },
          ],
          cameras: [
            {
              id: "camera",
              position: [0, 0, 5],
              rotation: [0, 0, 0],
              projection: "perspective",
            },
          ],
        },
      ],
      views3d: [
        {
          id: "view",
          worldId: "world",
          cameraId: "camera",
          x: 0,
          y: 0,
          width: 320,
          height: 180,
          renderSettings: {
            resolutionMode: "custom",
            resolutionWidth: 1920,
            resolutionHeight: 1080,
          },
        },
      ],
    };
    const encodeLibraryImage = vi.fn(async () => "data:image/webp;base64,dGV4dHVyZQ==");
    const { fn, calls } = fakeFetch(() => new Response(pngBytes));
    await requestPngExport(
      "http://render.test",
      { document },
      {
        fetch: fn,
        mediaLibrary: {
          fetchAsset: vi.fn(async () => image),
        } as unknown as MediaLibrary,
        encodeLibraryImage,
      },
    );
    expect(encodeLibraryImage).toHaveBeenCalledWith(image, { width: 3840, height: 3840 }, 5_000_000);
    const sent = JSON.parse(String(calls[0]!.init.body)) as { document: GraphicsDocument };
    expect(sent.document.assets?.[0].url).toBe("data:image/webp;base64,dGV4dHVyZQ==");
  });
});
