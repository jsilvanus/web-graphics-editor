/**
 * Turns a WEGRA graphics document into one HTML page, for headless rendering.
 *
 * Pure: no I/O and no browser. Values from the caller replace the text of
 * layers that have a `binding`. Unknown style properties are dropped, so a
 * document cannot inject CSS or script.
 */

const CSS_PROPERTY = /^[a-z-]{1,40}$/;
const SAFE_CSS_VALUE = /^[^;{}<>"'\\]{0,200}$/;

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Plain CSS declarations from a layer's style map. Anything that is not a plain property and value is dropped. */
export function styleDeclarations(style) {
  if (!style || typeof style !== "object") return [];
  const out = [];
  for (const [property, value] of Object.entries(style)) {
    if (!CSS_PROPERTY.test(property)) continue;
    if (typeof value !== "string" && typeof value !== "number") continue;
    const text = String(value);
    if (!SAFE_CSS_VALUE.test(text)) continue;
    out.push(`${property}:${text}`);
  }
  return out;
}

function geometry(layer) {
  const parts = [
    `left:${Number(layer.x) || 0}px`,
    `top:${Number(layer.y) || 0}px`,
    `width:${Number(layer.width) || 0}px`,
    `height:${Number(layer.height) || 0}px`,
  ];
  if (typeof layer.rotation === "number" && layer.rotation !== 0) parts.push(`transform:rotate(${layer.rotation}deg)`);
  if (typeof layer.opacity === "number") parts.push(`opacity:${Math.min(1, Math.max(0, layer.opacity))}`);
  return parts;
}

function textOf(layer, values) {
  if (layer.binding && values[layer.binding] !== undefined) return String(values[layer.binding]);
  if (layer.textRuns?.length) return layer.textRuns.map(run => run.text).join("");
  return layer.text ?? "";
}

function textDeclarations(layer) {
  const ts = layer.textStyle ?? {};
  const first = layer.textRuns?.[0] ?? {};
  const parts = [];
  if (ts.fontFamily || first.fontFamily) parts.push(`font-family:${escapeHtml(ts.fontFamily ?? first.fontFamily)}`);
  if (ts.fontSize || first.fontSize) parts.push(`font-size:${Number(ts.fontSize ?? first.fontSize)}px`);
  if (ts.fontWeight || first.fontWeight) parts.push(`font-weight:${escapeHtml(ts.fontWeight ?? first.fontWeight)}`);
  if (first.color) parts.push(`color:${escapeHtml(first.color)}`);
  if (ts.textAlign) parts.push(`text-align:${escapeHtml(ts.textAlign)}`);
  if (ts.lineHeight) parts.push(`line-height:${escapeHtml(ts.lineHeight)}`);
  if (ts.whiteSpace === "pre-wrap") parts.push("white-space:pre-wrap");
  else parts.push("white-space:nowrap");
  return parts;
}

function layerHtml(layer, values) {
  const base = ["position:absolute", ...geometry(layer)];
  const extra = styleDeclarations(layer.style);
  switch (layer.type) {
    case "text":
      return `<div class="layer" data-id="${escapeHtml(layer.id)}" style="${[...base, ...textDeclarations(layer), ...extra].join(";")}">${escapeHtml(textOf(layer, values))}</div>`;
    case "rectangle":
      return `<div class="layer" data-id="${escapeHtml(layer.id)}" style="${[...base, ...extra].join(";")}"></div>`;
    case "ellipse":
      return `<div class="layer" data-id="${escapeHtml(layer.id)}" style="${[...base, "border-radius:50%", ...extra].join(";")}"></div>`;
    case "image":
      if (!/^(data:image\/(png|jpeg|webp);base64,|https:\/\/)/.test(layer.src ?? "")) return "";
      return `<img class="layer" data-id="${escapeHtml(layer.id)}" alt="" src="${escapeHtml(layer.src)}" style="${[...base, "object-fit:cover", ...extra].join(";")}">`;
    default:
      return "";
  }
}

/**
 * The page for one document at its own size.
 * `values` maps binding keys to text. `fontFaces` is a list of { family, dataUrl } embedded as @font-face.
 */
export function documentToHtml(doc, { values = {}, fontFaces = [] } = {}) {
  const width = Number(doc.width);
  const height = Number(doc.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new TypeError("document needs a positive width and height");
  }
  const fonts = fontFaces
    .map(face => `@font-face{font-family:"${escapeHtml(face.family)}";src:url(${face.dataUrl});}`)
    .join("");
  const background = typeof doc.background === "string" && /^#[0-9a-fA-F]{3,8}$/.test(doc.background) ? doc.background : "#000000";
  const layers = (doc.layers ?? [])
    .filter(layer => layer && layer.visible !== false)
    .map(layer => layerHtml(layer, values))
    .join("");
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${fonts}
html,body{margin:0;padding:0;overflow:hidden;}
#stage{position:relative;width:${width}px;height:${height}px;background:${background};overflow:hidden;}
.layer{box-sizing:border-box;}
</style></head>
<body><div id="stage">${layers}</div></body></html>`;
}
