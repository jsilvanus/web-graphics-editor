import type { GraphicsDocument } from "./types";
import { embedLibraryImages, parseServiceUrl, type PngExportOptions } from "./png-export";

export interface PdfExportRequest {
  document: GraphicsDocument;
  values?: Record<string, string>;
}

export type PdfExportOptions = PngExportOptions;

async function embedPdfLibraryImages(
  document: GraphicsDocument,
  options: PdfExportOptions,
): Promise<GraphicsDocument> {
  const topLevel = await embedLibraryImages(document, options);
  if (!document.pages?.length) return topLevel;

  const assets = new Map(topLevel.assets?.map(asset => [asset.id, asset]) ?? []);
  const pages = [];
  for (const page of document.pages) {
    const embedded = await embedLibraryImages(
      { ...document, pages: undefined, layers: page.layers },
      options,
    );
    for (const asset of embedded.assets ?? []) {
      if (asset.url.startsWith("data:")) assets.set(asset.id, asset);
    }
    pages.push({ ...page, layers: embedded.layers });
  }
  return { ...topLevel, assets: topLevel.assets ? [...assets.values()] : topLevel.assets, pages };
}

/** Posts a self-contained document to the render service and returns its PDF. */
export async function requestPdfExport(
  serviceUrl: string,
  request: PdfExportRequest,
  options: PdfExportOptions = {},
): Promise<Blob> {
  const document = await embedPdfLibraryImages(request.document, options);
  const base = parseServiceUrl(serviceUrl);
  const endpoint = new URL("pdf", base.href.endsWith("/") ? base.href : `${base.href}/`);
  const response = await (options.fetch ?? globalThis.fetch)(endpoint.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document, values: request.values ?? {} }),
    signal: options.signal,
  });
  if (!response.ok) {
    let message = `PDF export failed with status ${response.status}`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // Keep the status fallback for a non-JSON service error.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  return blob.type === "application/pdf" ? blob : new Blob([blob], { type: "application/pdf" });
}
