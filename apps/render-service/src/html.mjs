/**
 * Turns a WEGRA graphics document into one HTML page, for headless rendering.
 *
 * Pure: no I/O and no browser. Values from the caller replace the text of
 * layers that have a `binding`. Unknown style properties are dropped, so a
 * document cannot inject CSS or script.
 */

const CSS_PROPERTY = /^[a-z-]{1,40}$/;
const SAFE_CSS_VALUE = /^[^;{}<>"'\\]{0,200}$/;
// The render browser loads nothing from the network. Images are data URLs only, and CSS may not name a URL or an at-rule.
const DATA_IMAGE = /^data:image\/(?:(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+|svg\+xml;charset=utf-8,[^#]*)$/;
const REMOTE_CSS = /url\s*\(|@|image-set|image\s*\(/i;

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
    if (!SAFE_CSS_VALUE.test(text) || REMOTE_CSS.test(text)) continue;
    out.push(`${property}:${text}`);
  }
  return out;
}

function textStyleDeclarations(layer) {
  return styleDeclarations(layer.style).filter(declaration => {
    if (declaration.startsWith("font-size:")) return false;
    if (declaration.startsWith("line-height:")) return false;
    if (declaration.startsWith("letter-spacing:")) return false;
    if (declaration.startsWith("font-style:")) return false;
    return true;
  });
}

function geometry(layer) {
  const parts = [
    `left:${Number(layer.x) || 0}px`,
    `top:${Number(layer.y) || 0}px`,
    `width:${Number(layer.width) || 0}px`,
    `height:${Number(layer.height) || 0}px`,
  ];
  const transform = [
    typeof layer.rotation === "number" && layer.rotation !== 0 ? `rotate(${layer.rotation}deg)` : "",
    (layer.scaleX ?? 1) !== 1 || (layer.scaleY ?? 1) !== 1
      ? `scale(${layer.scaleX ?? 1}, ${layer.scaleY ?? 1})`
      : "",
    typeof layer.skewX === "number" && layer.skewX !== 0 ? `skewX(${layer.skewX}deg)` : "",
    typeof layer.skewY === "number" && layer.skewY !== 0 ? `skewY(${layer.skewY}deg)` : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (transform) parts.push(`transform:${transform}`);
  if (layer.transformOrigin && typeof layer.transformOrigin === "object")
    parts.push(
      `transform-origin:${Number(layer.transformOrigin.x) || 0}px ${Number(layer.transformOrigin.y) || 0}px`,
    );
  if (typeof layer.opacity === "number") parts.push(`opacity:${Math.min(1, Math.max(0, layer.opacity))}`);
  return parts;
}

/**
 * Text defaults. These match the editor's text layer (TextLayerRenderer.tsx):
 * a flex column with the editor's font stack, size, weight, line height and colour.
 * Change them there and here together.
 */
export const TEXT_DEFAULTS = Object.freeze({
  fontFamily: "Arial, sans-serif",
  fontSize: 72,
  fontWeight: 400,
  lineHeight: 1.2,
  letterSpacing: "0px",
  color: "#fff",
});

const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"]);

/** The first named family of each text layer's font stack, plus its runs. Generic names are skipped. */
export function fontFamiliesOf(doc) {
  const names = new Set();
  for (const layer of allDocumentLayers(doc)) {
    if (!layer || !["text", "event-list"].includes(layer.type)) continue;
    const stack = [layer.textStyle?.fontFamily, ...(layer.textRuns ?? []).map(run => run.fontFamily)];
    if (layer.type === "event-list") {
      for (const role of ["date", "time", "title", "venue", "body"]) {
        stack.push(layer.style?.[`event-${role}-font-family`]);
      }
    }
    for (const entry of stack) {
      if (typeof entry !== "string" || !entry.trim()) continue;
      const first = entry
        .split(",")[0]
        .trim()
        .replace(/^["']|["']$/g, "");
      if (first && !GENERIC_FAMILIES.has(first.toLowerCase())) names.add(first);
    }
  }
  return [...names];
}

function allDocumentLayers(doc) {
  return [...(doc.layers ?? []), ...(doc.pages ?? []).flatMap(page => page?.layers ?? [])];
}

function textDeclarations(layer) {
  const ts = layer.textStyle ?? {};
  const wrapNone = ts.wrap === "none";
  const verticalAlign = ts.verticalAlign ?? "top";
  const justify =
    verticalAlign === "middle" ? "center" : verticalAlign === "bottom" ? "flex-end" : "flex-start";
  const parts = [
    "display:flex",
    "flex-direction:column",
    `justify-content:${justify}`,
    `text-align:${escapeHtml(ts.textAlign ?? "left")}`,
    `font-family:${escapeHtml(ts.fontFamily ?? TEXT_DEFAULTS.fontFamily)}`,
    `font-size:calc(${parsedFontSize(
      ts.fontSize ?? layer.style?.["font-size"] ?? TEXT_DEFAULTS.fontSize,
    )}px * var(--text-fit, 1))`,
    `font-weight:${escapeHtml(ts.fontWeight ?? TEXT_DEFAULTS.fontWeight)}`,
    `font-style:${escapeHtml(ts.fontStyle ?? layer.style?.["font-style"] ?? "normal")}`,
    `line-height:${escapeHtml(
      fittedLineHeight(ts.lineHeight ?? layer.style?.["line-height"] ?? TEXT_DEFAULTS.lineHeight),
    )}`,
    `letter-spacing:${escapeHtml(
      fittedCssLength(ts.letterSpacing ?? layer.style?.["letter-spacing"] ?? TEXT_DEFAULTS.letterSpacing),
    )}`,
    `color:${escapeHtml(layer.style?.color ?? TEXT_DEFAULTS.color)}`,
    `overflow:${ts.overflow ?? (wrapNone ? "visible" : "hidden")}`,
    `white-space:${wrapNone ? "pre" : "pre-wrap"}`,
    `overflow-wrap:${ts.wrap === "character" ? "anywhere" : "break-word"}`,
  ];
  return parts;
}

/** Keys of required template fields whose value is missing or empty. */
export function missingRequiredFields(doc, values = {}) {
  return (doc.fields ?? [])
    .filter(field => field.required === true && String(values[field.key] ?? "").trim() === "")
    .map(field => field.key);
}

/** The text of a text layer as spans, one per run, each with its own settings. Plain text when there are no runs. */
function textRunsHtml(layer, values) {
  const runs = resolvedTextRuns(layer, values);
  const listStyle = layer.textStyle?.listStyle ?? "none";
  if (listStyle !== "none") {
    const tag = listStyle === "number" ? "ol" : "ul";
    const items = splitTextRunsIntoLines(runs)
      .map(line => `<li>${line.map(runHtml).join("") || "&#160;"}</li>`)
      .join("");
    return `<${tag} style="box-sizing:border-box;margin:0;padding-left:1.5em;width:100%">${items}</${tag}>`;
  }
  return `<span style="display:block;width:100%">${runs.map(runHtml).join("")}</span>`;
}

function runHtml(run) {
  const css = [];
  if (run.fontFamily) css.push(`font-family:${escapeHtml(run.fontFamily)}`);
  if (run.fontSize !== undefined) css.push(`font-size:calc(${Number(run.fontSize)}px * var(--text-fit, 1))`);
  if (run.fontWeight) css.push(`font-weight:${escapeHtml(run.fontWeight)}`);
  if (run.fontStyle) css.push(`font-style:${escapeHtml(run.fontStyle)}`);
  if (run.textDecoration) css.push(`text-decoration:${escapeHtml(run.textDecoration)}`);
  if (run.color) css.push(`color:${escapeHtml(run.color)}`);
  if (run.letterSpacing !== undefined)
    css.push(`letter-spacing:${escapeHtml(fittedCssLength(run.letterSpacing))}`);
  const body = escapeHtml(run.text).replace(/\n/g, "<br>");
  return css.length ? `<span style="${css.join(";")}">${body}</span>` : body;
}

function splitTextRunsIntoLines(runs) {
  const lines = [[]];
  for (const run of runs) {
    const parts = String(run.text).split("\n");
    for (let index = 0; index < parts.length; index++) {
      if (parts[index]) lines[lines.length - 1].push({ ...run, text: parts[index] });
      if (index < parts.length - 1) lines.push([]);
    }
  }
  return lines;
}

function resolvedTextRuns(layer, values) {
  // A bound layer never shows its placeholder; its value keeps the first run's formatting.
  const bound = layer.binding ? String(values[layer.binding] ?? "") : undefined;
  const firstRun = layer.textRuns?.[0];
  return bound !== undefined
    ? [{ ...(firstRun ?? {}), text: bound }]
    : layer.textRuns?.length
      ? layer.textRuns
      : [{ text: layer.text ?? "" }];
}

function reversePathNodes(nodes) {
  return nodes
    .slice()
    .reverse()
    .map(node => ({
      ...node,
      handleOut: node.handleIn && { ...node.handleIn },
      handleIn: node.handleOut && { ...node.handleOut },
    }));
}

function nodesToD(nodes, closed = false) {
  if (!nodes.length) return "";
  const parts = [`M ${Number(nodes[0].x) || 0} ${Number(nodes[0].y) || 0}`];
  const count = closed ? nodes.length : nodes.length - 1;
  for (let index = 0; index < count; index++) {
    const current = nodes[index];
    const next = nodes[(index + 1) % nodes.length];
    if (current.handleOut || next.handleIn) {
      const first = current.handleOut ?? current;
      const second = next.handleIn ?? next;
      parts.push(
        `C ${Number(first.x) || 0} ${Number(first.y) || 0} ${Number(second.x) || 0} ${Number(second.y) || 0} ${Number(next.x) || 0} ${Number(next.y) || 0}`,
      );
    } else parts.push(`L ${Number(next.x) || 0} ${Number(next.y) || 0}`);
  }
  if (closed) parts.push("Z");
  return parts.join(" ");
}

function pathCommandsToD(commands) {
  return commands
    .map(command => {
      switch (command.type) {
        case "M":
        case "L":
          return `${command.type} ${Number(command.x) || 0} ${Number(command.y) || 0}`;
        case "H":
          return `H ${Number(command.x) || 0}`;
        case "V":
          return `V ${Number(command.y) || 0}`;
        case "C":
          return `C ${Number(command.x1) || 0} ${Number(command.y1) || 0} ${Number(command.x2) || 0} ${Number(command.y2) || 0} ${Number(command.x) || 0} ${Number(command.y) || 0}`;
        case "Q":
          return `Q ${Number(command.x1) || 0} ${Number(command.y1) || 0} ${Number(command.x) || 0} ${Number(command.y) || 0}`;
        case "Z":
          return "Z";
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join(" ");
}

function pathD(layer, direction) {
  if (layer.type === "line") {
    return direction === "reverse"
      ? `M ${Number(layer.width) || 0} ${Number(layer.height) || 0} L 0 0`
      : `M 0 0 L ${Number(layer.width) || 0} ${Number(layer.height) || 0}`;
  }
  const sourceNodes = layer.nodes?.length ? layer.nodes : undefined;
  if (sourceNodes) {
    const nodes = direction === "reverse" ? reversePathNodes(sourceNodes) : sourceNodes;
    return nodesToD(nodes, layer.closed);
  }
  return layer.path ? String(layer.path) : pathCommandsToD(layer.pathCommands ?? []);
}

function svgRunAttributes(run) {
  const attributes = [];
  if (run.fontFamily) attributes.push(`font-family="${escapeHtml(run.fontFamily)}"`);
  if (run.fontSize !== undefined) {
    const fontSize = Number.parseFloat(String(run.fontSize));
    if (Number.isFinite(fontSize)) attributes.push(`font-size="${fontSize}"`);
  }
  if (run.fontWeight !== undefined) attributes.push(`font-weight="${escapeHtml(run.fontWeight)}"`);
  if (run.fontStyle) attributes.push(`font-style="${escapeHtml(run.fontStyle)}"`);
  if (run.textDecoration) attributes.push(`text-decoration="${escapeHtml(run.textDecoration)}"`);
  if (run.color) attributes.push(`fill="${escapeHtml(run.color)}"`);
  if (run.letterSpacing !== undefined)
    attributes.push(`letter-spacing="${escapeHtml(fittedCssLength(run.letterSpacing))}"`);
  return attributes.join(" ");
}

function textPathHtml(layer, values, layers) {
  const pathId = String(layer.style?.["text-path-layer-id"] ?? "");
  const pathLayer = pathId
    ? layers.find(candidate => candidate.id === pathId && ["path", "line"].includes(candidate.type))
    : undefined;
  if (!pathLayer) return null;
  const direction = String(layer.style?.["text-path-direction"] ?? "forward");
  const d = pathD(pathLayer, direction);
  const base = ["position:absolute", ...geometry(layer)];
  const extra = textStyleDeclarations(layer);
  const ts = layer.textStyle ?? {};
  const offset = Number.parseFloat(String(layer.style?.["text-path-start-offset"] ?? "0"));
  const startOffset = Number.isFinite(offset) ? offset : 0;
  const align = ts.textAlign ?? layer.style?.["text-align"] ?? "left";
  const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
  const sx = Number(layer.width) ? (Number(pathLayer.width) || 0) / Number(layer.width) : 1;
  const sy = Number(layer.height) ? (Number(pathLayer.height) || 0) / Number(layer.height) : 1;
  const tx = (Number(pathLayer.x) || 0) - (Number(layer.x) || 0);
  const ty = (Number(pathLayer.y) || 0) - (Number(layer.y) || 0);
  const id = `${layer.id}-text-path`;
  const parsedFontSize = Number.parseFloat(
    String(ts.fontSize ?? layer.style?.["font-size"] ?? TEXT_DEFAULTS.fontSize),
  );
  const fontSize = Number.isFinite(parsedFontSize) ? parsedFontSize : TEXT_DEFAULTS.fontSize;
  const runs = resolvedTextRuns(layer, values)
    .map(run => {
      const attributes = svgRunAttributes(run);
      return `<tspan${attributes ? ` ${attributes}` : ""}>${escapeHtml(run.text)}</tspan>`;
    })
    .join("");
  return `<svg class="layer" data-id="${escapeHtml(layer.id)}" width="100%" height="100%" viewBox="0 0 ${Math.max(Number(layer.width) || 0, 1)} ${Math.max(Number(layer.height) || 0, 1)}" preserveAspectRatio="none" style="${[...base, "display:block", "overflow:visible", "pointer-events:auto", ...extra].join(";")}"><defs><path id="${escapeHtml(id)}" d="${escapeHtml(d)}" transform="translate(${tx} ${ty}) scale(${sx} ${sy})"/></defs><text text-anchor="${anchor}" font-family="${escapeHtml(ts.fontFamily ?? layer.style?.["font-family"] ?? TEXT_DEFAULTS.fontFamily)}" font-size="${fontSize}" font-weight="${escapeHtml(ts.fontWeight ?? layer.style?.["font-weight"] ?? TEXT_DEFAULTS.fontWeight)}" font-style="${escapeHtml(ts.fontStyle ?? layer.style?.["font-style"] ?? "normal")}" fill="${escapeHtml(layer.style?.color ?? TEXT_DEFAULTS.color)}" letter-spacing="${escapeHtml(cssLength(ts.letterSpacing ?? layer.style?.["letter-spacing"] ?? TEXT_DEFAULTS.letterSpacing))}"><textPath href="#${escapeHtml(id)}" startOffset="${startOffset}%">${runs}</textPath></text></svg>`;
}

function cssLength(value) {
  if (typeof value === "number") return `${value}px`;
  const text = String(value).trim();
  return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(text) ? `${text}px` : text;
}

function fittedCssLength(value) {
  const length = cssLength(value);
  return /^(?:-?(?:\d+\.?\d*|\.\d+))(?:px|rem|vw|vh|vmin|vmax|cm|mm|in|pt|pc)$/.test(length)
    ? `calc(${length} * var(--text-fit, 1))`
    : length;
}

function fittedLineHeight(value) {
  return typeof value === "number" || /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(String(value).trim())
    ? String(value)
    : fittedCssLength(value);
}

function parsedFontSize(value) {
  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : TEXT_DEFAULTS.fontSize;
}

function childLayers(layers, parent) {
  if (parent.children?.length) {
    const byId = new Map(layers.map(layer => [layer.id, layer]));
    return parent.children.map(id => byId.get(id)).filter(Boolean);
  }
  return layers.filter(layer => layer.parentId === parent.id);
}

function rotatedBounds(layer) {
  const x = Number(layer.x) || 0;
  const y = Number(layer.y) || 0;
  const width = Number(layer.width) || 0;
  const height = Number(layer.height) || 0;
  const angle = ((Number(layer.rotation) || 0) * Math.PI) / 180;
  if (!angle) return { x, y, width, height };
  const cx = x + width / 2;
  const cy = y + height / 2;
  const points = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ].map(([px, py]) => {
    const dx = px - cx;
    const dy = py - cy;
    return [
      cx + dx * Math.cos(angle) - dy * Math.sin(angle),
      cy + dx * Math.sin(angle) + dy * Math.cos(angle),
    ];
  });
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

function layerBounds(layers, layer, visiting = new Set()) {
  if (layer.type !== "group") return rotatedBounds(layer);
  if (visiting.has(layer.id)) return rotatedBounds(layer);
  visiting.add(layer.id);
  const boxes = childLayers(layers, layer)
    .map(child => layerBounds(layers, child, visiting))
    .filter(Boolean);
  visiting.delete(layer.id);
  if (!boxes.length) return rotatedBounds(layer);
  const x = Math.min(...boxes.map(box => box.x));
  const y = Math.min(...boxes.map(box => box.y));
  const right = Math.max(...boxes.map(box => box.x + box.width));
  const bottom = Math.max(...boxes.map(box => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

// This is the shared render/editor contract: event-list-item never fragments, and typography
// roles are overridable with --event-{role}-{font, size, weight, style, line-height, spacing, color}.
const EVENT_LIST_CSS = `
.event-list{position:absolute;box-sizing:border-box;column-fill:auto;hyphens:auto;-webkit-hyphens:auto;overflow:hidden;overflow-wrap:break-word;isolation:isolate;}
.event-list-items{display:grid;grid-template-columns:repeat(var(--event-columns,4),minmax(0,1fr));column-gap:var(--event-column-gap,24px);column-span:all;height:100%;}
.event-list-column{min-width:0;}
.event-list-item{box-sizing:border-box;break-inside:avoid;page-break-inside:avoid;-webkit-column-break-inside:avoid;margin:0 0 0;}
.event-list-item:last-child{margin-bottom:0;}
.event-list-date,.event-list-time,.event-list-title,.event-list-venue,.event-list-body,.event-list-category{box-sizing:border-box;margin:0;padding:0;}
.event-list-date{font-family:var(--event-date-font-family,inherit);font-size:var(--event-date-font-size,18px);font-weight:var(--event-date-font-weight,700);font-style:var(--event-date-font-style,normal);line-height:var(--event-date-line-height,1.12);letter-spacing:var(--event-date-letter-spacing,0);color:var(--event-date-color,inherit);margin-bottom:6px;}
.event-list-time{font-family:var(--event-time-font-family,inherit);font-size:var(--event-time-font-size,12px);font-weight:var(--event-time-font-weight,700);font-style:var(--event-time-font-style,normal);line-height:var(--event-time-line-height,1.15);letter-spacing:var(--event-time-letter-spacing,0);color:var(--event-time-color,inherit);display:inline;}
.event-list-title{font-family:var(--event-title-font-family,inherit);font-size:var(--event-title-font-size,14px);font-weight:var(--event-title-font-weight,700);font-style:var(--event-title-font-style,normal);line-height:var(--event-title-line-height,1.2);letter-spacing:var(--event-title-letter-spacing,0);color:var(--event-title-color,inherit);display:inline;margin-bottom:2px;}
.event-list-venue{font-family:var(--event-venue-font-family,inherit);font-size:var(--event-venue-font-size,11px);font-weight:var(--event-venue-font-weight,400);font-style:var(--event-venue-font-style,italic);line-height:var(--event-venue-line-height,1.2);letter-spacing:var(--event-venue-letter-spacing,0);color:var(--event-venue-color,inherit);}
.event-list-body{font-family:var(--event-body-font-family,inherit);font-size:var(--event-body-font-size,11px);font-weight:var(--event-body-font-weight,400);font-style:var(--event-body-font-style,normal);line-height:var(--event-body-line-height,1.28);letter-spacing:var(--event-body-letter-spacing,0);color:var(--event-body-color,inherit);margin-bottom:7px;}
.event-list-category{display:inline;font-size:var(--event-venue-font-size,11px);font-weight:400;font-style:italic;line-height:1.2;}
.event-list-date+.event-list-time,.event-list-time+.event-list-title,.event-list-title+.event-list-venue,.event-list-venue+.event-list-body,.event-list-title+.event-list-body,.event-list-date+.event-list-title{margin-top:.12em;}
.event-list-overflow{display:none;position:absolute;right:0;bottom:0;z-index:1;padding:0 .3em;background:inherit;font-weight:700;line-height:1;}
.event-list[data-overflow="true"] .event-list-overflow{display:block;}
`;

function eventListDate(date) {
  const parsed = new Date(`${date}T12:00:00+02:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("fi-FI", {
    timeZone: "Europe/Helsinki",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(parsed);
}

function eventListItemsHtml(layer) {
  const groups = new Map();
  const items = (Array.isArray(layer.eventItems) ? layer.eventItems : [])
    .filter(item => item && item.excluded !== true)
    .slice()
    .sort((left, right) =>
      `${left.date}T${left.time ?? "00:00"}`.localeCompare(`${right.date}T${right.time ?? "00:00"}`),
    );
  for (const item of items) {
    const date = String(item.date ?? "").slice(0, 10);
    const group = groups.get(date) ?? [];
    group.push(item);
    groups.set(date, group);
  }
  const blocks = [...groups].map(([date, events]) => {
    const heading = [eventListDate(date), events.find(event => event.holyDayName)?.holyDayName]
      .filter(Boolean)
      .join(" · ");
    const body = events
      .map(item => {
        const time = [item.time, item.endTime].filter(Boolean).join("–");
        const venue = [item.venue, item.category].filter(Boolean).join(" · ");
        return `<article class="event-list-entry" data-event-id="${escapeHtml(item.id)}" role="listitem">${time ? `<div class="event-list-time">${escapeHtml(time)}</div>` : ""}<h3 class="event-list-title">${escapeHtml(item.title)}</h3>${venue ? `<div class="event-list-venue">${escapeHtml(venue)}</div>` : ""}${item.description ? `<p class="event-list-body">${escapeHtml(item.description)}</p>` : ""}</article>`;
      })
      .join("");
    return {
      height: eventListBlockHeight(layer, {
        date,
        dateLabel: heading,
        events,
      }),
      html: `<section class="event-list-item" data-event-date="${escapeHtml(date)}"><div class="event-list-date"><time datetime="${escapeHtml(date)}">${escapeHtml(heading)}</time></div>${body}</section>`,
    };
  });
  const columns = Array.from(
    { length: Math.min(12, Math.max(1, Math.round(Number(layer.columns) || 4))) },
    () => [],
  );
  const heights = columns.map(() => 0);
  const capacity = Number(layer.height) || 1000;
  for (const block of blocks) {
    const minimum = Math.min(...heights);
    let target = heights.findIndex(height => height === minimum && height + block.height <= capacity);
    if (target < 0) target = heights.indexOf(minimum);
    columns[target].push(block.html);
    heights[target] += block.height;
  }
  return columns
    .map(
      (column, index) =>
        `<div class="event-list-column" data-event-column="${index + 1}">${column.join("")}</div>`,
    )
    .join("");
}

function eventListBlockHeight(layer, block) {
  const roles = ["date", "time", "title", "venue", "body"];
  const defaults = {
    date: { fontSize: 18, lineHeight: 1.12, marginBottom: 6 },
    time: { fontSize: 12, lineHeight: 1.15 },
    title: { fontSize: 14, lineHeight: 1.2, marginBottom: 2 },
    venue: { fontSize: 11, lineHeight: 1.2 },
    body: { fontSize: 11, lineHeight: 1.28, marginBottom: 7 },
  };
  const typography = Object.fromEntries(
    roles.map(role => {
      const fallback = defaults[role];
      const number = value => {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : undefined;
      };
      return [
        role,
        {
          ...fallback,
          fontSize:
            number(layer.style?.[`event-${role}-font-size`] ?? layer.style?.[`--event-${role}-font-size`]) ??
            fallback.fontSize,
          lineHeight:
            number(
              layer.style?.[`event-${role}-line-height`] ?? layer.style?.[`--event-${role}-line-height`],
            ) ?? fallback.lineHeight,
        },
      ];
    }),
  );
  const columns = Math.min(12, Math.max(1, Math.round(Number(layer.columns) || 4)));
  const gap = Number(layer.columnGap);
  const width =
    ((Number(layer.width) || 900) - Math.max(0, Number.isFinite(gap) ? gap : 16) * (columns - 1)) / columns;
  const lines = (style, text) =>
    String(text ?? "")
      .split("\n")
      .reduce((count, line) => {
        const average = style.fontSize * 0.55;
        return count + Math.max(1, Math.ceil(line.length / Math.max(1, Math.floor(width / average))));
      }, 0);
  const roleHeight = (role, text) =>
    text ? lines(typography[role], text) * typography[role].fontSize * typography[role].lineHeight : 0;
  let height = roleHeight("date", block.dateLabel) + (typography.date.marginBottom ?? 0);
  for (const event of block.events) {
    height += roleHeight("time", [event.time, event.endTime].filter(Boolean).join("–"));
    height += roleHeight("title", event.title);
    height += roleHeight("venue", [event.venue, event.category].filter(Boolean).join(" · "));
    height += roleHeight("body", event.description);
    height += typography.title.marginBottom ?? 0;
  }
  return Math.max(1, Math.ceil(height + (typography.body.marginBottom ?? 0)));
}

function eventListHtml(layer) {
  const columns = Math.min(12, Math.max(1, Math.round(Number(layer.columns) || 4)));
  const columnGap = Math.max(0, Number(layer.columnGap));
  const gap = Number.isFinite(columnGap) ? columnGap : 24;
  const textStyle = layer.textStyle ?? {};
  const extra = styleDeclarations(layer.style);
  const declarations = [
    ...geometry(layer),
    ...extra,
    `column-count:${columns}`,
    `column-gap:${gap}px`,
    `--event-columns:${columns}`,
    `--event-column-gap:${gap}px`,
    `font-family:${escapeHtml(textStyle.fontFamily ?? layer.style?.["font-family"] ?? "Arial, sans-serif")}`,
    `font-size:${parsedFontSize(textStyle.fontSize ?? 18)}px`,
    `font-weight:${escapeHtml(textStyle.fontWeight ?? 400)}`,
    `font-style:${escapeHtml(textStyle.fontStyle ?? "normal")}`,
    `line-height:${escapeHtml(fittedLineHeight(textStyle.lineHeight ?? 1.2))}`,
    `letter-spacing:${escapeHtml(fittedCssLength(textStyle.letterSpacing ?? 0))}`,
    `color:${escapeHtml(layer.style?.color ?? "#000")}`,
  ];
  for (const role of ["date", "time", "title", "venue", "body"]) {
    for (const property of [
      "font-family",
      "font-size",
      "font-weight",
      "font-style",
      "line-height",
      "letter-spacing",
      "color",
    ]) {
      const value = layer.style?.[`event-${role}-${property}`];
      if (value !== undefined) {
        const suffix =
          ["font-size", "letter-spacing"].includes(property) && typeof value === "number"
            ? `${value}px`
            : value;
        declarations.push(`--event-${role}-${property}:${escapeHtml(suffix)}`);
      }
    }
  }
  const linked = layer.linkedNextLayerId
    ? ` data-linked-next-layer-id="${escapeHtml(layer.linkedNextLayerId)}"`
    : "";
  const overflow = layer.style?.["--event-overflow"] === "true" ? ` data-overflow="true"` : "";
  return `<div class="layer event-list" data-id="${escapeHtml(layer.id)}"${linked}${overflow} lang="fi" data-column-count="${columns}" role="list" style="${declarations.join(";")}"><div class="event-list-items">${eventListItemsHtml(layer)}</div><span class="event-list-overflow" aria-label="Event list continues">…</span></div>`;
}

function layerHtml(layer, values, layers, visiting = new Set(), views3d = []) {
  if (!layer || layer.visible === false || visiting.has(layer.id)) return "";
  const base = ["position:absolute", ...geometry(layer)];
  const extra = styleDeclarations(layer.style);
  switch (layer.type) {
    case "group": {
      const bounds = layerBounds(layers, layer);
      const frame = { ...layer, ...bounds, rotation: 0 };
      visiting.add(layer.id);
      const children = childLayers(layers, layer)
        .map(child => layerHtml(child, values, layers, visiting, views3d))
        .join("");
      visiting.delete(layer.id);
      return `<div class="layer" data-id="${escapeHtml(layer.id)}" style="${["position:absolute", ...geometry(frame), ...extra].join(";")}"><div style="position:absolute;left:${-bounds.x}px;top:${-bounds.y}px;width:0;height:0;overflow:visible">${children}</div></div>`;
    }
    case "text": {
      const pathText = textPathHtml(layer, values, layers);
      if (pathText) return pathText;
      return `<div class="layer" data-id="${escapeHtml(layer.id)}" data-fit-text style="${[...base, ...textDeclarations(layer), ...textStyleDeclarations(layer)].join(";")}">${textRunsHtml(layer, values)}</div>`;
    }
    case "event-list":
      return eventListHtml(layer);
    case "rectangle":
      return `<div class="layer" data-id="${escapeHtml(layer.id)}" style="${[...base, ...extra].join(";")}"></div>`;
    case "ellipse":
      return `<div class="layer" data-id="${escapeHtml(layer.id)}" style="${[...base, "border-radius:50%", ...extra].join(";")}"></div>`;
    case "image":
      if (!DATA_IMAGE.test(layer.src ?? "")) return "";
      return `<img class="layer" data-id="${escapeHtml(layer.id)}" alt="" src="${escapeHtml(layer.src)}" style="${[...base, "display:block", "object-fit:contain", ...extra].join(";")}">`;
    case "3d-view": {
      const view = views3d.find(item => item.id === (layer.view3dId ?? layer.id));
      if (!view) return "";
      const settings = view.renderSettings ?? {};
      const width = Math.max(
        1,
        Math.round(
          settings.resolutionMode === "custom"
            ? (settings.resolutionWidth ?? layer.width)
            : layer.width * (settings.resolutionScale ?? 1),
        ),
      );
      const height = Math.max(
        1,
        Math.round(
          settings.resolutionMode === "custom"
            ? (settings.resolutionHeight ?? layer.height)
            : layer.height * (settings.resolutionScale ?? 1),
        ),
      );
      return `<canvas class="layer layer-3d-view" data-id="${escapeHtml(layer.id)}" data-3d-view-id="${escapeHtml(view.id)}" width="${width}" height="${height}" style="${[...base, "display:block"].join(";")}"></canvas>`;
    }
    default:
      return "";
  }
}

/**
 * The page for one document at its own size.
 * `values` maps binding keys to text. `fontFaces` is a list of { family, dataUrl } embedded as @font-face.
 */
export function documentToHtml(doc, { values = {}, fontFaces = [], threeBridge = "", time = 0 } = {}) {
  const width = Number(doc.width);
  const height = Number(doc.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new TypeError("document needs a positive width and height");
  }
  const fonts = fontFaces
    .map(face => `@font-face{font-family:"${escapeHtml(face.family)}";src:url(${face.dataUrl});}`)
    .join("");
  const background =
    typeof doc.background === "string" && /^#[0-9a-fA-F]{3,8}$/.test(doc.background)
      ? doc.background
      : "#000000";
  const layers = (doc.layers ?? [])
    .filter(layer => layer && layer.visible !== false && !layer.parentId)
    .map(layer => layerHtml(layer, values, doc.layers ?? [], new Set(), doc.views3d ?? []))
    .join("");
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${fonts}
html,body{margin:0;padding:0;overflow:hidden;}
#stage{position:relative;width:${width}px;height:${height}px;background:${background};overflow:hidden;}
.layer{box-sizing:border-box;}
${EVENT_LIST_CSS}
</style></head>
<body><div id="stage">${layers}</div><script type="application/json" id="wegra-3d-state">${encodeJsonForHtml(
    { document: doc, time },
  )}</script>${threeBridge ? `<script>${threeBridge}</script>` : ""}</body></html>`;
}

const MM_PER_INCH = 25.4;
const CSS_PX_PER_INCH = 96;

function pdfPagesOf(doc) {
  const pages = Array.isArray(doc.pages) && doc.pages.length ? doc.pages : [doc];
  return pages.map(page => {
    const width = Number(page.width ?? doc.width);
    const height = Number(page.height ?? doc.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new TypeError("every PDF page needs a positive width and height");
    }
    return {
      width,
      height,
      background: page.background ?? doc.background,
      layers: Array.isArray(page.layers) ? page.layers : (doc.layers ?? []),
    };
  });
}

function pageLayersHtml(page, values, views3d = []) {
  return (page.layers ?? [])
    .filter(layer => layer && layer.visible !== false && !layer.parentId)
    .map(layer => layerHtml(layer, values, page.layers ?? [], new Set(), views3d))
    .join("");
}

function fontFaceCss(fontFaces) {
  return fontFaces
    .map(face => `@font-face{font-family:"${escapeHtml(face.family)}";src:url(${face.dataUrl});}`)
    .join("");
}

function safeBackground(value) {
  return typeof value === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : "#000000";
}

function pdfPhysicalSize(page, print) {
  if (print?.unit === "mm") {
    const dpi = Number(print.dpi);
    if (!Number.isFinite(dpi) || dpi <= 0) throw new TypeError("PDF print DPI must be positive");
    const bleed = Number(print.bleedMm ?? 0);
    if (!Number.isFinite(bleed) || bleed < 0) throw new TypeError("PDF bleed must not be negative");
    return {
      unit: "mm",
      width: (page.width * MM_PER_INCH) / dpi,
      height: (page.height * MM_PER_INCH) / dpi,
      bleed,
      scale: CSS_PX_PER_INCH / dpi,
    };
  }
  return { unit: "px", width: page.width, height: page.height, bleed: 0, scale: 1 };
}

function cropMarks(width, height, bleedPx) {
  const left = bleedPx;
  const top = bleedPx;
  const right = left + width;
  const bottom = top + height;
  const mark = Math.max(0.5, bleedPx * 0.7);
  return `<svg class="crop-marks" data-crop-marks aria-hidden="true" viewBox="0 0 ${width + bleedPx * 2} ${height + bleedPx * 2}" preserveAspectRatio="none">
<g>
<path d="M ${left} ${top - mark} V ${top} H ${left - mark} M ${right} ${top - mark} V ${top} H ${right + mark} M ${left} ${bottom + mark} V ${bottom} H ${left - mark} M ${right} ${bottom + mark} V ${bottom} H ${right + mark}"/>
</g></svg>`;
}

/**
 * A print-safe multi-page document. CSS page sizes are emitted per page so
 * browser output preserves ordering and optional per-page dimensions.
 */
export function documentToPdfHtml(
  doc,
  { values = {}, fontFaces = [], threeBridge = "", time = 0 } = {},
) {
  const pages = pdfPagesOf(doc);
  const print = doc.print;
  const pageRules = [];
  const pageHtml = pages.map((page, index) => {
    const size = pdfPhysicalSize(page, print);
    const physicalWidth = size.width + size.bleed * 2;
    const physicalHeight = size.height + size.bleed * 2;
    const cssUnit = size.unit === "mm" ? "mm" : "px";
    pageRules.push(
      `@page pdf-${index}{size:${physicalWidth}${cssUnit} ${physicalHeight}${cssUnit};margin:0;}`,
    );
    const bleedPx = size.unit === "mm" ? (size.bleed * Number(print.dpi)) / MM_PER_INCH : 0;
    const scaledWidth = page.width + bleedPx * 2;
    const scaledHeight = page.height + bleedPx * 2;
    const content = pageLayersHtml(page, values, doc.views3d ?? []);
    const marks = bleedPx > 0 ? cropMarks(page.width, page.height, bleedPx) : "";
    return `<section class="pdf-page pdf-page-${index}" style="page:pdf-${index};width:${physicalWidth}${cssUnit};height:${physicalHeight}${cssUnit}">
<div class="pdf-stage" style="width:${scaledWidth}px;height:${scaledHeight}px;transform:scale(${size.scale});background:${safeBackground(page.background)}"><div class="pdf-content" style="left:${bleedPx}px;top:${bleedPx}px;width:${page.width}px;height:${page.height}px">${content}</div>${marks}</div>
</section>`;
  });

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${fontFaceCss(fontFaces)}
${pageRules.join("\n")}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
html,body{margin:0;padding:0;background:#fff;}
body{margin:0;}
.pdf-page{position:relative;margin:0;overflow:hidden;break-after:page;page-break-after:always;}
.pdf-page:last-child{break-after:auto;page-break-after:auto;}
.pdf-stage{position:absolute;left:0;top:0;overflow:hidden;transform-origin:top left;}
.pdf-content{position:absolute;overflow:visible;}
.layer{box-sizing:border-box;}
${EVENT_LIST_CSS}
.crop-marks{position:absolute;inset:0;width:100%;height:100%;overflow:visible;fill:none;stroke:#000;stroke-width:1;vector-effect:non-scaling-stroke;}
</style></head><body>${pageHtml.join("")}<script type="application/json" id="wegra-3d-state">${encodeJsonForHtml(
    { document: doc, time },
  )}</script>${threeBridge ? `<script>${threeBridge}</script>` : ""}</body></html>`;
}

function encodeJsonForHtml(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * The image layers whose data is larger than `maxImageBytes`, as a message for the caller, or null.
 * The size is the decoded size of the base64 data, not its text length.
 */
export function oversizedImage(doc, maxImageBytes) {
  const candidates = [
    ...allDocumentLayers(doc)
      .filter(layer => layer?.type === "image")
      .map(layer => ({ id: `image layer ${layer.id}`, src: layer.src })),
    ...(doc.assets ?? [])
      .filter(asset => asset.type === "image")
      .map(asset => ({ id: `texture asset ${asset.id}`, src: asset.url })),
  ];
  for (const candidate of candidates) {
    if (!DATA_IMAGE.test(candidate.src ?? "")) continue;
    const base64 = candidate.src.slice(candidate.src.indexOf(",") + 1);
    const bytes = Math.floor((base64.length * 3) / 4);
    if (bytes > maxImageBytes)
      return `${candidate.id} is ${bytes} bytes; the limit is ${maxImageBytes}`;
  }
  return null;
}

export function oversized3D(doc, maxVertices, maxViewPixels) {
  let vertices = 0;
  for (const world of doc.worlds3d ?? [])
    for (const mesh of world.meshes ?? []) {
      const geometry = mesh.geometry ?? {};
      const unique = Math.floor((geometry.vertices?.length ?? 0) / 3);
      const indices = geometry.indices?.length ?? 0;
      const expanded =
        (geometry.faceUv?.length ?? 0) === indices * 2 && indices > 0 ? indices : unique;
      vertices += Math.max(unique, indices, expanded);
    }
  if (vertices > maxVertices)
    return `3D worlds contain ${vertices} vertices; the limit is ${maxVertices}`;
  const views = new Map((doc.views3d ?? []).map(view => [view.id, view]));
  for (const layer of allDocumentLayers(doc)) {
    if (layer.type !== "3d-view") continue;
    const view = views.get(layer.view3dId ?? layer.id);
    const settings = view?.renderSettings ?? {};
    const width =
      settings.resolutionMode === "custom"
        ? Number(settings.resolutionWidth ?? layer.width)
          : Number(layer.width) * Number(settings.resolutionScale ?? 1);
    const height =
      settings.resolutionMode === "custom"
        ? Number(settings.resolutionHeight ?? layer.height)
        : Number(layer.height) * Number(settings.resolutionScale ?? 1);
    const ratio = Math.max(0.25, Math.min(2, Number(settings.maxPixelRatio ?? 2)));
    if (width * ratio * height * ratio > maxViewPixels)
      return `3D view layer ${layer.id} exceeds the ${maxViewPixels} pixel limit`;
  }
  return null;
}
