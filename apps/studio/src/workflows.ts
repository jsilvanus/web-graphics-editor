import {
  createBatchExportZip,
  embedLibraryImages,
  getPiGatewayTaskStatus,
  importPiGraphicsTemplate,
  publishPdfToSipsi,
  pushSlidesToPiGateway,
  pushToSissi,
  requestBatchExport,
  requestPdfExport,
  requestPngExport,
  requestVideoExport,
  serializeWegra,
} from "@jsilvanus/graphics-editor";
import type {
  ActorVocabulary,
  BatchExportItem,
  DocumentHistory,
  DocumentProvenanceManifest,
  GraphicsDocument,
  LibraryImageEncoder,
  MediaLibrary,
  PiGatewayTask,
  RasterExportFormat,
  SissiPublishResult,
} from "@jsilvanus/graphics-editor";

export interface StudioConfig {
  renderServiceUrl?: string;
  valopankkiUrl?: string;
  piGatewayUrl?: string;
  sissiUrl?: string;
  sipsiUrl?: string;
}

export interface SocialTarget {
  id: string;
  name: string;
  width: number;
  height: number;
}

export const SOCIAL_TARGETS: SocialTarget[] = [
  { id: "instagram-square", name: "Instagram square", width: 1080, height: 1080 },
  { id: "instagram-portrait", name: "Instagram portrait", width: 1080, height: 1350 },
  { id: "story-reel", name: "Story / Reel", width: 1080, height: 1920 },
  { id: "facebook-post", name: "Facebook post", width: 1200, height: 630 },
  { id: "facebook-event", name: "Facebook event", width: 1920, height: 1005 },
  { id: "youtube-thumbnail", name: "YouTube thumbnail", width: 1280, height: 720 },
  { id: "linkedin", name: "LinkedIn", width: 1200, height: 627 },
];

export interface RenderDependencies {
  fetch?: typeof fetch;
  mediaLibrary?: MediaLibrary;
  encodeLibraryImage?: LibraryImageEncoder;
}

export interface StudioPrintOptions {
  bleedAndCropMarks?: boolean;
  bleedMm?: number;
  colorProfile?: "rgb" | "cmyk";
}

export { createBatchExportZip };

export function downloadBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
}

export function orderedPageDocument(document: GraphicsDocument): GraphicsDocument {
  const pages = document.pages?.length
    ? document.pages.map((page, index) => ({
        ...page,
        id: page.id || `page-${index + 1}`,
        name: page.name || `Page ${index + 1}`,
        layers: index === 0 ? document.layers : (page.layers ?? []),
      }))
    : [
        {
          id: "page-1",
          name: "Page 1",
          kind: "slide" as const,
          width: document.width,
          height: document.height,
          background: document.background,
          layers: document.layers,
        },
      ];
  return { ...document, pages };
}

export function socialBatchDocument(document: GraphicsDocument, targets: SocialTarget[]): GraphicsDocument {
  const compositionId = "studio-social-composition";
  const sourceWidth = document.width || 1;
  const sourceHeight = document.height || 1;
  const viewports = targets.map(target => {
    const scale = Math.min(target.width / sourceWidth, target.height / sourceHeight);
    const offsetX = (target.width - sourceWidth * scale) / 2;
    const offsetY = (target.height - sourceHeight * scale) / 2;
    const layers = document.layers.map(layer => ({
      ...layer,
      viewportOverrides: {
        ...layer.viewportOverrides,
        [target.id]: {
          x: offsetX + layer.x * scale,
          y: offsetY + layer.y * scale,
          width: layer.width * scale,
          height: layer.height * scale,
        },
      },
    }));
    document = { ...document, layers };
    return {
      id: target.id,
      name: target.name,
      platform: target.id,
      category: "social" as const,
      width: target.width,
      height: target.height,
      compositionIds: [compositionId],
    };
  });
  return {
    ...document,
    compositions: [
      { id: compositionId, name: "Studio social output", layerIds: document.layers.map(l => l.id) },
    ],
    viewports,
  };
}

export async function exportSocialPack(
  renderServiceUrl: string,
  document: GraphicsDocument,
  selectedTargetIds: string[],
  format: RasterExportFormat | "mp4",
  options: RenderDependencies & { onProgress?: (completed: number, total: number) => void } = {},
): Promise<{ blob: Blob; items: BatchExportItem[] }> {
  const targets = SOCIAL_TARGETS.filter(target => selectedTargetIds.includes(target.id));
  if (!targets.length) throw new Error("Select at least one social target.");
  const batchDocument = socialBatchDocument(document, targets);

  if (format === "mp4") {
    const items: BatchExportItem[] = [];
    for (const viewport of batchDocument.viewports ?? []) {
      const composition = batchDocument.compositions?.[0];
      const source = {
        ...batchDocument,
        width: viewport.width,
        height: viewport.height,
        layers: batchDocument.layers.map(layer => ({ ...layer, ...layer.viewportOverrides?.[viewport.id] })),
        compositions: composition ? [{ ...composition }] : undefined,
        viewports: undefined,
        pages: undefined,
      };
      const blob = await requestVideoExport(
        renderServiceUrl,
        { document: source },
        { fetch: options.fetch, mediaLibrary: options.mediaLibrary },
      );
      items.push({
        id: viewport.id,
        name: viewport.name ?? viewport.id,
        filename: `${String(items.length + 1).padStart(3, "0")}-${viewport.id}.mp4`,
        blob,
      });
      options.onProgress?.(items.length, targets.length);
    }
    return { items, blob: await createBatchExportZip(items) };
  }

  const items = await requestBatchExport(
    renderServiceUrl,
    {
      document: batchDocument,
      target: "viewports",
      viewportIds: targets.map(target => target.id),
      format,
    },
    {
      fetch: options.fetch,
      mediaLibrary: options.mediaLibrary,
      encodeLibraryImage: options.encodeLibraryImage,
      onProgress: progress => options.onProgress?.(progress.completed, progress.total),
    },
  );
  return { items, blob: await createBatchExportZip(items) };
}

export async function renderPageItems(
  renderServiceUrl: string,
  document: GraphicsDocument,
  options: RenderDependencies & { onProgress?: (completed: number, total: number) => void } = {},
) {
  return requestBatchExport(
    renderServiceUrl,
    { document: orderedPageDocument(document), target: "pages", format: "png" },
    {
      fetch: options.fetch,
      mediaLibrary: options.mediaLibrary,
      onProgress: progress => options.onProgress?.(progress.completed, progress.total),
    },
  );
}

function terminal(task: PiGatewayTask) {
  const status = task.status.toLowerCase();
  return {
    success: ["completed", "complete", "succeeded", "success", "done"].includes(status),
    failure: ["failed", "error", "cancelled", "canceled"].includes(status),
  };
}

export async function pushProjectorDeck({
  baseUrl,
  renderServiceUrl,
  document,
  token,
  mediaLibrary,
  encodeLibraryImage,
  useDate,
  useRange,
  fetch: fetcher = globalThis.fetch,
  intervalMs = 1_000,
  timeoutMs = 300_000,
  onRenderProgress,
  onTaskProgress,
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
}: {
  baseUrl: string;
  renderServiceUrl: string;
  document: GraphicsDocument;
  token: string;
  mediaLibrary?: MediaLibrary;
  encodeLibraryImage?: LibraryImageEncoder;
  useDate?: string;
  useRange?: { from: string; to: string };
  fetch?: typeof fetch;
  intervalMs?: number;
  timeoutMs?: number;
  onRenderProgress?: (completed: number, total: number) => void;
  onTaskProgress?: (task: PiGatewayTask) => void;
  sleep?: (milliseconds: number) => Promise<void>;
}) {
  const items = await renderPageItems(renderServiceUrl, document, {
    fetch: fetcher,
    mediaLibrary,
    encodeLibraryImage,
    onProgress: onRenderProgress,
  });
  const slides = items.map(item => ({
    id: item.id,
    fileName: item.filename,
    file: item.blob,
  }));
  let task = await pushSlidesToPiGateway(
    baseUrl,
    { slides, useDate, useRange },
    { accessToken: token, fetch: fetcher },
  );
  onTaskProgress?.(task);
  const taskId = task.taskId ?? task.id;
  if (!taskId) throw new Error("PiGateway did not return a task ID.");
  const startedAt = Date.now();
  for (;;) {
    const state = terminal(task);
    if (state.success) return task;
    if (state.failure) throw new Error(task.error ?? task.message ?? `PiGateway task ${task.status}`);
    if (Date.now() - startedAt >= timeoutMs) {
      throw new Error(`PiGateway task ${taskId} timed out with status "${task.status}".`);
    }
    await sleep(intervalMs);
    task = await getPiGatewayTaskStatus(baseUrl, taskId, { accessToken: token, fetch: fetcher });
    onTaskProgress?.(task);
  }
}

async function blobDataUrl(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${blob.type || "image/png"};base64,${btoa(binary)}`;
}

export async function importProjectorTemplate(
  baseUrl: string,
  renderServiceUrl: string,
  document: GraphicsDocument,
  name: string,
  token: string,
  fetcher: typeof fetch = globalThis.fetch,
  mediaLibrary?: MediaLibrary,
  encodeLibraryImage?: LibraryImageEncoder,
) {
  const ordered = orderedPageDocument(document);
  const [item] = await renderPageItems(renderServiceUrl, ordered, {
    fetch: fetcher,
    mediaLibrary,
    encodeLibraryImage,
  });
  if (!item) throw new Error("The projector document has no slides.");
  const page = ordered.pages?.[0];
  const importDocument: GraphicsDocument = page
    ? {
        ...ordered,
        width: page.width ?? ordered.width,
        height: page.height ?? ordered.height,
        background: page.background ?? ordered.background,
        layers: page.layers,
        pages: undefined,
      }
    : ordered;
  const embeddedImportDocument = await embedLibraryImages(importDocument, {
    mediaLibrary,
    encodeLibraryImage,
  });
  return importPiGraphicsTemplate(
    baseUrl,
    embeddedImportDocument,
    { name, backgroundDataUrl: await blobDataUrl(item.blob) },
    { accessToken: token, fetch: fetcher },
  );
}

export async function exportPresentationPdf(
  renderServiceUrl: string,
  document: GraphicsDocument,
  fetcher: typeof fetch = globalThis.fetch,
  mediaLibrary?: MediaLibrary,
  encodeLibraryImage?: LibraryImageEncoder,
) {
  const base = new URL(renderServiceUrl);
  const ordered = orderedPageDocument(document);
  const embedded = await embedLibraryImages(ordered, { mediaLibrary, encodeLibraryImage });
  const pages = [];
  for (const page of ordered.pages ?? []) {
    const pageDocument = await embedLibraryImages(
      { ...ordered, pages: undefined, layers: page.layers },
      { mediaLibrary, encodeLibraryImage },
    );
    pages.push({ ...page, layers: pageDocument.layers });
  }

  const response = await fetcher(new URL("pdf", base.href.endsWith("/") ? base.href : `${base.href}/`), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ document: { ...embedded, pages } }),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => ({ error: "PDF export failed" }));
    throw new Error((failure as { error?: string }).error ?? `PDF export failed (${response.status})`);
  }
  return response.blob();
}

export function printDocument(
  document: GraphicsDocument,
  { bleedAndCropMarks = true, bleedMm = 3, colorProfile = "cmyk" }: StudioPrintOptions = {},
): GraphicsDocument {
  return {
    ...document,
    print: {
      ...document.print,
      unit: "mm",
      dpi: 300,
      bleedMm: bleedAndCropMarks ? Math.max(0, bleedMm) : 0,
      marginMm: document.print?.marginMm ?? 5,
      colorProfile,
    },
  };
}

export async function exportPrintPdf(
  renderServiceUrl: string,
  document: GraphicsDocument,
  printOptions: StudioPrintOptions,
  options: RenderDependencies = {},
) {
  return requestPdfExport(
    renderServiceUrl,
    { document: printDocument(orderedPageDocument(document), printOptions) },
    {
      fetch: options.fetch,
      mediaLibrary: options.mediaLibrary,
      encodeLibraryImage: options.encodeLibraryImage,
    },
  );
}

export async function downloadPrintPdf(
  renderServiceUrl: string,
  document: GraphicsDocument,
  filename: string,
  printOptions: StudioPrintOptions,
  options: RenderDependencies & { download?: typeof downloadBlob } = {},
) {
  const blob = await exportPrintPdf(renderServiceUrl, document, printOptions, options);
  (options.download ?? downloadBlob)(blob, filename);
  return blob;
}

export async function publishParishLeafletToSipsi({
  sipsiUrl,
  renderServiceUrl,
  token,
  title,
  description,
  document,
  printOptions,
  fetch: fetcher = globalThis.fetch,
  mediaLibrary,
  encodeLibraryImage,
}: {
  sipsiUrl: string;
  renderServiceUrl: string;
  token: string;
  title: string;
  description?: string;
  document: GraphicsDocument;
  printOptions: StudioPrintOptions;
  fetch?: typeof fetch;
  mediaLibrary?: MediaLibrary;
  encodeLibraryImage?: LibraryImageEncoder;
}) {
  const file = await exportPrintPdf(renderServiceUrl, document, printOptions, {
    fetch: fetcher,
    mediaLibrary,
    encodeLibraryImage,
  });
  return publishPdfToSipsi(
    sipsiUrl,
    {
      file,
      fileName: `${title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "parish-leaflet"}.pdf`,
      title,
      description,
      category: "parish-leaflets",
    },
    { accessToken: token, fetch: fetcher },
  );
}

export async function publishSissiMedia({
  baseUrl,
  token,
  screenId,
  title,
  mediaUrl,
  mode = "replace",
  kind = "image",
  fetch: fetcher = globalThis.fetch,
}: {
  baseUrl: string;
  token: string;
  screenId: string;
  title: string;
  mediaUrl: string;
  mode?: "append" | "replace";
  kind?: "image" | "video";
  fetch?: typeof fetch;
}): Promise<SissiPublishResult> {
  return pushToSissi(
    baseUrl,
    { screenId, title, url: mediaUrl, kind, mode },
    { accessToken: token, fetch: fetcher },
  );
}

export async function renderAndUploadCurrentSlide(
  renderServiceUrl: string,
  document: GraphicsDocument,
  mediaLibrary: MediaLibrary,
  title: string,
  fetcher: typeof fetch = globalThis.fetch,
) {
  const singlePage = orderedPageDocument(document);
  singlePage.pages = singlePage.pages?.slice(0, 1);
  const page = singlePage.pages?.[0];
  const blob = await requestPngExport(
    renderServiceUrl,
    {
      document: page
        ? {
            ...singlePage,
            width: page.width ?? singlePage.width,
            height: page.height ?? singlePage.height,
            background: page.background ?? singlePage.background,
            layers: page.layers,
            pages: undefined,
            compositions: undefined,
            viewports: undefined,
          }
        : singlePage,
      format: "png",
    },
    { fetch: fetcher, mediaLibrary },
  );
  if (!("uploadAsset" in mediaLibrary) || !mediaLibrary.uploadAsset) {
    throw new Error("Valopankki uploads are unavailable for this account.");
  }
  const asset = await mediaLibrary.uploadAsset(blob, {
    fileName: `${title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "studio-slide"}.png`,
    title,
    kind: "graphic",
  });
  const url =
    asset.originalDownloadUrl ??
    asset.previewUrl ??
    asset.variantUrls?.[0]?.url ??
    asset.variants?.find(variant => variant.url)?.url;
  if (!url) throw new Error("Valopankki did not return a public URL for the uploaded slide.");
  return url;
}

export async function saveDesignToValopankki({
  mediaLibrary,
  document,
  history,
  actors,
  provenance,
  title,
  description,
  collectionId,
  tags,
  format = "wegra",
  renderServiceUrl,
  fetch: fetcher = globalThis.fetch,
}: {
  mediaLibrary: MediaLibrary;
  document: GraphicsDocument;
  history?: DocumentHistory;
  actors?: ActorVocabulary;
  provenance?: DocumentProvenanceManifest;
  title: string;
  description?: string;
  collectionId?: string;
  tags?: string[];
  format?: "wegra" | RasterExportFormat;
  renderServiceUrl?: string;
  fetch?: typeof fetch;
}) {
  if (!("uploadAsset" in mediaLibrary) || !mediaLibrary.uploadAsset) {
    throw new Error("Valopankki uploads are unavailable for this account.");
  }
  const slug = title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "design";
  let file: Blob;
  let fileName: string;
  if (format === "wegra") {
    const bytes = await serializeWegra({ document, history, actors, provenance });
    file = new Blob(
      [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
      {
        type: "application/zip",
      },
    );
    fileName = `${slug}.wegra`;
  } else {
    if (!renderServiceUrl) {
      throw new Error("STUDIO_RENDER_SERVICE_URL is required to export raster images to Valopankki.");
    }
    const singlePage = orderedPageDocument(document);
    const page = singlePage.pages?.[0];
    file = await requestPngExport(
      renderServiceUrl,
      {
        document: page
          ? {
              ...singlePage,
              width: page.width ?? singlePage.width,
              height: page.height ?? singlePage.height,
              background: page.background ?? singlePage.background,
              layers: page.layers,
              pages: undefined,
              compositions: undefined,
              viewports: undefined,
            }
          : singlePage,
        format,
      },
      { fetch: fetcher, mediaLibrary },
    );
    fileName = `${slug}.${format === "jpeg" ? "jpg" : format}`;
  }
  return mediaLibrary.uploadAsset(file, {
    fileName,
    title,
    description: description?.trim() || undefined,
    kind: "graphic",
    collectionId: collectionId || undefined,
    tags: tags?.length ? tags : undefined,
  });
}
