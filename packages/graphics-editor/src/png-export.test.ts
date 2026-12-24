import { describe, expect, it } from "vitest";
import { parseServiceUrl, requestPngExport } from "./png-export";
import { baseDocument } from "./test-fixtures";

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
});
