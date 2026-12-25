import { resolveViewportComposition } from "./presentation";
import {
  requestPngExport,
  type PngExportOptions,
  type PngExportRequest,
  type RasterExportFormat,
} from "./png-export";
import type { GraphicsDocument } from "./types";

const MAX_BATCH_ITEMS = 250;
const MAX_BATCH_BYTES = 256 * 1024 * 1024;
const encoder = new TextEncoder();

export interface BatchExportItem {
  id: string;
  name: string;
  filename: string;
  blob: Blob;
}

export interface BatchExportProgress {
  completed: number;
  total: number;
  item: BatchExportItem;
}

export type BatchExportTarget = "viewports" | "pages";

export interface BatchExportRequest {
  document: GraphicsDocument;
  values?: Record<string, string>;
  target?: BatchExportTarget;
  /** Selected viewport IDs, in the desired export order. */
  viewportIds?: string[];
  /** Alias for hosts that use selection terminology. */
  selectedViewportIds?: string[];
  format?: RasterExportFormat;
  quality?: number;
  scale?: number;
  dpi?: number;
}

export interface BatchExportOptions extends PngExportOptions {
  onProgress?: (progress: BatchExportProgress) => void;
  maxItems?: number;
}

function safeName(value: string, fallback: string): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._ -]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 100);
  return cleaned || fallback;
}

function viewportDocuments(
  request: BatchExportRequest,
): { id: string; name: string; document: GraphicsDocument }[] {
  const requestedIds = request.viewportIds ?? request.selectedViewportIds;
  const viewports =
    requestedIds === undefined
      ? (request.document.viewports ?? []).filter(viewport => viewport.category === "social")
      : requestedIds.map(id => {
          const viewport = request.document.viewports?.find(candidate => candidate.id === id);
          if (!viewport) throw new Error(`Viewport "${id}" was not found.`);
          return viewport;
        });
  if (!viewports.length) throw new Error("No viewports were selected for batch export.");

  return viewports.map(viewport => {
    const resolved = resolveViewportComposition(request.document, viewport.id);
    if (!resolved) throw new Error(`Viewport "${viewport.id}" has no resolvable composition.`);
    const layers = resolved.layers.map(({ sourceLayerId: _sourceLayerId, ...layer }) => layer);
    return {
      id: viewport.id,
      name: viewport.name ?? viewport.platform ?? viewport.id,
      document: {
        ...request.document,
        width: viewport.width,
        height: viewport.height,
        layers,
        pages: undefined,
        compositions: undefined,
        viewports: undefined,
        timeline: undefined,
        outputs: undefined,
      },
    };
  });
}

function pageDocuments(
  request: BatchExportRequest,
): { id: string; name: string; document: GraphicsDocument }[] {
  const pages = request.document.pages ?? [];
  if (!pages.length) throw new Error("The document has no pages to batch export.");
  return pages.map(page => ({
    id: page.id,
    name: page.name,
    document: {
      ...request.document,
      width: page.width ?? request.document.width,
      height: page.height ?? request.document.height,
      background: page.background ?? request.document.background,
      layers: page.layers,
      pages: undefined,
      compositions: undefined,
      viewports: undefined,
      timeline: undefined,
      outputs: undefined,
    },
  }));
}

function targetOf(request: BatchExportRequest): BatchExportTarget {
  if (request.target) return request.target;
  if (request.viewportIds !== undefined || request.selectedViewportIds !== undefined) return "viewports";
  if (request.document.pages?.length) return "pages";
  return "viewports";
}

/** Render selected social viewports or every page/slide in document order. */
export async function requestBatchExport(
  serviceUrl: string,
  request: BatchExportRequest,
  options: BatchExportOptions = {},
): Promise<BatchExportItem[]> {
  const documents = targetOf(request) === "pages" ? pageDocuments(request) : viewportDocuments(request);
  const maxItems = Math.max(1, Math.min(MAX_BATCH_ITEMS, Math.floor(options.maxItems ?? MAX_BATCH_ITEMS)));
  if (documents.length > maxItems) {
    throw new Error(`Batch export is limited to ${maxItems} items.`);
  }

  const format = request.format ?? "png";
  const extension = format === "jpeg" ? "jpg" : format;
  const items: BatchExportItem[] = [];
  for (let index = 0; index < documents.length; index += 1) {
    const source = documents[index]!;
    const raster: PngExportRequest = {
      document: source.document,
      values: request.values,
      format: request.format,
      quality: request.quality,
      scale: request.scale,
      dpi: request.dpi,
    };
    const blob = await requestPngExport(serviceUrl, raster, options);
    const item = {
      id: source.id,
      name: source.name,
      filename: `${String(index + 1).padStart(3, "0")}-${safeName(source.name, source.id)}.${extension}`,
      blob,
    };
    items.push(item);
    options.onProgress?.({ completed: index + 1, total: documents.length, item });
  }
  return items;
}

export const exportBatch = requestBatchExport;

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff]);
}

function u32(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

/**
 * Create an uncompressed ZIP. Blob arrays avoid a dependency and keep the archive portable
 * across browsers. Offsets and sizes are checked before encoding because classic ZIP uses
 * 32-bit values.
 */
export async function createBatchExportZip(
  items: BatchExportItem[],
  maxBytes = MAX_BATCH_BYTES,
): Promise<Blob> {
  if (items.length > 0xffff) throw new Error("ZIP archives are limited to 65535 files.");
  const dataTotal = items.reduce((total, item) => total + item.blob.size, 0);
  if (dataTotal > maxBytes) throw new Error(`Batch archive exceeds the ${maxBytes} byte limit.`);
  if (dataTotal > 0xffffffff) throw new Error("Batch archive exceeds classic ZIP size limits.");

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  const names = new Set<string>();
  let offset = 0;
  for (const item of items) {
    if (names.has(item.filename)) throw new Error(`Duplicate batch export filename: ${item.filename}`);
    names.add(item.filename);
    const name = encoder.encode(item.filename);
    const data = new Uint8Array(await item.blob.arrayBuffer());
    const crc = crc32(data);
    const localHeader = concat([
      u32(0x04034b50),
      u16(20),
      u16(0x0800),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(data.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
    ]);
    localParts.push(localHeader, data);
    centralParts.push(
      concat([
        u32(0x02014b50),
        u16(20),
        u16(20),
        u16(0x0800),
        u16(0),
        u16(0),
        u16(0),
        u32(crc),
        u32(data.length),
        u32(data.length),
        u16(name.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        name,
      ]),
    );
    offset += localHeader.length + data.length;
  }
  const body = concat(localParts);
  const directory = concat(centralParts);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(items.length),
    u16(items.length),
    u32(directory.length),
    u32(body.length),
    u16(0),
  ]);
  const bytes = concat([body, directory, end]);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer], { type: "application/zip" });
}

export const zipBatchExport = createBatchExportZip;
