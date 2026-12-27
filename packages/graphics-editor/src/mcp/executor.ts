import type { EventItem, GraphicsDocument, Layer } from "../types";
import {
  filterPiiSafeLayerPatch,
  isPersonalInfoLayer,
  redactDocumentForAi,
  redactLayerForAi,
} from "./redact";
import { MCP_TOOL_DEFINITIONS } from "./tools";
import type {
  McpExecutionContext,
  McpJsonRpcRequest,
  McpJsonRpcResponse,
  McpProjectRecord,
  McpToolCallResult,
  McpToolDefinition,
} from "./types";

const MCP_PROTOCOL_VERSION = "2024-11-05";

function generateLayerId(type: string): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${type}-${randomPart}`;
}

function getTargetLayers(doc: GraphicsDocument, pageId?: string): { layers: Layer[]; pageIndex: number } {
  if (Array.isArray(doc.pages) && doc.pages.length > 0) {
    if (pageId) {
      const idx = doc.pages.findIndex(p => p.id === pageId);
      if (idx >= 0) {
        return { layers: doc.pages[idx].layers ?? [], pageIndex: idx };
      }
    }
    return { layers: doc.pages[0].layers ?? doc.layers ?? [], pageIndex: 0 };
  }
  return { layers: doc.layers ?? [], pageIndex: -1 };
}

function setTargetLayers(doc: GraphicsDocument, nextLayers: Layer[], pageIndex: number): GraphicsDocument {
  const nextDoc = structuredClone(doc);
  if (pageIndex >= 0 && Array.isArray(nextDoc.pages) && nextDoc.pages[pageIndex]) {
    nextDoc.pages[pageIndex] = { ...nextDoc.pages[pageIndex], layers: nextLayers };
    if (pageIndex === 0) {
      nextDoc.layers = nextLayers;
    }
  } else {
    nextDoc.layers = nextLayers;
    if (Array.isArray(nextDoc.pages) && nextDoc.pages.length > 0) {
      nextDoc.pages[0] = { ...nextDoc.pages[0], layers: nextLayers };
    }
  }
  return nextDoc;
}

export function applyFieldValuesToDocument(
  document: GraphicsDocument,
  fieldValues?: Record<string, string>,
): GraphicsDocument {
  if (!fieldValues || Object.keys(fieldValues).length === 0) {
    return structuredClone(document);
  }
  const cloned = structuredClone(document);
  const applyToLayers = (layers: Layer[] | undefined): Layer[] =>
    (layers ?? []).map(layer => {
      if (isPersonalInfoLayer(layer)) return layer;
      const matchKey =
        (layer.binding && fieldValues[layer.binding] !== undefined ? layer.binding : undefined) ??
        (fieldValues[layer.id] !== undefined ? layer.id : undefined);
      if (matchKey !== undefined) {
        return { ...layer, text: fieldValues[matchKey] };
      }
      return layer;
    });

  cloned.layers = applyToLayers(cloned.layers);
  if (Array.isArray(cloned.pages)) {
    cloned.pages = cloned.pages.map(page => ({
      ...page,
      layers: applyToLayers(page.layers),
    }));
  }
  return cloned;
}

export function populateTemplateDocumentWithEvents(
  templateDoc: GraphicsDocument,
  events: EventItem[],
  options: { title?: string; columns?: number } = {},
): { document: GraphicsDocument; layerId: string } {
  const doc = structuredClone(templateDoc);
  const normalizedEvents: EventItem[] = events.map((item, idx) => ({
    ...item,
    id: item.id || `event-${idx + 1}`,
  }));

  const target = getTargetLayers(doc);
  const nextLayers = target.layers.map(layer => ({ ...layer }));

  if (options.title) {
    const titleIndex = nextLayers.findIndex(
      layer =>
        layer.type === "text" &&
        !isPersonalInfoLayer(layer) &&
        (/title|name|heading|headline/i.test(layer.id) || /title|name|heading/i.test(layer.name ?? "")),
    );
    const fallbackTextIndex =
      titleIndex >= 0
        ? titleIndex
        : nextLayers.findIndex(layer => layer.type === "text" && !isPersonalInfoLayer(layer));
    if (fallbackTextIndex >= 0) {
      nextLayers[fallbackTextIndex] = {
        ...nextLayers[fallbackTextIndex],
        text: options.title,
      };
    }
  }

  let eventLayerIndex = nextLayers.findIndex(layer => layer.type === "event-list");
  let layerId: string;

  if (eventLayerIndex >= 0) {
    const existing = nextLayers[eventLayerIndex];
    layerId = existing.id;
    nextLayers[eventLayerIndex] = {
      ...existing,
      eventItems: normalizedEvents,
      ...(typeof options.columns === "number" && options.columns > 0 ? { columns: options.columns } : {}),
    };
  } else {
    layerId = generateLayerId("event-list");
    const width = doc.width || 1920;
    const height = doc.height || 1080;
    const marginX = Math.round(width * 0.08);
    const topY = Math.round(height * 0.24);
    const layerWidth = Math.max(200, width - marginX * 2);
    const layerHeight = Math.max(200, Math.round(height * 0.68));
    const defaultColumns = options.columns ?? (width >= 2400 ? 3 : width >= 1600 ? 2 : 1);
    const isDarkBg = typeof doc.background === "string" && /^#(0|1|2|3)/i.test(doc.background);

    const newLayer: Layer = {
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
      style: {
        color: isDarkBg ? "#ffffff" : "#18322b",
      },
    };
    nextLayers.push(newLayer);
  }

  return {
    document: setTargetLayers(doc, nextLayers, target.pageIndex),
    layerId,
  };
}

function asTextResult(payload: unknown, isError = false): McpToolCallResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
    isError,
  };
}

export function createMcpToolExecutor(context: McpExecutionContext) {
  const listTools = (): McpToolDefinition[] => MCP_TOOL_DEFINITIONS;

  const requireProject = async (projectId?: string): Promise<McpProjectRecord> => {
    const targetId = projectId || context.activeProjectId;
    const project = await context.getProject(targetId);
    if (!project) {
      throw new Error(
        targetId ? `Project "${targetId}" not found or inaccessible.` : "No active project selected.",
      );
    }
    return project;
  };

  const executeTool = async (
    name: string,
    rawArgs: Record<string, unknown> = {},
  ): Promise<McpToolCallResult> => {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};

    try {
      switch (name) {
        case "get_document": {
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const redactedDocument = redactDocumentForAi(project.document);
          const piiLayerCount = [
            ...(project.document.layers ?? []),
            ...(project.document.pages?.flatMap(p => p.layers ?? []) ?? []),
          ].filter(layer => isPersonalInfoLayer(layer)).length;

          return asTextResult({
            projectId: project.id,
            name: project.name,
            category: project.category,
            revision: project.revision,
            redactedPiiLayerCount: piiLayerCount,
            document: redactedDocument,
          });
        }

        case "list_templates": {
          const templates = await context.listTemplates({
            category: typeof args.category === "string" ? args.category : undefined,
            query: typeof args.query === "string" ? args.query : undefined,
          });
          return asTextResult({
            templates: templates.map(tpl => ({
              id: tpl.id,
              name: tpl.name,
              category: tpl.category,
              description: tpl.description ?? "",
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
          if (!context.listSissiScreens) {
            throw new Error("SiSSi is not configured on this Studio instance.");
          }
          const screens = await context.listSissiScreens();
          return asTextResult({ screens });
        }

        case "fetch_events": {
          if (!context.fetchEvents) {
            throw new Error("SiEvE event service is not configured on this Studio instance.");
          }
          const from = typeof args.from === "string" ? args.from.trim() : "";
          const to = typeof args.to === "string" ? args.to.trim() : "";
          if (!from || !to) {
            throw new Error("Both 'from' and 'to' dates (YYYY-MM-DD) are required.");
          }
          const result = await context.fetchEvents({
            from,
            to,
            source: typeof args.source === "string" ? args.source : undefined,
            category: typeof args.category === "string" ? args.category : undefined,
            venue: typeof args.venue === "string" ? args.venue : undefined,
            includeAnno: args.includeAnno !== false,
          });
          return asTextResult({
            from,
            to,
            count: result.events.length,
            annoEnriched: Boolean(result.annoEnriched),
            events: result.events,
          });
        }

        case "create_from_template": {
          const idOrName =
            (typeof args.templateId === "string" && args.templateId.trim()) ||
            (typeof args.templateName === "string" && args.templateName.trim());
          if (!idOrName) {
            throw new Error("Provide templateId or templateName.");
          }
          const template = await context.getTemplate(idOrName);
          if (!template) {
            throw new Error(`Template "${idOrName}" not found.`);
          }

          const fieldValues =
            args.fieldValues && typeof args.fieldValues === "object" && !Array.isArray(args.fieldValues)
              ? (args.fieldValues as Record<string, string>)
              : undefined;
          const nextDocument = applyFieldValuesToDocument(template.document, fieldValues);
          const createNew = args.createNewProject === true || (!args.projectId && !context.activeProjectId);

          let savedProject: McpProjectRecord;
          if (createNew) {
            savedProject = await context.createProject({
              name:
                typeof args.name === "string" && args.name.trim()
                  ? args.name.trim()
                  : `${template.name} design`,
              category: template.category,
              description: template.description ?? "",
              document: nextDocument,
            });
          } else {
            const target = await requireProject(
              typeof args.projectId === "string" ? args.projectId : undefined,
            );
            savedProject = await context.saveProjectDocument(target.id, nextDocument, {
              name: typeof args.name === "string" && args.name.trim() ? args.name.trim() : undefined,
              category: template.category,
            });
          }

          context.onProjectUpdated?.(savedProject);
          return asTextResult({
            projectId: savedProject.id,
            name: savedProject.name,
            category: savedProject.category,
            templateId: template.id,
            templateName: template.name,
            created: createNew,
            revision: savedProject.revision,
            document: redactDocumentForAi(savedProject.document),
          });
        }

        case "add_layer": {
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const layerType = typeof args.type === "string" ? args.type : "";
          if (!layerType) {
            throw new Error("Layer type is required.");
          }
          const pageId = typeof args.pageId === "string" ? args.pageId : undefined;
          const target = getTargetLayers(project.document, pageId);

          const newLayer: Layer = {
            id: typeof args.id === "string" && args.id.trim() ? args.id.trim() : generateLayerId(layerType),
            type: layerType as Layer["type"],
            name: typeof args.name === "string" ? args.name : undefined,
            x: Number(args.x ?? 0),
            y: Number(args.y ?? 0),
            width: Number(args.width ?? 200),
            height: Number(args.height ?? 100),
            ...(typeof args.rotation === "number" ? { rotation: args.rotation } : {}),
            ...(typeof args.opacity === "number" ? { opacity: args.opacity } : {}),
            ...(typeof args.text === "string" ? { text: args.text } : {}),
            ...(typeof args.src === "string" ? { src: args.src } : {}),
            ...(typeof args.path === "string" ? { path: args.path } : {}),
            ...(args.style && typeof args.style === "object"
              ? { style: args.style as Record<string, string | number> }
              : {}),
            ...(args.textStyle && typeof args.textStyle === "object"
              ? { textStyle: args.textStyle as Layer["textStyle"] }
              : {}),
            ...(typeof args.columns === "number" ? { columns: args.columns } : {}),
            ...(typeof args.columnGap === "number" ? { columnGap: args.columnGap } : {}),
            ...(Array.isArray(args.eventItems) ? { eventItems: args.eventItems as EventItem[] } : {}),
          };

          const nextDoc = setTargetLayers(project.document, [...target.layers, newLayer], target.pageIndex);
          const savedProject = await context.saveProjectDocument(project.id, nextDoc);
          context.onProjectUpdated?.(savedProject);

          return asTextResult({
            projectId: savedProject.id,
            revision: savedProject.revision,
            layer: redactLayerForAi(newLayer),
          });
        }

        case "update_layer": {
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const layerId = typeof args.id === "string" ? args.id.trim() : "";
          if (!layerId) {
            throw new Error("Layer id is required.");
          }

          const pageId = typeof args.pageId === "string" ? args.pageId : undefined;
          const target = getTargetLayers(project.document, pageId);
          const idx = target.layers.findIndex(layer => layer.id === layerId);
          if (idx < 0) {
            throw new Error(`Layer "${layerId}" not found.`);
          }

          const existing = target.layers[idx];
          const patch: Record<string, unknown> = { ...args };
          delete patch.projectId;
          delete patch.pageId;
          delete patch.id;

          const { safePatch, blockedFields } = filterPiiSafeLayerPatch(existing, patch);

          const updatedLayer: Layer = {
            ...existing,
            ...safePatch,
            ...(safePatch.style && typeof safePatch.style === "object"
              ? { style: { ...existing.style, ...(safePatch.style as Record<string, string | number>) } }
              : {}),
            ...(safePatch.textStyle && typeof safePatch.textStyle === "object"
              ? { textStyle: { ...existing.textStyle, ...(safePatch.textStyle as Layer["textStyle"]) } }
              : {}),
          };

          const nextLayers = target.layers.map((layer, i) => (i === idx ? updatedLayer : layer));
          const nextDoc = setTargetLayers(project.document, nextLayers, target.pageIndex);
          const savedProject = await context.saveProjectDocument(project.id, nextDoc);
          context.onProjectUpdated?.(savedProject);

          return asTextResult({
            projectId: savedProject.id,
            revision: savedProject.revision,
            piiProtected: isPersonalInfoLayer(existing),
            ...(blockedFields.length > 0 ? { ignoredProtectedFields: blockedFields } : {}),
            layer: redactLayerForAi(updatedLayer),
          });
        }

        case "delete_layer": {
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const layerId = typeof args.id === "string" ? args.id.trim() : "";
          if (!layerId) {
            throw new Error("Layer id is required.");
          }
          const pageId = typeof args.pageId === "string" ? args.pageId : undefined;
          const target = getTargetLayers(project.document, pageId);
          const exists = target.layers.some(layer => layer.id === layerId);
          if (!exists) {
            throw new Error(`Layer "${layerId}" not found.`);
          }
          const nextLayers = target.layers.filter(layer => layer.id !== layerId);
          const nextDoc = setTargetLayers(project.document, nextLayers, target.pageIndex);
          const savedProject = await context.saveProjectDocument(project.id, nextDoc);
          context.onProjectUpdated?.(savedProject);

          return asTextResult({
            projectId: savedProject.id,
            revision: savedProject.revision,
            deletedLayerId: layerId,
          });
        }

        case "create_event_list_from_template": {
          const idOrName =
            (typeof args.templateId === "string" && args.templateId.trim()) ||
            (typeof args.templateName === "string" && args.templateName.trim()) ||
            "Monthly Newspaper";
          const template = await context.getTemplate(idOrName);
          if (!template) {
            throw new Error(`Template "${idOrName}" not found.`);
          }

          let events: EventItem[] = [];
          let annoEnriched = false;
          if (Array.isArray(args.events) && args.events.length > 0) {
            events = args.events as EventItem[];
          } else if (typeof args.from === "string" && typeof args.to === "string" && context.fetchEvents) {
            const fetched = await context.fetchEvents({
              from: args.from,
              to: args.to,
              source: typeof args.source === "string" ? args.source : undefined,
              category: typeof args.category === "string" ? args.category : undefined,
              venue: typeof args.venue === "string" ? args.venue : undefined,
              includeAnno: args.includeAnno !== false,
            });
            events = fetched.events;
            annoEnriched = Boolean(fetched.annoEnriched);
          } else {
            const existingEventLayer = template.document.layers?.find(l => l.type === "event-list");
            events = existingEventLayer?.eventItems ?? [];
          }

          const { document: populatedDoc, layerId } = populateTemplateDocumentWithEvents(
            template.document,
            events,
            {
              title: typeof args.title === "string" ? args.title : undefined,
              columns: typeof args.columns === "number" ? args.columns : undefined,
            },
          );

          const createNew = args.createNewProject === true || (!args.projectId && !context.activeProjectId);
          let savedProject: McpProjectRecord;
          if (createNew) {
            savedProject = await context.createProject({
              name:
                typeof args.name === "string" && args.name.trim()
                  ? args.name.trim()
                  : `${template.name} — Events`,
              category: template.category,
              description: template.description ?? "",
              document: populatedDoc,
            });
          } else {
            const target = await requireProject(
              typeof args.projectId === "string" ? args.projectId : undefined,
            );
            savedProject = await context.saveProjectDocument(target.id, populatedDoc, {
              name: typeof args.name === "string" && args.name.trim() ? args.name.trim() : undefined,
              category: template.category,
            });
          }

          context.onProjectUpdated?.(savedProject);
          return asTextResult({
            projectId: savedProject.id,
            name: savedProject.name,
            templateId: template.id,
            templateName: template.name,
            layerId,
            eventCount: events.length,
            annoEnriched,
            created: createNew,
            revision: savedProject.revision,
          });
        }

        case "export_png": {
          if (!context.exportPng) {
            throw new Error("PNG export is not configured on this Studio instance.");
          }
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const result = await context.exportPng(project, {
            projectId: project.id,
            pageIndex: typeof args.pageIndex === "number" ? args.pageIndex : 0,
            format:
              args.format === "jpeg" || args.format === "webp" || args.format === "png" ? args.format : "png",
            scale: typeof args.scale === "number" ? args.scale : undefined,
            dpi: typeof args.dpi === "number" ? args.dpi : undefined,
            quality: typeof args.quality === "number" ? args.quality : undefined,
          });
          if (result.artifact) context.onExportArtifact?.(result.artifact);
          return asTextResult({
            ok: true,
            projectId: project.id,
            filename: result.filename,
            mimeType: result.mimeType,
            byteLength: result.byteLength,
          });
        }

        case "export_pdf": {
          if (!context.exportPdf) {
            throw new Error("PDF export is not configured on this Studio instance.");
          }
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const result = await context.exportPdf(project, {
            projectId: project.id,
            bleedMm: typeof args.bleedMm === "number" ? args.bleedMm : undefined,
            colorProfile:
              args.colorProfile === "rgb" || args.colorProfile === "cmyk" ? args.colorProfile : undefined,
          });
          if (result.artifact) context.onExportArtifact?.(result.artifact);
          return asTextResult({
            ok: true,
            projectId: project.id,
            filename: result.filename,
            mimeType: result.mimeType,
            byteLength: result.byteLength,
          });
        }

        case "export_to_sissi": {
          if (!context.exportToSissi) {
            throw new Error("SiSSi publishing is not configured on this Studio instance.");
          }
          const screenId = typeof args.screenId === "string" ? args.screenId.trim() : "";
          if (!screenId) {
            throw new Error("screenId is required for export_to_sissi.");
          }
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const result = await context.exportToSissi(project, {
            projectId: project.id,
            screenId,
            title: typeof args.title === "string" && args.title.trim() ? args.title.trim() : project.name,
            mediaUrl: typeof args.mediaUrl === "string" ? args.mediaUrl : undefined,
            kind: args.kind === "video" ? "video" : "image",
            mode: args.mode === "append" ? "append" : "replace",
            seconds: typeof args.seconds === "number" ? args.seconds : undefined,
          });
          if (result.artifact) context.onExportArtifact?.(result.artifact);
          return asTextResult({
            ok: true,
            projectId: project.id,
            screenId: result.screenId,
            mediaUrl: result.mediaUrl,
            sissi: result.result,
          });
        }

        case "push_to_pigateway": {
          if (!context.pushToPiGateway) {
            throw new Error("PiGateway publishing is not configured on this Studio instance.");
          }
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const useRange =
            args.useRange &&
            typeof args.useRange === "object" &&
            typeof (args.useRange as Record<string, unknown>).from === "string" &&
            typeof (args.useRange as Record<string, unknown>).to === "string"
              ? {
                  from: (args.useRange as Record<string, string>).from,
                  to: (args.useRange as Record<string, string>).to,
                }
              : undefined;
          const result = await context.pushToPiGateway(project, {
            projectId: project.id,
            useDate: typeof args.useDate === "string" ? args.useDate : undefined,
            useRange,
            waitForCompletion: args.waitForCompletion === true,
          });
          if (result.artifact) context.onExportArtifact?.(result.artifact);
          return asTextResult({
            ok: true,
            projectId: project.id,
            slideCount: result.slideCount,
            task: result.task,
          });
        }

        case "publish_to_sipsi": {
          if (!context.publishToSipsi) {
            throw new Error("SiPSi publishing is not configured on this Studio instance.");
          }
          const project = await requireProject(
            typeof args.projectId === "string" ? args.projectId : undefined,
          );
          const result = await context.publishToSipsi(project, {
            projectId: project.id,
            title: typeof args.title === "string" && args.title.trim() ? args.title.trim() : project.name,
            description: typeof args.description === "string" ? args.description : undefined,
            category: typeof args.category === "string" ? args.category : "parish-leaflets",
            bleedMm: typeof args.bleedMm === "number" ? args.bleedMm : 3,
            colorProfile: args.colorProfile === "rgb" ? "rgb" : "cmyk",
          });
          if (result.artifact) context.onExportArtifact?.(result.artifact);
          return asTextResult({
            ok: true,
            projectId: project.id,
            title: result.title,
            sipsi: result.result,
          });
        }

        default:
          return asTextResult({ error: `Unknown MCP tool "${name}".` }, true);
      }
    } catch (error) {
      return asTextResult({ error: error instanceof Error ? error.message : String(error) }, true);
    }
  };

  const handleJsonRpc = async (request: McpJsonRpcRequest): Promise<McpJsonRpcResponse> => {
    const id = request.id ?? null;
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
        return {
          jsonrpc: "2.0",
          id,
          result: { tools: listTools() },
        };

      case "tools/call": {
        const params = request.params ?? {};
        const toolName = typeof params.name === "string" ? params.name : "";
        if (!toolName) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: "tools/call requires params.name" },
          };
        }
        const toolArgs =
          params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {};
        const result = await executeTool(toolName, toolArgs);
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
    listTools,
    executeTool,
    handleJsonRpc,
  };
}
