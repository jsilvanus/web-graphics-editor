import type {
  ActorVocabulary,
  DocumentHistory,
  DocumentProvenanceManifest,
  DocumentProvenanceSummary,
  LayerProvenanceEvent,
  LayerProvenanceSummary,
} from "@jsilvanus/graphics-editor";

export const DESIGN_CATEGORIES = [
  "Social Media",
  "YouTube Thumbnail",
  "Church Projector Slides",
  "Internal Presentation",
  "Infoscreen",
  "Poster / Leaflet",
  "Monthly Newspaper",
] as const;

export type DesignCategory = (typeof DESIGN_CATEGORIES)[number];

export type ProjectAccessRole = "owner" | "editor" | "viewer";

export interface StudioUser {
  id: string;
  name: string;
  email?: string;
  actorId?: string;
  actorPseudonym?: string;
}

export interface MeResponse {
  user: StudioUser | null;
  tokenBridge?: {
    accessToken: string;
    tokenType?: string;
    expiresAt?: number;
  };
}

export interface StudioConfig {
  renderServiceUrl?: string;
  valopankkiUrl?: string;
  piGatewayUrl?: string;
  sissiUrl?: string;
  sipsiUrl?: string;
  sieveUrl?: string;
  annoUrl?: string;
}

export type AiProviderId = "openai" | "copilot" | "claude" | "local";

export interface AiProviderClientConfig {
  id: AiProviderId;
  label: string;
  enabled: boolean;
  baseUrl: string;
  model: string;
  models: string[];
  protocol?: "ollama" | "openai";
  hasApiKey: boolean;
}

export interface AiClientConfig {
  defaultProvider: AiProviderId;
  allowUserProviderToggle: boolean;
  canConfigureAi: boolean;
  sttEnabled?: boolean;
  sttLanguage?: string;
  providers: Record<AiProviderId, AiProviderClientConfig>;
}

export interface AiProviderAdminUpdate {
  enabled?: boolean;
  baseUrl?: string;
  model?: string;
  models?: string[];
  protocol?: "ollama" | "openai";
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface AiAdminConfigUpdate {
  defaultProvider?: AiProviderId;
  allowUserProviderToggle?: boolean;
  providers?: Partial<Record<AiProviderId, AiProviderAdminUpdate>>;
}

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiToolCallRecord {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  result: unknown;
  isError?: boolean;
}

export interface AiExportArtifact {
  kind: "png" | "pdf" | "sissi" | "pigateway" | "sipsi";
  filename?: string;
  mimeType?: string;
  byteLength?: number;
  dataUrl?: string;
  url?: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface AiChatResponse {
  reply: string;
  provider: AiProviderId;
  model: string;
  toolCalls: AiToolCallRecord[];
  updatedProject?: DesignRecord;
  exports?: AiExportArtifact[];
}

export interface AiTranscribeRequest {
  audioBase64: string;
  mimeType?: string;
  filename?: string;
  language?: string;
  prompt?: string;
}

export interface AiTranscribeResponse {
  text: string;
  language: string;
}

export interface DesignRecord {
  id: string;
  ownerId?: string | null;
  folderId?: string | null;
  name: string;
  category: DesignCategory;
  description: string;
  document: Record<string, unknown>;
  history?: DocumentHistory | null;
  actors?: ActorVocabulary;
  thumbnailUrl?: string | null;
  revision?: number;
  accessRole?: ProjectAccessRole;
  isSharedWithMe?: boolean;
  isShared?: boolean;
  createdAt?: string;
  updatedAt: string;
}

export interface ProjectInput {
  name: string;
  category: DesignCategory;
  description?: string;
  document: Record<string, unknown>;
  folderId?: string | null;
}

export type ProjectUpdate = Partial<ProjectInput> & {
  expectedRevision?: number;
  clientId?: string;
  history?: DocumentHistory;
  actors?: ActorVocabulary;
};

export interface TemplateInput {
  name: string;
  category: DesignCategory;
  description?: string;
  document: Record<string, unknown>;
  isShared?: boolean;
}

export interface FolderRecord {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LayerProvenanceView {
  layerId: string;
  layerName?: string;
  layerType?: string;
  pageId?: string;
  deleted?: boolean;
  events: LayerProvenanceEvent[];
  summary: LayerProvenanceSummary;
}

export interface ProjectProvenanceResponse {
  projectId: string;
  revision: number;
  documentHash: string;
  actors: ActorVocabulary;
  summary: DocumentProvenanceSummary;
  layers: LayerProvenanceView[];
  history?: DocumentHistory;
  manifest?: DocumentProvenanceManifest;
}

export interface ReviewLayerProvenanceRequest {
  decision: "accept" | "reject";
  note?: string;
  revertToPrevious?: boolean;
  clientId?: string;
}

export interface ReviewLayerProvenanceResponse {
  event: LayerProvenanceEvent;
  summary: DocumentProvenanceSummary;
  layer: LayerProvenanceView | null;
  project?: DesignRecord;
}

export interface DesignVersion {
  id: string;
  designId: string;
  versionNumber: number;
  label: string | null;
  document: Record<string, unknown>;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface RestoreVersionResponse {
  project: DesignRecord;
  version: DesignVersion;
  restoredFrom: DesignVersion;
}

export interface CollaboratorPresence {
  userId: string;
  name: string;
  email?: string | null;
  role: ProjectAccessRole;
  color: string;
  activePageId?: string | null;
  selectedLayerId?: string | null;
  cursor?: { x: number; y: number } | null;
  lastSeen: string;
}

export interface ProjectCollaborator {
  projectId: string;
  userId: string;
  userName: string;
  userEmail: string | null;
  role: "editor" | "viewer";
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LayerProvenanceView {
  layerId: string;
  layerName?: string;
  layerType?: string;
  pageId?: string;
  deleted?: boolean;
  events: LayerProvenanceEvent[];
  summary: LayerProvenanceSummary;
}

export interface ProjectProvenanceResponse {
  projectId: string;
  revision: number;
  documentHash: string;
  actors: ActorVocabulary;
  summary: DocumentProvenanceSummary;
  layers: LayerProvenanceView[];
  history?: DocumentHistory;
  manifest?: DocumentProvenanceManifest;
}

export interface ReviewLayerProvenanceRequest {
  decision: "accept" | "reject";
  note?: string;
  revertToPrevious?: boolean;
  clientId?: string;
}

export interface ReviewLayerProvenanceResponse {
  event: LayerProvenanceEvent;
  summary: DocumentProvenanceSummary;
  layer: LayerProvenanceView | null;
  project?: DesignRecord;
}

export interface ProjectShareLink {
  id: string;
  projectId: string;
  token: string;
  role: "editor" | "viewer";
  url: string;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ProjectSharingInfo {
  accessRole: ProjectAccessRole;
  collaborators: ProjectCollaborator[];
  shareLinks: ProjectShareLink[];
}

export interface DesignComment {
  id: string;
  designId: string;
  parentId: string | null;
  authorId: string;
  authorName: string;
  body: string;
  pageId: string | null;
  layerId: string | null;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LayerProvenanceView {
  layerId: string;
  layerName?: string;
  layerType?: string;
  pageId?: string;
  deleted?: boolean;
  events: LayerProvenanceEvent[];
  summary: LayerProvenanceSummary;
}

export interface ProjectProvenanceResponse {
  projectId: string;
  revision: number;
  documentHash: string;
  actors: ActorVocabulary;
  summary: DocumentProvenanceSummary;
  layers: LayerProvenanceView[];
  history?: DocumentHistory;
  manifest?: DocumentProvenanceManifest;
}

export interface ReviewLayerProvenanceRequest {
  decision: "accept" | "reject";
  note?: string;
  revertToPrevious?: boolean;
  clientId?: string;
}

export interface ReviewLayerProvenanceResponse {
  event: LayerProvenanceEvent;
  summary: DocumentProvenanceSummary;
  layer: LayerProvenanceView | null;
  project?: DesignRecord;
}
