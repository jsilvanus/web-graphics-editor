import { useCallback, useEffect, useMemo, useState, type FC } from "react";
import {
  enrichEventsWithAnno,
  type AnnoClient,
  type AnnoDateInfo,
  type EnrichedEvent,
  type SieveClient,
  type SieveEvent,
  type SieveEventQuery,
} from "../../connectors/events";
import type { EventItem, Layer } from "../../types";

export type EventsPanelSieveClient = Pick<SieveClient, "listEvents" | "getMapSvg">;
export type EventsPanelAnnoClient = Pick<AnnoClient, "getDate">;

export interface ChurchYearToggles {
  headings: boolean;
  hymns: boolean;
  readings: boolean;
}

export interface EventServiceFields {
  date: string;
  time?: string;
  endTime?: string;
  title: string;
  venue?: string;
  description?: string;
  holyDayName?: string;
  liturgicalColor?: string;
  hymns: string[];
  readings: string[];
  psalms: string[];
}

export interface EventsPanelProps {
  sieveClient?: EventsPanelSieveClient;
  siEveClient?: EventsPanelSieveClient;
  annoClient?: EventsPanelAnnoClient;
  clients?: {
    sieve?: EventsPanelSieveClient;
    anno?: EventsPanelAnnoClient;
  };
  initialMonth?: string;
  initialFrom?: string;
  initialTo?: string;
  initialEventListLayer?: Layer;
  eventListLayer?: Layer;
  onEventListChange?: (layer: Layer) => void;
  onInsertEventList?: (layer: Layer) => void;
  onMapLayerChange?: (layer: Layer) => void;
  onInsertMapLayer?: (layer: Layer) => void;
  onServiceFieldsChange?: (fields: EventServiceFields) => void;
  onInsertServiceFields?: (fields: EventServiceFields) => void;
}

export interface EventsPanelLoadOptions {
  sieveClient: EventsPanelSieveClient;
  annoClient?: EventsPanelAnnoClient;
  month?: string;
  from?: string;
  to?: string;
  toggles: ChurchYearToggles;
  signal?: AbortSignal;
}

export interface EventsPanelData {
  events: CuratedEvent[];
  sourceEvents: CuratedEvent[];
  anno: Record<string, AnnoDateInfo>;
}

export type CuratedEvent = EnrichedEvent & {
  localTitle?: string;
  localDescription?: string;
  slug?: string;
  mapSlug?: string;
};

export interface EventsPanelViewProps {
  month: string;
  from: string;
  to: string;
  events: CuratedEvent[];
  category: string;
  venue: string;
  categories: string[];
  venues: string[];
  toggles: ChurchYearToggles;
  status: "idle" | "loading" | "ready" | "unavailable";
  error?: string | null;
  selectedEventId?: string;
  onMonthChange: (month: string) => void;
  onFromChange: (from: string) => void;
  onToChange: (to: string) => void;
  onCategoryChange: (category: string) => void;
  onVenueChange: (venue: string) => void;
  onToggle: (key: keyof ChurchYearToggles, value: boolean) => void;
  onReload: () => void;
  onExclude: (id: string, excluded: boolean) => void;
  onTitleChange: (id: string, title: string) => void;
  onDescriptionChange: (id: string, description: string) => void;
  onInsertEvents: () => void;
  onSelectEvent: (id: string) => void;
  onInsertMap: (event: CuratedEvent) => void;
  onInsertService: (event: CuratedEvent) => void;
}

const DEFAULT_TOGGLES: ChurchYearToggles = { headings: true, hymns: true, readings: true };

export function monthDateRange(month: string): { from: string; to: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) throw new TypeError("Event month must use YYYY-MM.");
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) throw new RangeError("Event month must be 01–12.");
  const from = `${match[1]}-${match[2]}-01`;
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from, to: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, "0")}` };
}

export async function loadEventsPanelData(options: EventsPanelLoadOptions): Promise<EventsPanelData> {
  const range = eventDateRange(options);
  const query: SieveEventQuery = { from: range.from, to: range.to };
  const events = await options.sieveClient.listEvents(query);
  const dates = [...new Set(events.map(event => event.date.slice(0, 10)).filter(Boolean))].sort();
  if (!options.annoClient || dates.length === 0) {
    return {
      sourceEvents: events,
      events: events.map(event => applyChurchYearToggles(event, options.toggles)),
      anno: {},
    };
  }

  const info = await Promise.all(
    dates.map(async date => [date, await options.annoClient!.getDate(date)] as const),
  );
  const anno = Object.fromEntries(info);
  const sourceEvents = enrichEventsWithAnno(events, anno);
  return {
    anno,
    sourceEvents,
    events: sourceEvents.map(event => applyChurchYearToggles(event, options.toggles)),
  };
}

export function filterEventsPanelItems(
  events: readonly CuratedEvent[],
  category = "",
  venue = "",
): CuratedEvent[] {
  return events.filter(
    event => (!category || event.category === category) && (!venue || event.venue === venue),
  );
}

export function updateCuratedEvent(
  events: readonly CuratedEvent[],
  id: string,
  patch: Partial<CuratedEvent>,
): CuratedEvent[] {
  return events.map(event => (event.id === id ? { ...event, ...patch } : event));
}

export function applyChurchYearToggles(event: EnrichedEvent, toggles: ChurchYearToggles): CuratedEvent {
  const { holyDayName, hymns, readings, psalms, ...base } = event;
  return {
    ...base,
    ...(toggles.headings && holyDayName ? { holyDayName } : {}),
    ...(toggles.hymns && hymns ? { hymns } : {}),
    ...(toggles.readings && readings ? { readings } : {}),
    ...(toggles.readings && psalms ? { psalms } : {}),
  };
}

export function curatedEventItems(events: readonly CuratedEvent[], toggles: ChurchYearToggles): EventItem[] {
  return events.map(event => {
    const curated = applyChurchYearToggles(event, toggles);
    return {
      ...curated,
      title: event.localTitle ?? event.title,
      description: event.localDescription ?? event.description,
    };
  });
}

export function createEventListLayer(
  events: readonly CuratedEvent[],
  options: {
    id?: string;
    existing?: Layer;
    toggles?: ChurchYearToggles;
    columns?: number;
    columnGap?: number;
    category?: string;
    venue?: string;
  } = {},
): Layer {
  const toggles = options.toggles ?? DEFAULT_TOGGLES;
  const filtered = filterEventsPanelItems(events, options.category, options.venue);
  return {
    id: options.id ?? options.existing?.id ?? "event-list",
    name: options.existing?.name ?? "Tapahtumat",
    x: options.existing?.x ?? 0,
    y: options.existing?.y ?? 0,
    width: options.existing?.width ?? 900,
    height: options.existing?.height ?? 1200,
    ...options.existing,
    type: "event-list",
    columns: options.columns ?? options.existing?.columns ?? 3,
    columnGap: options.columnGap ?? options.existing?.columnGap ?? 18,
    eventItems: curatedEventItems(filtered, toggles),
  };
}

export function eventServiceFields(event: CuratedEvent): EventServiceFields {
  return {
    date: event.date,
    time: event.time,
    endTime: event.endTime,
    title: event.localTitle ?? event.title,
    venue: event.venue,
    description: event.localDescription ?? event.description,
    holyDayName: event.holyDayName,
    liturgicalColor: event.liturgicalColor,
    readings: stringList(event.readings),
    hymns: stringList(event.hymns),
    psalms: stringList(event.psalms),
  };
}

export function svgDataUrl(svg: string): string {
  const source = svg.trim();
  if (!source) throw new Error("The event map SVG is empty.");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
}

export async function createEventMapLayer(
  client: EventsPanelSieveClient,
  event: CuratedEvent | SieveEvent,
  options: { id?: string; zoom?: number; x?: number; y?: number; width?: number; height?: number } = {},
): Promise<Layer> {
  const mapEvent = event as CuratedEvent;
  const slug = stringValue(mapEvent.mapSlug, mapEvent.slug, event.id);
  if (!slug) throw new Error("The selected event has no map slug.");
  const svg = await client.getMapSvg(slug, event.date.slice(0, 10), options.zoom ?? 16);
  return {
    id: options.id ?? `event-map-${event.id}`,
    name: `Kartta: ${event.title}`,
    type: "image",
    x: options.x ?? 0,
    y: options.y ?? 0,
    width: options.width ?? 640,
    height: options.height ?? 360,
    src: svgDataUrl(svg),
    style: { "object-fit": "contain" },
  };
}

export const EventsPanelView: FC<EventsPanelViewProps> = props => {
  const visible = filterEventsPanelItems(props.events, props.category, props.venue);
  return (
    <section className="ge-section" aria-labelledby="events-panel-title">
      <h2 id="events-panel-title">Events &amp; Church Year</h2>
      <label>
        Month
        <input
          aria-label="Event month"
          type="month"
          value={props.month}
          onChange={event => props.onMonthChange(event.currentTarget.value)}
        />
      </label>
      <label>
        From
        <input
          aria-label="Event range start"
          type="date"
          value={props.from}
          onChange={event => props.onFromChange(event.currentTarget.value)}
        />
      </label>
      <label>
        To
        <input
          aria-label="Event range end"
          type="date"
          value={props.to}
          onChange={event => props.onToChange(event.currentTarget.value)}
        />
      </label>
      <button type="button" onClick={props.onReload} disabled={props.status === "loading"}>
        Load events
      </button>
      <label>
        Category
        <select
          aria-label="Event category"
          value={props.category}
          onChange={event => props.onCategoryChange(event.currentTarget.value)}
        >
          <option value="">All categories</option>
          {props.categories.map(category => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
      </label>
      <label>
        Venue
        <select
          aria-label="Event venue"
          value={props.venue}
          onChange={event => props.onVenueChange(event.currentTarget.value)}
        >
          <option value="">All venues</option>
          {props.venues.map(venue => (
            <option key={venue} value={venue}>
              {venue}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Church year</legend>
        {(["headings", "hymns", "readings"] as const).map(key => (
          <label key={key}>
            <input
              type="checkbox"
              aria-label={`Include church-year ${key}`}
              checked={props.toggles[key]}
              onChange={event => props.onToggle(key, event.currentTarget.checked)}
            />
            {key[0]!.toUpperCase() + key.slice(1)}
          </label>
        ))}
      </fieldset>
      {props.status === "loading" ? <p role="status">Loading events…</p> : null}
      {props.status === "unavailable" ? (
        <div role="alert">
          <p>Events could not be loaded.</p>
          {props.error ? <p>{props.error}</p> : null}
        </div>
      ) : null}
      <div aria-label="Curated events">
        {visible.map(event => (
          <article key={event.id} data-event-id={event.id}>
            <label>
              <input
                type="checkbox"
                aria-label={`Exclude ${event.title}`}
                checked={Boolean(event.excluded)}
                onChange={input => props.onExclude(event.id, input.currentTarget.checked)}
              />
              Exclude
            </label>
            <input
              aria-label={`Edit title for ${event.title}`}
              value={event.localTitle ?? event.title}
              onChange={input => props.onTitleChange(event.id, input.currentTarget.value)}
            />
            <textarea
              aria-label={`Edit copy for ${event.title}`}
              value={event.localDescription ?? event.description ?? ""}
              onChange={input => props.onDescriptionChange(event.id, input.currentTarget.value)}
            />
            <p>
              {event.date}
              {event.time ? ` · ${event.time}` : ""}
              {event.venue ? ` · ${event.venue}` : ""}
            </p>
            {props.toggles.headings && event.holyDayName ? <p>{event.holyDayName}</p> : null}
            {props.toggles.hymns && stringList(event.hymns).length ? (
              <p>Hymns: {stringList(event.hymns).join(", ")}</p>
            ) : null}
            {props.toggles.readings && stringList(event.readings).length ? (
              <p>Readings: {stringList(event.readings).join(", ")}</p>
            ) : null}
            <button type="button" onClick={() => props.onSelectEvent(event.id)}>
              Select for map or service
            </button>
            <button type="button" onClick={() => props.onInsertMap(event)}>
              Insert event map
            </button>
            <button type="button" onClick={() => props.onInsertService(event)}>
              Use for service slide
            </button>
          </article>
        ))}
      </div>
      {props.selectedEventId ? <p role="status">Selected event: {props.selectedEventId}</p> : null}
      <button
        type="button"
        onClick={props.onInsertEvents}
        disabled={props.status !== "ready" || visible.length === 0}
      >
        Update event list layer
      </button>
    </section>
  );
};

export const EventsPanel: FC<EventsPanelProps> = props => {
  const sieveClient = props.sieveClient ?? props.siEveClient ?? props.clients?.sieve;
  const annoClient = props.annoClient ?? props.clients?.anno;
  const [month, setMonth] = useState(props.initialMonth ?? currentMonth());
  const initialRange = monthDateRange(props.initialMonth ?? currentMonth());
  const [from, setFrom] = useState(props.initialFrom ?? initialRange.from);
  const [to, setTo] = useState(props.initialTo ?? initialRange.to);
  const [events, setEvents] = useState<CuratedEvent[]>([]);
  const [sourceEvents, setSourceEvents] = useState<CuratedEvent[]>([]);
  const [category, setCategory] = useState("");
  const [venue, setVenue] = useState("");
  const [toggles, setToggles] = useState<ChurchYearToggles>(DEFAULT_TOGGLES);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "unavailable">("idle");
  const [error, setError] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);
  const existing = props.eventListLayer ?? props.initialEventListLayer;

  useEffect(() => {
    if (!sieveClient) return;
    let active = true;
    setStatus("loading");
    setError(null);
    void loadEventsPanelData({
      sieveClient,
      annoClient,
      from,
      to,
      toggles,
    }).then(
      result => {
        if (!active) return;
        setEvents(result.events);
        setSourceEvents(result.sourceEvents);
        setStatus("ready");
      },
      failure => {
        if (!active) return;
        setError(failure instanceof Error ? failure.message : "The events could not be loaded.");
        setStatus("unavailable");
      },
    );
    return () => {
      active = false;
    };
  }, [sieveClient, annoClient, from, to, reloadKey]);

  const categories = useMemo(
    () => [...new Set(events.map(event => event.category).filter(isString))].sort(),
    [events],
  );
  const venues = useMemo(
    () => [...new Set(events.map(event => event.venue).filter(isString))].sort(),
    [events],
  );

  const emitEventList = useCallback(
    (nextEvents: CuratedEvent[], nextCategory = category, nextVenue = venue, nextToggles = toggles) => {
      const layer = createEventListLayer(nextEvents, {
        existing,
        toggles: nextToggles,
        category: nextCategory,
        venue: nextVenue,
      });
      props.onEventListChange?.(layer);
      props.onInsertEventList?.(layer);
    },
    [category, existing, props.onEventListChange, props.onInsertEventList, toggles, venue],
  );

  const changeEvents = (next: CuratedEvent[]) => {
    setEvents(next);
    setSourceEvents(current =>
      current.map(source => {
        const edited = next.find(event => event.id === source.id);
        return edited
          ? {
              ...source,
              excluded: edited.excluded,
              localTitle: edited.localTitle,
              localDescription: edited.localDescription,
            }
          : source;
      }),
    );
    emitEventList(next);
  };
  const onToggle = (key: keyof ChurchYearToggles, checked: boolean) => {
    const nextToggles = { ...toggles, [key]: checked };
    setToggles(nextToggles);
    if (sourceEvents.length) {
      const restored = sourceEvents.map(source => {
        const curated = events.find(event => event.id === source.id);
        const preserved: CuratedEvent = {
          ...source,
          excluded: curated?.excluded,
          localTitle: curated?.localTitle,
          localDescription: curated?.localDescription,
        };
        const toggled = applyChurchYearToggles(preserved, nextToggles);
        return {
          ...toggled,
          localTitle: preserved.localTitle,
          localDescription: preserved.localDescription,
        };
      });
      setEvents(restored);
      emitEventList(restored, category, venue, nextToggles);
    }
  };
  const onFilter = (nextCategory: string, nextVenue: string) => {
    setCategory(nextCategory);
    setVenue(nextVenue);
    emitEventList(events, nextCategory, nextVenue);
  };
  const onInsertMap = async (event: CuratedEvent) => {
    if (!sieveClient) {
      setError("Configure a SiEvE client before inserting an event map.");
      setStatus("unavailable");
      return;
    }
    try {
      const layer = await createEventMapLayer(sieveClient, event as SieveEvent);
      props.onMapLayerChange?.(layer);
      props.onInsertMapLayer?.(layer);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The event map could not be loaded.");
      setStatus("unavailable");
    }
  };
  const onInsertService = (event: CuratedEvent) => {
    const fields = eventServiceFields(event);
    props.onServiceFieldsChange?.(fields);
    props.onInsertServiceFields?.(fields);
  };

  return (
    <EventsPanelView
      month={month}
      from={from}
      to={to}
      events={events}
      category={category}
      venue={venue}
      categories={categories}
      venues={venues}
      toggles={toggles}
      status={status}
      error={error}
      selectedEventId={selectedEventId}
      onMonthChange={value => {
        setMonth(value);
        if (value) {
          const range = monthDateRange(value);
          setFrom(range.from);
          setTo(range.to);
        }
      }}
      onFromChange={value => {
        setFrom(value);
        setMonth(value ? value.slice(0, 7) : "");
      }}
      onToChange={setTo}
      onCategoryChange={next => onFilter(next, venue)}
      onVenueChange={next => onFilter(category, next)}
      onToggle={onToggle}
      onReload={() => setReloadKey(value => value + 1)}
      onExclude={(id, excluded) => changeEvents(updateCuratedEvent(events, id, { excluded }))}
      onTitleChange={(id, title) => changeEvents(updateCuratedEvent(events, id, { localTitle: title }))}
      onDescriptionChange={(id, description) =>
        changeEvents(updateCuratedEvent(events, id, { localDescription: description }))
      }
      onInsertEvents={() => emitEventList(events)}
      onSelectEvent={setSelectedEventId}
      onInsertMap={event => void onInsertMap(event)}
      onInsertService={onInsertService}
    />
  );
};

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function eventDateRange(options: Pick<EventsPanelLoadOptions, "month" | "from" | "to">) {
  if (options.from && options.to) {
    if (options.from > options.to) throw new RangeError("Event range start cannot be after its end.");
    return { from: options.from, to: options.to };
  }
  if (!options.month) throw new TypeError("Event month or date range is required.");
  return monthDateRange(options.month);
}

function isString(value: string | undefined): value is string {
  return Boolean(value);
}

function stringValue(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value.length > 0);
}

function stringList(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const values = Array.isArray(value) ? value : [value];
  return values.map(item => (typeof item === "string" ? item : String(item))).filter(Boolean);
}
