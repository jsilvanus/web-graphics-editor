import { describe, expect, it, vi } from "vitest";
import {
  createAnnoClient,
  createSieveClient,
  enrichEventsWithAnno,
  fetchSieveEvents,
  filterSieveEvents,
  filterEventsByDateRange,
  formatFinnishEventDateTime,
  groupEventsByCategory,
  groupEventsByDate,
} from "./events";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("SiEvE and Anno connectors", () => {
  it("queries configurable event ranges and optional filters with bearer auth", async () => {
    const fetcher = vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) =>
      json({
        events: [
          {
            id: "service",
            name: "Sunday service",
            startsAt: "2026-12-27T10:00:00+02:00",
            venue: "Church",
            category: "Jumalanpalvelus",
          },
        ],
      }),
    );

    const client = createSieveClient({
      baseUrl: "https://events.example.test/tenant",
      getAccessToken: async () => "person-token",
      fetch: fetcher as unknown as typeof fetch,
    });
    const events = await client.listEvents({
      from: "2026-12-01",
      to: "2026-12-31",
      source: "public",
      category: "Jumalanpalvelus",
      venue: "Church",
    });

    expect(events[0]).toMatchObject({
      id: "service",
      title: "Sunday service",
      date: "2026-12-27",
      time: "10:00",
      venue: "Church",
    });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://events.example.test/tenant/api/v1/events?from=2026-12-01&to=2026-12-31&source=public&category=Jumalanpalvelus&venue=Church",
    );
    expect(init?.headers).toEqual({
      Accept: "application/json",
      Authorization: "Bearer person-token",
    });
  });

  it("fetches map SVGs and Anno liturgy JSON from independently configured services", async () => {
    const sieveFetcher = vi.fn(
      async (_url: URL | RequestInfo, _init?: RequestInit) =>
        new Response("<svg><title>Map</title></svg>", {
          headers: { "content-type": "image/svg+xml" },
        }),
    );
    const sieve = createSieveClient({
      baseUrl: "https://events.example.test",
      fetch: sieveFetcher as unknown as typeof fetch,
    });
    await expect(sieve.getMapSvg("church hall", "2026-12-27", 12)).resolves.toContain("<svg>");
    expect(String(sieveFetcher.mock.calls[0]![0])).toBe(
      "https://events.example.test/api/v1/maps/church%20hall/2026-12-27/12.svg",
    );

    const annoFetcher = vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) =>
      json({
        title: "Neljä joulupäivää",
        liturgicalColor: "white",
        readings: [{ reference: "John 1:1" }],
        hymns: [{ number: 21 }],
      }),
    );
    const anno = createAnnoClient({
      baseUrl: "https://anno.example.test/api",
      token: "anno-token",
      fetch: annoFetcher as unknown as typeof fetch,
    });
    await expect(anno.getDate("2026-12-27")).resolves.toMatchObject({
      date: "2026-12-27",
      title: "Neljä joulupäivää",
      liturgicalColor: "white",
    });
    expect(String(annoFetcher.mock.calls[0]![0])).toBe(
      "https://anno.example.test/api/api/v1/date/2026-12-27",
    );
  });

  it("filters inclusively and groups events deterministically by date and category", () => {
    const events = [
      { id: "late", title: "Late", date: "2026-12-28", time: "15:00", category: "Nuoret" },
      { id: "outside", title: "Outside", date: "2026-11-30", category: "Muu" },
      {
        id: "early",
        title: "Early",
        date: "2026-12-27",
        time: "10:00",
        category: "Jumalanpalvelus",
      },
      { id: "late-2", title: "Second", date: "2026-12-28", time: "09:00", category: "Nuoret" },
    ];

    expect(filterEventsByDateRange(events, "2026-12-01", "2026-12-28").map(event => event.id)).toEqual([
      "late",
      "early",
      "late-2",
    ]);
    expect(Object.keys(groupEventsByDate(events))).toEqual(["2026-11-30", "2026-12-27", "2026-12-28"]);
    expect(groupEventsByDate(events)["2026-12-28"]?.map(event => event.id)).toEqual(["late-2", "late"]);
    expect(groupEventsByCategory(events).Nuoret).toHaveLength(2);
    expect(
      filterSieveEvents(events, {
        from: "2026-12-01",
        to: "2026-12-31",
        category: "Nuoret",
      }).map(event => event.id),
    ).toEqual(["late", "late-2"]);
    expect(() => filterEventsByDateRange(events, "2026-12-31", "2026-12-01")).toThrow("after");
  });

  it("formats Finnish dates and event time ranges and enriches matching events", () => {
    const event = {
      id: "service",
      title: "Sunday service",
      date: "2026-12-27",
      time: "10:00",
      endTime: "11:15",
    };
    expect(formatFinnishEventDateTime(event)).toBe("27.12.2026 klo 10.00–11.15");

    const enriched = enrichEventsWithAnno([event], {
      "2026-12-27": {
        holyDayName: "Pyhän Johanneksen päivä",
        liturgicalColour: "valkoinen",
        readings: ["Joh. 1:1–18"],
        hymns: [{ number: 20 }, { number: 21 }],
      },
    });
    expect(enriched[0]).toMatchObject({
      holyDayName: "Pyhän Johanneksen päivä",
      liturgicalColor: "valkoinen",
      readings: ["Joh. 1:1–18"],
      hymns: [{ number: 20 }, { number: 21 }],
    });
  });

  it("surfaces malformed responses and service errors", async () => {
    const bad = vi.fn(async () => new Response("not json"));
    await expect(
      fetchSieveEvents(
        "https://events.example.test",
        { from: "2026-12-01", to: "2026-12-31" },
        { fetch: bad as unknown as typeof fetch },
      ),
    ).rejects.toThrow("invalid JSON");

    const forbidden = vi.fn(async () => json({ message: "read-only token" }, 403));
    await expect(
      fetchSieveEvents(
        "https://events.example.test",
        { from: "2026-12-01", to: "2026-12-31" },
        { token: "old", fetch: forbidden as unknown as typeof fetch },
      ),
    ).rejects.toThrow("read-only token");
  });

  it("safely groups prototype-like dates and categories", () => {
    const grouped = groupEventsByCategory([
      { id: "one", title: "One", date: "2026-12-27", category: "__proto__" },
      { id: "two", title: "Two", date: "constructor", category: "constructor" },
    ]);
    expect(grouped["__proto__"]?.[0]?.id).toBe("one");
    expect(grouped["constructor"]?.[0]?.id).toBe("two");
  });
});
