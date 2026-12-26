import type { EventItem, Layer } from "./types";

export type EventTypographyRole = "date" | "time" | "title" | "venue" | "body";

export interface EventTypographyStyle {
  color?: string;
  fontFamily?: string;
  fontSize?: number;
  fontStyle?: "normal" | "italic";
  fontWeight?: number | string;
  letterSpacing?: number;
  lineHeight?: number;
  marginBottom?: number;
}

export type EventTypography = Record<EventTypographyRole, EventTypographyStyle>;

export interface EventFlowBlock {
  id: string;
  date: string;
  dateLabel: string;
  events: EventItem[];
  estimatedHeight: number;
}

export interface EventFlowLayout {
  blocks: EventFlowBlock[];
  columns: EventFlowBlock[][];
  columnCount: 3 | 4;
  columnGap: number;
  estimatedHeight: number;
  capacity: number;
  overflow: boolean;
}

export interface EventFlowOptions {
  columns?: number;
  columnGap?: number;
  containerHeight?: number;
  containerWidth?: number;
  typography?: Partial<EventTypography>;
}

const roleNames = ["date", "time", "title", "venue", "body"] as const;

export const DEFAULT_EVENT_TYPOGRAPHY: EventTypography = {
  date: { fontSize: 18, fontWeight: 700, lineHeight: 1.12, marginBottom: 6 },
  time: { fontSize: 12, fontWeight: 700, lineHeight: 1.15 },
  title: { fontSize: 14, fontWeight: 700, lineHeight: 1.2, marginBottom: 2 },
  venue: { fontSize: 11, fontStyle: "italic", lineHeight: 1.2 },
  body: { fontSize: 11, lineHeight: 1.28, marginBottom: 7 },
};

export function eventColumnCount(value: number | undefined): 3 | 4 {
  return Math.round(value ?? 3) >= 4 ? 4 : 3;
}

export function eventColumnGap(value: number | undefined): number {
  return Number.isFinite(value) && (value ?? -1) >= 0 ? (value as number) : 16;
}

export function visibleEventItems(items: readonly EventItem[]): EventItem[] {
  return items
    .filter(item => !item.excluded)
    .slice()
    .sort(compareEvents);
}

export function formatEventDateHeading(date: string): string {
  const parsed = new Date(`${date}T12:00:00+02:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("fi-FI", {
    timeZone: "Europe/Helsinki",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(parsed);
}

export function groupEventFlow(items: readonly EventItem[]): EventFlowBlock[] {
  const groups = new Map<string, EventItem[]>();
  for (const item of visibleEventItems(items)) {
    const date = item.date.slice(0, 10);
    const events = groups.get(date) ?? [];
    events.push(item);
    groups.set(date, events);
  }
  return [...groups].map(([date, events]) => ({
    id: `event-date-${date}`,
    date,
    dateLabel: formatEventDateHeading(date),
    events,
    estimatedHeight: 0,
  }));
}

export function eventTypographyForLayer(layer: Layer): EventTypography {
  const base = {
    fontFamily: stringStyle(layer, "font-family", layer.textStyle?.fontFamily ?? "Arial, sans-serif"),
    color: stringStyle(layer, "color", "#111"),
  };
  return Object.fromEntries(
    roleNames.map(role => [
      role,
      {
        ...DEFAULT_EVENT_TYPOGRAPHY[role],
        ...base,
        fontSize: numberStyle(layer, `event-${role}-font-size`, DEFAULT_EVENT_TYPOGRAPHY[role].fontSize),
        fontWeight: weightStyle(
          layer,
          `event-${role}-font-weight`,
          DEFAULT_EVENT_TYPOGRAPHY[role].fontWeight,
        ),
        fontStyle:
          stringStyle(layer, `event-${role}-font-style`, "") === "italic"
            ? ("italic" as const)
            : DEFAULT_EVENT_TYPOGRAPHY[role].fontStyle,
        color: stringStyle(layer, `event-${role}-color`, base.color),
        fontFamily: stringStyle(layer, `event-${role}-font-family`, base.fontFamily),
        lineHeight: numberStyle(
          layer,
          `event-${role}-line-height`,
          DEFAULT_EVENT_TYPOGRAPHY[role].lineHeight,
        ),
      },
    ]),
  ) as EventTypography;
}

export function estimateEventBlockHeight(
  block: Omit<EventFlowBlock, "estimatedHeight">,
  options: Pick<EventFlowOptions, "containerWidth" | "columns" | "columnGap" | "typography"> = {},
): number {
  const typography = mergedTypography(options.typography);
  const columns = eventColumnCount(options.columns);
  const width =
    ((options.containerWidth ?? 900) - eventColumnGap(options.columnGap) * (columns - 1)) / columns;
  let height = roleHeight(typography.date, block.dateLabel, width) + typography.date.marginBottom!;
  for (const item of block.events) {
    const time = [item.time, item.endTime].filter(Boolean).join("–");
    const details = [item.venue, item.category].filter(Boolean).join(" · ");
    height += roleHeight(typography.time, time, width);
    height += roleHeight(typography.title, item.title, width);
    if (details) height += roleHeight(typography.venue, details, width);
    if (item.description) height += roleHeight(typography.body, item.description, width);
    height += typography.title.marginBottom ?? 2;
  }
  height += typography.body.marginBottom ?? 7;
  return Math.max(1, Math.ceil(height));
}

export function layoutEventFlow(
  items: readonly EventItem[],
  options: EventFlowOptions = {},
): EventFlowLayout {
  const columnsCount = eventColumnCount(options.columns);
  const columnGap = eventColumnGap(options.columnGap);
  const blocks = groupEventFlow(items).map(block => ({
    ...block,
    estimatedHeight: estimateEventBlockHeight(block, options),
  }));
  const containerHeight = Math.max(1, options.containerHeight ?? 1000);
  const columns: EventFlowBlock[][] = Array.from({ length: columnsCount }, () => []);
  const columnHeights = columns.map(() => 0);
  let overflow = false;

  for (const block of blocks) {
    const minHeight = Math.min(...columnHeights);
    let target = columnHeights.findIndex(
      height => height === minHeight && height + block.estimatedHeight <= containerHeight,
    );
    if (target < 0) {
      target = columnHeights.indexOf(minHeight);
      overflow = true;
    }
    columns[target].push(block);
    columnHeights[target] += block.estimatedHeight;
  }

  const estimatedHeight = blocks.reduce((sum, block) => sum + block.estimatedHeight, 0);
  return {
    blocks,
    columns: columns as EventFlowBlock[][],
    columnCount: columnsCount,
    columnGap,
    estimatedHeight,
    capacity: containerHeight * columnsCount,
    overflow: overflow || estimatedHeight > containerHeight * columnsCount,
  };
}

export function eventFlowOverflows(
  layout: Pick<EventFlowLayout, "estimatedHeight" | "capacity"> & Partial<Pick<EventFlowLayout, "overflow">>,
): boolean {
  return Boolean(layout.overflow) || layout.estimatedHeight > layout.capacity;
}

function compareEvents(a: EventItem, b: EventItem): number {
  return `${a.date}T${a.time ?? "00:00"}`.localeCompare(`${b.date}T${b.time ?? "00:00"}`);
}

function mergedTypography(value: Partial<EventTypography> | undefined): EventTypography {
  return Object.fromEntries(
    roleNames.map(role => [
      role,
      {
        ...DEFAULT_EVENT_TYPOGRAPHY[role],
        ...value?.[role],
      },
    ]),
  ) as EventTypography;
}

function roleHeight(style: EventTypographyStyle, text: string, width: number): number {
  if (!text) return 0;
  const lineCount = text.split("\n").reduce((count, line) => {
    const averageCharWidth = (style.fontSize ?? 12) * 0.55;
    return count + Math.max(1, Math.ceil(line.length / Math.max(1, Math.floor(width / averageCharWidth))));
  }, 0);
  return lineCount * (style.fontSize ?? 12) * (style.lineHeight ?? 1.2);
}

function numberStyle(layer: Layer, key: string, fallback: number | undefined): number | undefined {
  const value = layer.style?.[key] ?? layer.style?.[`--${key}`] ?? fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function weightStyle(
  layer: Layer,
  key: string,
  fallback: number | string | undefined,
): number | string | undefined {
  const value = layer.style?.[key];
  const alternate = layer.style?.[`--${key}`];
  return typeof value === "number" || typeof value === "string"
    ? value
    : typeof alternate === "number" || typeof alternate === "string"
      ? alternate
      : fallback;
}

function stringStyle(layer: Layer, key: string, fallback: string): string {
  const value = layer.style?.[key] ?? layer.style?.[`--${key}`];
  return typeof value === "string" && value ? value : fallback;
}
