export const DESIGN_CATEGORIES = [
  "Social Media",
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
}

export interface DesignRecord {
  id: string;
  ownerId?: string | null;
  folderId?: string | null;
  name: string;
  category: DesignCategory;
  description: string;
  document: Record<string, unknown>;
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
