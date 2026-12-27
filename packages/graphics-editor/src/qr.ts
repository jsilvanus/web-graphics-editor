import type { Layer } from "./types";

export type QrErrorCorrectionLevel = "L" | "M" | "Q" | "H";

export interface QrSvgOptions {
  foreground?: string;
  background?: string;
  margin?: number;
  errorCorrection?: QrErrorCorrectionLevel;
  size?: number;
}

// ISO/IEC 18004 QR Code parameters for Versions 1..10 (up to 271 bytes at EC L, 213 at M).
// Format: [totalCodewords, ecCodewordsPerBlock, group1Blocks, group1DataCW, group2Blocks, group2DataCW]
type VersionEcSpec = readonly [number, number, number, number, number, number];

const EC_TABLE: Record<QrErrorCorrectionLevel, readonly VersionEcSpec[]> = {
  L: [
    [26, 7, 1, 19, 0, 0], // V1
    [44, 10, 1, 34, 0, 0], // V2
    [70, 15, 1, 55, 0, 0], // V3
    [100, 20, 1, 80, 0, 0], // V4
    [134, 26, 1, 108, 0, 0], // V5
    [172, 18, 2, 68, 0, 0], // V6
    [196, 20, 2, 78, 0, 0], // V7
    [242, 24, 2, 97, 0, 0], // V8
    [292, 30, 2, 116, 0, 0], // V9
    [346, 18, 2, 68, 2, 69], // V10
  ],
  M: [
    [26, 10, 1, 16, 0, 0], // V1
    [44, 16, 1, 28, 0, 0], // V2
    [70, 26, 1, 44, 0, 0], // V3
    [100, 18, 2, 32, 0, 0], // V4
    [134, 24, 2, 43, 0, 0], // V5
    [172, 16, 4, 27, 0, 0], // V6
    [196, 18, 4, 31, 0, 0], // V7
    [242, 22, 2, 38, 2, 39], // V8
    [292, 22, 3, 36, 2, 37], // V9
    [346, 26, 4, 43, 1, 44], // V10
  ],
  Q: [
    [26, 13, 1, 13, 0, 0], // V1
    [44, 22, 1, 22, 0, 0], // V2
    [70, 18, 2, 17, 0, 0], // V3
    [100, 26, 2, 24, 0, 0], // V4
    [134, 18, 2, 15, 2, 16], // V5
    [172, 24, 4, 19, 0, 0], // V6
    [196, 18, 2, 14, 4, 15], // V7
    [242, 22, 4, 18, 2, 19], // V8
    [292, 20, 4, 16, 4, 17], // V9
    [346, 24, 6, 19, 2, 20], // V10
  ],
  H: [
    [26, 17, 1, 9, 0, 0], // V1
    [44, 28, 1, 16, 0, 0], // V2
    [70, 22, 2, 13, 0, 0], // V3
    [100, 16, 4, 9, 0, 0], // V4
    [134, 22, 2, 11, 2, 12], // V5
    [172, 28, 4, 15, 0, 0], // V6
    [196, 26, 4, 13, 1, 14], // V7
    [242, 26, 4, 14, 2, 15], // V8
    [292, 24, 4, 12, 4, 13], // V9
    [346, 28, 6, 15, 2, 16], // V10
  ],
};

const EC_FORMAT_BITS: Record<QrErrorCorrectionLevel, number> = {
  L: 1,
  M: 0,
  Q: 3,
  H: 2,
};

const ALIGNMENT_PATTERNS: readonly (readonly number[])[] = [
  [], // V1
  [6, 18], // V2
  [6, 22], // V3
  [6, 26], // V4
  [6, 30], // V5
  [6, 34], // V6
  [6, 22, 38], // V7
  [6, 24, 42], // V8
  [6, 26, 46], // V9
  [6, 28, 50], // V10
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < ecCount; i++) {
        rem[i] ^= gfMul(gen[i + 1], factor);
      }
    }
  }
  return rem;
}

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function selectVersion(byteLength: number, level: QrErrorCorrectionLevel): number {
  const specs = EC_TABLE[level];
  for (let v = 1; v <= specs.length; v++) {
    const [, , g1b, g1d, g2b, g2d] = specs[v - 1];
    const dataCapacityBytes = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLength * 8;
    if (neededBits <= dataCapacityBytes * 8) {
      return v;
    }
  }
  throw new Error(`QR payload (${byteLength} bytes) exceeds maximum supported capacity for level ${level}.`);
}

function encodeDataCodewords(
  bytes: Uint8Array,
  version: number,
  level: QrErrorCorrectionLevel,
): Uint8Array {
  const [, , g1b, g1d, g2b, g2d] = EC_TABLE[level][version - 1];
  const capacityBytes = g1b * g1d + g2b * g2d;
  const capacityBits = capacityBytes * 8;

  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  // Payload bytes
  for (const b of bytes) {
    pushBits(b, 8);
  }
  // Terminator (up to 4 zero bits)
  const terminator = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminator);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(capacityBytes);
  let byteIndex = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    out[byteIndex++] = v;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (byteIndex < capacityBytes) {
    out[byteIndex++] = padBytes[padIdx++ % 2];
  }
  return out;
}

function buildFinalCodewords(
  dataCodewords: Uint8Array,
  version: number,
  level: QrErrorCorrectionLevel,
): Uint8Array {
  const [totalCodewords, ecPerBlock, g1b, g1d, g2b, g2d] = EC_TABLE[level][version - 1];
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < g1b; i++) {
    const block = dataCodewords.subarray(offset, offset + g1d);
    offset += g1d;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, ecPerBlock));
  }
  for (let i = 0; i < g2b; i++) {
    const block = dataCodewords.subarray(offset, offset + g2d);
    offset += g2d;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, ecPerBlock));
  }

  const result = new Uint8Array(totalCodewords);
  let pos = 0;
  const maxDataLen = Math.max(g1d, g2d);
  for (let col = 0; col < maxDataLen; col++) {
    for (const block of dataBlocks) {
      if (col < block.length) result[pos++] = block[col];
    }
  }
  for (let col = 0; col < ecPerBlock; col++) {
    for (const ec of ecBlocks) {
      result[pos++] = ec[col];
    }
  }
  return result;
}

function formatBits(level: QrErrorCorrectionLevel, mask: number): number {
  const data = (EC_FORMAT_BITS[level] << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function maskCondition(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function penaltyScore(matrix: boolean[][]): number {
  const size = matrix.length;
  let score = 0;

  // Rule 1: 5+ same-color modules in a row/col
  for (let r = 0; r < size; r++) {
    let runRow = 1;
    let runCol = 1;
    for (let c = 1; c < size; c++) {
      if (matrix[r][c] === matrix[r][c - 1]) {
        runRow++;
        if (runRow === 5) score += 3;
        else if (runRow > 5) score += 1;
      } else {
        runRow = 1;
      }
      if (matrix[c][r] === matrix[c - 1][r]) {
        runCol++;
        if (runCol === 5) score += 3;
        else if (runCol > 5) score += 1;
      } else {
        runCol = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = matrix[r][c];
      if (v === matrix[r][c + 1] && v === matrix[r + 1][c] && v === matrix[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) dark++;
    }
  }
  const percent = (dark * 100) / (size * size);
  const k = Math.floor(Math.abs(percent - 50) / 5);
  score += k * 10;

  return score;
}

/**
 * Generates an ISO/IEC 18004 QR code boolean matrix (`true` = dark module).
 */
export function generateQrMatrix(text: string, errorCorrection: QrErrorCorrectionLevel = "M"): boolean[][] {
  const bytes = utf8Bytes(text);
  const version = selectVersion(bytes.length, errorCorrection);
  const size = version * 4 + 17;
  const dataCodewords = encodeDataCodewords(bytes, version, errorCorrection);
  const codewords = buildFinalCodewords(dataCodewords, version, errorCorrection);

  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFunction = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark;
    isFunction[r][c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunction(r, c, inOuter && (onBorder || inCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  const alignCoords = ALIGNMENT_PATTERNS[version - 1];
  for (const rCenter of alignCoords) {
    for (const cCenter of alignCoords) {
      if (isFunction[rCenter][cCenter]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunction(rCenter + dr, cCenter + dc, dist !== 1);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }

  // Dark module
  setFunction(4 * version + 9, 8, true);

  // Reserve format info areas
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunction[8][i] = true;
      isFunction[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunction[8][size - 1 - i] = true;
  }
  for (let i = 0; i < 7; i++) {
    isFunction[size - 1 - i][8] = true;
  }

  // Version info areas for V7+
  if (version >= 7) {
    const vBits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(a, b, bit);
      setFunction(b, a, bit);
    }
  }

  // Place data bits in standard zig-zag
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunction[r][c]) continue;
        let bit = false;
        if (bitIndex < totalBits) {
          bit = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
        }
        modules[r][c] = bit;
        bitIndex++;
      }
    }
    upward = !upward;
  }

  const writeFormat = (grid: boolean[][], mask: number) => {
    const bits = formatBits(errorCorrection, mask);
    for (let i = 0; i <= 5; i++) grid[8][i] = ((bits >>> (14 - i)) & 1) === 1;
    grid[8][7] = ((bits >>> 8) & 1) === 1;
    grid[8][8] = ((bits >>> 7) & 1) === 1;
    grid[7][8] = ((bits >>> 6) & 1) === 1;
    for (let i = 0; i <= 5; i++) grid[5 - i][8] = ((bits >>> (5 - i)) & 1) === 1;

    for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = ((bits >>> i) & 1) === 1;
    for (let i = 0; i < 7; i++) grid[size - 1 - i][8] = ((bits >>> (14 - i)) & 1) === 1;
  };

  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestGrid: boolean[][] = modules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row, r) =>
      row.map((val, c) => (isFunction[r][c] ? val : maskCondition(mask, r, c) ? !val : val)),
    );
    writeFormat(candidate, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestGrid = candidate;
    }
  }
  void bestMask;
  return bestGrid;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Generates a crisp standalone SVG string for a QR code.
 */
export function generateQrSvg(text: string, options: QrSvgOptions = {}): string {
  const foreground = options.foreground ?? "#000000";
  const background = options.background ?? "#ffffff";
  const margin = Math.max(0, Math.round(options.margin ?? 4));
  const matrix = generateQrMatrix(text, options.errorCorrection ?? "M");
  const count = matrix.length;
  const viewSize = count + margin * 2;
  const sizeAttr = options.size ? ` width="${options.size}" height="${options.size}"` : "";

  const paths: string[] = [];
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (matrix[r][c]) {
        paths.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}"${sizeAttr} shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect data-qr-bg="true" width="${viewSize}" height="${viewSize}" fill="${escapeAttr(background)}"/>` +
    `<path data-qr-modules="true" d="${paths.join("")}" fill="${escapeAttr(foreground)}"/>` +
    `</svg>`
  );
}

/**
 * Returns an SVG data URL (`data:image/svg+xml;charset=utf-8,...`) suitable for `Layer.src`.
 */
export function generateQrDataUrl(text: string, options: QrSvgOptions = {}): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(generateQrSvg(text, options))}`;
}

/**
 * Creates an editable QR code image layer ready to insert into a `GraphicsDocument`.
 */
export function createQrLayer(text: string, options: Partial<Layer> & QrSvgOptions = {}): Layer {
  const {
    foreground = "#000000",
    background = "#ffffff",
    margin = 4,
    errorCorrection = "M",
    size,
    ...layerOverrides
  } = options;
  const src = generateQrDataUrl(text, { foreground, background, margin, errorCorrection, size });
  return {
    id: `qr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: "QR Code",
    type: "image",
    x: 160,
    y: 160,
    width: 280,
    height: 280,
    src,
    qrText: text,
    qrBackground: background,
    svgTint: foreground,
    style: { "object-fit": "contain" },
    ...layerOverrides,
  };
}
