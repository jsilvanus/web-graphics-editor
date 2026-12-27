import { randomUUID } from "node:crypto";
import { buildC2PAManifest, canonicalJson, summarizeProjectProvenance } from "./provenance.mjs";

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function buildWegraArchive(document, { history = null, actors = { actors: {} }, provenanceManifest = null } = {}) {
  const encoder = new TextEncoder();
  const normalizedActors = actors?.actors ? actors : { actors: {} };
  const files = [
    {
      name: "manifest.json",
      data: encoder.encode(
        canonicalJson({
          format: "wegra",
          version: 2,
          document: "document.json",
          history: Boolean(history),
          provenance: "provenance/actors.json",
          ...(provenanceManifest ? { provenanceManifest: "provenance/manifest.json" } : {}),
          assets: [],
        }),
      ),
    },
    { name: "document.json", data: encoder.encode(canonicalJson(document)) },
    { name: "provenance/actors.json", data: encoder.encode(canonicalJson(normalizedActors)) },
  ];
  if (provenanceManifest) {
    files.push({
      name: "provenance/manifest.json",
      data: encoder.encode(canonicalJson(provenanceManifest)),
    });
  }
  if (history) {
    files.push({
      name: "history/history.json",
      data: encoder.encode(canonicalJson(history)),
    });
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  const u16 = n => [n & 255, (n >>> 8) & 255];
  const u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const locals = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const localHeader = new Uint8Array([
      80, 75, 3, 4, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      ...u32(crc), ...u32(file.data.length), ...u32(file.data.length), ...u16(name.length), 0, 0,
      ...name,
    ]);
    locals.push(localHeader, file.data);
    central.push(
      new Uint8Array([
        80, 75, 1, 2, 20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ...u32(crc), ...u32(file.data.length), ...u32(file.data.length), ...u16(name.length),
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(offset),
        ...name,
      ]),
    );
    offset += localHeader.length + file.data.length;
  }
  const cdSize = central.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array([
    80, 75, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), 0, 0,
  ]);
  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...locals, ...central, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export const REDACTED_PII_PLACEHOLDER = "[REDACTED PERSONAL INFO]";
export const MCP_PROTOCOL_VERSION = "2024-11-05";

const SAFE_PII_UPDATE_KEYS = new Set([
  "x",
  "y",
  "width",
  "height",
  "rotation",
  "scaleX",
  "scaleY",
  "skewX",
  "skewY",
  "transformOrigin",
  "opacity",
  "visible",
  "locked",
  "viewportOverrides",
  "columns",
  "columnGap",
  "style",
  "textStyle",
]);

export const MCP_TOOL_DEFINITIONS = [
  {
    name: "get_document",
    description:
      "Inspect the active (or specified) graphics document, including canvas dimensions, pages, and layers. Any layer marked with personalInfo.marked=true has its sensitive content redacted while preserving id, type, position, size, and rotation so it can still be moved or resized.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID. Defaults to the active project." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_provenance",
    description:
      "Inspect edit provenance (human vs AI layers, review status, and opaque contributor pseudonyms with resolveUrl links for authenticated Studio users). Never exposes real user IDs or names.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID. Defaults to the active project." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_templates",
    description:
      "List available parish graphics templates (such as Infoscreen 16:9, A4 Poster, Monthly Newspaper, Social Campaign, Church Service Deck).",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Optional category filter." },
        query: { type: "string", description: "Optional search text matched against template name and description." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_sissi_screens",
    description: "List available SiSSi infoscreens that designs can be published to.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "search_valopankki_assets",
    description:
      "Search Valopankki (the parish media library) for photos, logos, SVG symbols/icons, graphics, or badges to insert into image layers.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Search query (title, tags, description)." },
        kind: {
          type: "string",
          enum: ["photo", "logo", "symbol", "graphic", "badge"],
          description: "Optional asset kind filter.",
        },
        collectionId: { type: "string", description: "Optional Valopankki collection ID." },
        page: { type: "number", description: "Page number (default 1)." },
        limit: { type: "number", description: "Results per page (default 20)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_brand_kit",
    description: "Fetch the parish Brand Kit from Valopankki (primaryColors, brand fonts, guidelines, and pinned brand logos/assets).",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "fetch_events",
    description:
      "Fetch parish events from SiEvE for a date range (YYYY-MM-DD) and optionally enrich them with liturgical/holy-day metadata from Anno API.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Start date in YYYY-MM-DD format." },
        to: { type: "string", description: "End date in YYYY-MM-DD format." },
        source: { type: "string", description: "Optional SiEvE source filter." },
        category: { type: "string", description: "Optional event category filter." },
        venue: { type: "string", description: "Optional venue filter." },
        includeAnno: {
          type: "boolean",
          description: "Whether to enrich events with Anno liturgical calendar metadata (default true).",
        },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
  },
  {
    name: "create_from_template",
    description:
      "Instantiate a template by ID or name. Applies it to the active project by default, or creates a new project when createNewProject is true. Optionally fills template field bindings.",
    inputSchema: {
      type: "object",
      properties: {
        templateId: { type: "string", description: "Template ID to instantiate." },
        templateName: { type: "string", description: "Template name (exact or partial match)." },
        name: { type: "string", description: "Optional new project name." },
        projectId: { type: "string", description: "Optional target project ID." },
        createNewProject: { type: "boolean", description: "Create a new project instead of updating the active project." },
        fieldValues: {
          type: "object",
          description: "Optional map of binding keys or layer IDs to text values.",
          additionalProperties: { type: "string" },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "add_layer",
    description: "Add a new layer (text, rectangle, ellipse, image, line, path, or event-list) to the active document.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        pageId: { type: "string" },
        id: { type: "string" },
        type: {
          type: "string",
          enum: ["text", "rectangle", "ellipse", "image", "line", "path", "event-list"],
        },
        name: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        width: { type: "number" },
        height: { type: "number" },
        rotation: { type: "number" },
        opacity: { type: "number" },
        text: { type: "string" },
        src: { type: "string" },
        assetId: { type: "string" },
        svgTint: { type: "string" },
        qrText: { type: "string" },
        photoFrame: { type: "string", enum: ["none", "circle", "arch", "rounded-card", "hexagon"] },
        path: { type: "string" },
        style: { type: "object" },
        textStyle: { type: "object" },
        columns: { type: "number" },
        columnGap: { type: "number" },
        eventItems: { type: "array", items: { type: "object" } },
      },
      required: ["type", "x", "y", "width", "height"],
      additionalProperties: false,
    },
  },
  {
    name: "update_layer",
    description:
      "Update an existing layer by ID. Can move, resize, rotate, restyle, or update content. For layers with personalInfo.marked=true, only layout/geometry and styling fields are updated so protected PII content is never overwritten.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        pageId: { type: "string" },
        id: { type: "string", description: "ID of the layer to update." },
        name: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        width: { type: "number" },
        height: { type: "number" },
        rotation: { type: "number" },
        opacity: { type: "number" },
        visible: { type: "boolean" },
        locked: { type: "boolean" },
        text: { type: "string" },
        src: { type: "string" },
        style: { type: "object" },
        textStyle: { type: "object" },
        columns: { type: "number" },
        columnGap: { type: "number" },
        eventItems: { type: "array", items: { type: "object" } },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_layer",
    description: "Delete a layer from the active document by its layer ID.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        pageId: { type: "string" },
        id: { type: "string", description: "ID of the layer to delete." },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_event_list_from_template",
    description:
      "Create or populate an event list graphic from a specified template (by templateId or templateName), fetching events from SiEvE+Anno when from/to dates are supplied or using explicit events.",
    inputSchema: {
      type: "object",
      properties: {
        templateId: { type: "string" },
        templateName: { type: "string" },
        projectId: { type: "string" },
        createNewProject: { type: "boolean" },
        name: { type: "string" },
        title: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        source: { type: "string" },
        category: { type: "string" },
        venue: { type: "string" },
        includeAnno: { type: "boolean" },
        columns: { type: "number" },
        events: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              date: { type: "string" },
              time: { type: "string" },
              endTime: { type: "string" },
              title: { type: "string" },
              venue: { type: "string" },
              category: { type: "string" },
              description: { type: "string" },
              holyDayName: { type: "string" },
              liturgicalColor: { type: "string" },
            },
            required: ["date", "title"],
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "export_png",
    description: "Render the active document (or a specific page) as a PNG/JPEG/WebP image via the render service.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        pageIndex: { type: "number" },
        format: { type: "string", enum: ["png", "jpeg", "webp"] },
        scale: { type: "number" },
        dpi: { type: "number" },
        quality: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "export_pdf",
    description: "Render the active document as a PDF (optionally with 300 DPI CMYK print profile and bleed).",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        bleedMm: { type: "number" },
        colorProfile: { type: "string", enum: ["rgb", "cmyk"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "export_to_sissi",
    description:
      "Render the active document via the render service, upload/host it, and push it to a SiSSi infoscreen.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        screenId: { type: "string" },
        title: { type: "string" },
        mediaUrl: { type: "string" },
        kind: { type: "string", enum: ["image", "video"] },
        mode: { type: "string", enum: ["replace", "append"] },
        seconds: { type: "number" },
      },
      required: ["screenId"],
      additionalProperties: false,
    },
  },
  {
    name: "push_to_pigateway",
    description: "Render slides from the active document and push them to PiGateway for church projector playback.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        useDate: { type: "string" },
        useRange: {
          type: "object",
          properties: {
            from: { type: "string" },
            to: { type: "string" },
          },
          required: ["from", "to"],
        },
        waitForCompletion: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "publish_to_sipsi",
    description: "Render the active document as a print-ready PDF and publish it to the SiPSi parish leaflets library.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        category: { type: "string" },
        bleedMm: { type: "number" },
        colorProfile: { type: "string", enum: ["rgb", "cmyk"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "save_to_valopankki",
    description:
      "Save the active design as a .wegra project archive (default) or rendered image (png/jpeg/webp) into Valopankki, optionally inside a collection/folder.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        title: { type: "string", description: "Asset title in Valopankki." },
        description: { type: "string", description: "Optional description." },
        collectionId: { type: "string", description: "Optional Valopankki collection/folder ID." },
        tags: { type: "array", items: { type: "string" }, description: "Optional tags." },
        format: { type: "string", enum: ["wegra", "png", "jpeg", "webp"], description: "File format (default 'wegra')." },
        kind: { type: "string", enum: ["graphic", "photo", "logo", "symbol", "badge"], description: "Asset kind (default 'graphic')." },
      },
      additionalProperties: false,
    },
  },
];

export function isPersonalInfoLayer(layer) {
  return Boolean(layer && typeof layer === "object" && layer.personalInfo && layer.personalInfo.marked === true);
}

export function redactLayerForAi(layer) {
  if (!isPersonalInfoLayer(layer)) {
    return structuredClone(layer);
  }
  const redacted = {
    id: layer.id,
    type: layer.type,
    name: REDACTED_PII_PLACEHOLDER,
    x: layer.x,
    y: layer.y,
    width: layer.width,
    height: layer.height,
    personalInfo: structuredClone(layer.personalInfo),
  };
  if (layer.rotation !== undefined) redacted.rotation = layer.rotation;
  if (layer.scaleX !== undefined) redacted.scaleX = layer.scaleX;
  if (layer.scaleY !== undefined) redacted.scaleY = layer.scaleY;
  if (layer.opacity !== undefined) redacted.opacity = layer.opacity;
  if (layer.visible !== undefined) redacted.visible = layer.visible;
  if (layer.locked !== undefined) redacted.locked = layer.locked;
  if (layer.parentId !== undefined) redacted.parentId = layer.parentId;
  if (layer.children !== undefined) redacted.children = [...layer.children];
  if (layer.columns !== undefined) redacted.columns = layer.columns;
  if (layer.columnGap !== undefined) redacted.columnGap = layer.columnGap;
  if (layer.viewportOverrides !== undefined) redacted.viewportOverrides = structuredClone(layer.viewportOverrides);

  if (layer.text !== undefined) redacted.text = REDACTED_PII_PLACEHOLDER;
  if (layer.runs !== undefined) redacted.runs = REDACTED_PII_PLACEHOLDER;
  if (layer.textRuns !== undefined) redacted.textRuns = REDACTED_PII_PLACEHOLDER;
  if (layer.src !== undefined) redacted.src = REDACTED_PII_PLACEHOLDER;
  if (layer.assetId !== undefined) redacted.assetId = REDACTED_PII_PLACEHOLDER;
  if (layer.eventItems !== undefined) redacted.eventItems = REDACTED_PII_PLACEHOLDER;
  return redacted;
}

export function redactDocumentForAi(document) {
  if (!document || typeof document !== "object") return document;
  const cloned = structuredClone(document);
  const redactedAssetIds = new Set();
  const redactedSrcs = new Set();

  const redactList = layers => {
    if (!Array.isArray(layers)) return [];
    return layers.map(layer => {
      if (isPersonalInfoLayer(layer)) {
        if (typeof layer.assetId === "string" && layer.assetId) redactedAssetIds.add(layer.assetId);
        if (typeof layer.videoAssetId === "string" && layer.videoAssetId) redactedAssetIds.add(layer.videoAssetId);
        if (typeof layer.src === "string" && layer.src) redactedSrcs.add(layer.src);
      }
      return redactLayerForAi(layer);
    });
  };

  cloned.layers = redactList(cloned.layers);
  if (Array.isArray(cloned.pages)) {
    cloned.pages = cloned.pages.map(page => ({
      ...page,
      layers: redactList(page.layers),
    }));
  }
  if (Array.isArray(cloned.assets) && (redactedAssetIds.size > 0 || redactedSrcs.size > 0)) {
    cloned.assets = cloned.assets.map(asset => {
      if (redactedAssetIds.has(asset.id) || redactedSrcs.has(asset.url)) {
        return {
          ...asset,
          name: REDACTED_PII_PLACEHOLDER,
          url: REDACTED_PII_PLACEHOLDER,
          metadata: undefined,
        };
      }
      return asset;
    });
  }
  return cloned;
}

export function filterPiiSafeLayerPatch(existingLayer, patch) {
  if (!isPersonalInfoLayer(existingLayer)) {
    return { safePatch: { ...patch }, blockedFields: [] };
  }
  const safePatch = {};
  const blockedFields = [];
  for (const [key, value] of Object.entries(patch)) {
    if (key === "id") continue;
    if (SAFE_PII_UPDATE_KEYS.has(key)) {
      safePatch[key] = value;
    } else {
      blockedFields.push(key);
    }
  }
  return { safePatch, blockedFields };
}

function getTargetLayers(doc, pageId) {
  if (Array.isArray(doc.pages) && doc.pages.length > 0) {
    if (pageId) {
      const idx = doc.pages.findIndex(p => p.id === pageId);
      if (idx >= 0) return { layers: doc.pages[idx].layers ?? [], pageIndex: idx };
    }
    return { layers: doc.pages[0].layers ?? doc.layers ?? [], pageIndex: 0 };
  }
  return { layers: doc.layers ?? [], pageIndex: -1 };
}

function setTargetLayers(doc, nextLayers, pageIndex) {
  const nextDoc = structuredClone(doc);
  if (pageIndex >= 0 && Array.isArray(nextDoc.pages) && nextDoc.pages[pageIndex]) {
    nextDoc.pages[pageIndex] = { ...nextDoc.pages[pageIndex], layers: nextLayers };
    if (pageIndex === 0) nextDoc.layers = nextLayers;
  } else {
    nextDoc.layers = nextLayers;
    if (Array.isArray(nextDoc.pages) && nextDoc.pages.length > 0) {
      nextDoc.pages[0] = { ...nextDoc.pages[0], layers: nextLayers };
    }
  }
  return nextDoc;
}

function applyFieldValuesToDocument(document, fieldValues) {
  if (!fieldValues || typeof fieldValues !== "object" || Object.keys(fieldValues).length === 0) {
    return structuredClone(document);
  }
  const cloned = structuredClone(document);
  const apply = layers =>
    (layers ?? []).map(layer => {
      if (isPersonalInfoLayer(layer)) return layer;
      const matchKey =
        (layer.binding && fieldValues[layer.binding] !== undefined ? layer.binding : undefined) ??
        (fieldValues[layer.id] !== undefined ? layer.id : undefined);
      return matchKey !== undefined ? { ...layer, text: String(fieldValues[matchKey]) } : layer;
    });
  cloned.layers = apply(cloned.layers);
  if (Array.isArray(cloned.pages)) {
    cloned.pages = cloned.pages.map(page => ({ ...page, layers: apply(page.layers) }));
  }
  return cloned;
}

function populateTemplateDocumentWithEvents(templateDoc, events, { title, columns } = {}) {
  const doc = structuredClone(templateDoc);
  const normalizedEvents = events.map((item, idx) => ({
    ...item,
    id: item.id || `event-${idx + 1}`,
  }));
  const target = getTargetLayers(doc);
  const nextLayers = target.layers.map(layer => ({ ...layer }));

  if (title) {
    const titleIdx = nextLayers.findIndex(
      layer =>
        layer.type === "text" &&
        !isPersonalInfoLayer(layer) &&
        (/title|name|heading|headline/i.test(layer.id || "") || /title|name|heading/i.test(layer.name || "")),
    );
    const fallbackIdx =
      titleIdx >= 0 ? titleIdx : nextLayers.findIndex(layer => layer.type === "text" && !isPersonalInfoLayer(layer));
    if (fallbackIdx >= 0) {
      nextLayers[fallbackIdx] = { ...nextLayers[fallbackIdx], text: title };
    }
  }

  const existingIdx = nextLayers.findIndex(layer => layer.type === "event-list");
  let layerId;
  if (existingIdx >= 0) {
    const existing = nextLayers[existingIdx];
    layerId = existing.id;
    nextLayers[existingIdx] = {
      ...existing,
      eventItems: normalizedEvents,
      ...(typeof columns === "number" && columns > 0 ? { columns } : {}),
    };
  } else {
    layerId = `event-list-${randomUUID().slice(0, 8)}`;
    const width = doc.width || 1920;
    const height = doc.height || 1080;
    const marginX = Math.round(width * 0.08);
    const topY = Math.round(height * 0.24);
    const layerWidth = Math.max(200, width - marginX * 2);
    const layerHeight = Math.max(200, Math.round(height * 0.68));
    const defaultColumns = columns ?? (width >= 2400 ? 3 : width >= 1600 ? 2 : 1);
    const isDarkBg = typeof doc.background === "string" && /^#(0|1|2|3)/i.test(doc.background);

    nextLayers.push({
      id: layerId,
      name: "Events",
      type: "event-list",
      x: marginX,
      y: topY,
      width: layerWidth,
      height: layerHeight,
      columns: defaultColumns,
      columnGap: Math.round(Math.min(80, layerWidth * 0.04)),
      eventItems: normalizedEvents,
      textStyle: {
        fontFamily: "Arial, sans-serif",
        fontSize: Math.max(20, Math.round(Math.min(width, height) * 0.025)),
        lineHeight: 1.3,
      },
      style: { color: isDarkBg ? "#ffffff" : "#18322b" },
    });
  }

  return { document: setTargetLayers(doc, nextLayers, target.pageIndex), layerId };
}

function joinUrl(baseUrl, path) {
  const root = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return new URL(path.replace(/^\//, ""), root);
}

function safeFileSlug(name, fallback = "design") {
  return String(name || fallback)
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || fallback;
}

function normalizeSieveEvent(raw, index) {
  const start = raw.startDate || raw.startsAt || raw.start || raw.date || "";
  const rawDate = raw.date || start;
  const date = typeof rawDate === "string" ? rawDate.slice(0, 10) : "";
  const timeMatch = typeof start === "string" ? /(?:T|\s)(\d{2}:\d{2})/.exec(start) : null;
  return {
    id: String(raw.id || raw.eventId || raw.slug || `event-${index + 1}`),
    date,
    ...(raw.time || raw.startTime || timeMatch?.[1]
      ? { time: String(raw.time || raw.startTime || timeMatch?.[1]) }
      : {}),
    ...(raw.endTime ? { endTime: String(raw.endTime) } : {}),
    title: String(raw.title || raw.name || "Event"),
    ...(raw.venue ? { venue: String(raw.venue) } : {}),
    ...(raw.category ? { category: String(raw.category) } : {}),
    ...(raw.description ? { description: String(raw.description) } : {}),
    ...(raw.holyDayName ? { holyDayName: String(raw.holyDayName) } : {}),
    ...(raw.liturgicalColor ? { liturgicalColor: String(raw.liturgicalColor) } : {}),
  };
}

function asToolResult(payload, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
    isError,
  };
}

export function createStudioMcpExecutor({
  database,
  config = {},
  session,
  collabHub,
  thumbnailStore,
  activeProjectId,
  aiContext = {},
  fetchImpl = globalThis.fetch,
}) {
  let latestUpdatedProject = null;
  const exportsList = [];

  const accessToken = session?.tokens?.accessToken || "";
  const aiProvider = aiContext?.provider || "mcp";
  const aiModel = aiContext?.model || "external-mcp";
  const aiSessionId = aiContext?.sessionId || randomUUID();
  const aiTurnId = aiContext?.turnId || randomUUID();
  const aiPrompt = aiContext?.prompt;
  const aiActorId = `ai:${aiProvider}:${aiModel}`;

  const aiProvenanceContext = (aiTool, description, eventType = "ai-modification") => ({
    actorId: aiActorId,
    actorType: "ai",
    pseudonym: `${aiProvider} (${aiModel})`,
    source: "ai",
    device: "mcp",
    aiProvider,
    aiModel,
    aiSessionId,
    aiTurnId,
    aiPrompt,
    aiTool,
    createEventType: eventType === "template-fill" ? "template-fill" : "ai-generation",
    editEventType: eventType,
    description,
  });

  const broadcastProjectUpdate = project => {
    if (!collabHub || !project) return;
    collabHub.broadcast(project.id, "project.updated", {
      projectId: project.id,
      revision: project.revision,
      name: project.name,
      category: project.category,
      updatedAt: project.updatedAt,
      updatedBy: {
        id: session.user.id,
        name: `${session.user.name || session.user.email || session.user.id} (AI)`,
      },
      clientId: null,
      document: project.document,
    });
    collabHub.broadcast(project.id, "provenance.updated", {
      projectId: project.id,
      revision: project.revision,
    });
  };

  const resolveProject = async (projectId, minRole = "viewer") => {
    const targetId = projectId || activeProjectId;
    if (!targetId) {
      throw new Error("No active project ID provided.");
    }
    const access = await database.getProjectAccess(targetId, session.user);
    if (!access) {
      throw new Error(`Project "${targetId}" not found.`);
    }
    if (minRole === "editor" && access.role === "viewer") {
      throw new Error("Edit access is required to modify this project.");
    }
    return access.project;
  };

  const findTemplate = async idOrName => {
    const direct = await database.getTemplate(idOrName, session.user.id);
    if (direct) return direct;
    const all = await database.listTemplates(session.user.id);
    const needle = String(idOrName).trim().toLowerCase();
    return (
      all.find(t => t.name.toLowerCase() === needle) ||
      all.find(t => t.name.toLowerCase().includes(needle)) ||
      all.find(t => t.id.toLowerCase().includes(needle))
    );
  };

  const fetchEventsFromServices = async ({ from, to, source, category, venue, includeAnno = true }) => {
    if (!config.sieveUrl) {
      throw new Error("SiEvE URL (STUDIO_SIEVE_URL) is not configured.");
    }
    const endpoint = joinUrl(config.sieveUrl, "api/v1/events");
    endpoint.searchParams.set("from", from);
    endpoint.searchParams.set("to", to);
    if (source) endpoint.searchParams.set("source", source);
    if (category) endpoint.searchParams.set("category", category);
    if (venue) endpoint.searchParams.set("venue", venue);

    const response = await fetchImpl(endpoint.href, {
      headers: {
        Accept: "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
    });
    if (!response.ok) {
      throw new Error(`SiEvE request failed with status ${response.status}.`);
    }
    const body = await response.json();
    const rawList = Array.isArray(body) ? body : body.events ?? body.items ?? body.data ?? [];
    let events = rawList.map(normalizeSieveEvent);

    let annoEnriched = false;
    if (includeAnno && config.annoUrl && events.length > 0) {
      const uniqueDates = [...new Set(events.map(e => e.date).filter(Boolean))];
      const annoByDate = new Map();
      await Promise.all(
        uniqueDates.map(async date => {
          try {
            const annoUrl = joinUrl(config.annoUrl, `api/v1/date/${encodeURIComponent(date)}`);
            const annoRes = await fetchImpl(annoUrl.href, {
              headers: {
                Accept: "application/json",
                ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
              },
            });
            if (!annoRes.ok) return;
            const rawAnno = await annoRes.json();
            const info = rawAnno?.data ?? (typeof rawAnno?.date === "object" ? rawAnno.date : rawAnno);
            if (info && typeof info === "object") {
              annoByDate.set(date, info);
            }
          } catch {
            // Anno enrichment is best-effort
          }
        }),
      );
      if (annoByDate.size > 0) {
        annoEnriched = true;
        events = events.map(ev => {
          const info = annoByDate.get(ev.date);
          if (!info) return ev;
          return {
            ...ev,
            holyDayName:
              info.holyDayName ?? info.sundayName ?? info.dayName ?? info.name ?? info.title ?? ev.holyDayName,
            liturgicalColor:
              info.liturgicalColor ?? info.liturgicalColour ?? info.color ?? info.colour ?? ev.liturgicalColor,
          };
        });
      }
    }

    return { events, annoEnriched };
  };

  const renderRaster = async (document, { pageIndex = 0, format = "png", scale, dpi, quality } = {}) => {
    if (!config.renderServiceUrl) {
      throw new Error("Render service URL (STUDIO_RENDER_SERVICE_URL) is not configured.");
    }
    let renderDoc = structuredClone(document);
    if (Array.isArray(renderDoc.pages) && renderDoc.pages.length > 0) {
      const page = renderDoc.pages[Math.max(0, Math.min(pageIndex, renderDoc.pages.length - 1))];
      renderDoc = {
        ...renderDoc,
        width: page.width ?? renderDoc.width,
        height: page.height ?? renderDoc.height,
        background: page.background ?? renderDoc.background,
        layers: page.layers ?? renderDoc.layers ?? [],
        pages: undefined,
      };
    }
    const endpoint = joinUrl(config.renderServiceUrl, "render");
    const payload = { document: renderDoc, values: {}, format };
    if (scale !== undefined) payload.scale = scale;
    if (dpi !== undefined) payload.dpi = dpi;
    if (quality !== undefined) payload.quality = quality;

    const response = await fetchImpl(endpoint.href, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`Render service PNG export failed with status ${response.status}.`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const mimeType = format === "jpeg" ? "image/jpeg" : `image/${format}`;
    return { buffer, mimeType };
  };

  const renderPdf = async (document, { bleedMm, colorProfile } = {}) => {
    if (!config.renderServiceUrl) {
      throw new Error("Render service URL (STUDIO_RENDER_SERVICE_URL) is not configured.");
    }
    const renderDoc = structuredClone(document);
    if (bleedMm !== undefined || colorProfile !== undefined) {
      renderDoc.print = {
        ...(renderDoc.print || {}),
        unit: "mm",
        dpi: 300,
        ...(bleedMm !== undefined ? { bleedMm: Math.max(0, bleedMm) } : {}),
        ...(colorProfile !== undefined ? { colorProfile } : {}),
      };
    }
    const endpoint = joinUrl(config.renderServiceUrl, "pdf");
    const response = await fetchImpl(endpoint.href, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ document: renderDoc, values: {} }),
    });
    if (!response.ok) {
      throw new Error(`Render service PDF export failed with status ${response.status}.`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return { buffer, mimeType: "application/pdf" };
  };

  const executeTool = async (name, rawArgs = {}) => {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    try {
      switch (name) {
        case "get_document": {
          const project = await resolveProject(args.projectId, "viewer");
          const redactedDocument = redactDocumentForAi(project.document);
          const allLayers = [
            ...(project.document?.layers ?? []),
            ...(project.document?.pages?.flatMap(p => p.layers ?? []) ?? []),
          ];
          const redactedPiiLayerCount = allLayers.filter(isPersonalInfoLayer).length;
          return asToolResult({
            projectId: project.id,
            name: project.name,
            category: project.category,
            revision: project.revision,
            redactedPiiLayerCount,
            document: redactedDocument,
          });
        }

        case "get_provenance": {
          const project = await resolveProject(args.projectId, "viewer");
          const rows = await database.listLayerProvenance(project.id);
          const summarized = summarizeProjectProvenance({
            document: project.document,
            rows,
            actors: project.actors ?? { actors: {} },
          });
          const publicBase = (config.publicUrl || "").replace(/\/$/, "");
          const actorsWithLinks = Object.fromEntries(
            Object.entries(summarized.actors?.actors ?? {}).map(([id, entry]) => [
              id,
              {
                type: entry.type,
                pseudonym: entry.pseudonym,
                ...(entry.provider ? { provider: entry.provider } : {}),
                ...(entry.model ? { model: entry.model } : {}),
                ...(entry.type === "human"
                  ? {
                      resolveUrl: publicBase
                        ? `${publicBase}/actors/${encodeURIComponent(id)}`
                        : `/actors/${encodeURIComponent(id)}`,
                    }
                  : {}),
              },
            ]),
          );
          return asToolResult({
            projectId: project.id,
            summary: summarized.summary,
            actors: actorsWithLinks,
            layers: summarized.layers.map(l => ({
              layerId: l.layerId,
              layerType: l.layerType,
              aiOrigin: l.summary.aiOrigin,
              reviewStatus: l.summary.reviewStatus,
              events: l.events.map(ev => ({
                eventType: ev.eventType,
                actorId: ev.actorId,
                pseudonym: actorsWithLinks[ev.actorId]?.pseudonym || ev.actorId,
                ...(actorsWithLinks[ev.actorId]?.resolveUrl
                  ? { resolveUrl: actorsWithLinks[ev.actorId].resolveUrl }
                  : {}),
                aiProvider: ev.aiProvider,
                aiModel: ev.aiModel,
                createdAt: ev.createdAt,
              })),
            })),
          });
        }

        case "list_templates": {
          let templates = await database.listTemplates(session.user.id);
          if (typeof args.category === "string" && args.category.trim()) {
            const cat = args.category.trim().toLowerCase();
            templates = templates.filter(t => t.category.toLowerCase().includes(cat));
          }
          if (typeof args.query === "string" && args.query.trim()) {
            const q = args.query.trim().toLowerCase();
            templates = templates.filter(
              t =>
                t.name.toLowerCase().includes(q) ||
                (t.description || "").toLowerCase().includes(q) ||
                t.category.toLowerCase().includes(q),
            );
          }
          return asToolResult({
            templates: templates.map(tpl => ({
              id: tpl.id,
              name: tpl.name,
              category: tpl.category,
              description: tpl.description || "",
              isShared: Boolean(tpl.isShared),
              width: tpl.document?.width,
              height: tpl.document?.height,
              layerCount: tpl.document?.layers?.length ?? 0,
              hasEventList: Boolean(
                tpl.document?.layers?.some(l => l.type === "event-list") ||
                  tpl.document?.pages?.some(p => p.layers?.some(l => l.type === "event-list")),
              ),
            })),
          });
        }

        case "list_sissi_screens": {
          if (!config.sissiUrl) {
            throw new Error("SiSSi URL (STUDIO_SISSI_URL) is not configured.");
          }
          const endpoint = joinUrl(config.sissiUrl, "api/v1/screens");
          const response = await fetchImpl(endpoint.href, {
            headers: {
              Accept: "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
          });
          if (!response.ok) {
            throw new Error(`SiSSi screen list failed with status ${response.status}.`);
          }
          const body = await response.json();
          const screens = Array.isArray(body) ? body : body.screens ?? body.items ?? [];
          return asToolResult({ screens });
        }

        case "search_valopankki_assets": {
          if (!config.valopankkiUrl) {
            throw new Error("Valopankki URL (STUDIO_VALOPANKKI_URL) is not configured.");
          }
          const endpoint = joinUrl(config.valopankkiUrl, "api/v1/assets");
          for (const key of ["search", "kind", "collectionId", "page", "limit"]) {
            if (args[key] !== undefined && args[key] !== "") {
              endpoint.searchParams.set(key, String(args[key]));
            }
          }
          const response = await fetchImpl(endpoint.href, {
            headers: {
              Accept: "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
          });
          if (!response.ok) {
            throw new Error(`Valopankki asset search failed with status ${response.status}.`);
          }
          return asToolResult(await response.json());
        }

        case "get_brand_kit": {
          if (!config.valopankkiUrl) {
            throw new Error("Valopankki URL (STUDIO_VALOPANKKI_URL) is not configured.");
          }
          const endpoint = joinUrl(config.valopankkiUrl, "api/v1/brand-kit");
          const response = await fetchImpl(endpoint.href, {
            headers: {
              Accept: "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
          });
          if (!response.ok) {
            throw new Error(`Valopankki brand-kit request failed with status ${response.status}.`);
          }
          return asToolResult(await response.json());
        }

        case "fetch_events": {
          const from = typeof args.from === "string" ? args.from.trim() : "";
          const to = typeof args.to === "string" ? args.to.trim() : "";
          if (!from || !to) {
            throw new Error("Both 'from' and 'to' dates (YYYY-MM-DD) are required.");
          }
          const result = await fetchEventsFromServices({
            from,
            to,
            source: typeof args.source === "string" ? args.source : undefined,
            category: typeof args.category === "string" ? args.category : undefined,
            venue: typeof args.venue === "string" ? args.venue : undefined,
            includeAnno: args.includeAnno !== false,
          });
          return asToolResult({
            from,
            to,
            count: result.events.length,
            annoEnriched: result.annoEnriched,
            events: result.events,
          });
        }

        case "create_from_template": {
          const idOrName =
            (typeof args.templateId === "string" && args.templateId.trim()) ||
            (typeof args.templateName === "string" && args.templateName.trim());
          if (!idOrName) throw new Error("Provide templateId or templateName.");
          const template = await findTemplate(idOrName);
          if (!template) throw new Error(`Template "${idOrName}" not found.`);

          const nextDoc = applyFieldValuesToDocument(template.document, args.fieldValues);
          const createNew = args.createNewProject === true || (!args.projectId && !activeProjectId);

          let saved;
          if (createNew) {
            saved = await database.createProject(
              session.user.id,
              {
                name: typeof args.name === "string" && args.name.trim() ? args.name.trim() : `${template.name} design`,
                category: template.category,
                description: template.description || "",
                document: nextDoc,
              },
              {
                initialEventType: args.fieldValues ? "ai-generation" : "template-fill",
                provenanceContext: aiProvenanceContext("create_from_template", `Created from template "${template.name}"`, "ai-generation"),
              },
            );
          } else {
            const current = await resolveProject(args.projectId, "editor");
            saved = await database.updateProject(
              current.id,
              session.user,
              {
                ...(typeof args.name === "string" && args.name.trim() ? { name: args.name.trim() } : {}),
                category: template.category,
                document: nextDoc,
              },
              {
                autoSnapshot: true,
                provenanceContext: aiProvenanceContext("create_from_template", `Applied template "${template.name}"`, "ai-modification"),
              },
            );
            broadcastProjectUpdate(saved);
          }
          latestUpdatedProject = saved;
          return asToolResult({
            projectId: saved.id,
            name: saved.name,
            category: saved.category,
            templateId: template.id,
            templateName: template.name,
            created: createNew,
            revision: saved.revision,
            document: redactDocumentForAi(saved.document),
          });
        }

        case "add_layer": {
          const project = await resolveProject(args.projectId, "editor");
          if (typeof args.type !== "string" || !args.type.trim()) {
            throw new Error("Layer type is required.");
          }
          const target = getTargetLayers(project.document, args.pageId);
          const newLayer = {
            id: typeof args.id === "string" && args.id.trim() ? args.id.trim() : `${args.type}-${randomUUID().slice(0, 8)}`,
            type: args.type,
            ...(typeof args.name === "string" ? { name: args.name } : {}),
            x: Number(args.x ?? 0),
            y: Number(args.y ?? 0),
            width: Number(args.width ?? 200),
            height: Number(args.height ?? 100),
            ...(typeof args.rotation === "number" ? { rotation: args.rotation } : {}),
            ...(typeof args.opacity === "number" ? { opacity: args.opacity } : {}),
            ...(typeof args.text === "string" ? { text: args.text } : {}),
            ...(typeof args.src === "string" ? { src: args.src } : {}),
            ...(typeof args.assetId === "string" ? { assetId: args.assetId } : {}),
            ...(typeof args.svgTint === "string" ? { svgTint: args.svgTint } : {}),
            ...(typeof args.qrText === "string" ? { qrText: args.qrText } : {}),
            ...(typeof args.photoFrame === "string" ? { photoFrame: args.photoFrame } : {}),
            ...(typeof args.path === "string" ? { path: args.path } : {}),
            ...(args.style && typeof args.style === "object" ? { style: args.style } : {}),
            ...(args.textStyle && typeof args.textStyle === "object" ? { textStyle: args.textStyle } : {}),
            ...(typeof args.columns === "number" ? { columns: args.columns } : {}),
            ...(typeof args.columnGap === "number" ? { columnGap: args.columnGap } : {}),
            ...(Array.isArray(args.eventItems) ? { eventItems: args.eventItems } : {}),
            provenance: {
              source: "ai",
              createdBy: aiActorId,
              createdAt: new Date().toISOString(),
              aiProvider,
              aiModel,
              reviewStatus: "unreviewed",
            },
          };
          const nextDoc = setTargetLayers(project.document, [...target.layers, newLayer], target.pageIndex);
          const saved = await database.updateProject(
            project.id,
            session.user,
            { document: nextDoc },
            {
              autoSnapshot: true,
              provenanceContext: aiProvenanceContext("add_layer", `AI added ${newLayer.type} layer`, "ai-generation"),
            },
          );
          latestUpdatedProject = saved;
          broadcastProjectUpdate(saved);
          return asToolResult({
            projectId: saved.id,
            revision: saved.revision,
            layer: redactLayerForAi(newLayer),
          });
        }

        case "update_layer": {
          const project = await resolveProject(args.projectId, "editor");
          const layerId = typeof args.id === "string" ? args.id.trim() : "";
          if (!layerId) throw new Error("Layer id is required.");
          const target = getTargetLayers(project.document, args.pageId);
          const idx = target.layers.findIndex(layer => layer.id === layerId);
          if (idx < 0) throw new Error(`Layer "${layerId}" not found.`);

          const existing = target.layers[idx];
          const patch = { ...args };
          delete patch.projectId;
          delete patch.pageId;
          delete patch.id;

          const { safePatch, blockedFields } = filterPiiSafeLayerPatch(existing, patch);
          const updatedLayer = {
            ...existing,
            ...safePatch,
            ...(safePatch.style && typeof safePatch.style === "object"
              ? { style: { ...(existing.style || {}), ...safePatch.style } }
              : {}),
            ...(safePatch.textStyle && typeof safePatch.textStyle === "object"
              ? { textStyle: { ...(existing.textStyle || {}), ...safePatch.textStyle } }
              : {}),
            provenance: {
              ...(existing.provenance || { source: "ai" }),
              source: "ai",
              lastModifiedBy: aiActorId,
              lastModifiedAt: new Date().toISOString(),
              aiProvider,
              aiModel,
              reviewStatus: "unreviewed",
            },
          };
          const nextLayers = target.layers.map((layer, i) => (i === idx ? updatedLayer : layer));
          const nextDoc = setTargetLayers(project.document, nextLayers, target.pageIndex);
          const saved = await database.updateProject(
            project.id,
            session.user,
            { document: nextDoc },
            {
              autoSnapshot: true,
              provenanceContext: aiProvenanceContext("update_layer", `AI updated layer ${layerId}`, "ai-modification"),
            },
          );
          latestUpdatedProject = saved;
          broadcastProjectUpdate(saved);
          return asToolResult({
            projectId: saved.id,
            revision: saved.revision,
            piiProtected: isPersonalInfoLayer(existing),
            ...(blockedFields.length > 0 ? { ignoredProtectedFields: blockedFields } : {}),
            layer: redactLayerForAi(updatedLayer),
          });
        }

        case "delete_layer": {
          const project = await resolveProject(args.projectId, "editor");
          const layerId = typeof args.id === "string" ? args.id.trim() : "";
          if (!layerId) throw new Error("Layer id is required.");
          const target = getTargetLayers(project.document, args.pageId);
          if (!target.layers.some(layer => layer.id === layerId)) {
            throw new Error(`Layer "${layerId}" not found.`);
          }
          const nextLayers = target.layers.filter(layer => layer.id !== layerId);
          const nextDoc = setTargetLayers(project.document, nextLayers, target.pageIndex);
          const saved = await database.updateProject(
            project.id,
            session.user,
            { document: nextDoc },
            {
              autoSnapshot: true,
              provenanceContext: aiProvenanceContext("delete_layer", `AI deleted layer ${layerId}`, "ai-modification"),
            },
          );
          latestUpdatedProject = saved;
          broadcastProjectUpdate(saved);
          return asToolResult({
            projectId: saved.id,
            revision: saved.revision,
            deletedLayerId: layerId,
          });
        }

        case "create_event_list_from_template": {
          const idOrName =
            (typeof args.templateId === "string" && args.templateId.trim()) ||
            (typeof args.templateName === "string" && args.templateName.trim()) ||
            "Monthly Newspaper";
          const template = await findTemplate(idOrName);
          if (!template) throw new Error(`Template "${idOrName}" not found.`);

          let events = [];
          let annoEnriched = false;
          if (Array.isArray(args.events) && args.events.length > 0) {
            events = args.events;
          } else if (typeof args.from === "string" && typeof args.to === "string" && config.sieveUrl) {
            const fetched = await fetchEventsFromServices({
              from: args.from,
              to: args.to,
              source: typeof args.source === "string" ? args.source : undefined,
              category: typeof args.category === "string" ? args.category : undefined,
              venue: typeof args.venue === "string" ? args.venue : undefined,
              includeAnno: args.includeAnno !== false,
            });
            events = fetched.events;
            annoEnriched = fetched.annoEnriched;
          } else {
            const existing = template.document?.layers?.find(l => l.type === "event-list");
            events = existing?.eventItems ?? [];
          }

          const { document: populatedDoc, layerId } = populateTemplateDocumentWithEvents(
            template.document,
            events,
            {
              title: typeof args.title === "string" ? args.title : undefined,
              columns: typeof args.columns === "number" ? args.columns : undefined,
            },
          );

          const createNew = args.createNewProject === true || (!args.projectId && !activeProjectId);
          let saved;
          if (createNew) {
            saved = await database.createProject(session.user.id, {
              name:
                typeof args.name === "string" && args.name.trim()
                  ? args.name.trim()
                  : `${template.name} — Events`,
              category: template.category,
              description: template.description || "",
              document: populatedDoc,
            });
          } else {
            const current = await resolveProject(args.projectId, "editor");
            saved = await database.updateProject(
              current.id,
              session.user,
              {
                ...(typeof args.name === "string" && args.name.trim() ? { name: args.name.trim() } : {}),
                category: template.category,
                document: populatedDoc,
              },
              { autoSnapshot: true },
            );
            broadcastProjectUpdate(saved);
          }
          latestUpdatedProject = saved;
          return asToolResult({
            projectId: saved.id,
            name: saved.name,
            templateId: template.id,
            templateName: template.name,
            layerId,
            eventCount: events.length,
            annoEnriched,
            created: createNew,
            revision: saved.revision,
          });
        }

        case "export_png": {
          const project = await resolveProject(args.projectId, "viewer");
          const format = args.format === "jpeg" || args.format === "webp" ? args.format : "png";
          const { buffer, mimeType } = await renderRaster(project.document, {
            pageIndex: typeof args.pageIndex === "number" ? args.pageIndex : 0,
            format,
            scale: typeof args.scale === "number" ? args.scale : undefined,
            dpi: typeof args.dpi === "number" ? args.dpi : undefined,
            quality: typeof args.quality === "number" ? args.quality : undefined,
          });
          const ext = format === "jpeg" ? "jpg" : format;
          const filename = `${safeFileSlug(project.name)}.${ext}`;
          const dataUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
          const artifact = {
            kind: "png",
            filename,
            mimeType,
            byteLength: buffer.byteLength,
            dataUrl,
            summary: `Rendered ${filename} (${buffer.byteLength} bytes)`,
          };
          exportsList.push(artifact);
          return asToolResult({
            ok: true,
            projectId: project.id,
            filename,
            mimeType,
            byteLength: buffer.byteLength,
          });
        }

        case "export_pdf": {
          const project = await resolveProject(args.projectId, "viewer");
          const { buffer, mimeType } = await renderPdf(project.document, {
            bleedMm: typeof args.bleedMm === "number" ? args.bleedMm : undefined,
            colorProfile: args.colorProfile === "rgb" || args.colorProfile === "cmyk" ? args.colorProfile : undefined,
          });
          const filename = `${safeFileSlug(project.name)}.pdf`;
          const dataUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
          const artifact = {
            kind: "pdf",
            filename,
            mimeType,
            byteLength: buffer.byteLength,
            dataUrl,
            summary: `Rendered ${filename} (${buffer.byteLength} bytes)`,
          };
          exportsList.push(artifact);
          return asToolResult({
            ok: true,
            projectId: project.id,
            filename,
            mimeType,
            byteLength: buffer.byteLength,
          });
        }

        case "export_to_sissi": {
          if (!config.sissiUrl) {
            throw new Error("SiSSi URL (STUDIO_SISSI_URL) is not configured.");
          }
          const screenId = typeof args.screenId === "string" ? args.screenId.trim() : "";
          if (!screenId) throw new Error("screenId is required for export_to_sissi.");
          const project = await resolveProject(args.projectId, "viewer");
          const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : project.name;
          const kind = args.kind === "video" ? "video" : "image";
          const mode = args.mode === "append" ? "append" : "replace";

          let mediaUrl = typeof args.mediaUrl === "string" && args.mediaUrl.trim() ? args.mediaUrl.trim() : "";
          if (!mediaUrl) {
            const { buffer, mimeType } = await renderRaster(project.document, { pageIndex: 0, format: "png" });
            if (config.valopankkiUrl) {
              const form = new FormData();
              form.append("file", new Blob([buffer], { type: mimeType }), `${safeFileSlug(title)}.png`);
              form.append("title", title);
              form.append("kind", "graphic");
              const uploadRes = await fetchImpl(joinUrl(config.valopankkiUrl, "api/v1/assets").href, {
                method: "POST",
                headers: {
                  Accept: "application/json",
                  ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
                },
                body: form,
              });
              if (!uploadRes.ok) {
                throw new Error(`Valopankki upload failed with status ${uploadRes.status}.`);
              }
              const uploaded = await uploadRes.json();
              mediaUrl =
                uploaded.originalDownloadUrl ||
                uploaded.previewUrl ||
                uploaded.url ||
                uploaded.variantUrls?.[0]?.url ||
                uploaded.variants?.find(v => v.url)?.url ||
                "";
            } else if (thumbnailStore) {
              const key = `exports/${project.id}-${Date.now()}.png`;
              const stored = await thumbnailStore.put(key, buffer, mimeType);
              const base = (config.publicUrl || "http://localhost:3101").replace(/\/+$/, "");
              mediaUrl = stored.url.startsWith("http") ? stored.url : `${base}${stored.url}`;
            }
            if (!mediaUrl) {
              throw new Error("Could not obtain a public media URL for SiSSi (configure Valopankki or pass mediaUrl).");
            }
          }

          const sissiPayload = {
            screenId,
            title,
            mode,
            pages: [
              {
                pageNumber: 1,
                url: mediaUrl,
                kind,
                ...(typeof args.seconds === "number" ? { seconds: args.seconds } : {}),
              },
            ],
          };
          const pushRes = await fetchImpl(joinUrl(config.sissiUrl, "api/v1/push").href, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "content-type": "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: JSON.stringify(sissiPayload),
          });
          if (!pushRes.ok) {
            throw new Error(`SiSSi push failed with status ${pushRes.status}.`);
          }
          const sissiResult = await pushRes.json();
          const artifact = {
            kind: "sissi",
            url: mediaUrl,
            summary: `Published "${title}" to SiSSi screen ${screenId}`,
            details: { screenId, mediaUrl, sissi: sissiResult },
          };
          exportsList.push(artifact);
          return asToolResult({
            ok: true,
            projectId: project.id,
            screenId,
            mediaUrl,
            sissi: sissiResult,
          });
        }

        case "push_to_pigateway": {
          if (!config.piGatewayUrl) {
            throw new Error("PiGateway URL (STUDIO_PIGATEWAY_URL) is not configured.");
          }
          const project = await resolveProject(args.projectId, "viewer");
          const pageCount = Array.isArray(project.document?.pages) && project.document.pages.length > 0
            ? project.document.pages.length
            : 1;
          const form = new FormData();
          for (let i = 0; i < pageCount; i += 1) {
            const { buffer } = await renderRaster(project.document, { pageIndex: i, format: "png" });
            const pageId = project.document?.pages?.[i]?.id || `page-${i + 1}`;
            form.append("slides", new Blob([buffer], { type: "image/png" }), `slide-${String(i + 1).padStart(2, "0")}.png`);
            form.append("slideIds", pageId);
          }
          if (typeof args.useDate === "string" && args.useDate.trim()) {
            form.append("useDate", args.useDate.trim());
          }
          if (args.useRange && typeof args.useRange.from === "string" && typeof args.useRange.to === "string") {
            form.append("useRangeFrom", args.useRange.from);
            form.append("useRangeTo", args.useRange.to);
          }

          const pushRes = await fetchImpl(joinUrl(config.piGatewayUrl, "api/v1/canva/push").href, {
            method: "POST",
            headers: {
              Accept: "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: form,
          });
          if (!pushRes.ok) {
            throw new Error(`PiGateway push failed with status ${pushRes.status}.`);
          }
          const task = await pushRes.json();
          const artifact = {
            kind: "pigateway",
            summary: `Pushed ${pageCount} slide(s) to PiGateway (status: ${task.status || "queued"})`,
            details: { slideCount: pageCount, task },
          };
          exportsList.push(artifact);
          return asToolResult({
            ok: true,
            projectId: project.id,
            slideCount: pageCount,
            task,
          });
        }

        case "publish_to_sipsi": {
          if (!config.sipsiUrl) {
            throw new Error("SiPSi URL (STUDIO_SIPSI_URL) is not configured.");
          }
          const project = await resolveProject(args.projectId, "viewer");
          const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : project.name;
          const { buffer } = await renderPdf(project.document, {
            bleedMm: typeof args.bleedMm === "number" ? args.bleedMm : 3,
            colorProfile: args.colorProfile === "rgb" ? "rgb" : "cmyk",
          });
          const form = new FormData();
          form.append("file", new Blob([buffer], { type: "application/pdf" }), `${safeFileSlug(title)}.pdf`);
          form.append("title", title);
          if (typeof args.description === "string" && args.description.trim()) {
            form.append("description", args.description.trim());
          }
          form.append("category", typeof args.category === "string" && args.category.trim() ? args.category.trim() : "parish-leaflets");

          const res = await fetchImpl(joinUrl(config.sipsiUrl, "api/v1").href, {
            method: "POST",
            headers: {
              Accept: "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: form,
          });
          if (!res.ok) {
            throw new Error(`SiPSi publish failed with status ${res.status}.`);
          }
          const sipsiResult = await res.json();
          const artifact = {
            kind: "sipsi",
            url: sipsiResult.url,
            summary: `Published "${title}" to SiPSi`,
            details: { title, sipsi: sipsiResult },
          };
          exportsList.push(artifact);
          return asToolResult({
            ok: true,
            projectId: project.id,
            title,
            sipsi: sipsiResult,
          });
        }

        case "save_to_valopankki": {
          if (!config.valopankkiUrl) {
            throw new Error("Valopankki URL (STUDIO_VALOPANKKI_URL) is not configured.");
          }
          const project = await resolveProject(args.projectId, "viewer");
          const title = (typeof args.title === "string" && args.title.trim()) || project.name;
          const format =
            args.format === "png" || args.format === "jpeg" || args.format === "webp" ? args.format : "wegra";
          const kind =
            typeof args.kind === "string" && ["graphic", "photo", "logo", "symbol", "badge"].includes(args.kind)
              ? args.kind
              : "graphic";
          const slug = safeFileSlug(title);
          let fileBlob;
          let fileName;
          if (format === "wegra") {
            const rows = await database.listLayerProvenance(project.id);
            const summarized = summarizeProjectProvenance({
              document: project.document,
              rows,
              actors: project.actors ?? { actors: {} },
            });
            const provenanceManifest = buildC2PAManifest(summarized);
            const bytes = buildWegraArchive(project.document, {
              history: project.history ?? null,
              actors: project.actors ?? { actors: {} },
              provenanceManifest,
            });
            fileBlob = new Blob([bytes], { type: "application/zip" });
            fileName = `${slug}.wegra`;
          } else {
            const { buffer, mimeType } = await renderRaster(project.document, { pageIndex: 0, format });
            fileBlob = new Blob([buffer], { type: mimeType });
            fileName = `${slug}.${format === "jpeg" ? "jpg" : format}`;
          }
          const form = new FormData();
          form.append("file", fileBlob, fileName);
          form.append("title", title);
          form.append("kind", kind);
          if (typeof args.description === "string" && args.description.trim()) {
            form.append("description", args.description.trim());
          }
          if (typeof args.collectionId === "string" && args.collectionId.trim()) {
            form.append("collectionId", args.collectionId.trim());
          }
          if (Array.isArray(args.tags)) {
            for (const tag of args.tags) {
              if (typeof tag === "string" && tag.trim()) form.append("tags", tag.trim());
            }
          }
          const uploadRes = await fetchImpl(joinUrl(config.valopankkiUrl, "api/v1/assets").href, {
            method: "POST",
            headers: {
              Accept: "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: form,
          });
          if (!uploadRes.ok) {
            throw new Error(`Valopankki upload failed with status ${uploadRes.status}.`);
          }
          const asset = await uploadRes.json();
          const url =
            asset.originalDownloadUrl ||
            asset.previewUrl ||
            asset.url ||
            asset.variantUrls?.[0]?.url ||
            asset.variants?.find(v => v.url)?.url;
          exportsList.push({
            kind: "valopankki",
            url,
            summary: `Saved "${title}" (${fileName}) to Valopankki`,
            details: { title, fileName, format, assetId: asset.id },
          });
          return asToolResult({
            ok: true,
            projectId: project.id,
            format,
            fileName,
            asset,
          });
        }

        default:
          return asToolResult({ error: `Unknown MCP tool "${name}".` }, true);
      }
    } catch (error) {
      return asToolResult({ error: error instanceof Error ? error.message : String(error) }, true);
    }
  };

  const handleJsonRpc = async request => {
    const id = request?.id ?? null;
    if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
      };
    }

    switch (request.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: "wegra-studio-mcp", version: "0.1.0" },
          },
        };
      case "notifications/initialized":
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: MCP_TOOL_DEFINITIONS } };
      case "tools/call": {
        const params = request.params || {};
        if (typeof params.name !== "string" || !params.name.trim()) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: "tools/call requires params.name" },
          };
        }
        const toolArgs =
          params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
            ? params.arguments
            : {};
        const result = await executeTool(params.name, toolArgs);
        return { jsonrpc: "2.0", id, result };
      }
      default:
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Method "${request.method}" not found` },
        };
    }
  };

  return {
    tools: MCP_TOOL_DEFINITIONS,
    executeTool,
    handleJsonRpc,
    getUpdatedProject: () => latestUpdatedProject,
    getExports: () => exportsList,
  };
}
