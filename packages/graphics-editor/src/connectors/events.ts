import type { EventItem } from "../types";

export interface SieveEventQuery {
  from: string;
  to: string;
  source?: string;
  category?: string;
  venue?: string;
}

export interface SieveEvent extends EventItem {
  source?: string;
  startsAt?: string;
  endsAt?: string;
  start?: string;
  end?: string;
  [key: string]: unknown;
}

export interface AnnoDateInfo {
  date?: string;
  name?: string;
  title?: string;
  holyDayName?: string;
  sundayName?: string;
  dayName?: string;
  liturgicalColor?: string;
  liturgicalColour?: string;
  color?: string;
  colour?: string;
  readings?: unknown[];
  bibleReadings?: unknown[];
  hymns?: unknown[];
  hymnNumbers?: unknown[];
  songs?: unknown[];
  psalms?: unknown[];
  [key: string]: unknown;
}

export interface EnrichedEvent extends EventItem {
  readings?: unknown[];
  hymns?: unknown[];
  psalms?: unknown[];
}

export interface EventClientRequestOptions {
  accessToken?: string;
  token?: string;
  getAccessToken?: () => string | undefined | Promise<string | undefined>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface SieveClientOptions extends EventClientRequestOptions {
  baseUrl: string;
}

export interface SieveClient {
  listEvents(query: SieveEventQuery): Promise<SieveEvent[]>;
  getEvents(query: SieveEventQuery): Promise<SieveEvent[]>;
  getMapSvg(slug: string, date: string, zoom: number): Promise<string>;
}

export interface AnnoClientOptions extends EventClientRequestOptions {
  baseUrl: string;
}

export interface AnnoClient {
  getDate(date: string): Promise<AnnoDateInfo>;
}

export class EventConnectorRequestError extends Error {
  constructor(
    readonly status: number,
    readonly service: "SiEvE" | "Anno",
    message: string,
  ) {
    super(message);
    this.name = "EventConnectorRequestError";
  }
}

export function parseEventServiceUrl(baseUrl: string, service: "SiEvE" | "Anno"): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new TypeError(`${service} URL must be an absolute URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError(`${service} URL must use http or https`);
  }
  if (url.username || url.password) {
    throw new TypeError(`${service} URL must not contain credentials`);
  }
  url.search = "";
  url.hash = "";
  return url;
}

export async function fetchSieveEvents(
  baseUrl: string,
  query: SieveEventQuery,
  options: EventClientRequestOptions = {},
): Promise<SieveEvent[]> {
  assertIsoDate(query.from, "SiEvE event range start");
  assertIsoDate(query.to, "SiEvE event range end");
  if (query.from > query.to) throw new RangeError("SiEvE event range start cannot be after its end.");
  const endpoint = endpointFor(parseEventServiceUrl(baseUrl, "SiEvE"), "api/v1/events");
  endpoint.searchParams.set("from", query.from);
  endpoint.searchParams.set("to", query.to);
  for (const key of ["source", "category", "venue"] as const) {
    const value = query[key];
    if (value !== undefined && value !== "") endpoint.searchParams.set(key, value);
  }
  const response = await eventFetch(endpoint, "SiEvE", options);
  const body = (await readJson(response, "SiEvE", "event list")) as
    unknown[] | { events?: unknown[]; items?: unknown[]; data?: unknown[] };
  const events = Array.isArray(body) ? body : (body.events ?? body.items ?? body.data);
  if (!Array.isArray(events)) throw new Error("SiEvE returned an invalid event list response.");
  return events.map(normaliseEvent);
}

export async function fetchSieveMapSvg(
  baseUrl: string,
  slug: string,
  date: string,
  zoom: number,
  options: EventClientRequestOptions = {},
): Promise<string> {
  const trimmedSlug = slug.trim();
  if (!trimmedSlug) throw new Error("A SiEvE map slug is required.");
  assertIsoDate(date, "SiEvE map date");
  if (!Number.isFinite(zoom) || zoom < 0) {
    throw new RangeError("A SiEvE map zoom must be a non-negative number.");
  }
  const path = `api/v1/maps/${encodeURIComponent(trimmedSlug)}/${date}/${zoom}.svg`;
  const response = await eventFetch(
    endpointFor(parseEventServiceUrl(baseUrl, "SiEvE"), path),
    "SiEvE",
    options,
    "image/svg+xml",
  );
  const svg = await response.text();
  if (!svg.trim()) throw new Error("SiEvE returned an empty map SVG response.");
  return svg;
}

export async function fetchAnnoDate(
  baseUrl: string,
  date: string,
  options: EventClientRequestOptions = {},
): Promise<AnnoDateInfo> {
  assertIsoDate(date, "Anno date");
  const response = await eventFetch(
    endpointFor(parseEventServiceUrl(baseUrl, "Anno"), `api/v1/date/${encodeURIComponent(date)}`),
    "Anno",
    options,
  );
  const body = (await readJson(response, "Anno", "date")) as
    AnnoDateInfo | { date?: AnnoDateInfo; data?: AnnoDateInfo };
  const value =
    "data" in body && body.data
      ? body.data
      : "date" in body && typeof body.date === "object"
        ? body.date
        : body;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Anno returned an invalid date response.");
  }
  return { date, ...value } as AnnoDateInfo;
}

export function createSieveClient(options: SieveClientOptions): SieveClient {
  const baseUrl = parseEventServiceUrl(options.baseUrl, "SiEvE").href;
  return {
    listEvents: query => fetchSieveEvents(baseUrl, query, options),
    getEvents: query => fetchSieveEvents(baseUrl, query, options),
    getMapSvg: (slug, date, zoom) => fetchSieveMapSvg(baseUrl, slug, date, zoom, options),
  };
}

export function createAnnoClient(options: AnnoClientOptions): AnnoClient {
  const baseUrl = parseEventServiceUrl(options.baseUrl, "Anno").href;
  return { getDate: date => fetchAnnoDate(baseUrl, date, options) };
}

export function eventDate(event: EventItem | SieveEvent): string {
  const raw = event.date || (event as SieveEvent).startsAt || (event as SieveEvent).start;
  if (!raw || typeof raw !== "string") return "";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  return match?.[1] ?? raw;
}

export function eventTime(event: EventItem | SieveEvent): string | undefined {
  if (event.time) return event.time;
  const timestamp = (event as SieveEvent).startsAt ?? (event as SieveEvent).start;
  return timestamp ? extractTime(timestamp) : undefined;
}

export function filterEventsByDateRange<T extends EventItem>(
  events: readonly T[],
  from: string,
  to: string,
): T[] {
  assertIsoDate(from, "Event range start");
  assertIsoDate(to, "Event range end");
  if (from > to) throw new RangeError("Event range start cannot be after its end.");
  return events.filter(event => {
    const date = eventDate(event);
    return date >= from && date <= to;
  });
}

export function groupEventsByDate<T extends EventItem>(events: readonly T[]): Record<string, T[]> {
  const grouped: Record<string, T[]> = Object.create(null) as Record<string, T[]>;
  for (const event of [...events].sort(compareEvents)) {
    const date = eventDate(event);
    if (!date) continue;
    (grouped[date] ??= []).push(event);
  }
  return grouped;
}

export function groupEventsByCategory<T extends EventItem>(events: readonly T[]): Record<string, T[]> {
  const grouped: Record<string, T[]> = Object.create(null) as Record<string, T[]>;
  for (const event of [...events].sort(compareEvents)) {
    const category = event.category?.trim() || "Muu";
    (grouped[category] ??= []).push(event);
  }
  return grouped;
}

export function groupEventsByDateAndCategory<T extends EventItem>(
  events: readonly T[],
): Record<string, Record<string, T[]>> {
  const grouped: Record<string, Record<string, T[]>> = Object.create(null) as Record<
    string,
    Record<string, T[]>
  >;
  for (const [date, dateEvents] of Object.entries(groupEventsByDate(events))) {
    grouped[date] = groupEventsByCategory(dateEvents);
  }
  return grouped;
}

export function filterSieveEvents<T extends EventItem & { source?: string }>(
  events: readonly T[],
  query: SieveEventQuery,
): T[] {
  return filterEventsByDateRange(events, query.from, query.to).filter(
    event =>
      (!query.source || event.source === query.source) &&
      (!query.category || event.category === query.category) &&
      (!query.venue || event.venue === query.venue),
  );
}

export function formatFinnishDate(value: string | Date): string {
  const date = toDate(value);
  if (!date) return "";
  return new Intl.DateTimeFormat("fi-FI", {
    timeZone: "Europe/Helsinki",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatFinnishWeekdayDate(value: string | Date): string {
  const date = toDate(value);
  if (!date) return "";
  return new Intl.DateTimeFormat("fi-FI", {
    timeZone: "Europe/Helsinki",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function formatFinnishTime(value: string | Date | undefined): string {
  if (!value) return "";
  if (typeof value === "string" && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(value)) {
    const [hours, minutes] = value.split(":");
    return `${hours!.padStart(2, "0")}.${minutes}`;
  }
  const date = toDate(value);
  if (!date) return "";
  return new Intl.DateTimeFormat("fi-FI", {
    timeZone: "Europe/Helsinki",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(date)
    .replace(":", ".");
}

export function formatFinnishEventDateTime(event: EventItem | SieveEvent): string {
  const date = formatFinnishDate(eventDate(event));
  const start = event.time ?? eventTime(event);
  if (!date && !start) return "";
  if (!start) return date;
  const startText = formatFinnishTime(start);
  const endText = formatFinnishTime(
    event.endTime ?? extractTime((event as SieveEvent).endsAt ?? (event as SieveEvent).end),
  );
  return `${date}${date ? " klo " : ""}${startText}${endText ? `–${endText}` : ""}`;
}

export function enrichEventsWithAnno(
  events: readonly EventItem[],
  anno: AnnoDateInfo | readonly AnnoDateInfo[] | Record<string, AnnoDateInfo>,
): EnrichedEvent[] {
  const byDate = new Map<string, AnnoDateInfo>();
  if (Array.isArray(anno)) {
    for (const info of anno as readonly AnnoDateInfo[]) {
      if (info.date) byDate.set(info.date, info);
    }
  } else if ("date" in anno || "name" in anno || "title" in anno || "holyDayName" in anno) {
    const info = anno as AnnoDateInfo;
    if (info.date) byDate.set(info.date, info);
  } else {
    for (const [date, info] of Object.entries(anno as Record<string, AnnoDateInfo>)) {
      byDate.set(date, info);
    }
  }

  return events.map(event => {
    const info = byDate.get(eventDate(event));
    if (!info) return { ...event };
    return {
      ...event,
      holyDayName:
        info.holyDayName ?? info.sundayName ?? info.dayName ?? info.name ?? info.title ?? event.holyDayName,
      liturgicalColor:
        info.liturgicalColor ?? info.liturgicalColour ?? info.color ?? info.colour ?? event.liturgicalColor,
      ...(info.readings !== undefined || info.bibleReadings !== undefined
        ? { readings: info.readings ?? info.bibleReadings }
        : {}),
      ...(info.hymns !== undefined || info.hymnNumbers !== undefined || info.songs !== undefined
        ? { hymns: info.hymns ?? info.hymnNumbers ?? info.songs }
        : {}),
      ...(info.psalms !== undefined ? { psalms: info.psalms } : {}),
    };
  });
}

export const filterEventsInRange = filterEventsByDateRange;
export const filterEvents = filterSieveEvents;
export const groupEventsByDay = groupEventsByDate;
export const formatEventDateFi = formatFinnishDate;
export const formatEventDateTimeFi = formatFinnishEventDateTime;
export const enrichEventsWithLiturgy = enrichEventsWithAnno;
export const fetchEventMapSvg = fetchSieveMapSvg;
export const listEvents = fetchSieveEvents;
export const getEventMapSvg = fetchSieveMapSvg;
export const getAnnoDate = fetchAnnoDate;
export const getAnnoLiturgyDate = fetchAnnoDate;
export const createSiEveClient = createSieveClient;
export const createSiEvEClient = createSieveClient;

function normaliseEvent(value: unknown): SieveEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("SiEvE returned an invalid event.");
  }
  const raw = value as Record<string, unknown>;
  const start = stringValue(raw.startDate, raw.startsAt, raw.start, raw.date);
  const rawDate = stringValue(raw.date) ?? start;
  const date = rawDate?.slice(0, 10) ?? "";
  const id = stringValue(raw.id, raw.eventId, raw.slug);
  const title = stringValue(raw.title, raw.name);
  if (!id || !title || !date) throw new Error("SiEvE returned an event missing its id, title or date.");
  return {
    ...raw,
    id,
    title,
    date,
    ...(typeof raw.startsAt === "string" ? { startsAt: raw.startsAt } : {}),
    ...(start && start !== date ? { start } : {}),
    ...(typeof raw.endDate === "string" ? { end: raw.endDate } : {}),
    ...(typeof raw.endsAt === "string" ? { endsAt: raw.endsAt } : {}),
    ...(stringValue(raw.time, raw.startTime)
      ? { time: stringValue(raw.time, raw.startTime) }
      : extractTime(start)
        ? { time: extractTime(start) }
        : {}),
    ...(stringValue(raw.endTime) ? { endTime: stringValue(raw.endTime) } : {}),
    ...(stringValue(raw.venue) ? { venue: stringValue(raw.venue) } : {}),
    ...(stringValue(raw.category) ? { category: stringValue(raw.category) } : {}),
    ...(stringValue(raw.description) ? { description: stringValue(raw.description) } : {}),
    ...(stringValue(raw.source) ? { source: stringValue(raw.source) } : {}),
  };
}

async function eventFetch(
  endpoint: URL,
  service: "SiEvE" | "Anno",
  options: EventClientRequestOptions,
  accept = "application/json",
): Promise<Response> {
  const token = options.accessToken ?? options.token ?? (await options.getAccessToken?.());
  let response: Response;
  try {
    response = await (options.fetch ?? globalThis.fetch)(endpoint, {
      credentials: "omit",
      headers: {
        Accept: accept,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: options.signal,
    });
  } catch (error) {
    throw new Error(
      `${service} could not be reached: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) {
    const detail = await readErrorDetail(response);
    const suffix = detail ? `: ${detail}` : "";
    if (response.status === 401 || response.status === 403) {
      throw new EventConnectorRequestError(
        response.status,
        service,
        `${service} authentication or permission failed (status ${response.status})${suffix}`,
      );
    }
    throw new EventConnectorRequestError(
      response.status,
      service,
      `${service} request failed (status ${response.status})${suffix}`,
    );
  }
  return response;
}

async function readJson(response: Response, service: "SiEvE" | "Anno", kind: string): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error(`${service} returned an invalid JSON ${kind} response.`);
  }
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const contentType = response.headers.get("content-type")?.toLocaleLowerCase() ?? "";
    if (contentType.includes("json")) {
      const body = (await response.json()) as { message?: unknown; error?: unknown; detail?: unknown };
      for (const value of [body.message, body.error, body.detail]) {
        if (typeof value === "string") return value;
      }
    } else {
      return (await response.text()).trim();
    }
  } catch {
    // The status is retained when an error body is malformed.
  }
  return "";
}

function compareEvents(a: EventItem, b: EventItem): number {
  return `${eventDate(a)}T${eventTime(a) ?? "00:00"}`.localeCompare(
    `${eventDate(b)}T${eventTime(b) ?? "00:00"}`,
  );
}

function extractTime(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = /(?:T|\s)(\d{2}):(\d{2})/.exec(value);
  return match ? `${match[1]}:${match[2]}` : /^\d{1,2}:\d{2}/.test(value) ? value : undefined;
}

function toDate(value: string | Date): Date | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) value = `${value}T12:00:00+02:00`;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function assertIsoDate(value: string, label: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError(`${label} must use YYYY-MM-DD.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`${label} must be a valid calendar date.`);
  }
}

function stringValue(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value.length > 0);
}

function endpointFor(base: URL, path: string): URL {
  const root = base.href.endsWith("/") ? base.href : `${base.href}/`;
  return new URL(path.replace(/^\//, ""), root);
}
