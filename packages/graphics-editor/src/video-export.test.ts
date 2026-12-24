import { describe, expect, it } from "vitest";
import { requestVideoExport } from "./video-export";
import type { GraphicsDocument } from "./types";
import type { MediaLibrary } from "./media-library";

const doc = {
  id: "d",
  width: 320,
  height: 180,
  background: "#000",
  layers: [],
} as unknown as GraphicsDocument;

function fakeFetch(response: Response, seen: { url?: string; body?: unknown }[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init?.body)) });
    return response;
  }) as typeof fetch;
}

describe("requestVideoExport", () => {
  it("posts the document, values, fps and seconds to /video and returns an mp4 blob", async () => {
    const seen: { url?: string; body?: unknown }[] = [];
    const response = new Response(new Uint8Array([0, 0, 0, 24]), {
      headers: { "content-type": "video/mp4" },
    });
    const blob = await requestVideoExport(
      "https://render.example/api/",
      { document: doc, values: { Title: "Hi" }, fps: 25, seconds: 10 },
      { fetch: fakeFetch(response, seen) },
    );
    expect(seen[0].url).toBe("https://render.example/api/video");
    expect(seen[0].body).toEqual({ document: doc, values: { Title: "Hi" }, fps: 25, seconds: 10 });
    expect(blob.type).toBe("video/mp4");
    expect(blob.size).toBe(4);
  });

  it("omits fps and seconds when not given", async () => {
    const seen: { url?: string; body?: unknown }[] = [];
    await requestVideoExport(
      "https://render.example",
      { document: doc },
      {
        fetch: fakeFetch(
          new Response(new Uint8Array([1]), { headers: { "content-type": "video/mp4" } }),
          seen,
        ),
      },
    );
    expect(seen[0].body).toEqual({ document: doc, values: {} });
  });

  it("throws the service's JSON error message", async () => {
    const seen: { url?: string; body?: unknown }[] = [];
    const response = new Response(JSON.stringify({ error: "seconds must be above 0 and at most 30" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
    await expect(
      requestVideoExport(
        "https://render.example",
        { document: doc, seconds: 99 },
        { fetch: fakeFetch(response, seen) },
      ),
    ).rejects.toThrow("seconds must be above 0 and at most 30");
  });

  it("rejects a non-http service URL before sending", async () => {
    await expect(requestVideoExport("ftp://render.example", { document: doc })).rejects.toThrow(
      "http or https",
    );
  });

  it("embeds a library image before posting the video document", async () => {
    const libraryAsset = {
      id: "media-library:asset",
      name: "Library picture",
      type: "image" as const,
      url: "https://library.example.test/private",
      metadata: { source: "media-library", mediaLibraryAssetId: "asset" },
    };
    const document: GraphicsDocument = {
      ...doc,
      assets: [libraryAsset],
      layers: [
        {
          id: "image",
          type: "image",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          src: libraryAsset.url,
          assetId: libraryAsset.id,
        },
      ],
    };
    const seen: { url?: string; body?: unknown }[] = [];
    await requestVideoExport(
      "https://render.example",
      { document },
      {
        fetch: fakeFetch(
          new Response(new Uint8Array([1]), { headers: { "content-type": "video/mp4" } }),
          seen,
        ),
        mediaLibrary: {
          fetchAsset: async () => new Blob(["image"], { type: "image/png" }),
        } as unknown as MediaLibrary,
        encodeLibraryImage: async () => "data:image/webp;base64,aW1hZ2U=",
      },
    );
    const body = seen[0]!.body as { document: GraphicsDocument };
    expect(body.document.layers[0]?.src).toBe("data:image/webp;base64,aW1hZ2U=");
  });
});
