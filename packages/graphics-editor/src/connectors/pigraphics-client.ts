import { wegraToPigraphics, type PigraphicsImportBody } from "../wegra-to-pigraphics";
import type { GraphicsDocument } from "../types";

export interface PigraphicsClientOptions {
  accessToken?: string;
  token?: string;
  getAccessToken?: () => string | undefined | Promise<string | undefined>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface PiGatewaySlide {
  file?: Blob;
  media?: Blob;
  blob?: Blob;
  fileName?: string;
  id?: string;
  name?: string;
}

export interface PiGatewayUseRange {
  from: string;
  to: string;
}

export interface PiGatewayPushRequest {
  slides: Array<Blob | PiGatewaySlide>;
  useDate?: string;
  useRange?: PiGatewayUseRange;
}

export interface PiGatewayTask {
  taskId?: string;
  id?: string;
  status: string;
  progress?: number;
  message?: string;
  error?: string;
  [key: string]: unknown;
}

export interface PiGatewayPollOptions extends PigraphicsClientOptions {
  intervalMs?: number;
  timeoutMs?: number;
  sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

export interface PigraphicsImportOptions {
  name: string;
  description?: string;
  backgroundDataUrl: string;
}

export interface PigraphicsImportResult {
  id?: string;
  status?: string;
  [key: string]: unknown;
}

export class PigraphicsRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "PigraphicsRequestError";
  }
}

export function parsePigraphicsUrl(baseUrl: string): URL {
  return parseHttpUrl(baseUrl, "PiGateway/PiGraphics");
}

export async function pushSlidesToPiGateway(
  baseUrl: string,
  request: PiGatewayPushRequest | Array<Blob | PiGatewaySlide>,
  options: PigraphicsClientOptions = {},
): Promise<PiGatewayTask> {
  const input: PiGatewayPushRequest = Array.isArray(request) ? { slides: request } : request;
  if (input.slides.length === 0) throw new Error("A PiGateway deck must contain at least one slide.");

  const form = new FormData();
  input.slides.forEach((slide, index) => {
    const file = slide instanceof Blob ? slide : (slide.file ?? slide.media ?? slide.blob);
    if (!file) throw new TypeError(`PiGateway slide ${index + 1} is missing its PNG file.`);
    if (file.type && file.type.toLocaleLowerCase() !== "image/png") {
      throw new TypeError(`PiGateway slide ${index + 1} must be a PNG file.`);
    }
    const fileName =
      slide instanceof Blob
        ? `slide-${String(index + 1).padStart(2, "0")}.png`
        : (slide.fileName ?? slide.name ?? `slide-${String(index + 1).padStart(2, "0")}.png`);
    form.append("slides", file, fileName);
    if (!(slide instanceof Blob) && slide.id) form.append("slideIds", slide.id);
  });
  appendField(form, "useDate", input.useDate);
  if (input.useRange) {
    form.append("useRangeFrom", input.useRange.from);
    form.append("useRangeTo", input.useRange.to);
  }

  const response = await connectorFetch(
    baseUrl,
    "api/v1/canva/push",
    {
      method: "POST",
      body: form,
    },
    options,
  );
  return (await response.json()) as PiGatewayTask;
}

export async function getPiGatewayTaskStatus(
  baseUrl: string,
  taskId: string,
  options: PigraphicsClientOptions = {},
): Promise<PiGatewayTask> {
  const trimmedTaskId = taskId.trim();
  if (!trimmedTaskId) throw new Error("A PiGateway task ID is required.");
  const response = await connectorFetch(
    baseUrl,
    `api/v1/canva/tasks/${encodeURIComponent(trimmedTaskId)}`,
    undefined,
    options,
  );
  return (await response.json()) as PiGatewayTask;
}

export async function pollPiGatewayTask(
  baseUrl: string,
  taskId: string,
  options: PiGatewayPollOptions = {},
): Promise<PiGatewayTask> {
  const intervalMs = options.intervalMs ?? 1_000;
  const timeoutMs = options.timeoutMs ?? 300_000;
  if (intervalMs < 0) throw new RangeError("PiGateway poll interval cannot be negative.");
  if (timeoutMs < 0) throw new RangeError("PiGateway poll timeout cannot be negative.");
  const startedAt = Date.now();
  const sleep = options.sleep ?? delay;

  while (true) {
    options.signal?.throwIfAborted();
    const task = await getPiGatewayTaskStatus(baseUrl, taskId, options);
    const status = task.status.toLocaleLowerCase();
    if (["completed", "complete", "succeeded", "success", "done"].includes(status)) return task;
    if (["failed", "error", "cancelled", "canceled"].includes(status)) {
      throw new Error(`PiGateway task ${taskId} failed: ${task.error ?? task.message ?? status}`);
    }
    if (Date.now() - startedAt >= timeoutMs) {
      throw new Error(`PiGateway task ${taskId} timed out with status "${task.status}".`);
    }
    await sleep(intervalMs, options.signal);
  }
}

export async function pushPiGatewayDeckAndWait(
  baseUrl: string,
  request: PiGatewayPushRequest | Array<Blob | PiGatewaySlide>,
  options: PiGatewayPollOptions = {},
): Promise<PiGatewayTask> {
  const task = await pushSlidesToPiGateway(baseUrl, request, options);
  const taskId = task.taskId ?? task.id;
  if (!taskId) throw new Error("PiGateway did not return a task ID for the staged deck.");
  return pollPiGatewayTask(baseUrl, taskId, options);
}

export async function importPigraphicsTemplate(
  baseUrl: string,
  document: GraphicsDocument,
  importOptions: PigraphicsImportOptions,
  options?: PigraphicsClientOptions,
): Promise<PigraphicsImportResult>;
export async function importPigraphicsTemplate(
  baseUrl: string,
  body: PigraphicsImportBody,
  options?: PigraphicsClientOptions,
): Promise<PigraphicsImportResult>;
export async function importPigraphicsTemplate(
  baseUrl: string,
  documentOrBody: GraphicsDocument | PigraphicsImportBody,
  importOptionsOrClient: PigraphicsImportOptions | PigraphicsClientOptions = {},
  clientOptions: PigraphicsClientOptions = {},
): Promise<PigraphicsImportResult> {
  let body: PigraphicsImportBody;
  let options: PigraphicsClientOptions;
  if ("layers" in documentOrBody) {
    const converted = wegraToPigraphics(documentOrBody, importOptionsOrClient as PigraphicsImportOptions);
    if (!converted.ok) {
      throw new Error(`Cannot import the WEGRA template into PiGraphics: ${converted.errors.join("; ")}`);
    }
    body = converted.body;
    options = clientOptions;
  } else {
    body = documentOrBody;
    options = importOptionsOrClient as PigraphicsClientOptions;
  }

  const response = await connectorFetch(
    baseUrl,
    "api/v1/graphics/templates/import-canva",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    options,
  );
  return (await response.json()) as PigraphicsImportResult;
}

export const pushToPiGateway = pushSlidesToPiGateway;
export const pollPiGatewayPush = pollPiGatewayTask;
export const importPiGraphicsTemplate = importPigraphicsTemplate;

async function connectorFetch(
  baseUrl: string,
  path: string,
  init: RequestInit | undefined,
  options: PigraphicsClientOptions,
): Promise<Response> {
  const token = options.accessToken ?? options.token ?? (await options.getAccessToken?.());
  if (!token) throw new Error("PiGateway/PiGraphics requests require a signed-in Tunnus account.");
  const endpoint = endpointFor(parsePigraphicsUrl(baseUrl), path);
  let response: Response;
  try {
    response = await (options.fetch ?? globalThis.fetch)(endpoint, {
      ...init,
      credentials: "omit",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...init?.headers,
      },
      signal: options.signal ?? init?.signal,
    });
  } catch (error) {
    throw new Error(
      `PiGateway/PiGraphics could not be reached: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) await throwPigraphicsError(response);
  return response;
}

async function throwPigraphicsError(response: Response): Promise<never> {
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
    throw new PigraphicsRequestError(
      response.status,
      `PiGateway/PiGraphics authentication expired or is invalid (status 401)${suffix}`,
    );
  }
  if (response.status === 403) {
    throw new PigraphicsRequestError(
      response.status,
      `Permission denied by PiGateway/PiGraphics (status 403)${suffix}`,
    );
  }
  throw new PigraphicsRequestError(
    response.status,
    `PiGateway/PiGraphics request failed (status ${response.status})${suffix}`,
  );
}

function parseHttpUrl(value: string, service: string): URL {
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

function endpointFor(base: URL, path: string): URL {
  const root = base.href.endsWith("/") ? base.href : `${base.href}/`;
  return new URL(path.replace(/^\//, ""), root);
}

function appendField(form: FormData, name: string, value: string | undefined) {
  if (value !== undefined && value !== "") form.append(name, value);
}

async function delay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, milliseconds);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}
