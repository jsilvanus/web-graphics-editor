export interface SissiScreen {
  id: string;
  name: string;
  rights?: Array<"read" | "write" | "operate">;
  writable?: boolean;
  width?: number;
  height?: number;
  [key: string]: unknown;
}

export interface SissiSchedule {
  startsAt?: string;
  endsAt?: string;
  startDatetime?: string;
  endDatetime?: string;
}

export interface SissiPushPage {
  pageNumber: number;
  url: string;
  kind?: "image" | "video";
  seconds?: number;
  alt?: string | null;
  headline?: string | null;
  caption?: string | null;
  link?: string | null;
  printId?: string | null;
  startDatetime?: string | null;
  endDatetime?: string | null;
}

export interface SissiPublishRequest {
  screenId: string;
  title?: string;
  url?: string;
  mediaUrl?: string;
  pageNumber?: number;
  kind?: "image" | "video";
  seconds?: number;
  mode?: "append" | "replace";
  enabled?: boolean;
  overwriteEntryId?: string;
  pages?: SissiPushPage[];
  heading?: string;
  description?: string;
  link?: string;
  schedule?: SissiSchedule | string;
}

export interface SissiClientOptions {
  accessToken?: string;
  token?: string;
  getAccessToken?: () => string | undefined | Promise<string | undefined>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface SissiPublishResult {
  id?: string;
  status?: string;
  [key: string]: unknown;
}

export class SissiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SissiRequestError";
  }
}

export function parseSissiUrl(baseUrl: string): URL {
  return parseConnectorUrl(baseUrl, "SiSSi");
}

export async function listSissiScreens(
  baseUrl: string,
  options: SissiClientOptions = {},
): Promise<SissiScreen[]> {
  const response = await sissiFetch(baseUrl, "api/v1/screens", options);
  const body = (await response.json()) as SissiScreen[] | { screens?: SissiScreen[]; items?: SissiScreen[] };
  if (Array.isArray(body)) return body;
  if (Array.isArray(body.screens)) return body.screens;
  if (Array.isArray(body.items)) return body.items;
  throw new Error("The SiSSi screen list returned an invalid response.");
}

export async function pushToSissi(
  baseUrl: string,
  request: SissiPublishRequest,
  options: SissiClientOptions = {},
): Promise<SissiPublishResult> {
  const screenId = request.screenId.trim();
  if (!screenId) throw new Error("A SiSSi screen ID is required.");
  const pages = request.pages?.length ? normalisePages(request.pages) : createSinglePage(request);
  if (!pages.length) throw new Error("A SiSSi push must contain at least one page.");
  const title = request.title?.trim() || request.heading?.trim();
  if (!title) throw new Error("A SiSSi push title is required.");

  const body: Record<string, unknown> = {
    screenId,
    title,
    pages,
  };
  if (request.mode !== undefined) body.mode = request.mode;
  if (request.enabled !== undefined) body.enabled = request.enabled;
  if (request.overwriteEntryId !== undefined) body.overwriteEntryId = request.overwriteEntryId;

  const response = await sissiFetch(baseUrl, "api/v1/push", options, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as SissiPublishResult;
}

function createSinglePage(request: SissiPublishRequest): SissiPushPage[] {
  const rawUrl = request.url ?? request.mediaUrl;
  if (!rawUrl) {
    throw new TypeError("SiSSi publishing requires an HTTP or HTTPS URL for the PNG or MP4.");
  }
  validateMediaUrl(rawUrl);
  const schedule =
    typeof request.schedule === "object"
      ? request.schedule
      : request.schedule !== undefined
        ? { startDatetime: request.schedule }
        : undefined;
  return [
    {
      pageNumber: request.pageNumber ?? 1,
      url: rawUrl,
      ...(request.kind ? { kind: request.kind } : {}),
      ...(request.seconds !== undefined ? { seconds: request.seconds } : {}),
      ...(request.heading !== undefined ? { headline: request.heading } : {}),
      ...(request.description !== undefined ? { caption: request.description } : {}),
      ...(request.link !== undefined ? { link: request.link } : {}),
      ...((schedule?.startDatetime ?? schedule?.startsAt)
        ? { startDatetime: schedule.startDatetime ?? schedule.startsAt }
        : {}),
      ...((schedule?.endDatetime ?? schedule?.endsAt)
        ? { endDatetime: schedule.endDatetime ?? schedule.endsAt }
        : {}),
    },
  ];
}

function normalisePages(pages: SissiPushPage[]): SissiPushPage[] {
  return pages.map(page => {
    validateMediaUrl(page.url);
    return { ...page };
  });
}

function validateMediaUrl(value: string) {
  const url = parseConnectorUrl(value, "SiSSi media");
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("SiSSi media URL must use http or https");
  }
}

async function sissiFetch(
  baseUrl: string,
  path: string,
  options: SissiClientOptions,
  init: RequestInit = {},
): Promise<Response> {
  const base = parseSissiUrl(baseUrl);
  const token = await resolveToken(options);
  const endpoint = connectorEndpoint(base, path);
  let response: Response;
  try {
    response = await (options.fetch ?? globalThis.fetch)(endpoint, {
      ...init,
      credentials: "omit",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...init.headers,
      },
      signal: options.signal ?? init.signal,
    });
  } catch (error) {
    throw new Error(`SiSSi could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) await throwSissiError(response);
  return response;
}

async function resolveToken(options: SissiClientOptions): Promise<string> {
  const token = options.accessToken ?? options.token ?? (await options.getAccessToken?.());
  if (!token) throw new Error("SiSSi publishing requires a signed-in Tunnus account.");
  return token;
}

async function throwSissiError(response: Response): Promise<never> {
  let detail = "";
  try {
    const body = (await response.json()) as { message?: unknown; error?: unknown };
    if (typeof body.message === "string") detail = body.message;
    else if (typeof body.error === "string") detail = body.error;
  } catch {
    // The status is still useful when the response is not JSON.
  }
  const suffix = detail ? `: ${detail}` : "";
  if (response.status === 401) {
    throw new SissiRequestError(
      response.status,
      `SiSSi authentication expired or is invalid (status 401)${suffix}`,
    );
  }
  if (response.status === 403) {
    throw new SissiRequestError(response.status, `Permission denied by SiSSi (status 403)${suffix}`);
  }
  throw new SissiRequestError(response.status, `SiSSi request failed (status ${response.status})${suffix}`);
}

function parseConnectorUrl(value: string, service: string): URL {
  let url: URL;
  try {
    url = new URL(value);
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

function connectorEndpoint(base: URL, path: string): URL {
  const root = base.href.endsWith("/") ? base.href : `${base.href}/`;
  return new URL(path.replace(/^\//, ""), root);
}
