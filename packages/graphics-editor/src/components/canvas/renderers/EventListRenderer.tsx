import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  eventColumnCount,
  eventColumnGap,
  eventTypographyForLayer,
  layoutEventFlow,
  type EventTypographyRole,
  type EventTypographyStyle,
} from "../../../event-flow";
import type { EventItem, Layer } from "../../../types";

export interface EventListRendererProps {
  layer: Layer;
  onOverflowChange?: (overflow: boolean) => void;
}

export interface EventListOverflowMetrics {
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
}

export function detectEventListOverflow(metrics: EventListOverflowMetrics): boolean {
  return metrics.scrollHeight > metrics.clientHeight + 1 || metrics.scrollWidth > metrics.clientWidth + 1;
}

export function eventRoleStyle(style: EventTypographyStyle): CSSProperties {
  return {
    color: style.color,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize === undefined ? undefined : `${style.fontSize}px`,
    fontStyle: style.fontStyle,
    fontWeight: style.fontWeight,
    letterSpacing: style.letterSpacing === undefined ? undefined : `${style.letterSpacing}px`,
    lineHeight: style.lineHeight,
  };
}

export function eventListRootStyle(layer: Layer): CSSProperties {
  return {
    position: "relative",
    width: "100%",
    height: "100%",
    boxSizing: "border-box",
    columnCount: eventColumnCount(layer.columns),
    columnGap: `${eventColumnGap(layer.columnGap)}px`,
    columnFill: "auto",
    display: "grid",
    gridTemplateColumns: `repeat(${eventColumnCount(layer.columns)}, minmax(0, 1fr))`,
    overflow: "hidden",
    color: "#111",
    hyphens: "auto",
    WebkitHyphens: "auto",
    overflowWrap: "anywhere",
    pointerEvents: "none",
  };
}

export function EventListRenderer({ layer, onOverflowChange }: EventListRendererProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const typography = eventTypographyForLayer(layer);
  const layout = layoutEventFlow(layer.eventItems ?? [], {
    columns: eventColumnCount(layer.columns),
    columnGap: eventColumnGap(layer.columnGap),
    containerHeight: layer.height,
    containerWidth: layer.width,
    typography,
  });

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const next = detectEventListOverflow({
        clientWidth: root.clientWidth,
        clientHeight: root.clientHeight,
        scrollWidth: root.scrollWidth,
        scrollHeight: root.scrollHeight,
      });
      setOverflow(next);
      onOverflowChange?.(next);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(root);
    let active = true;
    void document.fonts?.ready.then(() => {
      if (active) measure();
    });
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [layer, onOverflowChange]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div
        ref={rootRef}
        className="wegra-event-list"
        lang="fi"
        data-event-columns={eventColumnCount(layer.columns)}
        aria-label="Tapahtumat"
        style={eventListRootStyle(layer)}
      >
        {layout.columns.map((column, index) => (
          <div className="wegra-event-list__column" data-event-column={index + 1} key={index}>
            {column.map(block => (
              <section
                className="wegra-event-list__date"
                key={block.id}
                data-event-date={block.date}
                style={{
                  display: "block",
                  breakInside: "avoid",
                  pageBreakInside: "avoid",
                }}
              >
                <div
                  className="wegra-event-list__date-heading"
                  data-typography-role="date"
                  style={{
                    ...eventRoleStyle(typography.date),
                    margin: `0 0 ${typography.date.marginBottom ?? 0}px`,
                  }}
                >
                  {block.dateLabel}
                </div>
                {block.events.map(item => renderEvent(item, typography))}
              </section>
            ))}
          </div>
        ))}
      </div>
      {overflow ? (
        <div
          role="status"
          aria-label="Event list overflow"
          className="wegra-event-list__overflow"
          data-overflow="true"
          style={{
            position: "absolute",
            right: 6,
            bottom: 6,
            padding: "2px 6px",
            borderRadius: 3,
            color: "#fff",
            background: "#b42318",
            font: "600 11px Arial, sans-serif",
            pointerEvents: "none",
          }}
        >
          Lisää tekstiä kuin laatikkoon mahtuu
        </div>
      ) : null}
    </div>
  );
}

function renderEvent(item: EventItem, typography: ReturnType<typeof eventTypographyForLayer>) {
  const time = [item.time, item.endTime].filter(Boolean).join("–");
  const venue = [item.venue, item.category].filter(Boolean).join(" · ");
  return (
    <article
      className="wegra-event-list__event"
      data-event-id={item.id}
      key={item.id}
      style={{ breakInside: "avoid", pageBreakInside: "avoid", margin: 0 }}
    >
      {time ? (
        <span data-typography-role="time" style={eventRoleStyle(typography.time)}>
          {time}{" "}
        </span>
      ) : null}
      <span
        data-typography-role="title"
        style={{
          ...eventRoleStyle(typography.title),
          marginBottom: typography.title.marginBottom ?? 0,
        }}
      >
        {item.title}
      </span>
      {venue ? (
        <div data-typography-role="venue" style={eventRoleStyle(typography.venue)}>
          {venue}
        </div>
      ) : null}
      {item.description ? (
        <div
          data-typography-role="body"
          style={{
            ...eventRoleStyle(typography.body),
            marginBottom: typography.body.marginBottom ?? 0,
          }}
        >
          {item.description}
        </div>
      ) : null}
      {item.holyDayName ? (
        <div data-typography-role="body" style={eventRoleStyle(typography.body)}>
          {item.holyDayName}
        </div>
      ) : null}
    </article>
  );
}

export function eventRoleTypography(layer: Layer, role: EventTypographyRole): EventTypographyStyle {
  return eventTypographyForLayer(layer)[role];
}
