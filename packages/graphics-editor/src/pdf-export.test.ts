import { describe, expect, it, vi } from "vitest";
import type { MediaLibrary } from "./media-library";
import { requestPdfExport } from "./pdf-export";
import { baseDocument } from "./test-fixtures";
import type { GraphicsAsset, GraphicsDocument } from "./types";

const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

function fakeFetch(response: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return response(url, init);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("requestPdfExport", () => {
  it("posts the ordered document and fill values to /pdf", async () => {
    const document: GraphicsDocument = {
      ...baseDocument(),
      print: { unit: "px", dpi: 96 },
      pages: [
        { id: "one", name: "One", kind: "slide", layers: [] },
        { id: "two", name: "Two", kind: "slide", layers: [] },
      ],
    };
    const { fetch, calls } = fakeFetch(
      () => new Response(pdfBytes, { headers: { "content-type": "application/pdf" } }),
    );

    const blob = await requestPdfExport(
      "https://render.test/graphics",
      { document, values: { Title: "Hello" } },
      { fetch },
    );

    expect(blob.type).toBe("application/pdf");
    expect(calls[0]?.url).toBe("https://render.test/graphics/pdf");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      document,
      values: { Title: "Hello" },
    });
  });

  it("embeds library images from every page before posting", async () => {
    const asset: GraphicsAsset = {
      id: "photo",
      name: "Photo",
      type: "image",
      url: "https://library.test/private",
      metadata: { source: "media-library", mediaLibraryAssetId: "photo-id" },
    };
    const image = {
      id: "image",
      type: "image" as const,
      x: 0,
      y: 0,
      width: 120,
      height: 80,
      assetId: asset.id,
      src: asset.url,
    };
    const document: GraphicsDocument = {
      ...baseDocument(),
      assets: [asset],
      pages: [
        { id: "one", name: "One", layers: [image] },
        { id: "two", name: "Two", layers: [{ ...image, id: "image-two" }] },
      ],
    };
    const mediaLibrary = { fetchAsset: vi.fn(async () => new Blob([new Uint8Array(8)])) };
    const encodeLibraryImage = vi.fn(async () => "data:image/webp;base64,dGlueQ==");
    const { fetch, calls } = fakeFetch(() => new Response(pdfBytes));

    await requestPdfExport(
      "http://render.test",
      { document },
      {
        fetch,
        mediaLibrary: mediaLibrary as unknown as MediaLibrary,
        encodeLibraryImage,
      },
    );

    expect(mediaLibrary.fetchAsset).toHaveBeenCalledWith("photo-id");
    const sent = JSON.parse(String(calls[0]?.init.body)) as { document: GraphicsDocument };
    expect(sent.document.pages?.[0]?.layers[0]?.src).toBe("data:image/webp;base64,dGlueQ==");
    expect(sent.document.pages?.[1]?.layers[0]?.src).toBe("data:image/webp;base64,dGlueQ==");
    expect(sent.document.assets?.[0]?.url).toBe("data:image/webp;base64,dGlueQ==");
    expect(JSON.stringify(sent.document)).not.toContain("https://library.test/private");
  });

  it("does not send a remote image when no media library is available", async () => {
    const document: GraphicsDocument = {
      ...baseDocument(),
      assets: [
        {
          id: "photo",
          name: "Photo",
          type: "image",
          url: "https://library.test/private",
          metadata: { source: "media-library", mediaLibraryAssetId: "photo-id" },
        },
      ],
      pages: [
        {
          id: "one",
          name: "One",
          layers: [
            {
              id: "image",
              type: "image",
              x: 0,
              y: 0,
              width: 10,
              height: 10,
              assetId: "photo",
              src: "https://library.test/private",
            },
          ],
        },
      ],
    };
    const fetch = vi.fn();
    await expect(requestPdfExport("http://render.test", { document }, { fetch })).rejects.toThrow(
      "unavailable",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns the service's 501 configuration error", async () => {
    const { fetch } = fakeFetch(
      () =>
        new Response(JSON.stringify({ error: "configure GS_PATH" }), {
          status: 501,
          headers: { "content-type": "application/json" },
        }),
    );
    await expect(
      requestPdfExport(
        "http://render.test",
        {
          document: {
            ...baseDocument(),
            print: { unit: "mm", dpi: 300, colorProfile: "cmyk" },
          },
        },
        { fetch },
      ),
    ).rejects.toThrow("configure GS_PATH");
  });
});
