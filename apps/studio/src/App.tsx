import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { EditorScreen } from "./EditorScreen";
import { getBasePrefix, studioApi, withBasePath } from "./api";
import {
  DESIGN_CATEGORIES,
  type DesignCategory,
  type DesignRecord,
  type FolderRecord,
  type MeResponse,
  type StudioConfig,
} from "./types";

const icons: Record<DesignCategory, string> = {
  "Social Media": "▦",
  "YouTube Thumbnail": "▶",
  "Church Projector Slides": "▤",
  "Internal Presentation": "▥",
  Infoscreen: "▧",
  "Poster / Leaflet": "▨",
  "Monthly Newspaper": "▩",
};

const dimensions: Record<DesignCategory, [number, number]> = {
  "Social Media": [1080, 1080],
  "YouTube Thumbnail": [1280, 720],
  "Church Projector Slides": [1200, 1920],
  "Internal Presentation": [1920, 1080],
  Infoscreen: [2160, 3840],
  "Poster / Leaflet": [2480, 3508],
  "Monthly Newspaper": [3000, 4311],
};

function stripBasePath(pathname: string) {
  const base = getBasePrefix();
  if (base && pathname.startsWith(base)) {
    const rest = pathname.slice(base.length);
    return rest.startsWith("/") ? rest : `/${rest}`;
  }
  return pathname;
}

function navigate(path: string) {
  window.history.pushState({}, "", withBasePath(path));
  window.dispatchEvent(new PopStateEvent("popstate"));
}

type ProjectFilter = "all" | "shared" | "unfiled" | `folder:${string}`;

export function HomeScreen({
  projects,
  templates,
  folders = [],
  onCreate,
  onUseTemplate,
  onCreateFolder,
  onDeleteFolder,
  onMoveProject,
}: {
  projects: DesignRecord[];
  templates: DesignRecord[];
  folders?: FolderRecord[];
  onCreate: (category: DesignCategory, folderId?: string | null) => void;
  onUseTemplate: (template: DesignRecord) => void;
  onCreateFolder?: (name: string) => Promise<void> | void;
  onDeleteFolder?: (id: string) => Promise<void> | void;
  onMoveProject?: (projectId: string, folderId: string | null) => Promise<void> | void;
}) {
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  const activeFolderId = filter.startsWith("folder:") ? filter.slice("folder:".length) : null;

  const filteredProjects = useMemo(() => {
    if (filter === "all") return projects;
    if (filter === "shared") return projects.filter(project => project.isSharedWithMe);
    if (filter === "unfiled") {
      return projects.filter(project => !project.isSharedWithMe && !project.folderId);
    }
    return projects.filter(project => project.folderId === activeFolderId);
  }, [projects, filter, activeFolderId]);

  const sharedCount = useMemo(() => projects.filter(project => project.isSharedWithMe).length, [projects]);
  const unfiledCount = useMemo(
    () => projects.filter(project => !project.isSharedWithMe && !project.folderId).length,
    [projects],
  );

  const handleCreateFolder = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || !onCreateFolder) return;
    setCreatingFolder(true);
    try {
      await onCreateFolder(trimmed);
      setNewFolderName("");
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    if (!onDeleteFolder) return;
    await onDeleteFolder(folderId);
    if (filter === `folder:${folderId}`) {
      setFilter("all");
    }
  };

  return (
    <main className="content">
      <section className="hero">
        <div>
          <span className="eyebrow">Parish design workspace</span>
          <h1>What would you like to create?</h1>
          <p>Start from a format or reuse a shared parish template.</p>
        </div>
      </section>

      <section aria-labelledby="create-heading">
        <div className="section-heading">
          <div>
            <h2 id="create-heading">Create new</h2>
            <p>Ready-sized documents for every studio output.</p>
          </div>
        </div>
        <div className="category-grid">
          {DESIGN_CATEGORIES.map(category => (
            <button
              className="category-card"
              key={category}
              type="button"
              onClick={() => onCreate(category, activeFolderId)}
            >
              <span className="category-icon" aria-hidden="true">
                {icons[category]}
              </span>
              <strong>{category}</strong>
              <span>
                {dimensions[category][0]} × {dimensions[category][1]}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="recent-heading">
        <div className="section-heading">
          <div>
            <h2 id="recent-heading">Recent projects</h2>
            <p>Continue work where you left off or organize designs into folders.</p>
          </div>
          {onCreateFolder && (
            <form className="folder-create-form" onSubmit={handleCreateFolder}>
              <input
                aria-label="New folder name"
                disabled={creatingFolder}
                onChange={event => setNewFolderName(event.target.value)}
                placeholder="New folder name…"
                value={newFolderName}
              />
              <button disabled={creatingFolder || !newFolderName.trim()} type="submit">
                {creatingFolder ? "Adding…" : "+ Folder"}
              </button>
            </form>
          )}
        </div>

        {(folders.length > 0 || sharedCount > 0) && (
          <div aria-label="Project folders" className="folder-bar" role="group">
            <button
              className={`folder-pill ${filter === "all" ? "active" : ""}`}
              onClick={() => setFilter("all")}
              type="button"
            >
              All ({projects.length})
            </button>
            {sharedCount > 0 && (
              <button
                className={`folder-pill ${filter === "shared" ? "active" : ""}`}
                onClick={() => setFilter("shared")}
                type="button"
              >
                Shared with me ({sharedCount})
              </button>
            )}
            {folders.length > 0 && (
              <button
                className={`folder-pill ${filter === "unfiled" ? "active" : ""}`}
                onClick={() => setFilter("unfiled")}
                type="button"
              >
                Unfiled ({unfiledCount})
              </button>
            )}
            {folders.map(folder => {
              const count = projects.filter(project => project.folderId === folder.id).length;
              const isSelected = filter === `folder:${folder.id}`;
              return (
                <div className={`folder-pill-group ${isSelected ? "active" : ""}`} key={folder.id}>
                  <button
                    className="folder-pill-label"
                    onClick={() => setFilter(`folder:${folder.id}`)}
                    type="button"
                  >
                    {folder.name} ({count})
                  </button>
                  {onDeleteFolder && (
                    <button
                      aria-label={`Delete folder ${folder.name}`}
                      className="folder-pill-delete"
                      onClick={() => void handleDeleteFolder(folder.id)}
                      title="Delete folder"
                      type="button"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {filteredProjects.length ? (
          <div className="design-grid">
            {filteredProjects.slice(0, 12).map(project => (
              <div className="design-card-wrap" key={project.id}>
                <a className="design-card" href={withBasePath(`/editor/${project.id}`)}>
                  <div className="thumbnail">
                    {project.thumbnailUrl ? (
                      <img alt="" src={project.thumbnailUrl} />
                    ) : (
                      <span>{icons[project.category]}</span>
                    )}
                  </div>
                  <div className="card-title-row">
                    <strong>{project.name}</strong>
                    {project.isSharedWithMe && (
                      <span className="badge">Shared · {project.accessRole || "viewer"}</span>
                    )}
                  </div>
                  <span>{project.category}</span>
                </a>
                {onMoveProject && folders.length > 0 && !project.isSharedWithMe && (
                  <label className="card-folder-select">
                    <span className="sr-only">Folder for {project.name}</span>
                    <select
                      aria-label={`Move ${project.name} to folder`}
                      value={project.folderId || ""}
                      onChange={event =>
                        void onMoveProject(project.id, event.target.value ? event.target.value : null)
                      }
                    >
                      <option value="">Unfiled</option>
                      {folders.map(folder => (
                        <option key={folder.id} value={folder.id}>
                          {folder.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            {filter === "all"
              ? "No projects yet. Choose a format above to begin."
              : "No projects in this folder yet."}
          </div>
        )}
      </section>

      <section aria-labelledby="templates-heading">
        <div className="section-heading">
          <div>
            <h2 id="templates-heading">Template gallery</h2>
            <p>Parish-approved starting points for every kind of output.</p>
          </div>
        </div>
        <div className="design-grid template-grid">
          {templates.map(template => (
            <button
              className="design-card template-card"
              key={template.id}
              onClick={() => onUseTemplate(template)}
              type="button"
            >
              <div className="thumbnail">
                <span>{icons[template.category]}</span>
              </div>
              <div className="card-title-row">
                <strong>{template.name}</strong>
                <span className={template.isShared ? "badge" : "badge muted-badge"}>
                  {template.isShared ? "Shared" : "Private"}
                </span>
              </div>
              <span>{template.category}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const [path, setPath] = useState(() => stripBasePath(window.location.pathname));
  const [me, setMe] = useState<MeResponse & { user: NonNullable<MeResponse["user"]> }>();
  const [projects, setProjects] = useState<DesignRecord[]>([]);
  const [templates, setTemplates] = useState<DesignRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [config, setConfig] = useState<StudioConfig>({});

  useEffect(() => {
    const updatePath = () => setPath(stripBasePath(window.location.pathname));
    window.addEventListener("popstate", updatePath);
    return () => window.removeEventListener("popstate", updatePath);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    const [recent, gallery, folderList, studioConfig] = await Promise.all([
      studioApi.projects(),
      studioApi.templates(),
      studioApi.folders(),
      studioApi.config(),
    ]);
    setProjects(recent);
    setTemplates(gallery);
    setFolders(folderList);
    setConfig(studioConfig);
  }, []);

  useEffect(() => {
    studioApi
      .me()
      .then(async profile => {
        if (!profile.user) return;
        setMe({ ...profile, user: profile.user });
        await refreshWorkspace();
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Studio could not load"))
      .finally(() => setLoading(false));
  }, [refreshWorkspace]);

  // Handle share link redemption (/share/:token)
  const shareMatch = /^\/share\/([^/]+)$/.exec(path);
  useEffect(() => {
    if (!shareMatch || !me) return;
    const token = decodeURIComponent(shareMatch[1]);
    studioApi
      .acceptShareLink(token)
      .then(async accepted => {
        await refreshWorkspace();
        navigate(`/editor/${accepted.projectId}`);
      })
      .catch(cause => {
        setError(cause instanceof Error ? cause.message : "This share link is invalid or has expired.");
        navigate("/");
      });
  }, [shareMatch?.[1], me, refreshWorkspace]);

  const createProject = useCallback(async (category: DesignCategory, folderId?: string | null) => {
    try {
      const [width, height] = dimensions[category];
      const project = await studioApi.createProject({
        name: `Untitled ${category}`,
        category,
        folderId: folderId ?? null,
        document: { version: 1, width, height, category, layers: [] },
      });
      navigate(`/editor/${project.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create project");
    }
  }, []);

  const useTemplate = useCallback(async (template: DesignRecord) => {
    try {
      const project = await studioApi.useTemplate(template.id);
      navigate(`/editor/${project.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open template");
    }
  }, []);

  const createFolder = useCallback(async (name: string) => {
    try {
      const created = await studioApi.createFolder({ name });
      setFolders(current => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create folder");
    }
  }, []);

  const deleteFolder = useCallback(async (id: string) => {
    try {
      await studioApi.deleteFolder(id);
      setFolders(current => current.filter(folder => folder.id !== id));
      setProjects(current =>
        current.map(project => (project.folderId === id ? { ...project, folderId: null } : project)),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete folder");
    }
  }, []);

  const moveProject = useCallback(async (projectId: string, folderId: string | null) => {
    try {
      const updated = await studioApi.updateProject(projectId, { folderId });
      setProjects(current => current.map(project => (project.id === projectId ? updated : project)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not move project");
    }
  }, []);

  const logout = async () => {
    const result = await studioApi.logout();
    window.location.assign(result.redirectTo);
  };

  const editorMatch = /^\/editor\/([^/]+)$/.exec(path);
  if (editorMatch && me) {
    return (
      <EditorScreen
        config={config}
        currentUser={me.user}
        projectId={decodeURIComponent(editorMatch[1])}
        token={me.tokenBridge?.accessToken}
      />
    );
  }

  if (shareMatch && me) {
    return (
      <div className="app-shell">
        <main className="loading">Opening shared project…</main>
      </div>
    );
  }

  const loginHref = withBasePath(`/auth/login?returnTo=${encodeURIComponent(path || "/")}`);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href={withBasePath("/")}>
          <span className="brand-mark">P</span>
          Parish Studio
        </a>
        <nav aria-label="Main navigation">
          <a
            href={withBasePath("/")}
            onClick={event => {
              event.preventDefault();
              navigate("/");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Home
          </a>
          <a
            href={withBasePath("/#recent-heading")}
            onClick={event => {
              event.preventDefault();
              if (path !== "/") navigate("/");
              requestAnimationFrame(() =>
                document.getElementById("recent-heading")?.scrollIntoView({ behavior: "smooth" }),
              );
            }}
          >
            Projects
          </a>
          <a
            href={withBasePath("/#templates-heading")}
            onClick={event => {
              event.preventDefault();
              if (path !== "/") navigate("/");
              requestAnimationFrame(() =>
                document.getElementById("templates-heading")?.scrollIntoView({ behavior: "smooth" }),
              );
            }}
          >
            Templates
          </a>
        </nav>
        {me ? (
          <button className="profile-button" type="button" onClick={logout}>
            <span>{me.user.name}</span>
            Sign out
          </button>
        ) : (
          <a className="sign-in" href={loginHref}>
            Sign in
          </a>
        )}
      </header>
      {loading ? (
        <main className="loading">Loading studio…</main>
      ) : me ? (
        <>
          {error && <div className="global-error">{error}</div>}
          <HomeScreen
            folders={folders}
            projects={projects}
            templates={templates}
            onCreate={createProject}
            onCreateFolder={createFolder}
            onDeleteFolder={deleteFolder}
            onMoveProject={moveProject}
            onUseTemplate={useTemplate}
          />
        </>
      ) : (
        <main className="welcome">
          <span className="eyebrow">Secure parish workspace</span>
          <h1>Design once. Share everywhere.</h1>
          <p>
            Create social posts, slides, signage, print layouts and the monthly newspaper with a single
            sign-in.
          </p>
          <a className="primary-link" href={loginHref}>
            Continue with Tunnus
          </a>
          {error && <p className="error">{error}</p>}
        </main>
      )}
    </div>
  );
}
