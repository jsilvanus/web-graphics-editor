import type { GraphicsDocument } from "./types";

/**
 * Client for a graphics render service (apps/render-service): sends a document
 * and its fill-in values, gets a PNG back. The service URL is supplied by the
 * host; the package does not know where the service runs.
 */
export interface PngExportRequest {
  document: GraphicsDocument;
  /** Fill-in values, keyed by binding. */
  values?: Record<string, string>;
}

export interface PngExportOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/** The service's base URL must be an absolute http or https URL. */
export function parseServiceUrl(serviceUrl: string): URL {
  let url: URL;
  try {
    url = new URL(serviceUrl);
  } catch {
    throw new TypeError("render service URL must be an absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("render service URL must use http or https");
  }
  return url;
}

/** Renders the document to a PNG blob at its own size. Throws with the service's message on failure. */
export async function requestPngExport(
  serviceUrl: string,
  request: PngExportRequest,
  options: PngExportOptions = {},
): Promise<Blob> {
  const base = parseServiceUrl(serviceUrl);
  const doFetch = options.fetch ?? globalThis.fetch;
  const endpoint = new URL("render", base.href.endsWith("/") ? base.href : `${base.href}/`);
  const response = await doFetch(endpoint.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: request.document, values: request.values ?? {} }),
    signal: options.signal,
  });
  if (!response.ok) {
    let message = `render failed with status ${response.status}`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // The body is not JSON; keep the status message.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
}
