import { describe, expect, it, vi } from "vitest";
import { listSissiScreens, parseSissiUrl, pushToSissi } from "./sissi";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("SiSSi connector", () => {
  it("lists screens under a mounted base path with bearer authentication", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return json({ screens: [{ id: "lobby", name: "Lobby", writable: true }] });
    });

    const screens = await listSissiScreens("https://signage.test/studio", {
      accessToken: "tunnus-token",
      fetch: fetcher as unknown as typeof fetch,
    });

    expect(screens).toEqual([{ id: "lobby", name: "Lobby", writable: true }]);
    expect(calls[0]).toMatchObject({
      url: "https://signage.test/studio/api/v1/screens",
      init: {
        credentials: "omit",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer tunnus-token",
        },
      },
    });
  });

  it("publishes PNG or MP4 media URLs and optional metadata using the push contract", async () => {
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({ "content-type": "application/json" });
      expect(JSON.parse(String(init?.body))).toEqual({
        screenId: "main-hall",
        title: "Sunday service",
        mode: "append",
        pages: [
          {
            pageNumber: 1,
            url: "https://assets.test/service.mp4",
            kind: "video",
            headline: "Sunday service",
            caption: "10:00",
            link: "https://parish.test/service",
            startDatetime: "2026-12-27T08:00:00Z",
            endDatetime: "2026-12-27T11:00:00Z",
          },
        ],
      });
      return json({ id: "post-1", status: "queued" });
    });

    const result = await pushToSissi(
      "https://signage.test",
      {
        screenId: "main-hall",
        title: "Sunday service",
        url: "https://assets.test/service.mp4",
        kind: "video",
        mode: "append",
        heading: "Sunday service",
        description: "10:00",
        link: "https://parish.test/service",
        schedule: {
          startsAt: "2026-12-27T08:00:00Z",
          endsAt: "2026-12-27T11:00:00Z",
        },
      },
      {
        getAccessToken: async () => "tunnus-token",
        fetch: fetcher as unknown as typeof fetch,
      },
    );

    expect(result).toEqual({ id: "post-1", status: "queued" });
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://signage.test/api/v1/push");
    expect(fetcher.mock.calls[0]![1]?.method).toBe("POST");
  });

  it("reports authentication and authorization failures without hiding the status", async () => {
    const unauthorised = vi.fn(async () => json({ message: "expired" }, 401));
    await expect(
      listSissiScreens("https://signage.test", {
        token: "old-token",
        fetch: unauthorised as unknown as typeof fetch,
      }),
    ).rejects.toThrow("authentication expired");

    const forbidden = vi.fn(async () => json({ message: "screen is read-only" }, 403));
    await expect(
      pushToSissi(
        "https://signage.test",
        { screenId: "lobby", title: "Lobby", url: "https://assets.test/lobby.png" },
        { token: "token", fetch: forbidden as unknown as typeof fetch },
      ),
    ).rejects.toThrow("read-only");
  });

  it("refuses unauthenticated requests and unsafe base URLs", async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    await expect(listSissiScreens("https://signage.test", { fetch: fetcher })).rejects.toThrow(
      "signed-in Tunnus",
    );
    expect(fetcher).not.toHaveBeenCalled();
    expect(() => parseSissiUrl("/relative")).toThrow(TypeError);
    expect(() => parseSissiUrl("file:///signage")).toThrow("http or https");
  });
});
