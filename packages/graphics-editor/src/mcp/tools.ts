import type { McpToolDefinition } from "./types";

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  // --- Inspect tools ---
  {
    name: "get_document",
    description:
      "Inspect the active (or specified) graphics document, including canvas dimensions, pages, and layers. Any layer marked with personalInfo.marked=true has its sensitive content redacted while preserving id, type, position, size, and rotation so it can still be moved or resized.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "Optional project ID. Defaults to the active project.",
        },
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
        projectId: {
          type: "string",
          description: "Optional project ID. Defaults to the active project.",
        },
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
        category: {
          type: "string",
          description: "Optional category filter.",
        },
        query: {
          type: "string",
          description: "Optional search text matched against template name and description.",
        },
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
    description:
      "Fetch the parish Brand Kit from Valopankki (primaryColors, brand fonts, guidelines, and pinned brand logos/assets).",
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
        from: {
          type: "string",
          description: "Start date in YYYY-MM-DD format.",
        },
        to: {
          type: "string",
          description: "End date in YYYY-MM-DD format.",
        },
        source: {
          type: "string",
          description: "Optional SiEvE source filter.",
        },
        category: {
          type: "string",
          description: "Optional event category filter.",
        },
        venue: {
          type: "string",
          description: "Optional venue filter.",
        },
        includeAnno: {
          type: "boolean",
          description: "Whether to enrich events with Anno liturgical calendar metadata (default true).",
        },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
  },

  // --- Edit tools ---
  {
    name: "create_from_template",
    description:
      "Instantiate a template by ID or name. Applies it to the active project by default, or creates a new project when createNewProject is true. Optionally fills template field bindings.",
    inputSchema: {
      type: "object",
      properties: {
        templateId: {
          type: "string",
          description: "Template ID to instantiate.",
        },
        templateName: {
          type: "string",
          description: "Template name (exact or partial match) if templateId is not known.",
        },
        name: {
          type: "string",
          description: "Optional new project name.",
        },
        projectId: {
          type: "string",
          description: "Optional target project ID to apply the template to.",
        },
        createNewProject: {
          type: "boolean",
          description: "Create a brand-new project instead of updating the active project (default false).",
        },
        fieldValues: {
          type: "object",
          description:
            "Optional map of template field binding keys (or layer IDs) to replacement text values.",
          additionalProperties: { type: "string" },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "add_layer",
    description:
      "Add a new layer (text, rectangle, ellipse, image, line, path, or event-list) to the active document.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        pageId: { type: "string", description: "Optional page ID in multi-page documents." },
        id: { type: "string", description: "Optional explicit layer ID." },
        type: {
          type: "string",
          enum: ["text", "rectangle", "ellipse", "image", "line", "path", "event-list"],
          description: "Layer type.",
        },
        name: { type: "string", description: "Human-readable layer name." },
        x: { type: "number", description: "X position in canvas pixels." },
        y: { type: "number", description: "Y position in canvas pixels." },
        width: { type: "number", description: "Width in canvas pixels." },
        height: { type: "number", description: "Height in canvas pixels." },
        rotation: { type: "number", description: "Rotation angle in degrees." },
        opacity: { type: "number", description: "Opacity from 0 to 1." },
        text: { type: "string", description: "Text content for text layers." },
        src: { type: "string", description: "Image URL or data URL for image layers." },
        assetId: { type: "string", description: "Valopankki asset ID for image layers." },
        svgTint: { type: "string", description: "Hex color tint for SVG icons/symbols." },
        qrText: { type: "string", description: "URL or text payload for QR code layers." },
        photoFrame: {
          type: "string",
          enum: ["none", "circle", "arch", "rounded-card", "hexagon"],
          description: "Optional photo frame clipping preset.",
        },
        path: { type: "string", description: "SVG path data for path layers." },
        style: {
          type: "object",
          description: "CSS/visual style properties (fill, stroke, backgroundColor, etc.).",
        },
        textStyle: {
          type: "object",
          description:
            "Typography settings (fontFamily, fontSize, fontWeight, color, textAlign, lineHeight).",
        },
        columns: { type: "number", description: "Column count for event-list layers." },
        columnGap: { type: "number", description: "Column gap in pixels for event-list layers." },
        eventItems: {
          type: "array",
          description: "Event items for event-list layers.",
          items: { type: "object" },
        },
      },
      required: ["type", "x", "y", "width", "height"],
      additionalProperties: false,
    },
  },
  {
    name: "update_layer",
    description:
      "Update an existing layer by ID. Can move, resize, rotate, restyle, or update text/events. For layers marked with personalInfo.marked=true, only layout/geometry and styling fields (x, y, width, height, rotation, opacity, visible, locked) are updated — protected PII content is preserved untouched.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        pageId: { type: "string", description: "Optional page ID." },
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
        assetId: { type: "string" },
        svgTint: { type: "string" },
        qrText: { type: "string" },
        photoFrame: {
          type: "string",
          enum: ["none", "circle", "arch", "rounded-card", "hexagon"],
        },
        style: { type: "object" },
        textStyle: { type: "object" },
        columns: { type: "number" },
        columnGap: { type: "number" },
        eventItems: {
          type: "array",
          items: { type: "object" },
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_layer",
    description: "Remove a layer from the active document by its layer ID.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        pageId: { type: "string", description: "Optional page ID." },
        id: { type: "string", description: "ID of the layer to delete." },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_event_list_from_template",
    description:
      "Create or populate an event list graphic using a specified template (by templateId or templateName) and either fetched SiEvE+Anno events (when from/to dates are supplied) or an explicit events array.",
    inputSchema: {
      type: "object",
      properties: {
        templateId: { type: "string", description: "Template ID to base the event list on." },
        templateName: {
          type: "string",
          description: "Template name to search for (e.g. 'Monthly Newspaper', 'Infoscreen 16:9').",
        },
        projectId: { type: "string", description: "Target project ID. Defaults to the active project." },
        createNewProject: {
          type: "boolean",
          description: "Create a new project instead of updating the active project.",
        },
        name: { type: "string", description: "Optional project name." },
        title: {
          type: "string",
          description: "Optional heading text to place in the template's title layer.",
        },
        from: { type: "string", description: "Start date (YYYY-MM-DD) for fetching events from SiEvE." },
        to: { type: "string", description: "End date (YYYY-MM-DD) for fetching events from SiEvE." },
        source: { type: "string", description: "Optional SiEvE source filter." },
        category: { type: "string", description: "Optional SiEvE category filter." },
        venue: { type: "string", description: "Optional SiEvE venue filter." },
        includeAnno: {
          type: "boolean",
          description: "Enrich fetched events with Anno liturgical metadata (default true).",
        },
        columns: { type: "number", description: "Optional column count override for the event-list layer." },
        events: {
          type: "array",
          description: "Optional explicit event items instead of fetching from SiEvE.",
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

  // --- Export & Publish tools ---
  {
    name: "export_png",
    description:
      "Render the active document (or a specific page) as a PNG/JPEG/WebP image via the render service.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        pageIndex: {
          type: "number",
          description: "0-based page index for multi-page documents (default 0).",
        },
        format: {
          type: "string",
          enum: ["png", "jpeg", "webp"],
          description: "Raster format (default png).",
        },
        scale: { type: "number", description: "Scale factor (mutually exclusive with dpi)." },
        dpi: { type: "number", description: "Output DPI (mutually exclusive with scale)." },
        quality: { type: "number", description: "Encoder quality 1-100 for JPEG/WebP." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "export_pdf",
    description:
      "Render the active document as a PDF (optionally with 300 DPI CMYK print profile and bleed).",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        bleedMm: { type: "number", description: "Bleed in millimeters (e.g. 3)." },
        colorProfile: { type: "string", enum: ["rgb", "cmyk"], description: "PDF color profile." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "export_to_sissi",
    description:
      "Render the active document via the render service, upload or host the rendered image, and push it to a SiSSi infoscreen.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        screenId: {
          type: "string",
          description: "Target SiSSi screen ID (use list_sissi_screens to find IDs).",
        },
        title: { type: "string", description: "Title shown in SiSSi." },
        mediaUrl: { type: "string", description: "Optional pre-uploaded media URL to skip rendering." },
        kind: { type: "string", enum: ["image", "video"], description: "Media kind (default image)." },
        mode: {
          type: "string",
          enum: ["replace", "append"],
          description: "SiSSi playlist mode (default replace).",
        },
        seconds: { type: "number", description: "Display duration in seconds." },
      },
      required: ["screenId"],
      additionalProperties: false,
    },
  },
  {
    name: "push_to_pigateway",
    description:
      "Render slides from the active document and push the slide deck to PiGateway for church projector playback.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        useDate: { type: "string", description: "Optional target date (YYYY-MM-DD)." },
        useRange: {
          type: "object",
          properties: {
            from: { type: "string" },
            to: { type: "string" },
          },
          required: ["from", "to"],
        },
        waitForCompletion: {
          type: "boolean",
          description: "Wait for PiGateway task completion (default false).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "publish_to_sipsi",
    description:
      "Render the active document as a print-ready PDF and publish it to the SiPSi parish leaflets library.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID." },
        title: { type: "string", description: "Document title in SiPSi." },
        description: { type: "string", description: "Optional description." },
        category: { type: "string", description: "SiPSi category (default 'parish-leaflets')." },
        bleedMm: { type: "number", description: "Bleed in millimeters (default 3)." },
        colorProfile: {
          type: "string",
          enum: ["rgb", "cmyk"],
          description: "Color profile (default 'cmyk').",
        },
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
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Optional tags.",
        },
        format: {
          type: "string",
          enum: ["wegra", "png", "jpeg", "webp"],
          description: "File format to save (default 'wegra').",
        },
        kind: {
          type: "string",
          enum: ["graphic", "photo", "logo", "symbol", "badge"],
          description: "Valopankki asset kind (default 'graphic').",
        },
      },
      additionalProperties: false,
    },
  },
];
