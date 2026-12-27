import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const FONT_TYPES = {
  ".woff2": { mime: "font/woff2", format: "woff2" },
  ".ttf": { mime: "font/ttf", format: "truetype" },
  ".otf": { mime: "font/otf", format: "opentype" },
};

const WEIGHT_TOKENS = new Map([
  ["thin", 100],
  ["extralight", 200],
  ["light", 300],
  ["regular", 400],
  ["normal", 400],
  ["medium", 500],
  ["semibold", 600],
  ["bold", 700],
  ["extrabold", 800],
  ["black", 900],
]);

export function parseFontDescriptor(filename) {
  const ext = path.extname(filename).toLowerCase();
  const type = FONT_TYPES[ext];
  if (!type) {
    return undefined;
  }
  const stem = path.basename(filename, path.extname(filename));
  const parts = stem.split(/[-_]+/);
  let weight = 400;
  let style = "normal";
  const familyParts = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const lower = part.toLowerCase();
    if (i > 0 && lower === "bolditalic") {
      weight = 700;
      style = "italic";
    } else if (i > 0 && WEIGHT_TOKENS.has(lower)) {
      weight = WEIGHT_TOKENS.get(lower);
    } else if (i > 0 && (lower === "italic" || lower === "oblique")) {
      style = "italic";
    } else {
      familyParts.push(part);
    }
  }

  return {
    file: filename,
    family: familyParts.join(" ") || stem,
    weight,
    style,
    ...type,
  };
}

export function buildFontsCss(filenames, basePath = "") {
  const prefix = basePath ? `/${basePath.replace(/^\/+|\/+$/g, "")}` : "";
  const rules = [];
  for (const filename of filenames) {
    const info = parseFontDescriptor(filename);
    if (!info) continue;
    const escapedFamily = info.family.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    rules.push(
      `@font-face {\n` +
        `  font-family: "${escapedFamily}";\n` +
        `  src: url("${prefix}/fonts/${encodeURIComponent(info.file)}") format("${info.format}");\n` +
        `  font-weight: ${info.weight};\n` +
        `  font-style: ${info.style};\n` +
        `  font-display: swap;\n` +
        `}`,
    );
  }
  return rules.join("\n");
}

export function registerFontRoutes(app, { fontDir = process.env.FONT_DIR || "/data/fonts", basePath = "" } = {}) {
  app.get("/fonts.css", async (_request, reply) => {
    let entries = [];
    if (fontDir) {
      try {
        entries = (await readdir(fontDir)).sort();
      } catch {
        entries = [];
      }
    }
    const css = buildFontsCss(entries, basePath);
    reply.header("cache-control", "public, max-age=300");
    reply.type("text/css; charset=utf-8");
    return reply.send(css);
  });

  app.get("/fonts/:file", async (request, reply) => {
    const file = request.params.file;
    if (!fontDir || !/^[a-zA-Z0-9._-]+$/.test(file) || file.includes("..")) {
      return reply.code(404).send({ error: "Font not found" });
    }
    const ext = path.extname(file).toLowerCase();
    const type = FONT_TYPES[ext];
    if (!type) {
      return reply.code(404).send({ error: "Font not found" });
    }
    try {
      const data = await readFile(path.join(fontDir, file));
      reply.header("cache-control", "public, max-age=86400");
      reply.type(type.mime);
      return reply.send(data);
    } catch {
      return reply.code(404).send({ error: "Font not found" });
    }
  });
}

export async function fontsPlugin(app, options) {
  registerFontRoutes(app, options);
}
