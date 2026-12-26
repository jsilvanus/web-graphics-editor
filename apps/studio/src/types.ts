export const DESIGN_CATEGORIES = [
  "Social Media",
  "Church Projector Slides",
  "Internal Presentation",
  "Infoscreen",
  "Poster / Leaflet",
  "Monthly Newspaper",
] as const;

export type DesignCategory = (typeof DESIGN_CATEGORIES)[number];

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
  name: string;
  category: DesignCategory;
  description: string;
  document: Record<string, unknown>;
  thumbnailUrl?: string | null;
  isShared?: boolean;
  updatedAt: string;
}

export interface ProjectInput {
  name: string;
  category: DesignCategory;
  description?: string;
  document: Record<string, unknown>;
  folderId?: string | null;
}

export type ProjectUpdate = Partial<ProjectInput>;
