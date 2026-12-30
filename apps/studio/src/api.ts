import type {
  AiAdminConfigUpdate,
  AiChatMessage,
  AiChatResponse,
  AiClientConfig,
  AiProviderId,
  AiTranscribeRequest,
  AiTranscribeResponse,
  CollaboratorPresence,
  DesignComment,
  DesignRecord,
  DesignVersion,
  FolderRecord,
  MeResponse,
  ProjectCollaborator,
  ProjectInput,
  ProjectProvenanceResponse,
  ProjectShareLink,
  ProjectSharingInfo,
  ProjectUpdate,
  RestoreVersionResponse,
  ReviewLayerProvenanceRequest,
  ReviewLayerProvenanceResponse,
  StudioConfig,
  TemplateInput,
} from "./types";

export function getBasePrefix(): string {
  const raw = import.meta.env?.BASE_URL ?? "/";
  const trimmed = raw.replace(/\/+$/, "");
  if (trimmed && trimmed !== "/" && trimmed !== ".") {
    return trimmed;
  }
  if (typeof window !== "undefined") {
    const pathname = window.location.pathname.replace(/\/+$/, "");
    const routeMatch = /^(.*?)(?:\/(?:editor\/[^/]+|share\/[^/]+))?$/.exec(pathname);
    const prefix = routeMatch?.[1] ?? "";
    if (prefix && prefix !== "/") return prefix;
  }
  return "";
}

export function withBasePath(path: string): string {
  const prefix = getBasePrefix();
  if (!prefix) return path;
  return `${prefix}${path.startsWith("/") ? path : `/${path}`}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  latest?: DesignRecord;

  constructor(
    message: string,
    { status, code, latest }: { status: number; code?: string; latest?: DesignRecord },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.latest = latest;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(withBasePath(url), {
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({ error: response.statusText }))) as {
      error?: string;
      code?: string;
      latest?: DesignRecord;
    };
    throw new ApiError(payload.error || `Request failed (${response.status})`, {
      status: response.status,
      code: payload.code,
      latest: payload.latest,
    });
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const studioApi = {
  me: () => request<MeResponse>("/api/me"),
  config: () => request<StudioConfig>("/api/config"),
  projects: () => request<{ projects: DesignRecord[] }>("/api/projects").then(result => result.projects),
  project: (id: string) => request<DesignRecord>(`/api/projects/${encodeURIComponent(id)}`),
  templates: () => request<{ templates: DesignRecord[] }>("/api/templates").then(result => result.templates),
  createTemplate: (template: TemplateInput) =>
    request<DesignRecord>("/api/templates", {
      method: "POST",
      body: JSON.stringify(template),
    }),
  createProject: (project: ProjectInput) =>
    request<DesignRecord>("/api/projects", {
      method: "POST",
      body: JSON.stringify(project),
    }),
  updateProject: (id: string, project: ProjectUpdate) =>
    request<DesignRecord>(`/api/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(project),
    }),
  useTemplate: (id: string) =>
    request<DesignRecord>(`/api/templates/${encodeURIComponent(id)}/use`, {
      method: "POST",
    }),
  folders: () => request<{ folders: FolderRecord[] }>("/api/folders").then(result => result.folders),
  createFolder: (input: { name: string; parentId?: string | null }) =>
    request<FolderRecord>("/api/folders", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateFolder: (id: string, input: { name?: string; parentId?: string | null }) =>
    request<FolderRecord>(`/api/folders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteFolder: (id: string) =>
    request<void>(`/api/folders/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  versions: (projectId: string) =>
    request<{ versions: DesignVersion[] }>(`/api/projects/${encodeURIComponent(projectId)}/versions`).then(
      result => result.versions,
    ),
  createVersion: (projectId: string, input: { label?: string; document?: Record<string, unknown> }) =>
    request<DesignVersion>(`/api/projects/${encodeURIComponent(projectId)}/versions`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  restoreVersion: (projectId: string, versionId: string, clientId?: string) =>
    request<RestoreVersionResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/versions/${encodeURIComponent(versionId)}/restore`,
      {
        method: "POST",
        body: JSON.stringify({ clientId }),
      },
    ),
  sendPresence: (
    projectId: string,
    payload: {
      clientId: string;
      activePageId?: string | null;
      selectedLayerId?: string | null;
      status?: "active" | "leaving";
    },
  ) =>
    request<{ collaborators: CollaboratorPresence[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/presence`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ).then(result => result.collaborators),
  eventsUrl: (projectId: string, clientId: string) =>
    withBasePath(
      `/api/projects/${encodeURIComponent(projectId)}/events?clientId=${encodeURIComponent(clientId)}`,
    ),
  sharing: (projectId: string) =>
    request<ProjectSharingInfo>(`/api/projects/${encodeURIComponent(projectId)}/sharing`),
  addCollaborator: (
    projectId: string,
    input: { userId?: string; email?: string; name?: string; role: "editor" | "viewer" },
  ) =>
    request<ProjectCollaborator>(`/api/projects/${encodeURIComponent(projectId)}/collaborators`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  removeCollaborator: (projectId: string, collaboratorId: string) =>
    request<void>(
      `/api/projects/${encodeURIComponent(projectId)}/collaborators/${encodeURIComponent(collaboratorId)}`,
      { method: "DELETE" },
    ),
  createShareLink: (projectId: string, input: { role: "editor" | "viewer"; expiresAt?: string | null }) =>
    request<ProjectShareLink>(`/api/projects/${encodeURIComponent(projectId)}/share-links`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  revokeShareLink: (projectId: string, linkId: string) =>
    request<void>(
      `/api/projects/${encodeURIComponent(projectId)}/share-links/${encodeURIComponent(linkId)}`,
      {
        method: "DELETE",
      },
    ),
  acceptShareLink: (token: string) =>
    request<{ projectId: string; role: string; project: DesignRecord }>(
      `/api/share/${encodeURIComponent(token)}/accept`,
      { method: "POST" },
    ),
  comments: (projectId: string) =>
    request<{ comments: DesignComment[] }>(`/api/projects/${encodeURIComponent(projectId)}/comments`).then(
      result => result.comments,
    ),
  createComment: (
    projectId: string,
    input: { body: string; pageId?: string | null; layerId?: string | null; parentId?: string | null },
  ) =>
    request<DesignComment>(`/api/projects/${encodeURIComponent(projectId)}/comments`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateComment: (projectId: string, commentId: string, input: { resolved?: boolean; body?: string }) =>
    request<DesignComment>(
      `/api/projects/${encodeURIComponent(projectId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    ),
  deleteComment: (projectId: string, commentId: string) =>
    request<void>(
      `/api/projects/${encodeURIComponent(projectId)}/comments/${encodeURIComponent(commentId)}`,
      { method: "DELETE" },
    ),
  aiConfig: () => request<AiClientConfig>("/api/ai/config"),
  updateAdminAiConfig: (update: AiAdminConfigUpdate) =>
    request<AiClientConfig>("/api/admin/ai/config", {
      method: "PUT",
      body: JSON.stringify(update),
    }),
  aiChat: (input: {
    projectId?: string;
    messages: AiChatMessage[];
    provider?: AiProviderId;
    model?: string;
  }) =>
    request<AiChatResponse>("/api/ai/chat", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  transcribeAudio: (input: AiTranscribeRequest) =>
    request<AiTranscribeResponse>("/api/ai/transcribe", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  provenance: (
    projectId: string,
    opts?: { includeManifest?: boolean; includeHistory?: boolean; includeIdentities?: boolean },
  ) => {
    const params = new URLSearchParams();
    if (opts?.includeManifest) params.set("includeManifest", "true");
    if (opts?.includeHistory) params.set("includeHistory", "true");
    if (opts?.includeIdentities) params.set("includeIdentities", "true");
    const qs = params.toString();
    return request<ProjectProvenanceResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/provenance${qs ? `?${qs}` : ""}`,
    );
  },
  reviewLayerProvenance: (projectId: string, layerId: string, input: ReviewLayerProvenanceRequest) =>
    request<ReviewLayerProvenanceResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/provenance/${encodeURIComponent(layerId)}/review`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    ),
  resolveActors: (keys: string[]) => {
    const cleaned = keys.map(k => k.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      return Promise.resolve(
        {} as Record<string, { actorId: string; pseudonym: string; displayName: string }>,
      );
    }
    return request<{
      actors: Record<string, { actorId: string; pseudonym: string; displayName: string }>;
    }>(`/api/actors/resolve?keys=${encodeURIComponent(cleaned.join(","))}`).then(res => res.actors);
  },
  logout: () => request<{ redirectTo: string }>("/auth/logout", { method: "POST" }),
};
