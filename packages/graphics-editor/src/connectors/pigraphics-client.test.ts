import { describe, expect, it, vi } from "vitest";
import type { GraphicsDocument } from "../types";
import {
  getPiGatewayTaskStatus,
  importPigraphicsTemplate,
  pollPiGatewayTask,
  pushSlidesToPiGateway,
} from "./pigraphics-client";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("PiGateway and PiGraphics connector", () => {
  it("stages PNG slides in order with date range metadata", async () => {
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      const form = init?.body as FormData;
      const files = form.getAll("slides") as File[];
      expect(files.map(file => file.name)).toEqual(["01-welcome.png", "02-prayer.png"]);
      expect(files.map(file => file.size)).toEqual([3, 4]);
      expect(form.getAll("slideIds")).toEqual(["welcome", "prayer"]);
      expect(form.get("useDate")).toBe("2026-12-27");
      expect(form.get("useRangeFrom")).toBe("08:00");
      expect(form.get("useRangeTo")).toBe("12:00");
      return json({ taskId: "task-7", status: "queued" });
    });

    const task = await pushSlidesToPiGateway(
      "https://projector.test/canva",
      {
        slides: [
          {
            id: "welcome",
            fileName: "01-welcome.png",
            file: new Blob(["one"], { type: "image/png" }),
          },
          {
            id: "prayer",
            fileName: "02-prayer.png",
            blob: new Blob(["four"], { type: "image/png" }),
          },
        ],
        useDate: "2026-12-27",
        useRange: { from: "08:00", to: "12:00" },
      },
      {
        token: "tunnus-token",
        fetch: fetcher as unknown as typeof fetch,
      },
    );

    expect(task).toEqual({ taskId: "task-7", status: "queued" });
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://projector.test/canva/api/v1/canva/push");
    expect(fetcher.mock.calls[0]![1]?.method).toBe("POST");
    expect(fetcher.mock.calls[0]![1]?.headers).toMatchObject({
      Authorization: "Bearer tunnus-token",
    });
  });

  it("polls task status until completion and surfaces terminal failures", async () => {
    const statuses = ["processing", "completed"];
    const fetcher = vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) =>
      json({ taskId: "task-8", status: statuses.shift() }),
    );
    const completed = await pollPiGatewayTask("https://projector.test", "task/8", {
      token: "token",
      fetch: fetcher as unknown as typeof fetch,
      intervalMs: 0,
      sleep: async () => undefined,
    });
    expect(completed.status).toBe("completed");
    expect(String(fetcher.mock.calls[1]![0])).toBe("https://projector.test/api/v1/canva/tasks/task%2F8");

    const failed = vi.fn(async () => json({ taskId: "task-9", status: "failed", error: "bad PNG" }));
    await expect(
      getPiGatewayTaskStatus("https://projector.test", "task-9", {
        token: "token",
        fetch: failed as unknown as typeof fetch,
      }),
    ).resolves.toMatchObject({ status: "failed" });
    await expect(
      pollPiGatewayTask("https://projector.test", "task-9", {
        token: "token",
        fetch: failed as unknown as typeof fetch,
        intervalMs: 0,
      }),
    ).rejects.toThrow("bad PNG");
  });

  it("pairs wegraToPigraphics conversion with the template import endpoint", async () => {
    const document: GraphicsDocument = {
      width: 960,
      height: 240,
      background: "#000000",
      fields: [{ key: "Title", label: "Title", kind: "text" }],
      layers: [
        {
          id: "title",
          type: "text",
          binding: "Title",
          x: 10,
          y: 20,
          width: 900,
          height: 100,
          text: "Sermon title",
          textStyle: { fontSize: 64 },
        },
      ],
    };
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({ "content-type": "application/json" });
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        name: "Sunday lower third",
        width: 960,
        height: 240,
        background: "data:image/png;base64,iVBORw0KGgo=",
      });
      expect(body.fields[0]).toMatchObject({
        key: "Title",
        sample: "Sermon title",
        top: 20,
        left: 10,
      });
      return json({ id: "template-1", status: "imported" });
    });

    await expect(
      importPigraphicsTemplate(
        "https://projector.test/graphics",
        document,
        {
          name: "Sunday lower third",
          backgroundDataUrl: "data:image/png;base64,iVBORw0KGgo=",
        },
        { accessToken: "token", fetch: fetcher as unknown as typeof fetch },
      ),
    ).resolves.toEqual({ id: "template-1", status: "imported" });
    expect(String(fetcher.mock.calls[0]![0])).toBe(
      "https://projector.test/graphics/api/v1/graphics/templates/import-canva",
    );
  });

  it("reports conversion, authentication, and server errors clearly", async () => {
    const fetcher = vi.fn();
    await expect(
      importPigraphicsTemplate(
        "https://projector.test",
        { width: 100, height: 100, layers: [] },
        {
          name: "empty",
          backgroundDataUrl: "data:image/png;base64,iVBORw0KGgo=",
        },
        { token: "token", fetch: fetcher as unknown as typeof fetch },
      ),
    ).rejects.toThrow("no bound text layers");
    expect(fetcher).not.toHaveBeenCalled();

    const unauthorised = vi.fn(async () => json({ message: "expired" }, 401));
    await expect(
      pushSlidesToPiGateway(
        "https://projector.test",
        { slides: [new Blob(["png"], { type: "image/png" })] },
        { token: "old", fetch: unauthorised as unknown as typeof fetch },
      ),
    ).rejects.toThrow("authentication expired");

    const unavailable = vi.fn(async () => json({ error: "overloaded" }, 503));
    await expect(
      getPiGatewayTaskStatus("https://projector.test", "task-1", {
        token: "token",
        fetch: unavailable as unknown as typeof fetch,
      }),
    ).rejects.toThrow("status 503");
  });
});
