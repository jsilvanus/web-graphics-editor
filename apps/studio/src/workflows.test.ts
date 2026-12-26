import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GraphicsDocument } from "@jsilvanus/graphics-editor";
import { studioApi } from "./api";
import { SOCIAL_TARGETS, exportSocialPack, publishSissiMedia, pushProjectorDeck } from "./workflows";

const document: GraphicsDocument = {
  width: 1080,
  height: 1080,
  background: "#ffffff",
  layers: [],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => vi.restoreAllMocks());

describe("Studio editor workflows", () => {
  it("saves a project document through the Studio PATCH endpoint", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      json({
        id: "project-1",
        name: "Campaign",
        category: "Social Media",
        description: "",
        document,
        updatedAt: "2026-12-26T00:00:00.000Z",
      }),
    );

    await studioApi.updateProject("project-1", {
      document: document as unknown as Record<string, unknown>,
    });

    expect(fetcher).toHaveBeenCalledWith(
      "/api/projects/project-1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ document }),
      }),
    );
  });

  it("renders and ZIPs only the selected social platforms", async () => {
    const renderedDocuments: GraphicsDocument[] = [];
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { document: GraphicsDocument };
      renderedDocuments.push(body.document);
      return new Response(
        new Blob([`${body.document.width}x${body.document.height}`], { type: "image/png" }),
        {
          status: 200,
        },
      );
    });

    const result = await exportSocialPack(
      "https://render.example.test/",
      document,
      [SOCIAL_TARGETS[0]!.id, SOCIAL_TARGETS[2]!.id],
      "png",
      { fetch: fetcher as unknown as typeof fetch },
    );

    expect(renderedDocuments.map(rendered => [rendered.width, rendered.height])).toEqual([
      [1080, 1080],
      [1080, 1920],
    ]);
    expect(result.items.map(item => item.name)).toEqual(["Instagram square", "Story / Reel"]);
    expect(result.blob.type).toBe("application/zip");
    expect(new Uint8Array(await result.blob.slice(0, 4).arrayBuffer())).toEqual(
      new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    );
  });

  it("pushes ordered rendered slides to a mocked PiGateway and waits for progress", async () => {
    const requests: string[] = [];
    let statusCalls = 0;
    const deck: GraphicsDocument = {
      ...document,
      pages: [
        { id: "opening", name: "Opening", kind: "slide", layers: [] },
        { id: "hymn", name: "Hymn", kind: "slide", layers: [] },
      ],
    };
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      const href = String(url);
      requests.push(href);
      if (href.endsWith("/render")) {
        return new Response(new Blob(["png"], { type: "image/png" }));
      }
      if (href.endsWith("/api/v1/canva/push")) {
        const form = init?.body as FormData;
        expect((form.getAll("slides") as File[]).map(file => file.name)).toEqual([
          "001-Opening.png",
          "002-Hymn.png",
        ]);
        return json({ taskId: "task-4", status: "queued", progress: 0 });
      }
      statusCalls += 1;
      return json(
        statusCalls === 1
          ? { taskId: "task-4", status: "processing", progress: 0.6 }
          : { taskId: "task-4", status: "completed", progress: 1 },
      );
    });
    const progress: string[] = [];

    const task = await pushProjectorDeck({
      baseUrl: "https://projector.example.test",
      renderServiceUrl: "https://render.example.test",
      document: deck,
      token: "tunnus-token",
      fetch: fetcher as unknown as typeof fetch,
      intervalMs: 0,
      sleep: async () => undefined,
      onTaskProgress: next => progress.push(next.status),
    });

    expect(task.status).toBe("completed");
    expect(progress).toEqual(["queued", "processing", "completed"]);
    expect(requests.filter(url => url.includes("/render"))).toHaveLength(2);
    expect(requests.filter(url => url.includes("/tasks/task-4"))).toHaveLength(2);
  });

  it("publishes a slide to a mocked SiSSi screen with the Tunnus token", async () => {
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({
        Authorization: "Bearer tunnus-token",
        "content-type": "application/json",
      });
      expect(JSON.parse(String(init?.body))).toEqual({
        screenId: "lobby",
        title: "Sunday service",
        pages: [{ pageNumber: 1, url: "https://assets.example.test/sunday.png", kind: "image" }],
        mode: "replace",
      });
      return json({ id: "publish-1", status: "queued" });
    });

    await expect(
      publishSissiMedia({
        baseUrl: "https://sissi.example.test",
        token: "tunnus-token",
        screenId: "lobby",
        title: "Sunday service",
        mediaUrl: "https://assets.example.test/sunday.png",
        fetch: fetcher as unknown as typeof fetch,
      }),
    ).resolves.toMatchObject({ status: "queued" });
  });
});
