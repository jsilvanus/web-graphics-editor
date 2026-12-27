import { describe, expect, it } from "vitest";
import { createQrLayer, generateQrDataUrl, generateQrMatrix, generateQrSvg } from "./qr";

describe("Pure TypeScript QR code generator", () => {
  it("generates a valid Version 1 (21x21) matrix with finder, timing, and dark module patterns", () => {
    const matrix = generateQrMatrix("HELLO", "M");
    expect(matrix).toHaveLength(21);
    expect(matrix.every(row => row.length === 21)).toBe(true);

    // Top-left 7x7 finder border & 3x3 center
    for (let i = 0; i < 7; i++) {
      expect(matrix[0][i]).toBe(true);
      expect(matrix[6][i]).toBe(true);
      expect(matrix[i][0]).toBe(true);
      expect(matrix[i][6]).toBe(true);
    }
    expect(matrix[1][1]).toBe(false);
    expect(matrix[3][3]).toBe(true);

    // Top-right and bottom-left finders
    expect(matrix[0][20]).toBe(true);
    expect(matrix[3][17]).toBe(true);
    expect(matrix[20][0]).toBe(true);
    expect(matrix[17][3]).toBe(true);

    // Timing pattern alternating on row 6 / col 6
    expect(matrix[6][8]).toBe(true);
    expect(matrix[6][9]).toBe(false);
    expect(matrix[6][10]).toBe(true);

    // Always-dark module at (4*version + 9, 8) = (13, 8)
    expect(matrix[13][8]).toBe(true);
  });

  it("scales up cleanly to higher versions for longer URLs including UTF-8 characters", () => {
    const shortUrl = generateQrMatrix("https://riihimaenseurakunta.fi/tapahtumat", "M");
    expect(shortUrl.length).toBeGreaterThanOrEqual(29); // Version 3+

    const longUrl = generateQrMatrix(
      "https://riihimaenseurakunta.fi/tapahtumat/2026-12-27/kevatkonsertti-keskuskirkossa?utm_source=juliste&nimi=Riihim%C3%A4ki",
      "M",
    );
    expect(longUrl.length).toBeGreaterThanOrEqual(45); // Version 7+ (includes version info bits)
    expect((longUrl.length - 17) % 4).toBe(0);
  });

  it("renders crisp standalone SVG and data URL with custom foreground and background colors", () => {
    const svg = generateQrSvg("https://riihimaenseurakunta.fi", {
      foreground: "#1e3a8a",
      background: "#f8fafc",
      margin: 2,
    });
    expect(svg).toContain("<svg ");
    expect(svg).toContain('data-qr-bg="true"');
    expect(svg).toContain('fill="#f8fafc"');
    expect(svg).toContain('data-qr-modules="true"');
    expect(svg).toContain('fill="#1e3a8a"');

    const dataUrl = generateQrDataUrl("https://riihimaenseurakunta.fi", { foreground: "#1e3a8a" });
    expect(dataUrl.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  });

  it("creates an editable QR image layer with qrText, src, and svgTint", () => {
    const layer = createQrLayer("https://riihimaenseurakunta.fi/messu", {
      foreground: "#0f766e",
      background: "#ffffff",
    });
    expect(layer.type).toBe("image");
    expect(layer.qrText).toBe("https://riihimaenseurakunta.fi/messu");
    expect(layer.svgTint).toBe("#0f766e");
    expect(layer.src?.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  });
});
