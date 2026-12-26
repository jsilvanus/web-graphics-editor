import { describe, expect, it } from "vitest";
import {
  DEFAULT_EVENT_TYPOGRAPHY,
  eventColumnCount,
  eventColumnGap,
  eventFlowOverflows,
  eventTypographyForLayer,
  formatEventDateHeading,
  groupEventFlow,
  layoutEventFlow,
  visibleEventItems,
} from "./event-flow";
import type { EventItem, Layer } from "./types";

const events: EventItem[] = Array.from({ length: 52 }, (_, index) => ({
  id: `event-${index}`,
  date: `2026-12-${String((index % 26) + 1).padStart(2, "0")}`,
  time: `${String(8 + (index % 10)).padStart(2, "0")}:00`,
  title: `Tapahtuma ${index}: seurakunnan yhteinen ilta`,
  venue: index % 2 ? "Kirkkosali" : "Seurakuntatalo",
  description: "Tapahtuman kuvaus kertoo ohjelmasta, järjestäjästä ja osallistujille tärkeistä asioista.",
}));

describe("event flow helpers", () => {
  it("orders and removes excluded items without mutating its input", () => {
    const input = [events[2], { ...events[0], excluded: true }, events[1], { ...events[3], time: undefined }];
    const snapshot = input.slice();
    expect(visibleEventItems(input).map(item => item.id)).toEqual(["event-1", "event-2", "event-3"]);
    expect(input).toEqual(snapshot);
  });

  it("flows 52 events into date blocks while preserving every event once", () => {
    const blocks = groupEventFlow(events);
    expect(blocks).toHaveLength(26);
    expect(blocks.flatMap(block => block.events)).toHaveLength(52);
    expect(blocks.every(block => block.events.length === 2)).toBe(true);
  });

  it.each([
    [undefined, 3],
    [1, 3],
    [3, 3],
    [4, 4],
    [12, 4],
  ])("normalizes %s columns to %s", (value, expected) => {
    expect(eventColumnCount(value)).toBe(expected);
  });

  it.each([
    [undefined, 16],
    [-1, 16],
    [Number.NaN, 16],
    [0, 0],
    [24, 24],
  ])("normalizes %s column gap to %s", (value, expected) => {
    expect(eventColumnGap(value)).toBe(expected);
  });

  it("formats date headings in Finnish", () => {
    expect(formatEventDateHeading("2026-12-24")).toMatch(/torstai.*24.*joulukuuta/i);
  });

  it("keeps event date blocks intact across three columns", () => {
    const layout = layoutEventFlow(events, {
      columns: 3,
      containerWidth: 780,
      containerHeight: 3000,
    });
    expect(layout.columns).toHaveLength(3);
    expect(layout.blocks.every(block => block.events.length === 2)).toBe(true);
    expect(
      layout.columns.flatMap(column => column.flatMap(block => block.events.map(item => item.id))),
    ).toHaveLength(52);
  });

  it("reports overflow when a four-column capacity is too small", () => {
    const layout = layoutEventFlow(events, {
      columns: 4,
      containerWidth: 800,
      containerHeight: 120,
    });
    expect(layout.columns).toHaveLength(4);
    expect(layout.overflow).toBe(true);
    expect(eventFlowOverflows(layout)).toBe(true);
  });

  it("does not report overflow for a generous four-column page", () => {
    const layout = layoutEventFlow(events, {
      columns: 4,
      containerWidth: 1000,
      containerHeight: 5000,
    });
    expect(layout.columns).toHaveLength(4);
    expect(layout.overflow).toBe(false);
    expect(eventFlowOverflows(layout)).toBe(false);
  });

  it("derives typography roles from event-list style keys", () => {
    const layer: Layer = {
      id: "events",
      type: "event-list",
      x: 0,
      y: 0,
      width: 900,
      height: 1200,
      textStyle: { fontFamily: "Martti", fontSize: 12 },
      style: {
        "event-date-font-size": 26,
        "event-title-font-weight": 500,
        "event-time-color": "#005aa7",
        "event-body-line-height": 1.5,
      },
    };
    const typography = eventTypographyForLayer(layer);
    expect(typography.date.fontSize).toBe(26);
    expect(typography.title.fontWeight).toBe(500);
    expect(typography.time.color).toBe("#005aa7");
    expect(typography.body.lineHeight).toBe(1.5);
    expect(typography.title.fontFamily).toBe("Martti");
    expect(typography.body).not.toBe(DEFAULT_EVENT_TYPOGRAPHY.body);
  });

  it("treats a date group as the indivisible flow unit", () => {
    const layout = layoutEventFlow(events.slice(0, 6), {
      columns: 3,
      containerWidth: 600,
      containerHeight: layoutSafeHeight(events.slice(0, 26)),
    });
    for (const column of layout.columns.slice(0, 3)) {
      expect(column.every(block => block.events.length === 1)).toBe(true);
    }
  });
});

function layoutSafeHeight(items: EventItem[]) {
  return Math.max(
    1,
    ...layoutEventFlow(items, { columns: 3, containerWidth: 600, containerHeight: 1 }).blocks.map(
      block => block.estimatedHeight,
    ),
  );
}
