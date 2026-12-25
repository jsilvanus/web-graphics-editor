import { describe, expect, it, vi } from "vitest";
import { createBatchExportZip, requestBatchExport } from "./batch-export";
import type { GraphicsDocument } from "./types";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

function fakeRender() {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(png, { headers: { "content-type": "image/png" } });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

function viewportDocument(): GraphicsDocument {
  const layer = {
    id: "title",
    type: "text" as const,
    x: 10,
    y: 10,
    width: 200,
    height: 40,
    text: "Hello",
    viewportOverrides: {
      story: { x: 20, y: 30, width: 180, height: 40 },
    },
  };
  return {
    width: 1080,
    height: 1080,
    layers: [layer],
    compositions: [{ id: "main", name: "Main", layerIds: ["title"] }],
    viewports: [
      {
        id: "square",
        name: "Instagram Square",
        width: 1080,
        height: 1080,
        category: "social",
        compositionIds: ["main"],
      },
      {
        id: "story",
        name: "Instagram Story",
        width: 1080,
        height: 1920,
        category: "social",
        compositionIds: ["main"],
      },
      {
        id: "projector",
        width: 1920,
        height: 1080,
        category: "projector",
        compositionIds: ["main"],
      },
    ],
  };
}

describe("requestBatchExport", () => {
  it("exports selected social viewports with resolved dimensions and overrides", async () => {
    const { fetcher, calls } = fakeRender();
    const progress = vi.fn();
    const items = await requestBatchExport(
      "https://render.test",
      {
        document: viewportDocument(),
        selectedViewportIds: ["story", "square"],
        format: "png",
        scale: 2,
      },
      { fetch: fetcher, onProgress: progress },
    );

    expect(items.map(item => item.id)).toEqual(["story", "square"]);
    expect(items.map(item => item.filename)).toEqual(["001-Instagram-Story.png", "002-Instagram-Square.png"]);
    const story = JSON.parse(String(calls[0]!.init.body)) as { document: GraphicsDocument; scale: number };
    expect(story.document.width).toBe(1080);
    expect(story.document.height).toBe(1920);
    expect(story.document.layers[0]).toMatchObject({ id: "title", x: 20, y: 30 });
    expect(story.scale).toBe(2);
    expect(progress.mock.calls.map(call => call[0].completed)).toEqual([1, 2]);
  });

  it("exports all social viewports when no explicit selection is supplied", async () => {
    const { fetcher } = fakeRender();
    const items = await requestBatchExport(
      "https://render.test",
      { document: viewportDocument() },
      { fetch: fetcher },
    );
    expect(items.map(item => item.id)).toEqual(["square", "story"]);
  });

  it("exports pages and slides in their original document order", async () => {
    const document: GraphicsDocument = {
      width: 1280,
      height: 720,
      background: "#000",
      layers: [],
      pages: [
        {
          id: "page-b",
          name: "Opening",
          kind: "slide",
          width: 1920,
          height: 1080,
          background: "#111",
          layers: [{ id: "one", type: "rectangle", x: 0, y: 0, width: 10, height: 10 }],
        },
        {
          id: "page-a",
          name: "Hymn",
          kind: "slide",
          layers: [{ id: "two", type: "rectangle", x: 0, y: 0, width: 10, height: 10 }],
        },
      ],
    };
    const { fetcher, calls } = fakeRender();
    const items = await requestBatchExport(
      "https://render.test",
      { document, target: "pages" },
      { fetch: fetcher },
    );
    expect(items.map(item => item.id)).toEqual(["page-b", "page-a"]);
    const first = JSON.parse(String(calls[0]!.init.body)).document as GraphicsDocument;
    const second = JSON.parse(String(calls[1]!.init.body)).document as GraphicsDocument;
    expect(first).toMatchObject({ width: 1920, height: 1080, background: "#111" });
    expect(second).toMatchObject({ width: 1280, height: 720, background: "#000" });
  });

  it("rejects missing selected viewports", async () => {
    const { fetcher } = fakeRender();
    await expect(
      requestBatchExport(
        "https://render.test",
        { document: viewportDocument(), viewportIds: ["missing"] },
        { fetch: fetcher },
      ),
    ).rejects.toThrow('Viewport "missing"');
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("createBatchExportZip", () => {
  it("creates a classic ZIP containing the files in input order", async () => {
    const zip = await createBatchExportZip([
      { id: "b", name: "B", filename: "001-B.png", blob: new Blob([png]) },
      { id: "a", name: "A", filename: "002-A.png", blob: new Blob([png]) },
    ]);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    expect(zip.type).toBe("application/zip");
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(text.indexOf("001-B.png")).toBeLessThan(text.indexOf("002-A.png"));
    expect(Array.from(bytes.slice(-22, -18))).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });

  it("enforces a caller-provided archive size limit", async () => {
    await expect(
      createBatchExportZip([{ id: "a", name: "A", filename: "A.png", blob: new Blob([png]) }], 1),
    ).rejects.toThrow("byte limit");
  });
});
