import { existsSync } from "node:fs";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { wegraToPigraphics } from "./wegra-to-pigraphics";
import type { GraphicsDocument } from "./types";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const PIGRAPHICS_IMPORT = process.env.PIGRAPHICS_CANVA_IMPORT ?? "/tmp/pg/src/canva/import-template.ts";

const template: GraphicsDocument = {
  width: 960,
  height: 240,
  background: "#102030",
  fields: [
    { key: "Title", label: "Title", kind: "text", required: true, placeholder: "Title" },
    { key: "Description", label: "Description", kind: "multiline" },
  ],
  layers: [
    { id: "band", type: "rectangle", x: 0, y: 150, width: 960, height: 90 },
    {
      id: "title",
      type: "text",
      binding: "Title",
      x: 40,
      y: 30,
      width: 880,
      height: 110,
      text: "{Title}",
      textStyle: { fontSize: 96, fontWeight: 700, textAlign: "left" },
      style: { color: "#7e003f" },
    },
    {
      id: "desc",
      type: "text",
      binding: "Description",
      x: 40,
      y: 160,
      width: 880,
      height: 60,
      text: "Sunday service",
      textStyle: { fontSize: 36 },
    },
  ],
};

describe("wegraToPigraphics", () => {
  it("maps bound text layers to pigraphics fields and reports the rectangle as skipped", () => {
    const result = wegraToPigraphics(template, {
      name: " Slate ",
      description: "Lower third",
      backgroundDataUrl: PNG,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body.name).toBe("Slate");
    expect(result.body.description).toBe("Lower third");
    expect(result.body.width).toBe(960);
    expect(result.body.background).toBe(PNG);
    expect(result.body.fields[0]).toEqual({
      key: "Title",
      sample: "Title",
      top: 30,
      left: 40,
      width: 880,
      height: 110,
      fontSize: 96,
      color: "#7e003f",
      fontWeight: 700,
      textAlign: "left",
    });
    expect(result.body.fields[1]).toEqual({
      key: "Description",
      sample: "Sunday service",
      top: 160,
      left: 40,
      width: 880,
      height: 60,
      fontSize: 36,
    });
    expect(result.skipped).toEqual([
      { layerId: "band", reason: 'layer type "rectangle" has no pigraphics field equivalent' },
    ]);
  });

  it("uses the field placeholder as sample when the layer shows only its key", () => {
    const result = wegraToPigraphics(template, { name: "Slate", backgroundDataUrl: PNG });
    expect(result.ok && result.body.fields[0]!.sample).toBe("Title");
  });

  it("fails when a field has no text layer", () => {
    const result = wegraToPigraphics(
      { ...template, layers: template.layers.filter(layer => layer.id !== "desc") },
      { name: "Slate", backgroundDataUrl: PNG },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual(['field "Description" has no text layer bound to it']);
  });

  it("fails when the background is not a supported image", () => {
    const result = wegraToPigraphics(template, {
      name: "Slate",
      backgroundDataUrl: "data:image/gif;base64,R0lGOD",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual(["background must be a PNG, JPEG or WebP data URL"]);
  });

  describe.skipIf(!existsSync(PIGRAPHICS_IMPORT))("pigraphics import contract", () => {
    it("the converted body passes pigraphics' own parseCanvaImport without changes to pigraphics", async () => {
      const dir = mkdtempSync(join(tmpdir(), "wegra-pg-"));
      const bundled = join(dir, "import-template.mjs");
      await build({
        entryPoints: [PIGRAPHICS_IMPORT],
        bundle: true,
        format: "esm",
        platform: "node",
        outfile: bundled,
        logLevel: "silent",
      });
      const pigraphics = (await import(pathToFileURL(bundled).href)) as {
        parseCanvaImport: (input: unknown) => { ok: boolean; issues?: unknown[] };
      };
      const result = wegraToPigraphics(template, {
        name: "Slate",
        description: "Lower third",
        backgroundDataUrl: PNG,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const parsed = pigraphics.parseCanvaImport(JSON.parse(JSON.stringify(result.body)));
      expect(parsed.issues).toBeUndefined();
      expect(parsed.ok).toBe(true);
      writeFileSync(join(dir, "body.json"), JSON.stringify(result.body));
    });
  });
});
