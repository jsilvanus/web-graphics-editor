import type { EventItem, GraphicsDocument, Layer } from "../types";
import type { SissiPublishResult, SissiScreen } from "../connectors/sissi";
import type { PiGatewayTask } from "../connectors/pigraphics-client";
import type { SipsiUploadResult } from "../connectors/sipsi";

export const REDACTED_PII_PLACEHOLDER = "[REDACTED PERSONAL INFO]" as const;

export interface PersonalInfoMetadata {
  marked?: boolean;
  reason?: string;
  markedAt?: string;
  markedBy?: string;
  [key: string]: unknown;
}

export type PersonalInfoAwareLayer = Layer & {
  personalInfo?: PersonalInfoMetadata;
  runs?: unknown[];
};

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface McpTextContent {
  type: "text";
  text: string;
}

export interface McpToolCallResult {
  content: McpTextContent[];
  structuredContent?: unknown;
  isError?: boolean;
}

export interface McpJsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpJsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface McpJsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: McpJsonRpcError;
}

export interface McpTemplateSummary {
  id: string;
  name: string;
  category: string;
  description?: string;
  isShared?: boolean;
  document: GraphicsDocument;
}

export interface McpProjectRecord {
  id: string;
  name: string;
  category: string;
  description?: string;
  revision?: number;
  document: GraphicsDocument;
}

export interface McpExportArtifact {
  kind: "png" | "pdf" | "sissi" | "pigateway" | "sipsi";
  filename?: string;
  mimeType?: string;
  byteLength?: number;
  dataUrl?: string;
  url?: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface McpFetchEventsParams {
  from: string;
  to: string;
  source?: string;
  category?: string;
  venue?: string;
  includeAnno?: boolean;
}

export interface McpExportPngParams {
  projectId?: string;
  pageIndex?: number;
  format?: "png" | "jpeg" | "webp";
  quality?: number;
  scale?: number;
  dpi?: number;
  includeBase64?: boolean;
}

export interface McpExportPdfParams {
  projectId?: string;
  bleedMm?: number;
  colorProfile?: "rgb" | "cmyk";
  includeBase64?: boolean;
}

export interface McpExportSissiParams {
  projectId?: string;
  screenId: string;
  title?: string;
  mediaUrl?: string;
  kind?: "image" | "video";
  mode?: "replace" | "append";
  seconds?: number;
}

export interface McpPushPiGatewayParams {
  projectId?: string;
  useDate?: string;
  useRange?: { from: string; to: string };
  waitForCompletion?: boolean;
}

export interface McpPublishSipsiParams {
  projectId?: string;
  title?: string;
  description?: string;
  category?: string;
  bleedMm?: number;
  colorProfile?: "rgb" | "cmyk";
}

export interface McpExecutionContext {
  activeProjectId?: string;
  getProject(projectId?: string): Promise<McpProjectRecord | undefined>;
  saveProjectDocument(
    projectId: string,
    document: GraphicsDocument,
    meta?: { name?: string; category?: string },
  ): Promise<McpProjectRecord>;
  createProject(input: {
    name: string;
    category: string;
    description?: string;
    document: GraphicsDocument;
  }): Promise<McpProjectRecord>;
  listTemplates(filter?: { category?: string; query?: string }): Promise<McpTemplateSummary[]>;
  getTemplate(idOrName: string): Promise<McpTemplateSummary | undefined>;
  listSissiScreens?: () => Promise<SissiScreen[]>;
  fetchEvents?: (params: McpFetchEventsParams) => Promise<{
    events: EventItem[];
    annoEnriched?: boolean;
  }>;
  exportPng?: (
    project: McpProjectRecord,
    params: McpExportPngParams,
  ) => Promise<{
    filename: string;
    mimeType: string;
    byteLength: number;
    dataBase64?: string;
    artifact?: McpExportArtifact;
  }>;
  exportPdf?: (
    project: McpProjectRecord,
    params: McpExportPdfParams,
  ) => Promise<{
    filename: string;
    mimeType: string;
    byteLength: number;
    dataBase64?: string;
    artifact?: McpExportArtifact;
  }>;
  exportToSissi?: (
    project: McpProjectRecord,
    params: McpExportSissiParams,
  ) => Promise<{
    screenId: string;
    mediaUrl: string;
    result: SissiPublishResult;
    artifact?: McpExportArtifact;
  }>;
  pushToPiGateway?: (
    project: McpProjectRecord,
    params: McpPushPiGatewayParams,
  ) => Promise<{
    slideCount: number;
    task: PiGatewayTask;
    artifact?: McpExportArtifact;
  }>;
  publishToSipsi?: (
    project: McpProjectRecord,
    params: McpPublishSipsiParams,
  ) => Promise<{
    title: string;
    result: SipsiUploadResult;
    artifact?: McpExportArtifact;
  }>;
  onProjectUpdated?: (project: McpProjectRecord) => void;
  onExportArtifact?: (artifact: McpExportArtifact) => void;
}
