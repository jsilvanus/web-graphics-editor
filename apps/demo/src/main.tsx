import { Component, StrictMode, useCallback, useState, type ErrorInfo, type ReactNode } from "react";
import { FillInPreviewContext } from "@jsilvanus/graphics-editor";
import { createRoot } from "react-dom/client";
import {
  GraphicsEditor,
  ThreeDWorkspace,
  createMediaLibraryClient,
  createBoxMesh,
  createSphereMesh,
  defaultGraphicsDocument,
  type Graphics3DWorld,
  type GraphicsAsset,
  type GraphicsDocument,
} from "@jsilvanus/graphics-editor";
import "./style.css";
import { ExportPng } from "./ExportPng";
import { fillInSample } from "./fillInSample";
import { demoMediaLibrary, unavailableDemoMediaLibrary, uploadDemoImage } from "./demoMediaLibrary";

declare global {
  interface Window {
    getWegraTunnusAccessToken?: () => string | undefined | Promise<string | undefined>;
  }
}

const MEDIA_LIBRARY_URL = import.meta.env.VITE_MEDIA_LIBRARY_URL ?? "";
const configuredMediaLibrary = MEDIA_LIBRARY_URL
  ? createMediaLibraryClient({
      baseUrl: MEDIA_LIBRARY_URL,
      getAccessToken: () => window.getWegraTunnusAccessToken?.(),
    })
  : demoMediaLibrary;
const forceOfflineLibrary = new URLSearchParams(window.location.search).get("media-library") === "offline";
const mediaLibrary = forceOfflineLibrary ? unavailableDemoMediaLibrary : configuredMediaLibrary;

const initialWorld: Graphics3DWorld = {
  id: "demo-world",
  name: "Demo 3D World",
  meshes: [
    createBoxMesh("box", 2, 2, 2, { position: [0, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }),
    createBoxMesh("box-2", 1.5, 1.5, 1.5, {
      position: [2.5, 0.75, -1],
      rotation: [0.2, 0.4, 0],
      scale: [1, 1, 1],
    }),
    {
      ...createSphereMesh("sphere", 0.8, 24, 12, {
        position: [-2.5, 0.8, 0.5],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      }),
      material: { smoothShading: true },
    },
  ],
  cameras: [
    {
      id: "main",
      name: "Main camera",
      position: [6, 4, 8],
      rotation: [-0.381, 0.608, 0.225],
      projection: "perspective",
      fov: 50,
    },
  ],
  lights: [
    { id: "ambient", type: "ambient", intensity: 0.6 },
    { id: "key", type: "directional", position: [4, 7, 5], intensity: 2 },
  ],
};
const demo3dAssets: GraphicsAsset[] = [
  {
    id: "demo-grid-texture",
    name: "Demo grid texture",
    type: "image" as const,
    mimeType: "image/svg+xml",
    url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Crect width='64' height='64' fill='%23e9e9e9'/%3E%3Cpath d='M0 0h64v64H0zM0 16h64M0 32h64M0 48h64M16 0v64M32 0v64M48 0v64' fill='none' stroke='%2388aaff' stroke-width='2'/%3E%3C/svg%3E",
  },
];

type Tab = "2d" | "3d";

const initialTab = (): Tab =>
  new URLSearchParams(window.location.search).get("editor") === "3d" ? "3d" : "2d";

/** Keeps one editor's crash from taking down the whole demo, and shows the error. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="demo-error" role="alert">
        <strong>This editor crashed.</strong>
        <pre>{this.state.error.stack ?? this.state.error.message}</pre>
        <button type="button" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    );
  }
}

function App() {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [document, setDocument] = useState<GraphicsDocument>(defaultGraphicsDocument);
  const [world, setWorld] = useState<Graphics3DWorld>(initialWorld);
  const [worldAssets, setWorldAssets] = useState(demo3dAssets);
  const [fillInValues, setFillInValues] = useState<Record<string, string>>({});
  const [previewValues, setPreviewValues] = useState(false);
  const [mediaLibraryAvailable, setMediaLibraryAvailable] = useState(true);
  const onMediaLibraryStatusChange = useCallback(
    (status: "loading" | "available" | "unavailable") => setMediaLibraryAvailable(status === "available"),
    [],
  );

  const selectTab = (next: Tab) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("editor", next);
    window.history.replaceState(null, "", url);
  };

  return (
    <main>
      <header>
        <h1>Web Graphics Editor</h1>
        <nav className="demo-tabs" aria-label="Editor">
          <button type="button" aria-pressed={tab === "2d"} onClick={() => selectTab("2d")}>
            2D editor
          </button>
          <button type="button" aria-pressed={tab === "3d"} onClick={() => selectTab("3d")}>
            3D workspace
          </button>
        </nav>
      </header>
      {tab === "2d" ? (
        <ErrorBoundary key="2d">
          <button type="button" className="demo-sample-button" onClick={() => setDocument(fillInSample)}>
            Load fill-in sample
          </button>
          <button type="button" aria-pressed={previewValues} onClick={() => setPreviewValues(on => !on)}>
            {previewValues ? "Show placeholders" : "Show fill-in values"}
          </button>
          <FillInPreviewContext.Provider value={{ enabled: previewValues, values: fillInValues }}>
            <GraphicsEditor
              document={document}
              enable3D
              mode={
                new URLSearchParams(window.location.search).get("mode") === "motion" ? "motion" : "design"
              }
              mediaLibrary={mediaLibrary}
              onMediaLibraryStatusChange={onMediaLibraryStatusChange}
              onUploadAsset={uploadDemoImage}
              backgroundRemovalUrl={import.meta.env.VITE_RENDER_URL ?? ""}
              onChange={setDocument}
            />
          </FillInPreviewContext.Provider>
          <ExportPng
            document={document}
            values={fillInValues}
            onValuesChange={setFillInValues}
            mediaLibrary={mediaLibrary}
            mediaLibraryAvailable={mediaLibraryAvailable}
          />
          <details>
            <summary>Document JSON</summary>
            <pre>{JSON.stringify(document, null, 2)}</pre>
          </details>
        </ErrorBoundary>
      ) : (
        <ErrorBoundary key="3d">
          <ThreeDWorkspace
            world={world}
            assets={worldAssets}
            onUploadAsset={async file => {
              const asset = await uploadDemoImage(file);
              setWorldAssets(current => [...current.filter(item => item.id !== asset.id), asset]);
              return asset;
            }}
            onChange={setWorld}
            className="demo-3d"
          />
          <details>
            <summary>3D world JSON</summary>
            <pre>{JSON.stringify(world, null, 2)}</pre>
          </details>
        </ErrorBoundary>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
