import { describe, expect, it, vi } from "vitest";
import { SipsiRequestError, createSipsiClient, parseSipsiUrl, uploadPdfToSipsi } from "./sipsi";

describe("SiPSi connector", () => {
  it("uploads a PDF and metadata as multipart data to a mounted configurable URL", async () => {
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(init?.credentials).toBe("omit");
      expect(init?.headers).toEqual({
        Accept: "application/json",
        Authorization: "Bearer tunnus-token",
      });
      const form = init?.body as FormData;
      expect(form.get("title")).toBe("Advent leaflet");
      expect(form.get("description")).toBe("Sunday programme");
      expect(form.get("category")).toBe("parish-leaflet");
      const file = form.get("file") as File;
      expect(file.name).toBe("advent.pdf");
      expect(file.type).toBe("application/pdf");
      expect(file.size).toBeGreaterThan(0);
      return new Response(JSON.stringify({ id: "print-1", status: "queued" }), {
        headers: { "content-type": "application/json" },
      });
    });

    await expect(
      uploadPdfToSipsi(
        "https://print.example.test/studio",
        {
          file: new Blob(["%PDF"], { type: "application/pdf" }),
          fileName: "advent.pdf",
          title: "Advent leaflet",
          description: "Sunday programme",
          category: "parish-leaflet",
        },
        { getAccessToken: async () => "tunnus-token", fetch: fetcher as unknown as typeof fetch },
      ),
    ).resolves.toEqual({ id: "print-1", status: "queued" });
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://print.example.test/studio/api/v1");
  });

  it("provides a client that resolves the token for each upload", async () => {
    const getAccessToken = vi.fn(() => "token");
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "print-2" }), {
          headers: { "content-type": "application/json" },
        }),
    );
    const client = createSipsiClient({
      baseUrl: "https://print.example.test",
      getAccessToken,
      fetch: fetcher as unknown as typeof fetch,
    });

    await client.uploadPdf({
      file: new Blob(["pdf"], { type: "application/pdf" }),
      title: "Poster",
    });
    expect(getAccessToken).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, "authentication expired"],
    [403, "Permission denied"],
    [413, "too large"],
    [415, "unsupported media type"],
    [503, "service is unavailable"],
  ])("reports status %i with server detail", async (status, message) => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: "quota exhausted" }), {
          status,
          headers: { "content-type": "application/json" },
        }),
    );
    const promise = uploadPdfToSipsi(
      "https://print.example.test",
      {
        file: new Blob(["pdf"], { type: "application/pdf" }),
        title: "Leaflet",
      },
      { token: "token", fetch: fetcher as unknown as typeof fetch },
    );
    await expect(promise).rejects.toThrow(message);
    await expect(promise).rejects.toThrow("quota exhausted");
    await expect(promise).rejects.toBeInstanceOf(SipsiRequestError);
  });

  it("reports network, response and input errors without sending invalid requests", async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    await expect(
      uploadPdfToSipsi(
        "https://print.example.test",
        { file: new Blob(["not pdf"], { type: "image/png" }), title: "Poster" },
        { token: "token", fetch: fetcher },
      ),
    ).rejects.toThrow("must be PDF");
    await expect(
      uploadPdfToSipsi(
        "https://print.example.test",
        { file: new Blob(["pdf"], { type: "application/pdf" }), title: "Poster" },
        { fetch: fetcher },
      ),
    ).rejects.toThrow("signed-in Tunnus");
    expect(fetcher).not.toHaveBeenCalled();

    const unreachable = vi.fn(async () => {
      throw new TypeError("offline");
    });
    await expect(
      uploadPdfToSipsi(
        "https://print.example.test",
        { file: new Blob(["pdf"], { type: "application/pdf" }), title: "Poster" },
        { token: "token", fetch: unreachable as unknown as typeof fetch },
      ),
    ).rejects.toThrow("offline");
  });

  it("rejects relative, credential-bearing and non-HTTP URLs", () => {
    expect(() => parseSipsiUrl("/api")).toThrow(TypeError);
    expect(() => parseSipsiUrl("file:///print")).toThrow("http or https");
    expect(() => parseSipsiUrl("https://user:secret@print.example.test")).toThrow("credentials");
  });
});
