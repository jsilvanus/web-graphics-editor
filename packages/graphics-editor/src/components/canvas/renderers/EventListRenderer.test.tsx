import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EventItem, Layer } from "../../../types";
import {
  detectEventListOverflow,
  EventListRenderer,
  eventListRootStyle,
  eventRoleTypography,
} from "./EventListRenderer";

const eventItems: EventItem[] = Array.from({ length: 52 }, (_, index) => ({
  id: `e-${index}`,
  date: `2026-12-${String((index % 13) + 1).padStart(2, "0")}`,
  time: "18:00",
  endTime: "20:00",
  title: `Suomenkielinen tapahtuma ${index}`,
  venue: "Riihimäen kirkko",
  category: "Musiikki",
  description: "Pitkä suomenkielinen kuvaus käyttää automaattista tavutusta leipätekstissä.",
}));

const layer: Layer = {
  id: "events",
  type: "event-list",
  x: 0,
  y: 0,
  width: 900,
  height: 1200,
  columns: 4,
  columnGap: 20,
  eventItems,
};

describe("EventListRenderer", () => {
  it("renders all 52 events in Finnish CSS columns", () => {
    const html = renderToStaticMarkup(<EventListRenderer layer={layer} />);
    expect(html.match(/data-event-id=/g)).toHaveLength(52);
    expect(html).toContain('lang="fi"');
    expect(html).toContain("column-count:4");
    expect(html).toContain("column-gap:20px");
    expect(html).toContain("hyphens:auto");
  });

  it("marks date groups and events as unbreakable blocks", () => {
    const html = renderToStaticMarkup(<EventListRenderer layer={layer} />);
    expect(html.match(/wegra-event-list__date&quot;/g)).toBeNull();
    expect(html.match(/class="wegra-event-list__date"/g)).toHaveLength(13);
    expect(html.match(/class="wegra-event-list__event"/g)).toHaveLength(52);
    expect(html.match(/break-inside:avoid/g)!.length).toBeGreaterThanOrEqual(65);
  });

  it("renders each typography role", () => {
    const html = renderToStaticMarkup(<EventListRenderer layer={layer} />);
    for (const role of ["date", "time", "title", "venue", "body"]) {
      expect(html).toContain(`data-typography-role="${role}"`);
    }
  });

  it("omits excluded events", () => {
    const html = renderToStaticMarkup(
      <EventListRenderer
        layer={{ ...layer, eventItems: [{ ...eventItems[0], excluded: true }, eventItems[1]] }}
      />,
    );
    expect(html).not.toContain('data-event-id="e-0"');
    expect(html).toContain('data-event-id="e-1"');
  });

  it.each([
    [{ clientWidth: 900, clientHeight: 1200, scrollWidth: 900, scrollHeight: 1200 }, false],
    [{ clientWidth: 900, clientHeight: 1200, scrollWidth: 901, scrollHeight: 1200 }, false],
    [{ clientWidth: 900, clientHeight: 1200, scrollWidth: 902, scrollHeight: 1200 }, true],
    [{ clientWidth: 900, clientHeight: 1200, scrollWidth: 900, scrollHeight: 1202 }, true],
  ])("detects overflow metrics %#", (metrics, overflow) => {
    expect(detectEventListOverflow(metrics)).toBe(overflow);
  });

  it("uses four-column CSS and exposes role typography styles", () => {
    expect(eventListRootStyle(layer)).toMatchObject({
      columnCount: 4,
      columnGap: "20px",
      columnFill: "auto",
      overflow: "hidden",
    });
    expect(eventRoleTypography(layer, "date").fontWeight).toBe(700);
  });
});
