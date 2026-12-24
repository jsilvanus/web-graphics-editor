import type { GraphicsDocument } from "./types";
import { embedLibraryImages, parseServiceUrl, type PngExportOptions } from "./png-export";

/**
 * Client for the render service's POST /video route: renders the document's
 * first composition to an MP4 blob. Same host contract as requestPngExport.
 */
export interface VideoExportRequest {
  document: GraphicsDocument;
  /** Fill-in values, keyed by binding. */
  values?: Record<string, string>;
  /** Frames per second, whole number 1 to 60. The service default is 25. */
  fps?: number;
  /** Clip length in seconds. Defaults to the composition's duration on the service. */
  seconds?: number;
}

export async function requestVideoExport(
  serviceUrl: string,
  request: VideoExportRequest,
  options: PngExportOptions = {},
): Promise<Blob> {
  const document = await embedLibraryImages(request.document, options);
  const base = parseServiceUrl(serviceUrl);
  const doFetch = options.fetch ?? globalThis.fetch;
  const endpoint = new URL("video", base.href.endsWith("/") ? base.href : `${base.href}/`);
  const body: Record<string, unknown> = { document, values: request.values ?? {} };
  if (request.fps !== undefined) body.fps = request.fps;
  if (request.seconds !== undefined) body.seconds = request.seconds;
  const response = await doFetch(endpoint.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: options.signal,
  });
  if (!response.ok) {
    let message = `video render failed with status ${response.status}`;
    try {
      const failure = (await response.json()) as { error?: unknown };
      if (typeof failure.error === "string") message = failure.error;
    } catch {
      // The body is not JSON; keep the status message.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  return blob.type === "video/mp4" ? blob : new Blob([blob], { type: "video/mp4" });
}
