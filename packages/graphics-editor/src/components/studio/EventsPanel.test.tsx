import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Layer } from "../../types";
import {
  applyChurchYearToggles,
  createEventListLayer,
  createEventMapLayer,
  curatedEventItems,
  eventServiceFields,
  EventsPanelView,
  filterEventsPanelItems,
  loadEventsPanelData,
  monthDateRange,
  svgDataUrl,
  updateCuratedEvent,
  type CuratedEvent,
  type EventsPanelAnnoClient,
  type EventsPanelSieveClient,
} from "./EventsPanel";

const events: CuratedEvent[] = [
  {
    id: "one",
    date: "2026-12-06",
    time: "10:00",
    title: "Jumalanpalvelus",
    description: "Original service copy",
    category: "Jumalanpalvelus",
    venue: "Riihimäen kirkko",
    slug: "church",
    holyDayName: "2. adventtisunnuntai",
    liturgicalColor: "violet",
    readings: ["Jes. 40:1–11"],
    hymns: [2, 8],
  },
  {
    id: "two",
    date: "2026-12-06",
    time: "18:00",
    title: "Kuorokonsertti",
    category: "Musiikki",
    venue: "Monitoimitalo",
  },
  {
    id: "three",
    date: "2026-12-13",
    title: "Adventtikonsertti",
    category: "Musiikki",
    venue: "Riihimäen kirkko",
  },
];

const sieveClient = (implementation: Partial<EventsPanelSieveClient> = {}) =>
  ({
    listEvents: vi.fn().mockResolvedValue(events),
    getMapSvg: vi.fn().mockResolvedValue("<svg><title>Event map</title></svg>"),
    ...implementation,
  }) satisfies EventsPanelSieveClient;

const annoClient = (implementation: Partial<EventsPanelAnnoClient> = {}) =>
  ({
    getDate: vi.fn(async date => ({
      date,
      holyDayName: date === "2026-12-06" ? "2. adventtisunnuntai" : "3. adventtisunnuntai",
      liturgicalColor: "violet",
      readings: ["Reading"],
      hymns: ["10", "20"],
      psalms: ["Psalm 80"],
    })),
    ...implementation,
  }) satisfies EventsPanelAnnoClient;

function elements(node: ReactNode): ReactElement<Record<string, any>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<Record<string, any>>;
  return [element, ...elements(element.props.children as ReactNode)];
}

function viewProps(overrides: Record<string, unknown> = {}) {
  return {
    month: "2026-12",
    from: "2026-12-01",
    to: "2026-12-31",
    events,
    category: "",
    venue: "",
    categories: ["Jumalanpalvelus", "Musiikki"],
    venues: ["Monitoimitalo", "Riihimäen kirkko"],
    toggles: { headings: true, hymns: true, readings: true },
    status: "ready" as const,
    onMonthChange: vi.fn(),
    onFromChange: vi.fn(),
    onToChange: vi.fn(),
    onCategoryChange: vi.fn(),
    onVenueChange: vi.fn(),
    onToggle: vi.fn(),
    onReload: vi.fn(),
    onExclude: vi.fn(),
    onTitleChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    onInsertEvents: vi.fn(),
    onSelectEvent: vi.fn(),
    onInsertMap: vi.fn(),
    onInsertService: vi.fn(),
    ...overrides,
  };
}

describe("EventsPanel data", () => {
  it.each([
    ["2026-12", { from: "2026-12-01", to: "2026-12-31" }],
    ["2028-02", { from: "2028-02-01", to: "2028-02-29" }],
    ["2026-02", { from: "2026-02-01", to: "2026-02-28" }],
  ])("resolves the complete month for %s", (month, expected) => {
    expect(monthDateRange(month)).toEqual(expected);
  });

  it.each(["2026", "2026-00", "2026-13", "2026-1"])("rejects invalid month %s", month => {
    expect(() => monthDateRange(month)).toThrow();
  });

  it("loads a month from SiEvE and enriches each distinct date from Anno", async () => {
    const sieve = sieveClient();
    const anno = annoClient();
    const result = await loadEventsPanelData({
      sieveClient: sieve,
      annoClient: anno,
      month: "2026-12",
      toggles: { headings: true, hymns: true, readings: true },
    });

    expect(sieve.listEvents).toHaveBeenCalledWith({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(anno.getDate).toHaveBeenCalledTimes(2);
    expect(anno.getDate).toHaveBeenCalledWith("2026-12-06");
    expect(result.events[0]).toMatchObject({
      holyDayName: "2. adventtisunnuntai",
      readings: ["Reading"],
      hymns: ["10", "20"],
      liturgicalColor: "violet",
    });
  });

  it("loads an explicit date range instead of a complete month", async () => {
    const sieve = sieveClient();
    await loadEventsPanelData({
      sieveClient: sieve,
      from: "2026-12-05",
      to: "2026-12-14",
      toggles: { headings: true, hymns: true, readings: true },
    });
    expect(sieve.listEvents).toHaveBeenCalledWith({
      from: "2026-12-05",
      to: "2026-12-14",
    });
  });

  it("loads without Anno and supports independent church-year toggles", async () => {
    const result = await loadEventsPanelData({
      sieveClient: sieveClient(),
      month: "2026-12",
      toggles: { headings: false, hymns: true, readings: false },
    });
    expect(result.anno).toEqual({});
    expect(result.events).toHaveLength(3);
    expect(result.events[0]).not.toHaveProperty("holyDayName");
    expect(result.events[0]).not.toHaveProperty("readings");
    const curated = applyChurchYearToggles(events[0], {
      headings: false,
      hymns: true,
      readings: false,
    });
    expect(curated.holyDayName).toBeUndefined();
    expect(curated.readings).toBeUndefined();
    expect(curated.hymns).toEqual([2, 8]);
  });

  it("filters by category and venue", () => {
    expect(filterEventsPanelItems(events, "Musiikki").map(event => event.id)).toEqual(["two", "three"]);
    expect(filterEventsPanelItems(events, "", "Riihimäen kirkko").map(event => event.id)).toEqual([
      "one",
      "three",
    ]);
    expect(filterEventsPanelItems(events, "Musiikki", "Riihimäen kirkko")).toEqual([events[2]]);
  });

  it("curates local exclusions and copy without mutating source events", () => {
    const updated = updateCuratedEvent(events, "one", {
      excluded: true,
      localTitle: "Edited title",
      localDescription: "Edited body",
    });
    expect(updated[0]).toMatchObject({
      excluded: true,
      localTitle: "Edited title",
      localDescription: "Edited body",
    });
    expect(events[0]).not.toHaveProperty("localTitle");
    const items = curatedEventItems(updated, { headings: true, hymns: true, readings: true });
    expect(items[0]).toMatchObject({
      excluded: true,
      title: "Edited title",
      description: "Edited body",
    });
  });

  it("emits an updated event-list layer while preserving geometry and identity", () => {
    const existing: Layer = {
      id: "existing-events",
      name: "Monthly events",
      type: "event-list",
      x: 12,
      y: 34,
      width: 700,
      height: 1000,
      columns: 4,
      columnGap: 24,
      style: { color: "#222" },
    };
    const layer = createEventListLayer(events, {
      existing,
      category: "Musiikki",
      toggles: { headings: false, hymns: false, readings: false },
    });
    expect(layer).toMatchObject({
      id: "existing-events",
      x: 12,
      y: 34,
      width: 700,
      height: 1000,
      type: "event-list",
      columns: 4,
      columnGap: 24,
    });
    expect(layer.eventItems?.map(event => event.id)).toEqual(["two", "three"]);
    expect(layer.eventItems?.[0]).not.toHaveProperty("holyDayName");
  });
});

describe("EventsPanel actions", () => {
  it("renders and drives exclusion, copy, filter and church-year controls", () => {
    const props = viewProps();
    const view = EventsPanelView(props) as unknown as ReactNode;
    const controls = elements(view);
    controls
      .find(element => element.props["aria-label"] === "Exclude Jumalanpalvelus")
      ?.props.onChange({ currentTarget: { checked: true } });
    controls
      .find(element => element.props["aria-label"] === "Edit title for Jumalanpalvelus")
      ?.props.onChange({ currentTarget: { value: "Paikallinen otsikko" } });
    controls
      .find(element => element.props["aria-label"] === "Edit copy for Jumalanpalvelus")
      ?.props.onChange({ currentTarget: { value: "Paikallinen kuvaus" } });
    controls
      .find(element => element.props["aria-label"] === "Event category")
      ?.props.onChange({ currentTarget: { value: "Musiikki" } });
    controls
      .find(element => element.props["aria-label"] === "Event range start")
      ?.props.onChange({ currentTarget: { value: "2026-12-05" } });
    controls
      .find(element => element.props["aria-label"] === "Event range end")
      ?.props.onChange({ currentTarget: { value: "2026-12-20" } });
    controls
      .find(element => element.props["aria-label"] === "Include church-year hymns")
      ?.props.onChange({ currentTarget: { checked: false } });
    expect(props.onExclude).toHaveBeenCalledWith("one", true);
    expect(props.onTitleChange).toHaveBeenCalledWith("one", "Paikallinen otsikko");
    expect(props.onDescriptionChange).toHaveBeenCalledWith("one", "Paikallinen kuvaus");
    expect(props.onCategoryChange).toHaveBeenCalledWith("Musiikki");
    expect(props.onFromChange).toHaveBeenCalledWith("2026-12-05");
    expect(props.onToChange).toHaveBeenCalledWith("2026-12-20");
    expect(props.onToggle).toHaveBeenCalledWith("hymns", false);
  });

  it("emits an event layer, selected event, map and service fields from view actions", () => {
    const props = viewProps();
    const controls = elements(EventsPanelView(props) as unknown as ReactNode);
    const buttons = controls.filter(element => element.type === "button");
    buttons.find(element => element.props.children === "Update event list layer")?.props.onClick();
    buttons.filter(element => element.props.children === "Select for map or service")[0]?.props.onClick();
    buttons.filter(element => element.props.children === "Insert event map")[0]?.props.onClick();
    buttons.filter(element => element.props.children === "Use for service slide")[0]?.props.onClick();
    expect(props.onInsertEvents).toHaveBeenCalledOnce();
    expect(props.onSelectEvent).toHaveBeenCalledWith("one");
    expect(props.onInsertMap).toHaveBeenCalledWith(events[0]);
    expect(props.onInsertService).toHaveBeenCalledWith(events[0]);
  });

  it("shows loading, ready and unavailable states", () => {
    const loading = renderToStaticMarkup(createElement(EventsPanelView, viewProps({ status: "loading" })));
    const offline = renderToStaticMarkup(
      createElement(EventsPanelView, viewProps({ status: "unavailable", error: "Network offline" })),
    );
    expect(loading).toContain('role="status"');
    expect(loading).toContain("Loading events");
    expect(offline).toContain('role="alert"');
    expect(offline).toContain("Network offline");
  });
});

describe("event map and service output", () => {
  it("turns fetched SVG into a self-contained image layer", async () => {
    const client = sieveClient();
    const layer = await createEventMapLayer(client, events[0], { zoom: 15 });
    expect(client.getMapSvg).toHaveBeenCalledWith("church", "2026-12-06", 15);
    expect(layer).toMatchObject({
      id: "event-map-one",
      type: "image",
      width: 640,
      height: 360,
      style: { "object-fit": "contain" },
    });
    expect(layer.src).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(decodeURIComponent(layer.src!.split(",")[1]!)).toContain("<svg>");
  });

  it("rejects empty event map SVG", () => {
    expect(() => svgDataUrl(" ")).toThrow("empty");
  });

  it("maps church-year data to service slide fields", () => {
    const fields = eventServiceFields({
      ...events[0],
      localTitle: "Joulun odotuksen jumalanpalvelus",
      localDescription: "Muokattu kuvaus",
    });
    expect(fields).toEqual({
      date: "2026-12-06",
      time: "10:00",
      endTime: undefined,
      title: "Joulun odotuksen jumalanpalvelus",
      venue: "Riihimäen kirkko",
      description: "Muokattu kuvaus",
      holyDayName: "2. adventtisunnuntai",
      liturgicalColor: "violet",
      hymns: ["2", "8"],
      readings: ["Jes. 40:1–11"],
      psalms: [],
    });
  });
});
