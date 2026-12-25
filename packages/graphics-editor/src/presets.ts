import type { OutputCategory, PrintSpec } from "./types";

export type DocumentPresetCategory = OutputCategory;

export interface DocumentPreset {
  id: string;
  name: string;
  category: DocumentPresetCategory;
  width: number;
  height: number;
  unit: "px" | "mm";
  dpi: number;
  print?: PrintSpec;
  safeZone?: {
    horizontalPercent: number;
    verticalPercent: number;
  };
}

const pixelPreset = (
  id: string,
  name: string,
  category: DocumentPresetCategory,
  width: number,
  height: number,
  safeZone?: DocumentPreset["safeZone"],
): DocumentPreset => ({
  id,
  name,
  category,
  width,
  height,
  unit: "px",
  dpi: 96,
  safeZone,
});

const printPreset = (
  id: string,
  name: string,
  width: number,
  height: number,
  dpi: number,
  print: Omit<PrintSpec, "unit" | "dpi"> = {},
  category: DocumentPresetCategory = "print",
): DocumentPreset => ({
  id,
  name,
  category,
  width,
  height,
  unit: "mm",
  dpi,
  print: { unit: "mm", dpi, ...print },
});

export const documentPresets: readonly DocumentPreset[] = [
  pixelPreset("instagram-feed-square", "Instagram Feed Square", "social", 1080, 1080),
  pixelPreset("instagram-feed-portrait", "Instagram Feed Portrait", "social", 1080, 1350),
  pixelPreset("social-story-reel", "Instagram / Facebook Story & Reel", "social", 1080, 1920),
  pixelPreset("facebook-feed-post", "Facebook Feed Post", "social", 1200, 630),
  pixelPreset("facebook-event-cover", "Facebook Event / Cover", "social", 1920, 1005),
  pixelPreset("sermon-video-thumbnail", "YouTube / Saarnavideo Thumbnail 720p", "social", 1280, 720),
  pixelPreset("youtube-thumbnail", "YouTube Thumbnail 1080p", "social", 1920, 1080),
  pixelPreset("linkedin-web-banner", "LinkedIn / Web Banner", "social", 1200, 627),
  pixelPreset("projector-widescreen", "Widescreen 16:9", "projector", 1920, 1080, {
    horizontalPercent: 5,
    verticalPercent: 5,
  }),
  pixelPreset("projector-legacy", "Legacy Projector 4:3", "projector", 1440, 1080, {
    horizontalPercent: 5,
    verticalPercent: 5,
  }),
  pixelPreset("presentation-widescreen", "Presentation 16:9", "presentation", 1920, 1080),
  pixelPreset("signage-landscape", "Infoscreen Landscape", "signage", 1920, 1080),
  pixelPreset("signage-portrait", "Infoscreen Portrait", "signage", 1080, 1920),
  printPreset("print-a4", "A4", 210, 297, 300, {
    bleedMm: 3,
    marginMm: 5,
    fold: "none",
    colorProfile: "cmyk",
  }),
  printPreset("print-a5", "A5", 148, 210, 300, {
    bleedMm: 3,
    marginMm: 5,
    fold: "none",
    colorProfile: "cmyk",
  }),
  printPreset("print-a3-poster", "A3 Poster", 297, 420, 300, {
    bleedMm: 3,
    marginMm: 5,
    fold: "none",
    colorProfile: "cmyk",
  }),
  printPreset("print-a4-bifold", "A4 Bi-Fold Leaflet", 210, 297, 300, {
    bleedMm: 3,
    marginMm: 5,
    fold: "bifold",
    colorProfile: "cmyk",
  }),
  printPreset("print-a4-trifold", "A4 Tri-Fold Leaflet", 210, 297, 300, {
    bleedMm: 3,
    marginMm: 5,
    fold: "trifold",
    colorProfile: "cmyk",
  }),
  printPreset(
    "newspaper-monthly-tabloid",
    "Monthly Newspaper Tabloid",
    254,
    365,
    200,
    {
      bleedMm: 0,
      marginMm: 8,
      fold: "none",
      colorProfile: "cmyk",
      iccProfile: "WAN-IFRAnewspaper26v5",
      pureBlackText: true,
      maxTacPercent: 240,
    },
    "newspaper",
  ),
];

export function dimensionsToPixels(width: number, height: number, unit: "px" | "mm", dpi = 96) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new TypeError("Document dimensions must be positive finite numbers.");
  }
  if (unit === "px") return { width: Math.round(width), height: Math.round(height) };
  if (!Number.isFinite(dpi) || dpi <= 0) throw new TypeError("DPI must be a positive finite number.");
  return {
    width: Math.round((width * dpi) / 25.4),
    height: Math.round((height * dpi) / 25.4),
  };
}

export function presetDocumentPatch(preset: DocumentPreset) {
  return {
    ...dimensionsToPixels(preset.width, preset.height, preset.unit, preset.dpi),
    print: preset.print,
  };
}

export function presetPixels(preset: DocumentPreset) {
  return dimensionsToPixels(preset.width, preset.height, preset.unit, preset.dpi);
}

export const DOCUMENT_PRESETS = documentPresets;
