import { useCallback, useEffect, useState } from "react";
import { studioApi } from "./api";
import { DESIGN_CATEGORIES, type DesignCategory, type DesignRecord, type MeResponse } from "./types";

const icons: Record<DesignCategory, string> = {
  "Social Media": "▦",
  "Church Projector Slides": "▤",
  "Internal Presentation": "▥",
  Infoscreen: "▧",
  "Poster / Leaflet": "▨",
  "Monthly Newspaper": "▩",
};

const dimensions: Record<DesignCategory, [number, number]> = {
  "Social Media": [1080, 1080],
  "Church Projector Slides": [1920, 1080],
  "Internal Presentation": [1920, 1080],
  Infoscreen: [1080, 1920],
  "Poster / Leaflet": [794, 1123],
  "Monthly Newspaper": [1200, 1724],
};

function navigate(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function HomeScreen({
  projects,
  templates,
  onCreate,
  onUseTemplate,
}: {
  projects: DesignRecord[];
  templates: DesignRecord[];
  onCreate: (category: DesignCategory) => void;
  onUseTemplate: (template: DesignRecord) => void;
}) {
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
            <button className="category-card" key={category} type="button" onClick={() => onCreate(category)}>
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
            <p>Continue work where you left off.</p>
          </div>
        </div>
        {projects.length ? (
          <div className="design-grid">
            {projects.slice(0, 8).map(project => (
              <a className="design-card" href={`/editor/${project.id}`} key={project.id}>
                <div className="thumbnail">
                  {project.thumbnailUrl ? (
                    <img alt="" src={project.thumbnailUrl} />
                  ) : (
                    <span>{icons[project.category]}</span>
                  )}
                </div>
                <strong>{project.name}</strong>
                <span>{project.category}</span>
              </a>
            ))}
          </div>
        ) : (
          <div className="empty">No projects yet. Choose a format above to begin.</div>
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
              <strong>{template.name}</strong>
              <span>{template.category}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function EditorScreen({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<DesignRecord>();
  const [error, setError] = useState("");

  useEffect(() => {
    studioApi
      .project(projectId)
      .then(setProject)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load project"));
  }, [projectId]);

  return (
    <main className="editor-shell">
      <aside className="editor-rail">
        <a href="/" className="brand-link">
          Studio
        </a>
        <button type="button" className="tool active">
          Design
        </button>
        <button type="button" className="tool">
          Templates
        </button>
        <button type="button" className="tool">
          Assets
        </button>
      </aside>
      <section className="editor-stage">
        <header className="editor-toolbar">
          <strong>{project?.name || "Loading project…"}</strong>
          <span>{project?.category}</span>
        </header>
        <div className="canvas-placeholder">
          {error ? (
            <p className="error">{error}</p>
          ) : (
            <div>
              <span className="document-icon">{project ? icons[project.category] : "…"}</span>
              <h1>{project?.name || "Opening document"}</h1>
              <p>The editor canvas will be connected by the Wave 1 integration gate.</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [me, setMe] = useState<MeResponse & { user: NonNullable<MeResponse["user"]> }>();
  const [projects, setProjects] = useState<DesignRecord[]>([]);
  const [templates, setTemplates] = useState<DesignRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const updatePath = () => setPath(window.location.pathname);
    window.addEventListener("popstate", updatePath);
    return () => window.removeEventListener("popstate", updatePath);
  }, []);

  useEffect(() => {
    studioApi
      .me()
      .then(async profile => {
        if (!profile.user) return;
        setMe({ ...profile, user: profile.user });
        const [recent, gallery] = await Promise.all([studioApi.projects(), studioApi.templates()]);
        setProjects(recent);
        setTemplates(gallery);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Studio could not load"))
      .finally(() => setLoading(false));
  }, []);

  const createProject = useCallback(async (category: DesignCategory) => {
    try {
      const [width, height] = dimensions[category];
      const project = await studioApi.createProject({
        name: `Untitled ${category}`,
        category,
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

  const logout = async () => {
    const result = await studioApi.logout();
    window.location.assign(result.redirectTo);
  };

  const editorMatch = /^\/editor\/([^/]+)$/.exec(path);
  if (editorMatch && me) {
    return <EditorScreen projectId={decodeURIComponent(editorMatch[1])} />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/">
          <span className="brand-mark">P</span>
          Parish Studio
        </a>
        <nav aria-label="Main navigation">
          <a href="/">Home</a>
          <a href="/#recent-heading">Projects</a>
          <a href="/#templates-heading">Templates</a>
        </nav>
        {me ? (
          <button className="profile-button" type="button" onClick={logout}>
            <span>{me.user.name}</span>
            Sign out
          </button>
        ) : (
          <a className="sign-in" href="/auth/login?returnTo=/">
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
            projects={projects}
            templates={templates}
            onCreate={createProject}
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
          <a className="primary-link" href="/auth/login?returnTo=/">
            Continue with Tunnus
          </a>
          {error && <p className="error">{error}</p>}
        </main>
      )}
    </div>
  );
}
