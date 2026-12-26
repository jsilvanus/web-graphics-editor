export interface SipsiUploadRequest {
  file: Blob;
  title: string;
  description?: string;
  category?: string;
  fileName?: string;
}

export interface SipsiUploadResult {
  id?: string;
  status?: string;
  url?: string;
  [key: string]: unknown;
}

export interface SipsiClientOptions {
  accessToken?: string;
  token?: string;
  getAccessToken?: () => string | undefined | Promise<string | undefined>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface SipsiClient extends SipsiClientOptions {
  uploadPdf(request: SipsiUploadRequest): Promise<SipsiUploadResult>;
  publishPdf(request: SipsiUploadRequest): Promise<SipsiUploadResult>;
}

export interface CreateSipsiClientOptions extends SipsiClientOptions {
  baseUrl: string;
}

export class SipsiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SipsiRequestError";
  }
}

export function parseSipsiUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new TypeError("SiPSi URL must be an absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("SiPSi URL must use http or https");
  }
  if (url.username || url.password) {
    throw new TypeError("SiPSi URL must not contain credentials");
  }
  url.search = "";
  url.hash = "";
  return url;
}

export async function uploadPdfToSipsi(
  baseUrl: string,
  request: SipsiUploadRequest,
  options: SipsiClientOptions = {},
): Promise<SipsiUploadResult> {
  const title = request.title.trim();
  if (!title) throw new Error("A SiPSi document title is required.");
  if (request.file.size === 0) throw new Error("A SiPSi upload must contain a non-empty PDF.");
  if (request.file.type && request.file.type.toLocaleLowerCase() !== "application/pdf") {
    throw new TypeError("SiPSi uploads must be PDF files.");
  }

  const token = await resolveToken(options);
  const form = new FormData();
  const pdf =
    request.file.type.toLocaleLowerCase() === "application/pdf"
      ? request.file
      : new Blob([request.file], { type: "application/pdf" });
  const fileName =
    request.fileName ??
    ("name" in request.file && typeof request.file.name === "string" ? request.file.name : undefined) ??
    "document.pdf";
  form.append("file", pdf, fileName);
  form.append("title", title);
  appendField(form, "description", request.description);
  appendField(form, "category", request.category);

  const endpoint = endpointFor(parseSipsiUrl(baseUrl), "api/v1");
  let response: Response;
  try {
    response = await (options.fetch ?? globalThis.fetch)(endpoint, {
      method: "POST",
      credentials: "omit",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: form,
      signal: options.signal,
    });
  } catch (error) {
    throw new Error(`SiPSi could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) await throwSipsiError(response);
  try {
    return (await response.json()) as SipsiUploadResult;
  } catch {
    throw new Error("SiPSi returned an invalid JSON response.");
  }
}

export function createSipsiClient(options: CreateSipsiClientOptions): SipsiClient {
  const baseUrl = parseSipsiUrl(options.baseUrl).href;
  return {
    ...options,
    uploadPdf: request => uploadPdfToSipsi(baseUrl, request, options),
    publishPdf: request => uploadPdfToSipsi(baseUrl, request, options),
  };
}

export const publishPdfToSipsi = uploadPdfToSipsi;
export const uploadToSipsi = uploadPdfToSipsi;

async function resolveToken(options: SipsiClientOptions): Promise<string> {
  const token = options.accessToken ?? options.token ?? (await options.getAccessToken?.());
  if (!token) throw new Error("SiPSi publishing requires a signed-in Tunnus account.");
  return token;
}

async function throwSipsiError(response: Response): Promise<never> {
  const detail = await readErrorDetail(response);
  const suffix = detail ? `: ${detail}` : "";
  if (response.status === 401) {
    throw new SipsiRequestError(
      response.status,
      `SiPSi authentication expired or is invalid (status 401)${suffix}`,
    );
  }
  if (response.status === 403) {
    throw new SipsiRequestError(response.status, `Permission denied by SiPSi (status 403)${suffix}`);
  }
  if (response.status === 413) {
    throw new SipsiRequestError(response.status, `SiPSi rejected the PDF as too large (status 413)${suffix}`);
  }
  if (response.status === 415) {
    throw new SipsiRequestError(
      response.status,
      `SiPSi rejected the file as an unsupported media type (status 415)${suffix}`,
    );
  }
  if (response.status >= 500) {
    throw new SipsiRequestError(
      response.status,
      `SiPSi service is unavailable (status ${response.status})${suffix}`,
    );
  }
  throw new SipsiRequestError(response.status, `SiPSi request failed (status ${response.status})${suffix}`);
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const contentType = response.headers.get("content-type")?.toLocaleLowerCase() ?? "";
    if (contentType.includes("json")) {
      const body = (await response.json()) as {
        message?: unknown;
        error?: unknown;
        detail?: unknown;
        details?: unknown;
      };
      for (const value of [body.message, body.error, body.detail, body.details]) {
        if (typeof value === "string") return value;
      }
      return "";
    }
    return (await response.text()).trim();
  } catch {
    return "";
  }
}

function endpointFor(base: URL, path: string): URL {
  const root = base.href.endsWith("/") ? base.href : `${base.href}/`;
  return new URL(path.replace(/^\//, ""), root);
}

function appendField(form: FormData, name: string, value: string | undefined) {
  if (value !== undefined && value.trim() !== "") form.append(name, value);
}
