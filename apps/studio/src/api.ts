import type { DesignRecord, MeResponse, ProjectInput, ProjectUpdate, StudioConfig } from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const message = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(message.error || `Request failed (${response.status})`);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const studioApi = {
  me: () => request<MeResponse>("/api/me"),
  config: () => request<StudioConfig>("/api/config"),
  projects: () => request<{ projects: DesignRecord[] }>("/api/projects").then(result => result.projects),
  project: (id: string) => request<DesignRecord>(`/api/projects/${encodeURIComponent(id)}`),
  templates: () => request<{ templates: DesignRecord[] }>("/api/templates").then(result => result.templates),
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
  logout: () => request<{ redirectTo: string }>("/auth/logout", { method: "POST" }),
};
