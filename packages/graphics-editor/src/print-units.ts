export type FoldType = "none" | "bifold" | "trifold";

export interface FoldPanel {
  index: number;
  x: number;
  width: number;
  start: number;
  end: number;
}

const INCH_MM = 25.4;

function requireFinitePositive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${label} must be a positive finite number.`);
  }
}

function requireFiniteNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative finite number.`);
  }
}

export function mmToPx(mm: number, dpi: number): number {
  requireFiniteNonNegative(mm, "Millimetres");
  requireFinitePositive(dpi, "DPI");
  return (mm * dpi) / INCH_MM;
}

export function pxToMm(px: number, dpi: number): number {
  requireFiniteNonNegative(px, "Pixels");
  requireFinitePositive(dpi, "DPI");
  return (px * INCH_MM) / dpi;
}

export function foldPanelCount(fold: FoldType): number {
  if (fold === "bifold") return 2;
  if (fold === "trifold") return 3;
  return 1;
}

/** Exact panel starts and boundaries, including both ends of the print area. */
export function foldPanelGeometry(width: number, fold: FoldType): FoldPanel[] {
  requireFinitePositive(width, "Width");
  const count = foldPanelCount(fold);
  const panelWidth = width / count;
  return Array.from({ length: count }, (_, index) => ({
    index,
    x: index * panelWidth,
    start: index * panelWidth,
    end: (index + 1) * panelWidth,
    width: panelWidth,
  }));
}

export function foldLinePositions(width: number, fold: FoldType): number[] {
  return foldPanelGeometry(width, fold)
    .slice(1)
    .map(panel => panel.start);
}

export const foldPanels = foldPanelGeometry;
export const getFoldLines = foldLinePositions;
