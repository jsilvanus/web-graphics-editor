import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GraphicsEditorCanvas } from "./components/GraphicsEditorCanvas";
import { GraphicsEditorToolbar } from "./components/GraphicsEditorToolbar";
import { SceneTimelinePanel } from "./components/SceneTimeline";
import { CompositionTimelinePanel } from "./components/CompositionTimelinePanel";
import { WorldTimelinePanel } from "./components/WorldTimelinePanel";
import { LayerList } from "./components/LayerList";
import { LayerProperties } from "./components/properties/LayerProperties";
import { CompositionProperties } from "./components/properties/CompositionProperties";
import { Graphics3DViewInspector } from "./components/Graphics3DViewInspector";
import { ThreeDWorkspace } from "./ThreeDWorkspace";
import { createBoxMesh } from "./3d-primitives";
import { DEFAULT_CAMERA } from "./3d-workspace-camera";
import { AssetBrowserPanel } from "./components/studio/AssetBrowserPanel";
import { BrandKitPanel, MEDIA_LIBRARY_ASSET_DRAG_TYPE } from "./components/studio/BrandKitPanel";
import { DocumentSettingsPanel } from "./components/studio/DocumentSettingsPanel";
import {
  EventsPanel,
  type EventsPanelAnnoClient,
  type EventsPanelSieveClient,
  type EventServiceFields,
} from "./components/studio/EventsPanel";
import { PageStrip } from "./components/studio/PageStrip";
import { PresentationViewer } from "./components/studio/PresentationViewer";
import { TemplateLockBanner } from "./components/studio/TemplateLockBanner";
import { ViewportSwitcher } from "./components/studio/ViewportSwitcher";
import { TEXT_PAIRINGS, createTextPairingLayers, type TextPairingId } from "./components/studio/textPairings";
import { CanvasLayerStack } from "./components/canvas/CanvasLayerStack";
import { CanvasContextMenu, type CanvasContextMenuState } from "./components/canvas/CanvasContextMenu";
import { PHOTO_FRAME_PRESETS, createPhotoFrameLayer } from "./components/canvas/photoFrames";
import { isPersonalInfoLayer } from "./pii";
import { createQrLayer, generateQrDataUrl } from "./qr";
import { KEYFRAMES } from "./constants";
import { EDITOR_STYLES } from "./styles";
import { useCanvasInteraction } from "./hooks/useCanvasInteraction";
import { useCanvasViewport } from "./hooks/useCanvasViewport";
import { useEditorHistory, type DocumentCommand } from "./hooks/useEditorHistory";
import { upsertActor } from "./provenance";
import { useEditorSelection } from "./hooks/useEditorSelection";
import { useEditorTransaction } from "./hooks/useEditorTransaction";
import { useEditorKeyboard } from "./hooks/useEditorKeyboard";
import { useLayerOperations } from "./hooks/useLayerOperations";
import { useLayerCommands } from "./hooks/useLayerCommands";
import {
  useGraphicsEditorTimeline,
  createDefaultTimeline,
  withDefaultTimeline,
} from "./hooks/useGraphicsEditorTimeline";
import { useTimelinePlayback } from "./hooks/useTimelinePlayback";
import { useAnimatedLayers } from "./hooks/useAnimatedLayers";
import { useAnimatedLayerEditing } from "./hooks/useAnimatedLayerEditing";
import { useEditorDrawing } from "./hooks/useEditorDrawing";
import { useProjectAssets } from "./hooks/useProjectAssets";
import {
  isMediaLibraryAsset,
  type MediaLibraryAsset,
  type MediaLibraryBrandKit,
  type MediaLibraryStatus,
} from "./media-library";
import { use3DViews } from "./hooks/use3DViews";
import { useWegraIO } from "./hooks/useWegraIO";
import { timelineDuration } from "./timeline";
import { deserializeGraphicsDocument, serializeGraphicsDocument } from "./serialization";
import { groupLayers, ungroupLayer } from "./document/operations";
import { composeDocumentAtTime } from "./compositor";
import { evaluateCompositionAtTime } from "./composition-evaluator";
import { enterCompositionPath, exitCompositionPath } from "./composition-navigation";
import { activePageLayers, documentPages, updatePageNotes } from "./pages";
import { viewportOverride } from "./presentation";
import { DOCUMENT_PRESETS } from "./presets";
import { canDeleteLayer, canStyleLayer, canTransformLayer, isLayerTemplateLocked } from "./template-lock";
import { reflowDocumentViewports } from "./viewport-reflow";
import { deriveInitialWorkspaceMode, workspaceModeFlags, workspaceModeFromFlags } from "./workspace-mode";
import type {
  GraphicsAsset,
  GraphicsEditorProps,
  GraphicsDocument,
  ImageCrop,
  Layer,
  LayerType,
  PersonalInfoCategory,
  PhotoFramePreset,
  TextRun,
  Viewport,
  WorkspaceMode,
} from "./types";
import type { WorldHistory } from "./history/worldOperations";

function elementLayer(type: LayerType): Layer {
  const id = `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (type === "text")
    return {
      id,
      type,
      x: 160,
      y: 300,
      width: 1600,
      height: 180,
      text: "Text",
      style: { "font-size": "92px", "font-weight": 700, color: "#fff", "text-align": "center" },
    };
  if (type === "image") return { id, type, x: 460, y: 300, width: 1000, height: 500 };
  if (type === "line")
    return {
      id,
      type,
      x: 660,
      y: 500,
      width: 600,
      height: 0,
      style: { stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round" },
      path: "M 0 0 L 600 0",
    };
  if (type === "path")
    return {
      id,
      type,
      x: 660,
      y: 400,
      width: 600,
      height: 300,
      pathCommands: [
        { type: "M", x: 0, y: 0 },
        { type: "L", x: 300, y: 0 },
        { type: "L", x: 600, y: 300 },
      ],
      style: {
        fill: "none",
        stroke: "#fff",
        "stroke-width": 4,
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      },
    };
  return {
    id,
    type,
    x: 460,
    y: 300,
    width: 1000,
    height: type === "ellipse" ? 440 : 500,
    style: { background: type === "ellipse" ? "#fff" : "#111" },
  };
}

function reconcileCompositionMembership(
  current: GraphicsDocument,
  next: GraphicsDocument,
  compositionId: string | undefined,
): GraphicsDocument {
  if (!compositionId) return next;
  const composition = current.compositions?.find(item => item.id === compositionId);
  if (!composition) return next;
  const previousMembers = new Set(composition.layerIds);
  const previousLayers = new Map(current.layers.map(layer => [layer.id, layer]));
  const nextLayers = new Map(next.layers.map(layer => [layer.id, layer]));
  const members = composition.layerIds.filter(id => {
    const layer = nextLayers.get(id);
    return Boolean(layer && !layer.parentId);
  });
  for (const layer of next.layers) {
    if (layer.parentId || members.includes(layer.id)) continue;
    const previous = previousLayers.get(layer.id);
    const wasAdded = !previous;
    const wasUngrouped = previous?.parentId !== undefined && previousMembers.has(previous.parentId);
    if (wasAdded || wasUngrouped) members.push(layer.id);
  }
  return {
    ...next,
    compositions: (next.compositions ?? []).map(item =>
      item.id === compositionId ? { ...item, layerIds: [...new Set(members)] } : item,
    ),
  };
}

function projectDocumentForPage(doc: GraphicsDocument, pageId: string | undefined): GraphicsDocument {
  if (!doc.pages?.length) return doc;
  const page = (pageId ? doc.pages.find(item => item.id === pageId) : undefined) ?? doc.pages[0];
  if (!page) return doc;
  return {
    ...doc,
    layers: [...activePageLayers(doc, page.id)],
    width: page.width ?? doc.width,
    height: page.height ?? doc.height,
    background: page.background ?? doc.background,
  };
}

function mergeActivePageDocument(
  currentRaw: GraphicsDocument,
  nextProjected: GraphicsDocument,
  pageId: string | undefined,
): GraphicsDocument {
  if (!currentRaw.pages?.length) return nextProjected;
  if (nextProjected.pages !== currentRaw.pages) return nextProjected;
  const target =
    (pageId ? currentRaw.pages.find(item => item.id === pageId) : undefined) ?? currentRaw.pages[0];
  if (!target) return nextProjected;
  return {
    ...nextProjected,
    pages: currentRaw.pages.map(page =>
      page.id === target.id ? { ...page, layers: nextProjected.layers } : page,
    ),
  };
}

function applyServiceFieldsToLayers(layers: Layer[], fields: EventServiceFields): Layer[] {
  const time = [fields.time, fields.endTime].filter(Boolean).join("–");
  const values: Record<string, string> = {
    title: fields.title,
    date: fields.date,
    time,
    venue: fields.venue ?? "",
    description: fields.description ?? "",
    holydayname: fields.holyDayName ?? "",
    holyday: fields.holyDayName ?? "",
    sunday: fields.holyDayName ?? "",
    liturgicalcolor: fields.liturgicalColor ?? "",
    hymns: fields.hymns.join(", "),
    readings: fields.readings.join(", "),
    psalms: fields.psalms.join(", "),
  };
  let matched = false;
  const updated = layers.map(layer => {
    if (layer.type !== "text") return layer;
    const key = (layer.binding ?? layer.id).toLowerCase();
    if (!(key in values)) return layer;
    matched = true;
    return { ...layer, text: values[key] };
  });
  if (matched) return updated;

  const lines = [
    fields.holyDayName,
    fields.title,
    [fields.date, time, fields.venue].filter(Boolean).join(" · "),
    fields.hymns.length ? `Virret: ${fields.hymns.join(", ")}` : undefined,
    fields.readings.length ? `Tekstikohdat: ${fields.readings.join(", ")}` : undefined,
    fields.description,
  ].filter(Boolean);

  return [
    ...layers,
    {
      id: `service-slide-${Date.now()}`,
      name: fields.title || "Service slide",
      type: "text",
      x: 120,
      y: 120,
      width: 1200,
      height: 520,
      text: lines.join("\n"),
      style: { "font-size": "36px", "font-weight": 600, color: "#111" },
    },
  ];
}

export function GraphicsEditor({
  document: initialDocument,
  mode = "motion",
  workspaceMode: controlledWorkspaceMode,
  onWorkspaceModeChange,
  allow3DModes = true,
  assets = [],
  mediaLibrary,
  sieveClient,
  annoClient,
  onMediaLibraryStatusChange,
  onUploadAsset,
  backgroundRemovalUrl,
  enable3D = false,
  actor,
  initialHistory,
  initialActors,
  onHistoryChange,
  onChange,
}: GraphicsEditorProps & {
  sieveClient?: EventsPanelSieveClient;
  annoClient?: EventsPanelAnnoClient;
}) {
  const [internalWorkspaceMode, setInternalWorkspaceMode] = useState<WorkspaceMode>(() =>
    deriveInitialWorkspaceMode(initialDocument, { mode, enable3D }),
  );
  useEffect(() => {
    if (controlledWorkspaceMode !== undefined) return;
    setInternalWorkspaceMode(current => {
      const flags = workspaceModeFlags(current);
      const nextTimeline = mode === "motion";
      const next3D = enable3D ? true : flags.is3D;
      const next = workspaceModeFromFlags(allow3DModes ? next3D : false, nextTimeline);
      return next === current ? current : next;
    });
  }, [controlledWorkspaceMode, mode, enable3D, allow3DModes]);

  const resolvedWorkspaceMode = controlledWorkspaceMode ?? internalWorkspaceMode;
  const { is3D: rawIs3D, hasTimeline: showMotionControls } = workspaceModeFlags(resolvedWorkspaceMode);
  const show3DControls = allow3DModes && rawIs3D;
  const handleWorkspaceModeChange = useCallback(
    (nextMode: WorkspaceMode) => {
      if (!allow3DModes && workspaceModeFlags(nextMode).is3D) return;
      if (controlledWorkspaceMode === undefined) {
        setInternalWorkspaceMode(nextMode);
      }
      onWorkspaceModeChange?.(nextMode);
    },
    [allow3DModes, controlledWorkspaceMode, onWorkspaceModeChange],
  );
  const [editingWorldId, setEditingWorldId] = useState<string | null>(null);
  const worldIdAliasRef = useRef(new Map<string, string>());
  const resolvedActor = useMemo(
    () => upsertActor(initialActors, actor ?? { type: "human", source: "ui", name: "Local User" }),
    [initialActors, actor],
  );
  const actorsRef = useRef(resolvedActor.vocabulary);
  actorsRef.current = resolvedActor.vocabulary;
  const {
    document: rawDocument,
    setDocument: rawSetDocument,
    commitFrom: rawCommitFrom,
    getDocument: rawGetDocument,
    executeCommand: rawExecuteCommand,
    undo,
    redo,
    canUndo,
    canRedo,
    resetHistory,
    history,
  } = useEditorHistory(withDefaultTimeline(initialDocument), {
    initialHistory,
    defaultActorId: resolvedActor.actorId,
    defaultActor: actor ?? { type: "human", source: "ui", name: "Local User" },
    onHistoryChange: nextHistory => onHistoryChange?.(nextHistory, actorsRef.current),
  });
  const [activePageId, setActivePageId] = useState<string | undefined>(() => initialDocument.pages?.[0]?.id);
  const [presenting, setPresenting] = useState(false);
  const [activeViewportId, setActiveViewportId] = useState<string>("");
  const [selectedViewportIds, setSelectedViewportIds] = useState<string[]>([]);
  const [presetToAdd, setPresetToAdd] = useState<string>("ig-portrait");
  const activePage = rawDocument.pages?.length
    ? ((activePageId ? rawDocument.pages.find(page => page.id === activePageId) : undefined) ??
      rawDocument.pages[0])
    : undefined;
  const resolvedActivePageId = activePage?.id;
  const document = useMemo(
    () => projectDocumentForPage(rawDocument, resolvedActivePageId),
    [rawDocument, resolvedActivePageId],
  );
  const getDocument = useCallback(
    () => projectDocumentForPage(rawGetDocument(), resolvedActivePageId),
    [rawGetDocument, resolvedActivePageId],
  );
  const setDocument = useCallback(
    (next: GraphicsDocument | ((current: GraphicsDocument) => GraphicsDocument), recordHistory = true) => {
      rawSetDocument(currentRaw => {
        const currentProjected = projectDocumentForPage(currentRaw, resolvedActivePageId);
        const resolvedProjected = typeof next === "function" ? next(currentProjected) : next;
        return mergeActivePageDocument(currentRaw, resolvedProjected, resolvedActivePageId);
      }, recordHistory);
    },
    [rawSetDocument, resolvedActivePageId],
  );
  const executeCommand = useCallback(
    (command: DocumentCommand) => {
      const currentRaw = rawGetDocument();
      const merged = mergeActivePageDocument(currentRaw, command.document, resolvedActivePageId);
      return rawExecuteCommand({ ...command, document: merged });
    },
    [rawExecuteCommand, rawGetDocument, resolvedActivePageId],
  );
  const commitFrom = useCallback(
    (beforeProjected: GraphicsDocument) => {
      const currentRaw = rawGetDocument();
      const beforeRaw = mergeActivePageDocument(currentRaw, beforeProjected, resolvedActivePageId);
      rawCommitFrom(beforeRaw);
    },
    [rawCommitFrom, rawGetDocument, resolvedActivePageId],
  );
  const transientDocumentChange = useCallback(
    (next: GraphicsDocument) => setDocument(next, false),
    [setDocument],
  );
  useEditorKeyboard(undo, redo);
  const [compositionPath, setCompositionPath] = useState<string[]>([]);
  const [leftRailTab, setLeftRailTab] = useState<
    "brand" | "photos" | "elements" | "events" | "platforms" | "settings"
  >("brand");
  const [leftRailOpen, setLeftRailOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [brandKit, setBrandKit] = useState<MediaLibraryBrandKit | null>(null);
  const [unavailableBrandFonts, setUnavailableBrandFonts] = useState<ReadonlySet<string>>(new Set());
  const [compositionTime, setCompositionTime] = useState(0);
  const activeCompositionId = compositionPath[compositionPath.length - 1];
  const activeComposition = activeCompositionId
    ? document.compositions?.find(c => c.id === activeCompositionId)
    : undefined;
  const editorLayers = activeComposition
    ? document.layers.filter(layer => activeComposition.layerIds.includes(layer.id))
    : document.layers;
  const initialDocumentRef = useRef(initialDocument);
  const { selectedIds, primaryId, select, clear } = useEditorSelection(document.layers[0]?.id ?? null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable=true]")) return;
      if (!selectedIds.size || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "[", "]"].includes(event.key)) return;
      const step = event.shiftKey ? 10 : 1;
      const ids = new Set(selectedIds);
      const editableIds = activeCompositionId ? new Set(activeComposition?.layerIds ?? []) : ids;
      const next = {
        ...document,
        layers: document.layers.map(layer => {
          if (!ids.has(layer.id) || (activeCompositionId && !editableIds.has(layer.id))) return layer;
          if (!canTransformLayer(layer, mode)) return layer;
          if (event.key === "ArrowLeft") return { ...layer, x: layer.x - step };
          if (event.key === "ArrowRight") return { ...layer, x: layer.x + step };
          if (event.key === "ArrowUp") return { ...layer, y: layer.y - step };
          if (event.key === "ArrowDown") return { ...layer, y: layer.y + step };
          const delta = event.key === "[" ? -15 : 15;
          return { ...layer, rotation: (layer.rotation ?? 0) + delta };
        }),
      };
      event.preventDefault();
      setDocument(next, true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [document, selectedIds, setDocument]);
  const [grid, setGrid] = useState(false),
    [safe, setSafe] = useState(false),
    [aspectLock, setAspectLock] = useState(true),
    [assetPicker, setAssetPicker] = useState(false);
  const [styleClipboard, setStyleClipboard] = useState<Record<string, string | number> | null>(null);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  const [croppingLayerId, setCroppingLayerId] = useState<string | null>(null);
  const cropBeforeDocRef = useRef<GraphicsDocument | null>(null);
  const [qrInputUrl, setQrInputUrl] = useState("https://riihimaenseurakunta.fi");
  const artboardRef = useRef<HTMLDivElement>(null);
  const marqueeRef = useRef<{
    x: number;
    y: number;
    startX: number;
    startY: number;
    additive: boolean;
  } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; width: number; height: number } | null>(
    null,
  );
  const viewport = useCanvasViewport(document.width, document.height);
  const canvasPoint = useCallback(
    (event: { clientX: number; clientY: number }) => {
      const rect = artboardRef.current?.getBoundingClientRect();
      if (!rect) return null;
      return {
        x: (event.clientX - rect.left) / viewport.viewport.zoom,
        y: (event.clientY - rect.top) / viewport.viewport.zoom,
      };
    },
    [viewport.viewport.zoom],
  );
  const {
    timeline,
    seek,
    changeTimeline,
    context,
    enterWorld,
    exitWorld,
    world,
    worldTimeline,
    worldCurrentTime,
    updateWorldTimeline,
  } = useGraphicsEditorTimeline(document, executeCommand, transientDocumentChange);
  const [playing, setPlaying] = useState(false);
  const [compositionPlaying, setCompositionPlaying] = useState(false);
  useEffect(() => {
    if (!showMotionControls) {
      setPlaying(false);
      setCompositionPlaying(false);
    }
  }, [showMotionControls]);
  useEffect(() => {
    if (!show3DControls) {
      setEditingWorldId(null);
      if (context.kind === "world") exitWorld();
    }
  }, [show3DControls, context.kind, exitWorld]);
  const [mediaAssets, setMediaAssets] = useState<GraphicsAsset[]>([]);
  const [mediaLibraryStatus, setMediaLibraryStatus] = useState<MediaLibraryStatus>(
    mediaLibrary ? "loading" : "available",
  );
  const mediaLibraryStatusCallbackRef = useRef(onMediaLibraryStatusChange);
  mediaLibraryStatusCallbackRef.current = onMediaLibraryStatusChange;
  useEffect(() => {
    if (!mediaLibrary) {
      setMediaLibraryStatus("available");
      return;
    }
    let active = true;
    setMediaLibraryStatus("loading");
    mediaLibraryStatusCallbackRef.current?.("loading");
    mediaLibrary
      .listAssets({ limit: 100 })
      .then(page => {
        if (!active) return;
        setMediaAssets(page.items.map(mediaLibrary.toGraphicsAsset));
        setMediaLibraryStatus("available");
        mediaLibraryStatusCallbackRef.current?.("available");
      })
      .catch(() => {
        if (!active) return;
        setMediaAssets([]);
        setMediaLibraryStatus("unavailable");
        mediaLibraryStatusCallbackRef.current?.("unavailable");
      });
    return () => {
      active = false;
    };
  }, [mediaLibrary]);
  useEffect(() => {
    const links: HTMLLinkElement[] = [];
    const removers: Array<() => void> = [];
    setUnavailableBrandFonts(new Set());
    for (const font of brandKit?.fonts ?? []) {
      if (!font.cssUrl) continue;
      let url: URL;
      try {
        url = new URL(font.cssUrl);
      } catch {
        setUnavailableBrandFonts(previous => new Set(previous).add(font.family));
        continue;
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        setUnavailableBrandFonts(previous => new Set(previous).add(font.family));
        continue;
      }
      const link = globalThis.document.createElement("link");
      link.rel = "stylesheet";
      link.href = url.href;
      const onError = () => setUnavailableBrandFonts(previous => new Set(previous).add(font.family));
      const onLoad = () =>
        setUnavailableBrandFonts(previous => {
          if (!previous.has(font.family)) return previous;
          const next = new Set(previous);
          next.delete(font.family);
          return next;
        });
      link.addEventListener("error", onError);
      link.addEventListener("load", onLoad);
      globalThis.document.head.append(link);
      links.push(link);
      removers.push(() => {
        link.removeEventListener("error", onError);
        link.removeEventListener("load", onLoad);
      });
    }
    return () => {
      removers.forEach(remove => remove());
      links.forEach(link => link.remove());
    };
  }, [brandKit]);
  useEffect(() => {
    if (!mediaLibrary) {
      setBrandKit(null);
      return;
    }
    let active = true;
    mediaLibrary
      .getBrandKit()
      .then(kit => {
        if (active) setBrandKit(kit);
      })
      .catch(() => {
        if (active) setBrandKit(null);
      });
    return () => {
      active = false;
    };
  }, [mediaLibrary]);
  const projectAssets = useProjectAssets(document, [...assets, ...mediaAssets]);
  const newDocument = useCallback(() => {
    if (!window.confirm("Create a new graphics document? Unsaved changes will be lost.")) return;
    const next: GraphicsDocument = { ...defaultGraphicsDocument, layers: [] };
    resetHistory(next);
    clear();
    viewport.fit();
  }, [resetHistory, clear, viewport]);
  const exportJson = useCallback(() => {
    const blob = new Blob([serializeGraphicsDocument({ ...document, timeline })], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement("a");
    a.href = url;
    a.download = "graphics.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }, [document, timeline]);
  const importJson = useCallback(
    async (file: File) => {
      try {
        const imported = deserializeGraphicsDocument(await file.text());
        resetHistory(withDefaultTimeline(imported));
        clear();
        viewport.fit();
      } catch (error) {
        console.error("Failed to open JSON document", error);
        window.alert("Could not open this graphics JSON document.");
      }
    },
    [resetHistory, clear, viewport],
  );
  const commit = useCallback(
    (next: GraphicsDocument) =>
      setDocument(reconcileCompositionMembership(getDocument(), next, activeCompositionId), true),
    [activeCompositionId, getDocument, setDocument],
  );
  const transientChange = transientDocumentChange;
  const transaction = useEditorTransaction(getDocument, commitFrom);
  const { updateLayer, updateStyle } = useLayerOperations(executeCommand, getDocument);
  const commands = useLayerCommands(
    document,
    executeCommand,
    selectedIds,
    primaryId,
    select,
    clear,
    getDocument,
  );
  const duplicateLayers = useCallback(
    (ids: Set<string>, offset: { x: number; y: number } = { x: 30, y: 30 }) => {
      const current = getDocument();
      const allowedIds = new Set(
        [...ids].filter(id => {
          const layer = current.layers.find(item => item.id === id);
          return layer ? !isLayerTemplateLocked(layer, mode) : false;
        }),
      );
      if (!allowedIds.size) return [];
      if (!activeCompositionId) return commands.duplicate(allowedIds, offset);
      const copies = current.layers
        .filter(layer => allowedIds.has(layer.id))
        .map(layer => ({
          ...layer,
          id: `${layer.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          x: layer.x + offset.x,
          y: layer.y + offset.y,
          style: layer.style ? { ...layer.style } : undefined,
          pathCommands: layer.pathCommands?.map(command => ({ ...command })),
          nodes: layer.nodes?.map(node => ({
            ...node,
            handleIn: node.handleIn && { ...node.handleIn },
            handleOut: node.handleOut && { ...node.handleOut },
          })),
        }));
      const next = { ...current, layers: [...current.layers, ...copies] };
      setDocument(reconcileCompositionMembership(current, next, activeCompositionId), true);
      return copies.map(layer => layer.id);
    },
    [activeCompositionId, commands, getDocument, mode, setDocument],
  );
  const removeLayers = useCallback(
    (ids: Set<string>) => {
      const current = getDocument();
      const allowedIds = new Set(
        [...ids].filter(id => {
          const layer = current.layers.find(item => item.id === id);
          return layer ? canDeleteLayer(layer, mode) : false;
        }),
      );
      if (!allowedIds.size) return;
      if (!activeCompositionId) {
        commands.remove(allowedIds);
        return;
      }
      const next: GraphicsDocument = {
        ...current,
        layers: current.layers
          .filter(layer => !allowedIds.has(layer.id))
          .map(layer => ({
            ...layer,
            children: layer.children?.filter(id => !allowedIds.has(id)),
            parentId: layer.parentId && allowedIds.has(layer.parentId) ? undefined : layer.parentId,
          })),
      };
      setDocument(reconcileCompositionMembership(current, next, activeCompositionId), true);
    },
    [activeCompositionId, commands, getDocument, mode, setDocument],
  );
  const groupActiveLayers = useCallback(() => {
    if (!activeCompositionId) return commands.group(selectedIds);
    const current = getDocument();
    const result = groupLayers(current, selectedIds);
    if (!result.groupId) return "";
    setDocument(reconcileCompositionMembership(current, result.document, activeCompositionId), true);
    return result.groupId;
  }, [activeCompositionId, commands, getDocument, selectedIds, setDocument]);
  const ungroupActiveLayer = useCallback(
    (id: string) => {
      if (!activeCompositionId) {
        commands.ungroup(id);
        return;
      }
      const current = getDocument();
      setDocument(
        reconcileCompositionMembership(current, ungroupLayer(current, id), activeCompositionId),
        false,
      );
    },
    [activeCompositionId, commands, getDocument, setDocument],
  );
  const interaction = useCanvasInteraction(
    document,
    artboardRef,
    grid,
    aspectLock,
    transientChange,
    selectedIds,
    activeCompositionId ? compositionTime : timeline.currentTime,
  );
  const drawing = useEditorDrawing(document, commit, select, clear);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable=true]")) return;
      if ((event.key === "Delete" || event.key === "Backspace") && selectedIds.size) {
        event.preventDefault();
        removeLayers(selectedIds);
        clear();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d" && selectedIds.size) {
        event.preventDefault();
        const copies = duplicateLayers(selectedIds);
        if (copies[0]) select(copies[0]);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
        event.preventDefault();
        const selectable = editorLayers.filter(layer => !layer.locked && layer.visible !== false);
        selectable.forEach((layer, idx) => select(layer.id, idx > 0));
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g") {
        event.preventDefault();
        if (event.shiftKey) {
          if (primaryId) ungroupActiveLayer(primaryId);
        } else if (selectedIds.size >= 2) {
          const id = groupActiveLayers();
          if (id) select(id);
        }
        return;
      }
      if (event.key === "Enter" && drawing.drawingRef.current) {
        event.preventDefault();
        drawing.finishDrawing();
        return;
      }
      if (event.key === "Escape") {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (drawing.activeTool !== "select" || drawing.drawingRef.current) {
          drawing.resetTool("select");
          return;
        }
        if (marqueeRef.current) {
          setMarquee(null);
          marqueeRef.current = null;
          return;
        }
        if (selectedIds.size) clear();
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "v") {
        drawing.resetTool("select");
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        viewport.fit();
        return;
      }
      if (event.key === "1") {
        event.preventDefault();
        viewport.setZoom(1);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && (event.key === "+" || event.key === "=")) {
        event.preventDefault();
        viewport.zoomIn();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "-") {
        event.preventDefault();
        viewport.zoomOut();
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    clear,
    contextMenu,
    drawing,
    duplicateLayers,
    editorLayers,
    groupActiveLayers,
    primaryId,
    removeLayers,
    select,
    selectedIds,
    ungroupActiveLayer,
    viewport,
  ]);
  const { add3DView, update3DView } = use3DViews(document, commit, select);
  const [worldHistories, setWorldHistories] = useState<WorldHistory[]>(
    document.worldHistories ?? (document.worlds3d ?? []).map(world => ({ worldId: world.id, entries: [] })),
  );
  const { saveWegra, openWegra } = useWegraIO(
    document,
    timeline,
    history,
    resetHistory,
    clear,
    actorsRef.current,
    worldHistories,
    histories => {
      setWorldHistories(histories);
      setDocument(current => ({ ...current, worldHistories: histories }), false);
    },
  );
  const transientSeek = useCallback(
    (next: typeof timeline) => setDocument(current => ({ ...current, timeline: next }), false),
    [setDocument],
  );
  useTimelinePlayback(
    playing && context.kind === "main" && !activeCompositionId,
    setPlaying,
    transientSeek,
    timeline,
  );
  useEffect(() => {
    if (!activeCompositionId || !activeComposition) {
      setCompositionPlaying(false);
      return;
    }
    if (!compositionPlaying) return;
    let frame = 0;
    let last: number | undefined;
    const tick = (now: number) => {
      if (last === undefined) last = now;
      const dt = (now - last) / 1000;
      last = now;
      setCompositionTime(previous => {
        const duration = Math.max(0, activeComposition.duration ?? 10);
        const next = previous + dt;
        if (next >= duration) {
          if (activeComposition.loop && duration > 0) return next % duration;
          setCompositionPlaying(false);
          return duration;
        }
        return next;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [activeCompositionId, activeComposition, compositionPlaying]);
  const animatedLayers = useAnimatedLayers(document, timeline);
  const editorTime = activeCompositionId ? compositionTime : timeline.currentTime;
  const { changeLayer, changeStyle } = useAnimatedLayerEditing(document, executeCommand, editorTime);
  // Documents this editor has reported through onChange. A host that feeds them back in as the
  // `document` prop (the usual controlled pattern) must not reset the editor or its history.
  const emittedDocumentsRef = useRef(new WeakSet<GraphicsDocument>());
  useEffect(() => {
    emittedDocumentsRef.current.add(rawDocument);
    onChange?.(rawDocument);
  }, [rawDocument, onChange]);
  useEffect(() => {
    if (initialDocumentRef.current === initialDocument) return;
    initialDocumentRef.current = initialDocument;
    if (emittedDocumentsRef.current.has(initialDocument)) return;
    resetHistory({ ...initialDocument, timeline: initialDocument.timeline ?? createDefaultTimeline() });
  }, [initialDocument, resetHistory]);
  const createComposition = useCallback(() => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const id = "composition-" + Date.now();
    const composition = {
      id,
      name: "Composition " + ((document.compositions?.length ?? 0) + 1),
      layerIds: ids,
      duration: 10,
      loop: false,
      timeline: { tracks: [] },
    };
    const instance = {
      id: "layer-" + Date.now(),
      type: "composition" as const,
      x: 0,
      y: 0,
      width: document.width,
      height: document.height,
      compositionId: id,
      name: composition.name,
    };
    setDocument(
      {
        ...document,
        compositions: [...(document.compositions ?? []), composition],
        layers: [...document.layers, instance],
      },
      false,
    );
    select(instance.id);
  }, [selectedIds, document, setDocument, select]);
  const selectedLayer = editorLayers.find(layer => layer.id === primaryId) ?? null;
  const enterComposition = useCallback(
    (id: string) => {
      if (!document.compositions?.some(c => c.id === id)) return;
      setCompositionPath(path => enterCompositionPath(path, id));
      setCompositionTime(0);
      setCompositionPlaying(false);
    },
    [document.compositions],
  );
  const exitComposition = useCallback(() => {
    setCompositionPath(path => exitCompositionPath(path));
    setCompositionTime(0);
    setCompositionPlaying(false);
  }, []);
  const copyStyle = useCallback(() => {
    if (!selectedLayer) return;
    setStyleClipboard(selectedLayer.style ? { ...selectedLayer.style } : {});
  }, [selectedLayer]);
  const pasteStyle = useCallback(() => {
    if (!styleClipboard || !selectedIds.size) return;
    selectedIds.forEach(id => {
      const layer = document.layers.find(item => item.id === id);
      if (layer && canStyleLayer(layer, mode)) updateLayer(id, { style: { ...styleClipboard } });
    });
  }, [document.layers, mode, styleClipboard, selectedIds, updateLayer]);
  const selected3DView =
    selectedLayer?.type === "3d-view"
      ? document.views3d?.find(view => view.id === selectedLayer.view3dId)
      : undefined;
  const selected3DWorld = selected3DView
    ? document.worlds3d?.find(world => world.id === selected3DView.worldId)
    : undefined;
  const addFont = useCallback(
    (asset: GraphicsAsset) => {
      if (!primaryId) return;
      const family = String(asset.metadata?.family ?? asset.name);
      setDocument(
        current => ({
          ...current,
          assets: [...(current.assets ?? []).filter(item => item.id !== asset.id), asset],
          layers: current.layers.map(layer =>
            layer.id === primaryId
              ? {
                  ...layer,
                  style: { ...(layer.style ?? {}), "font-family": family },
                  textStyle: {
                    ...(layer.textStyle ?? {}),
                    fontAssetId: asset.id,
                    fontFamily: family,
                  },
                }
              : layer,
          ),
        }),
        false,
      );
    },
    [primaryId, setDocument],
  );
  const addMediaAsset = useCallback(
    async (asset: MediaLibraryAsset, position?: { x: number; y: number }) => {
      if (!mediaLibrary) return;
      const detail = await mediaLibrary.getAsset(asset.id);
      const graphicsAsset = mediaLibrary.toGraphicsAsset(detail);
      if (!graphicsAsset.url) throw new Error(`The library asset "${asset.title}" has no download URL.`);
      let insertedId = `image-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setDocument(current => {
        // If dropped directly onto an empty Photo Frame layer, fill that frame cleanly.
        const targetFrame = position
          ? [...current.layers]
              .reverse()
              .find(
                candidate =>
                  candidate.type === "image" &&
                  !candidate.src &&
                  !candidate.locked &&
                  position.x >= candidate.x &&
                  position.x <= candidate.x + candidate.width &&
                  position.y >= candidate.y &&
                  position.y <= candidate.y + candidate.height,
              )
          : undefined;
        if (targetFrame) {
          insertedId = targetFrame.id;
          return {
            ...current,
            assets: [...(current.assets ?? []).filter(item => item.id !== graphicsAsset.id), graphicsAsset],
            layers: current.layers.map(item =>
              item.id === targetFrame.id
                ? {
                    ...item,
                    src: graphicsAsset.url,
                    assetId: graphicsAsset.id,
                    style: { ...(item.style ?? {}), "object-fit": "cover" },
                  }
                : item,
            ),
          };
        }

        const width = Math.min(480, Math.max(160, current.width * 0.3));
        const ratio =
          detail.width && detail.height ? Math.min(4, Math.max(0.25, detail.width / detail.height)) : 1;
        const layerWidth = ratio >= 1 ? width : width * ratio;
        const layerHeight = ratio >= 1 ? width / ratio : width;
        const layer = {
          id: insertedId,
          type: "image" as const,
          x: Math.round((position?.x ?? current.width / 2) - layerWidth / 2),
          y: Math.round((position?.y ?? current.height / 2) - layerHeight / 2),
          width: Math.round(layerWidth),
          height: Math.round(layerHeight),
          src: graphicsAsset.url,
          assetId: graphicsAsset.id,
          name: detail.title,
        };
        return {
          ...current,
          assets: [...(current.assets ?? []).filter(item => item.id !== graphicsAsset.id), graphicsAsset],
          layers: [...current.layers, layer],
          compositions: activeCompositionId
            ? (current.compositions ?? []).map(composition =>
                composition.id === activeCompositionId
                  ? { ...composition, layerIds: [...composition.layerIds, insertedId] }
                  : composition,
              )
            : current.compositions,
        };
      }, true);
      select(insertedId);
    },
    [activeCompositionId, mediaLibrary, select, setDocument],
  );
  const addElementLayer = useCallback(
    (type: LayerType, position?: { x: number; y: number }) => {
      if (!activeCompositionId) {
        commands.addLayer(type, position);
        return;
      }
      const base = elementLayer(type);
      const layer = position
        ? {
            ...base,
            x: Math.round(position.x - base.width / 2),
            y: Math.round(position.y - base.height / 2),
          }
        : base;
      setDocument(
        current => ({
          ...current,
          layers: [...current.layers, layer],
          compositions: (current.compositions ?? []).map(composition =>
            composition.id === activeCompositionId
              ? { ...composition, layerIds: [...composition.layerIds, layer.id] }
              : composition,
          ),
        }),
        false,
      );
      select(layer.id);
    },
    [activeCompositionId, commands, select, setDocument],
  );
  const upsertLayer = useCallback(
    (layer: Layer) => {
      setDocument(current => {
        const exists = current.layers.some(item => item.id === layer.id);
        return {
          ...current,
          layers: exists
            ? current.layers.map(item => (item.id === layer.id ? layer : item))
            : [...current.layers, layer],
          compositions:
            !exists && activeCompositionId
              ? (current.compositions ?? []).map(composition =>
                  composition.id === activeCompositionId
                    ? { ...composition, layerIds: [...composition.layerIds, layer.id] }
                    : composition,
                )
              : current.compositions,
        };
      }, true);
      select(layer.id);
    },
    [activeCompositionId, select, setDocument],
  );
  const applyServiceFields = useCallback(
    (fields: EventServiceFields) => {
      setDocument(
        current => ({
          ...current,
          layers: applyServiceFieldsToLayers(current.layers, fields),
        }),
        true,
      );
    },
    [setDocument],
  );
  const uploadAssets = useCallback(
    async (files: File[]) => {
      if (!mediaLibrary?.uploadAsset) throw new Error("This media library does not support uploads.");
      for (const file of files) {
        const uploaded = await mediaLibrary.uploadAsset(file, {
          title: file.name.replace(/\.[^.]+$/, ""),
          fileName: file.name,
          kind: "photo",
        });
        await addMediaAsset(uploaded);
      }
    },
    [addMediaAsset, mediaLibrary],
  );
  const dropMediaAsset = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const payload =
        event.dataTransfer.getData(MEDIA_LIBRARY_ASSET_DRAG_TYPE) ||
        event.dataTransfer.getData("application/json");
      if (!payload) return;
      try {
        const parsed = JSON.parse(payload) as { type?: unknown; asset?: MediaLibraryAsset };
        if (parsed.type !== "media-library-asset" || !parsed.asset?.id) return;
        const point = canvasPoint(event);
        void addMediaAsset(parsed.asset, point ?? undefined).catch(error => {
          window.alert(error instanceof Error ? error.message : "The asset could not be added.");
        });
      } catch {
        window.alert("The dropped media-library asset is invalid.");
      }
    },
    [addMediaAsset, canvasPoint],
  );
  const commitText = useCallback(
    (id: string, text: string) => {
      updateLayer(id, { text });
    },
    [updateLayer],
  );
  const commitTextRuns = useCallback(
    (id: string, runs: TextRun[] | undefined) => {
      updateLayer(id, { textRuns: runs });
    },
    [updateLayer],
  );
  const addPhotoFrame = useCallback(
    (preset: Exclude<PhotoFramePreset, "none">) => {
      const current = getDocument();
      const layer = createPhotoFrameLayer(preset, { width: current.width, height: current.height });
      upsertLayer(layer);
    },
    [getDocument, upsertLayer],
  );
  const addQrCode = useCallback(
    (text: string) => {
      const trimmed = text.trim() || "https://riihimaenseurakunta.fi";
      const current = getDocument();
      const size = Math.round(Math.min(320, Math.max(180, Math.min(current.width, current.height) * 0.25)));
      const layer = createQrLayer(trimmed, {
        x: Math.round((current.width - size) / 2),
        y: Math.round((current.height - size) / 2),
        width: size,
        height: size,
        foreground: brandKit?.primaryColors[0] ?? "#000000",
        background: "#ffffff",
      });
      upsertLayer(layer);
    },
    [brandKit, getDocument, upsertLayer],
  );
  const addTextPairing = useCallback(
    (pairingId: TextPairingId) => {
      const current = getDocument();
      const layersToAdd = createTextPairingLayers(
        pairingId,
        { width: current.width, height: current.height },
        brandKit,
      );
      if (!layersToAdd.length) return;
      setDocument(
        doc => ({
          ...doc,
          layers: [...doc.layers, ...layersToAdd],
          compositions: activeCompositionId
            ? (doc.compositions ?? []).map(composition =>
                composition.id === activeCompositionId
                  ? {
                      ...composition,
                      layerIds: [...composition.layerIds, ...layersToAdd.map(item => item.id)],
                    }
                  : composition,
              )
            : doc.compositions,
        }),
        true,
      );
      layersToAdd.forEach((item, index) => select(item.id, index > 0));
    },
    [activeCompositionId, brandKit, getDocument, select, setDocument],
  );
  const startImageCrop = useCallback(
    (id: string) => {
      const target = getDocument().layers.find(item => item.id === id);
      if (!target || target.type !== "image" || !target.src || !canTransformLayer(target, mode)) return;
      cropBeforeDocRef.current = getDocument();
      setCroppingLayerId(id);
      select(id);
    },
    [getDocument, mode, select],
  );
  const handleImageCropChange = useCallback(
    (id: string, crop: ImageCrop) => {
      transientDocumentChange({
        ...getDocument(),
        layers: getDocument().layers.map(layer => (layer.id === id ? { ...layer, crop } : layer)),
      });
    },
    [getDocument, transientDocumentChange],
  );
  const commitImageCrop = useCallback(
    (id: string, crop?: ImageCrop) => {
      if (crop) {
        const latest = getDocument();
        const nextDoc = {
          ...latest,
          layers: latest.layers.map(layer => (layer.id === id ? { ...layer, crop } : layer)),
        };
        transientDocumentChange(nextDoc);
      }
      if (cropBeforeDocRef.current) {
        commitFrom(cropBeforeDocRef.current);
        cropBeforeDocRef.current = null;
      }
      setCroppingLayerId(null);
    },
    [commitFrom, getDocument, transientDocumentChange],
  );
  const toggleLayerPersonalInfo = useCallback(
    (id: string) => {
      const target = getDocument().layers.find(item => item.id === id);
      if (!target) return;
      const marked = isPersonalInfoLayer(target);
      const defaultCategory: PersonalInfoCategory = target.type === "image" ? "face" : "name";
      updateLayer(id, {
        personalInfo: marked
          ? undefined
          : {
              marked: true,
              category: target.personalInfo?.category ?? defaultCategory,
              note: target.personalInfo?.note,
            },
      });
    },
    [getDocument, updateLayer],
  );
  const openLayerContextMenu = useCallback(
    (event: React.MouseEvent, layerId: string) => {
      event.preventDefault();
      event.stopPropagation();
      if (!selectedIds.has(layerId)) {
        select(layerId);
      }
      setContextMenu({ kind: "layer", layerId, x: event.clientX, y: event.clientY });
    },
    [select, selectedIds],
  );
  const openCanvasContextMenu = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      const pt = canvasPoint(event);
      setContextMenu({
        kind: "canvas",
        layerId: null,
        x: event.clientX,
        y: event.clientY,
        canvasX: pt ? Math.round(pt.x) : undefined,
        canvasY: pt ? Math.round(pt.y) : undefined,
      });
    },
    [canvasPoint],
  );
  const onCanvasPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (event.button === 2) return;
      if (contextMenu) setContextMenu(null);
      if (croppingLayerId) {
        commitImageCrop(croppingLayerId);
      }
      if (drawing.activeTool === "select") {
        const target = event.target as HTMLElement | null;
        if (target !== event.currentTarget && target !== artboardRef.current) return;
        const point = canvasPoint(event);
        if (!point) return;
        marqueeRef.current = {
          x: point.x,
          y: point.y,
          startX: point.x,
          startY: point.y,
          additive: event.shiftKey,
        };
        setMarquee({ x: point.x, y: point.y, width: 0, height: 0 });
        try {
          (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable in synthetic test events.
        }
        return;
      }
      drawing.onPointerDown(event, artboardRef);
    },
    [commitImageCrop, contextMenu, croppingLayerId, drawing, canvasPoint],
  );
  const onCanvasPointerMove = useCallback(
    (event: React.PointerEvent) => {
      const m = marqueeRef.current;
      if (m) {
        const point = canvasPoint(event);
        if (point) {
          m.x = point.x;
          m.y = point.y;
          setMarquee({
            x: Math.min(m.startX, point.x),
            y: Math.min(m.startY, point.y),
            width: Math.abs(point.x - m.startX),
            height: Math.abs(point.y - m.startY),
          });
        }
        return;
      }
      drawing.onPointerMove(event, artboardRef);
      if (drawing.drawingRef.current?.tool === "line") return;
      interaction.pointerMove(event);
    },
    [drawing, interaction, canvasPoint],
  );
  const onCanvasPointerUp = useCallback(() => {
    const m = marqueeRef.current;
    if (m) {
      marqueeRef.current = null;
      setMarquee(null);
      const x = Math.min(m.startX, m.x),
        y = Math.min(m.startY, m.y);
      const right = Math.max(m.startX, m.x),
        bottom = Math.max(m.startY, m.y);
      const hit = editorLayers
        .filter(
          layer =>
            layer.visible !== false &&
            layer.x < right &&
            layer.x + layer.width > x &&
            layer.y < bottom &&
            layer.y + layer.height > y,
        )
        .map(layer => layer.id);
      if (m.additive) hit.forEach(id => select(id, true));
      else if (hit.length) hit.forEach((id, i) => select(id, i > 0));
      else clear();
      return;
    }
    const drawingTool = drawing.drawingRef.current?.tool;
    if (drawingTool === "line" || drawingTool === "freehand" || drawingTool === "star")
      drawing.finishDrawing();
    else {
      interaction.pointerUp();
      transaction.end();
    }
  }, [drawing, interaction, transaction, document, select, clear]);
  const onLayerPointerDown = useCallback(
    (event: React.PointerEvent, id: string, kind: "move" | "resize" | "rotate", handle?: string) => {
      if (event.button === 2) return;
      if (contextMenu) setContextMenu(null);
      if (croppingLayerId && croppingLayerId !== id) {
        commitImageCrop(croppingLayerId);
      }
      if (croppingLayerId === id) return;
      if (drawing.activeTool !== "select") return;
      const targetLayer = document.layers.find(item => item.id === id);
      if (targetLayer && !canTransformLayer(targetLayer, mode)) return;

      // Alt + drag on a layer duplicates it in-place and drags the copy.
      if (kind === "move" && event.altKey) {
        const toDuplicate = selectedIds.has(id) && selectedIds.size > 1 ? selectedIds : new Set([id]);
        const copyIds = duplicateLayers(toDuplicate, { x: 0, y: 0 });
        if (copyIds.length) {
          copyIds.forEach((copyId, idx) => select(copyId, idx > 0));
          const updatedDoc = getDocument();
          const copySet = new Set(copyIds);
          transaction.begin();
          interaction.pointerDown(event, copyIds[0], kind, handle, {
            document: updatedDoc,
            selectedIds: copySet,
          });
          return;
        }
      }

      if (kind === "move") select(id, event.shiftKey);
      transaction.begin();
      interaction.pointerDown(event, id, kind, handle);
    },
    [
      commitImageCrop,
      contextMenu,
      croppingLayerId,
      drawing.activeTool,
      duplicateLayers,
      getDocument,
      mode,
      select,
      selectedIds,
      transaction,
      document,
      interaction,
    ],
  );
  const total = timelineDuration(timeline);
  const compositorFrame = activeCompositionId
    ? (() => {
        const evaluation = evaluateCompositionAtTime(document, activeCompositionId, compositionTime);
        return evaluation
          ? {
              kind: "composition" as const,
              compositionId: evaluation.composition.id,
              time: evaluation.time,
              timeDomain: evaluation.timeDomain,
              layers: evaluation.layers,
              renderTree: evaluation.renderTree,
              videos: evaluation.videos,
              views3d: evaluation.views3d,
              evaluation,
            }
          : composeDocumentAtTime(document, timeline.currentTime);
      })()
    : composeDocumentAtTime(document, timeline.currentTime);
  const editSelectedWorld = useCallback(() => {
    if (selected3DWorld) enterWorld(selected3DWorld.id);
  }, [enterWorld, selected3DWorld]);
  const switchActivePage = useCallback(
    (nextPageId: string) => {
      setActivePageId(nextPageId);
      clear();
      rawSetDocument(current => {
        if (!current.pages?.length) return current;
        const nextPage = current.pages.find(page => page.id === nextPageId);
        if (!nextPage) return current;
        return { ...current, layers: [...nextPage.layers] };
      }, false);
    },
    [clear, rawSetDocument],
  );
  const platformPresets = useMemo(
    () => DOCUMENT_PRESETS.filter(preset => preset.category === "social" || preset.category === "signage"),
    [],
  );
  const activeViewport = activeViewportId
    ? rawDocument.viewports?.find(item => item.id === activeViewportId)
    : undefined;
  const addPlatformViewport = useCallback(() => {
    const preset = platformPresets.find(item => item.id === presetToAdd) ?? platformPresets[0];
    if (!preset) return;
    const currentRaw = rawGetDocument();
    const existing = currentRaw.viewports ?? [];
    if (existing.some(item => item.id === preset.id)) {
      setActiveViewportId(preset.id);
      return;
    }
    const newViewport: Viewport = {
      id: preset.id,
      name: preset.name,
      width: preset.width,
      height: preset.height,
      platform: preset.id,
      category: preset.category,
    };
    const withViewport: GraphicsDocument = {
      ...currentRaw,
      viewports: [...existing, newViewport],
    };
    const reflowed = reflowDocumentViewports(withViewport, [newViewport.id]);
    rawExecuteCommand({ document: reflowed, operation: { type: "batch", operations: [] } });
    setActiveViewportId(newViewport.id);
  }, [platformPresets, presetToAdd, rawExecuteCommand, rawGetDocument]);
  const reflowAllViewports = useCallback(() => {
    const reflowed = reflowDocumentViewports(rawGetDocument());
    rawExecuteCommand({ document: reflowed, operation: { type: "batch", operations: [] } });
  }, [rawExecuteCommand, rawGetDocument]);
  const isSlideMode = mode === "slides" || activePage?.kind === "slide";
  const showPageStrip = mode === "slides" || mode === "design" || Boolean(rawDocument.pages?.length);
  const showPresentationTrigger = mode === "slides" || Boolean(rawDocument.pages?.length);
  const lockedLayerCount = editorLayers.filter(layer => isLayerTemplateLocked(layer, mode)).length;
  const baseCanvasLayers = activeComposition
    ? animatedLayers.filter(layer => activeComposition.layerIds.includes(layer.id))
    : animatedLayers;
  const evaluatedViews = new Map((compositorFrame?.views3d ?? []).map(view => [view.id, view]));
  const presentedCanvasLayers = baseCanvasLayers.map(layer => {
    if (layer.type !== "3d-view") return layer;
    const view = evaluatedViews.get(layer.view3dId ?? layer.id);
    return view
      ? {
          ...layer,
          x: view.x,
          y: view.y,
          width: view.width,
          height: view.height,
          rotation: view.rotation ?? 0,
          opacity: view.opacity ?? 1,
          visible: view.visible ?? true,
        }
      : layer;
  });
  const canvasLayers = activeViewport
    ? presentedCanvasLayers.map(layer => ({ ...layer, ...viewportOverride(layer, activeViewport.id) }))
    : presentedCanvasLayers;
  const canvasWidth = activeViewport ? activeViewport.width : document.width;
  const canvasHeight = activeViewport ? activeViewport.height : document.height;
  const canvasBackground = document.background ?? "#111";
  const selectedLayerCanStyle = selectedLayer ? canStyleLayer(selectedLayer, mode) : false;
  const selectedLayerTemplateLocked = selectedLayer ? isLayerTemplateLocked(selectedLayer, mode) : false;
  return (
    <div className="graphics-editor">
      <style>{EDITOR_STYLES + KEYFRAMES}</style>
      <GraphicsEditorToolbar
        grid={grid}
        safe={safe}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onAdd={type => (activeCompositionId ? addElementLayer(type) : commands.addLayer(type))}
        onAddTextPairing={addTextPairing}
        onAdd3DView={add3DView}
        show3DControls={show3DControls}
        workspaceMode={resolvedWorkspaceMode}
        onWorkspaceModeChange={handleWorkspaceModeChange}
        allow3DModes={allow3DModes}
        selectionCount={selectedIds.size}
        selectedLayerType={selectedLayer?.type}
        onEditSelected3DWorld={
          show3DControls && selected3DWorld ? () => setEditingWorldId(selected3DWorld.id) : undefined
        }
        onDuplicate={() => {
          const copies = duplicateLayers(selectedIds);
          if (copies[0]) select(copies[0]);
        }}
        onDelete={() => {
          removeLayers(selectedIds);
          clear();
        }}
        onToggleGrid={() => setGrid(v => !v)}
        onToggleSafe={() => setSafe(v => !v)}
        activeTool={drawing.activeTool}
        onTool={drawing.resetTool}
        onGroup={() => {
          const id = groupActiveLayers();
          if (id) select(id);
        }}
        onUngroup={() => {
          if (primaryId) ungroupActiveLayer(primaryId);
        }}
        onForward={() => selectedIds.forEach(commands.bringForward)}
        onBackward={() => selectedIds.forEach(commands.sendBackward)}
        onFront={() => selectedIds.forEach(commands.bringToFront)}
        onBack={() => selectedIds.forEach(commands.sendToBack)}
        canGroup={selectedIds.size >= 2}
        canUngroup={
          !!primaryId && document.layers.some(layer => layer.id === primaryId && layer.type === "group")
        }
        onAlign={commands.applyAlign}
        onDistribute={commands.applyDistribute}
        onBoolean={commands.applyBoolean}
        onJoinPaths={commands.applyJoinPaths}
        onFlattenPath={() => primaryId && commands.flattenPath(primaryId)}
        canFlatten={
          !!primaryId &&
          document.layers.some(
            layer => layer.id === primaryId && layer.type === "path" && !!layer.nodes?.length,
          )
        }
        onConvertToPath={() => primaryId && commands.convertToPath(primaryId)}
        onConvertToShape={() => primaryId && commands.convertToShape(primaryId)}
        onCopyStyle={copyStyle}
        onPasteStyle={pasteStyle}
        canPasteStyle={!!styleClipboard && selectedIds.size > 0}
        canJoinPaths={
          selectedIds.size === 2 &&
          [...selectedIds].every(id => {
            const l = document.layers.find(x => x.id === id);
            return l?.type === "path" && !l.closed;
          })
        }
        canAlign={selectedIds.size >= 1}
        canDistribute={selectedIds.size >= 3}
        onSaveWegra={saveWegra}
        onOpenWegra={openWegra}
        onNewDocument={newDocument}
        onExportJson={exportJson}
        onImportJson={importJson}
      />
      <div className="ge-layout">
        <div className="ge-workspace-grid">
          <aside aria-label="Design library" className="ge-left-rail">
            <nav aria-label="Design rail" className="ge-left-nav">
              {(
                [
                  ["brand", "Brand Kit"],
                  ["photos", "Photos"],
                  ["elements", "Elements"],
                  ["events", "Events"],
                  ["platforms", "Platforms"],
                  ["settings", "Settings"],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={leftRailTab === tab}
                  aria-expanded={leftRailTab === tab && leftRailOpen}
                  aria-label={label}
                  style={{ borderRadius: 0, padding: "10px 2px", fontSize: 9 }}
                  onClick={() => {
                    setLeftRailOpen(open => leftRailTab !== tab || !open);
                    setLeftRailTab(tab);
                  }}
                >
                  {label === "Brand Kit" ? "Brand" : label === "Settings" ? "Setup" : label}
                </button>
              ))}
            </nav>
            <div className="ge-left-drawer" hidden={!leftRailOpen}>
              <div className="ge-mobile-drawer-head">
                <strong>
                  {leftRailTab === "brand"
                    ? "Brand Kit"
                    : leftRailTab === "photos"
                      ? "Photos"
                      : leftRailTab === "elements"
                        ? "Elements"
                        : leftRailTab === "events"
                          ? "Events"
                          : leftRailTab === "platforms"
                            ? "Platforms"
                            : "Setup"}
                </strong>
                <button
                  aria-label="Close panel"
                  className="ge-mobile-close"
                  onClick={() => setLeftRailOpen(false)}
                  type="button"
                >
                  ×
                </button>
              </div>
              {leftRailTab === "brand" && mediaLibrary ? (
                <BrandKitPanel
                  mediaLibrary={mediaLibrary}
                  onApplyLayerColor={
                    selectedLayer && selectedLayerCanStyle
                      ? color => {
                          if (selectedLayer.type === "text") changeStyle(selectedLayer.id, "color", color);
                          else if (selectedLayer.type === "rectangle" || selectedLayer.type === "ellipse")
                            changeStyle(selectedLayer.id, "background", color);
                          else if (selectedLayer.type === "image") {
                            if (selectedLayer.qrText !== undefined) {
                              changeLayer(selectedLayer.id, {
                                svgTint: color,
                                src: generateQrDataUrl(selectedLayer.qrText || " ", {
                                  foreground: color,
                                  background: selectedLayer.qrBackground ?? "#ffffff",
                                }),
                              });
                            } else {
                              changeLayer(selectedLayer.id, { svgTint: color });
                            }
                          }
                        }
                      : undefined
                  }
                  onApplyBackgroundColor={color => {
                    setDocument(current => ({ ...current, background: color }), true);
                  }}
                  onApplyFont={
                    selectedLayer?.type === "text" && selectedLayerCanStyle
                      ? font => {
                          if (unavailableBrandFonts.has(font.family)) {
                            window.alert(`The brand font "${font.family}" could not be loaded.`);
                            return;
                          }
                          changeLayer(selectedLayer.id, {
                            textStyle: {
                              ...(selectedLayer.textStyle ?? {}),
                              fontFamily: font.family,
                              fontAssetId: undefined,
                            },
                          });
                        }
                      : undefined
                  }
                  onAddAsset={asset => addMediaAsset(asset)}
                />
              ) : leftRailTab === "brand" ? (
                <div className="ge-section">Connect a media library to load the parish brand kit.</div>
              ) : null}
              {leftRailTab === "photos" && mediaLibrary ? (
                <AssetBrowserPanel
                  mediaLibrary={mediaLibrary}
                  onSelectAsset={asset => addMediaAsset(asset)}
                  onUpload={mediaLibrary.uploadAsset ? uploadAssets : undefined}
                  onStatusChange={status => {
                    setMediaLibraryStatus(status);
                    mediaLibraryStatusCallbackRef.current?.(status);
                  }}
                />
              ) : leftRailTab === "photos" ? (
                <div className="ge-section">Connect a media library to browse photos and upload assets.</div>
              ) : null}
              {leftRailTab === "elements" ? (
                <div style={{ display: "grid", gap: 4 }}>
                  <section className="ge-section" aria-labelledby="elements-title">
                    <h2 id="elements-title" style={{ margin: 0, fontSize: 13 }}>
                      Elements
                    </h2>
                    <div className="ge-property-buttons">
                      <button type="button" onClick={() => addElementLayer("text")}>
                        Text
                      </button>
                      <button type="button" onClick={() => addElementLayer("rectangle")}>
                        Rectangle
                      </button>
                      <button type="button" onClick={() => addElementLayer("ellipse")}>
                        Ellipse
                      </button>
                      <button type="button" onClick={() => addElementLayer("line")}>
                        Line
                      </button>
                      <button type="button" onClick={() => addElementLayer("path")}>
                        Path
                      </button>
                    </div>
                  </section>
                  <section className="ge-section" aria-labelledby="photo-frames-title">
                    <b id="photo-frames-title">Photo Frames</b>
                    <div className="ge-frame-grid">
                      {PHOTO_FRAME_PRESETS.map(frame => (
                        <button
                          key={frame.id}
                          type="button"
                          className="ge-frame-card"
                          onClick={() => addPhotoFrame(frame.id)}
                        >
                          <span
                            aria-hidden="true"
                            className="ge-frame-swatch"
                            style={{ clipPath: frame.clipPath }}
                          />
                          <span>{frame.label}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                  <section className="ge-section" aria-labelledby="qr-code-title">
                    <b id="qr-code-title">QR Code</b>
                    <label>
                      URL or text
                      <input
                        aria-label="New QR code URL"
                        type="text"
                        value={qrInputUrl}
                        placeholder="https://riihimaenseurakunta.fi"
                        onChange={event => setQrInputUrl(event.currentTarget.value)}
                      />
                    </label>
                    <button type="button" onClick={() => addQrCode(qrInputUrl)}>
                      Insert QR Code
                    </button>
                  </section>
                  <section className="ge-section" aria-labelledby="text-pairings-title">
                    <b id="text-pairings-title">Text Pairings</b>
                    <div style={{ display: "grid", gap: 6 }}>
                      {TEXT_PAIRINGS.map(pairing => (
                        <button
                          key={pairing.id}
                          type="button"
                          className="ge-pairing-card"
                          onClick={() => addTextPairing(pairing.id)}
                        >
                          <strong style={{ fontSize: 12 }}>{pairing.label}</strong>
                          <span style={{ fontSize: 11, opacity: 0.78 }}>{pairing.previewPrimary}</span>
                          <span style={{ fontSize: 10, opacity: 0.58 }}>{pairing.previewSecondary}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                </div>
              ) : null}
              {leftRailTab === "events" ? (
                <EventsPanel
                  sieveClient={sieveClient}
                  annoClient={annoClient}
                  eventListLayer={
                    selectedLayer?.type === "event-list"
                      ? selectedLayer
                      : document.layers.find(layer => layer.type === "event-list")
                  }
                  onInsertEventList={upsertLayer}
                  onInsertMapLayer={upsertLayer}
                  onInsertServiceFields={applyServiceFields}
                />
              ) : null}
              {leftRailTab === "platforms" ? (
                <div className="ge-section">
                  <div style={{ display: "grid", gap: 6 }}>
                    <label>
                      Add platform viewport
                      <select
                        aria-label="Platform preset"
                        value={presetToAdd}
                        onChange={event => setPresetToAdd(event.currentTarget.value)}
                      >
                        {platformPresets.map(preset => (
                          <option key={preset.id} value={preset.id}>
                            {preset.name} ({preset.width} × {preset.height})
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ge-property-buttons">
                      <button type="button" onClick={addPlatformViewport}>
                        Add &amp; Reflow
                      </button>
                      <button
                        type="button"
                        disabled={!rawDocument.viewports?.length}
                        onClick={reflowAllViewports}
                      >
                        Reflow all
                      </button>
                      <button
                        type="button"
                        disabled={!activeViewportId}
                        onClick={() => setActiveViewportId("")}
                      >
                        Base artboard
                      </button>
                    </div>
                  </div>
                  <ViewportSwitcher
                    viewports={rawDocument.viewports ?? []}
                    activeViewportId={activeViewportId}
                    selectedViewportIds={selectedViewportIds}
                    onActiveViewportChange={setActiveViewportId}
                    onSelectedViewportIdsChange={setSelectedViewportIds}
                  />
                </div>
              ) : null}
              {leftRailTab === "settings" ? (
                <DocumentSettingsPanel
                  width={document.width}
                  height={document.height}
                  background={document.background}
                  print={rawDocument.print}
                  onChange={patch =>
                    rawExecuteCommand({
                      document: { ...rawGetDocument(), ...patch },
                      operation: { type: "batch", operations: [] },
                    })
                  }
                />
              ) : null}
            </div>
          </aside>
          <div
            className="ge-canvas-column"
            style={{ minWidth: 0, position: "relative" }}
            onDragOver={event => {
              if (
                event.dataTransfer.types.includes(MEDIA_LIBRARY_ASSET_DRAG_TYPE) ||
                event.dataTransfer.types.includes("application/json")
              ) {
                event.preventDefault();
              }
            }}
            onDrop={dropMediaAsset}
          >
            <div className="ge-mobile-canvas-actions">
              <button
                aria-expanded={mobileMenuOpen}
                aria-label="Open design tools menu"
                className="ge-mobile-hamburger"
                onClick={() => setMobileMenuOpen(open => !open)}
                type="button"
              >
                ☰
              </button>
              {mobileMenuOpen && (
                <div className="ge-mobile-rail-menu" role="menu">
                  {(
                    [
                      ["brand", "Brand"],
                      ["photos", "Photos"],
                      ["elements", "Elements"],
                      ["events", "Events"],
                      ["platforms", "Platforms"],
                      ["settings", "Setup"],
                    ] as const
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setLeftRailTab(tab);
                        setLeftRailOpen(true);
                        setMobileMenuOpen(false);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              aria-expanded={mobileInspectorOpen}
              className="ge-mobile-inspector-btn"
              onClick={() => setMobileInspectorOpen(open => !open)}
              type="button"
            >
              {mobileInspectorOpen ? "Close" : "Layers & Props"}
            </button>
            <GraphicsEditorCanvas
              frame={compositorFrame}
              marquee={marquee ?? undefined}
              artboardRef={artboardRef}
              viewportRef={viewport.hostRef}
              zoom={viewport.viewport.zoom}
              panX={viewport.viewport.panX}
              panY={viewport.viewport.panY}
              spacePressed={viewport.spacePressed}
              isPanning={viewport.isPanning}
              onViewportPointerDown={viewport.onPointerDown}
              onViewportPointerMove={viewport.onPointerMove}
              onViewportPointerUp={viewport.onPointerUp}
              onFit={viewport.fit}
              onZoomIn={viewport.zoomIn}
              onZoomOut={viewport.zoomOut}
              onZoomReset={() => viewport.setZoom(1)}
              layers={canvasLayers}
              selectedIds={selectedIds}
              grid={grid}
              safe={safe}
              background={canvasBackground}
              width={canvasWidth}
              height={canvasHeight}
              print={rawDocument.print}
              guideKind={isSlideMode ? "slide" : undefined}
              worlds3d={document.worlds3d ?? []}
              views3d={compositorFrame?.views3d ?? document.views3d ?? []}
              assets={projectAssets}
              currentTime={editorTime}
              onSelectLayer={select}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              onCanvasPointerDown={onCanvasPointerDown}
              onCanvasContextMenu={openCanvasContextMenu}
              onLayerPointerDown={onLayerPointerDown}
              onResetRotation={id => changeLayer(id, { rotation: 0 })}
              onTextCommit={commitText}
              onTextRunsCommit={commitTextRuns}
              brandColors={brandKit?.primaryColors}
              croppingLayerId={croppingLayerId}
              onStartImageCrop={startImageCrop}
              onImageCropChange={handleImageCropChange}
              onImageCropCommit={commitImageCrop}
              onLayerContextMenu={openLayerContextMenu}
              drawing={drawing.drawing}
              onDrawingDoubleClick={drawing.finishDrawing}
              onPathNodes={(id, nodes) => updateLayer(id, { nodes, path: undefined })}
            />
          </div>
        </div>
        <aside className={`ge-properties${mobileInspectorOpen ? " ge-properties-open" : ""}`}>
          <div className="ge-mobile-drawer-head">
            <strong>Layers &amp; Properties</strong>
            <button
              aria-label="Close inspector"
              className="ge-mobile-close"
              onClick={() => setMobileInspectorOpen(false)}
              type="button"
            >
              ×
            </button>
          </div>
          <TemplateLockBanner
            mode={mode}
            selectedLayer={selectedLayer ?? undefined}
            lockedLayerCount={lockedLayerCount}
          />
          {mediaLibraryStatus === "unavailable" ? (
            <div className="ge-section" role="alert">
              The media library is unavailable. This document can still be edited, but library images cannot
              be picked or exported.
            </div>
          ) : null}
          <div className="ge-section">
            <b>Composition</b>
            <button type="button" disabled={!selectedIds.size} onClick={createComposition}>
              Create composition from selection
            </button>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => {
                  setCompositionPath([]);
                  setCompositionTime(0);
                  setCompositionPlaying(false);
                }}
              >
                Main
              </button>
              {compositionPath.map((id, index) => {
                const c = document.compositions?.find(item => item.id === id);
                return (
                  <span key={id}>
                    /{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setCompositionPath(compositionPath.slice(0, index + 1));
                        setCompositionTime(0);
                        setCompositionPlaying(false);
                      }}
                    >
                      {c?.name ?? id}
                    </button>
                  </span>
                );
              })}
            </div>
          </div>
          <LayerList
            layers={document.layers}
            compositions={document.compositions ?? []}
            selectedIds={selectedIds}
            onSelect={id => {
              const layer = document.layers.find(item => item.id === id);
              if (layer?.locked) return;
              select(id);
            }}
            onMove={commands.move}
            onDuplicate={id => {
              const ids = new Set([id]);
              const copies = duplicateLayers(ids);
              if (copies[0]) select(copies[0]);
            }}
            onDelete={id => {
              removeLayers(new Set([id]));
              if (selectedIds.has(id)) clear();
            }}
            onForward={commands.bringForward}
            onBackward={commands.sendBackward}
            onFront={commands.bringToFront}
            onBack={commands.sendToBack}
            onGroup={() => {
              const id = groupActiveLayers();
              if (id) select(id);
            }}
            onUngroup={ungroupActiveLayer}
            onToggleVisibility={id =>
              setDocument(
                d => ({
                  ...d,
                  layers: d.layers.map(layer =>
                    layer.id === id ? { ...layer, visible: layer.visible === false ? true : false } : layer,
                  ),
                }),
                true,
              )
            }
            onToggleLock={id => {
              if (mode === "template-fill") return;
              setDocument(
                d => ({
                  ...d,
                  layers: d.layers.map(layer =>
                    layer.id === id ? { ...layer, locked: !layer.locked } : layer,
                  ),
                }),
                true,
              );
            }}
            onRename={(id, name) => {
              setDocument(
                d => ({
                  ...d,
                  layers: d.layers.map(layer =>
                    layer.id === id ? { ...layer, name: name.trim() || undefined } : layer,
                  ),
                }),
                true,
              );
            }}
            onLayerContextMenu={openLayerContextMenu}
          />
          {selectedLayer?.type === "composition" ? (
            <CompositionProperties
              layer={selectedLayer}
              composition={document.compositions?.find(c => c.id === selectedLayer.compositionId)}
              compositions={document.compositions ?? []}
              onLayer={patch => changeLayer(selectedLayer.id, patch)}
              onComposition={patch => {
                const id = selectedLayer.compositionId;
                if (!id) return;
                setDocument(
                  d => ({
                    ...d,
                    compositions: (d.compositions ?? []).map(c => (c.id === id ? { ...c, ...patch } : c)),
                  }),
                  true,
                );
              }}
              onEnter={() => selectedLayer.compositionId && enterComposition(selectedLayer.compositionId)}
            />
          ) : show3DControls && selected3DView && selected3DWorld ? (
            <Graphics3DViewInspector
              view={selected3DView}
              worlds={document.worlds3d ?? []}
              onChange={patch => update3DView(selected3DView.id, patch)}
              onEditWorld={id => setEditingWorldId(id)}
              onCreateWorld={() => {
                const usedWorldIds = new Set((document.worlds3d ?? []).map(world => world.id));
                let suffix = 0;
                let id = `world-${Date.now()}`;
                while (usedWorldIds.has(id)) id = `world-${Date.now()}-${++suffix}`;
                const cameraId = `camera-${Date.now()}`;
                setDocument(current => {
                  const world = {
                    id,
                    name: "New 3D World",
                    meshes: [
                      createBoxMesh(`box-${Date.now()}`, 2, 2, 2, {
                        position: [0, 1, 0],
                        rotation: [0, 0, 0],
                        scale: [1, 1, 1],
                      }),
                    ],
                    lights: [{ id: `light-${Date.now()}`, type: "ambient" as const, intensity: 1.2 }],
                    cameras: [
                      {
                        id: cameraId,
                        name: "Main camera",
                        position: [5, 4, 8] as [number, number, number],
                        rotation: [0, 0, 0] as [number, number, number],
                        projection: "perspective" as const,
                        fov: 50,
                      },
                    ],
                    provenance: { source: "user" as const, createdAt: new Date().toISOString() },
                  };
                  return {
                    ...current,
                    worlds3d: [...(current.worlds3d ?? []), world],
                    views3d: (current.views3d ?? []).map(view =>
                      view.id === selected3DView.id ? { ...view, worldId: id, cameraId } : view,
                    ),
                  };
                }, false);
                setEditingWorldId(id);
              }}
              onEditWorldAnimation={id => {
                if (id === selected3DWorld.id) editSelectedWorld();
              }}
            />
          ) : selectedLayer ? (
            <LayerProperties
              layer={selectedLayer}
              assets={projectAssets}
              aspectLock={aspectLock}
              assetPicker={assetPicker}
              onLayer={(id, patch) => {
                if (selectedLayerTemplateLocked) return;
                changeLayer(id, patch);
              }}
              onStyle={(id, property, value) => {
                if (!selectedLayerCanStyle) return;
                changeStyle(id, property, value);
              }}
              onChooseAsset={async asset => {
                let selected = asset;
                if (isMediaLibraryAsset(asset) && mediaLibrary) {
                  const libraryAssetId = String(asset.metadata?.mediaLibraryAssetId ?? "");
                  if (!libraryAssetId) throw new Error("The selected library asset has no id.");
                  selected = mediaLibrary.toGraphicsAsset(await mediaLibrary.getAsset(libraryAssetId));
                  if (!selected.url) {
                    throw new Error("The selected library asset has no download URL.");
                  }
                }
                setDocument(
                  d => ({
                    ...d,
                    assets: [...(d.assets ?? []).filter(item => item.id !== selected.id), selected],
                    layers: d.layers.map(layer =>
                      layer.id === selectedLayer.id
                        ? { ...layer, src: selected.url, assetId: selected.id }
                        : layer,
                    ),
                  }),
                  true,
                );
                setAssetPicker(false);
              }}
              onToggleAssetPicker={() => setAssetPicker(v => !v)}
              onAspectLock={setAspectLock}
              onFont={addFont}
              onAsset={asset =>
                setDocument(d => ({
                  ...d,
                  assets: [...(d.assets ?? []).filter(a => a.id !== asset.id), asset],
                }))
              }
              onUploadedAsset={asset =>
                setDocument(
                  d => ({
                    ...d,
                    assets: [...(d.assets ?? []).filter(item => item.id !== asset.id), asset],
                    layers: d.layers.map(layer =>
                      layer.id === selectedLayer.id ? { ...layer, src: asset.url, assetId: asset.id } : layer,
                    ),
                  }),
                  true,
                )
              }
              onUploadAsset={onUploadAsset}
              backgroundRemovalUrl={backgroundRemovalUrl}
              mediaLibraryStatus={mediaLibraryStatus}
              brandColors={brandKit?.primaryColors}
              brandFonts={brandKit?.fonts.filter(font => !unavailableBrandFonts.has(font.family))}
              showMotionControls={showMotionControls}
              onStartCrop={startImageCrop}
              onPreviewAnimation={layerId => {
                const clip = timeline.clips?.find(c => c.layerId === layerId);
                if (activeCompositionId) {
                  setCompositionTime(0);
                  setCompositionPlaying(true);
                } else {
                  seek(clip ? clip.start : 0);
                  setPlaying(true);
                }
              }}
              onOffset={(_id, distance) => commands.applyOffset(distance)}
            />
          ) : (
            <div className="ge-section">
              <span>Select a layer.</span>
            </div>
          )}
        </aside>
      </div>
      {showMotionControls ? (
        <>
          {show3DControls && context.kind === "world" && world ? (
            <WorldTimelinePanel
              world={world}
              timeline={worldTimeline}
              currentTime={worldCurrentTime}
              onSeek={seek}
              onChange={updateWorldTimeline}
              onExit={exitWorld}
            />
          ) : activeComposition ? (
            <CompositionTimelinePanel
              composition={activeComposition}
              layers={document.layers.filter(layer => activeComposition.layerIds.includes(layer.id))}
              compositions={document.compositions ?? []}
              assets={document.assets ?? []}
              onLayerChange={layer =>
                setDocument(
                  { ...document, layers: document.layers.map(item => (item.id === layer.id ? layer : item)) },
                  true,
                )
              }
              currentTime={compositionTime}
              onSeek={time =>
                setCompositionTime(Math.max(0, Math.min(activeComposition.duration ?? 10, time)))
              }
              onChange={composition =>
                setDocument(
                  {
                    ...document,
                    compositions: (document.compositions ?? []).map(c =>
                      c.id === composition.id ? composition : c,
                    ),
                  },
                  true,
                )
              }
            />
          ) : (
            <SceneTimelinePanel
              timeline={timeline}
              layers={document.layers}
              worlds3d={show3DControls ? (document.worlds3d ?? []) : []}
              views3d={show3DControls ? (document.views3d ?? []) : []}
              playing={playing}
              onTogglePlay={() => setPlaying(v => !v)}
              onChange={changeTimeline}
              onSeek={seek}
              onEditWorldAnimation={show3DControls ? enterWorld : undefined}
            />
          )}
          <div className="ge-playback">
            <button onClick={() => (activeCompositionId ? setCompositionTime(0) : seek(0))}>⏮</button>
            <button
              onClick={() => (activeCompositionId ? setCompositionPlaying(v => !v) : setPlaying(v => !v))}
              disabled={context.kind !== "main"}
            >
              {activeCompositionId ? (compositionPlaying ? "⏸" : "▶") : playing ? "⏸" : "▶"}
            </button>
            <span>
              {context.kind === "world"
                ? `${worldCurrentTime.toFixed(2)}s / ${(worldTimeline.duration ?? 0).toFixed(2)}s`
                : activeCompositionId
                  ? `${compositionTime.toFixed(2)}s / ${(activeComposition?.duration ?? 10).toFixed(2)}s`
                  : `${timeline.currentTime.toFixed(2)}s / ${total.toFixed(2)}s`}
            </span>
          </div>
        </>
      ) : null}
      {showPageStrip ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "8px 12px",
            borderTop: "1px solid var(--ge-border)",
            background: "var(--ge-bg-deep)",
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <PageStrip
              document={rawDocument}
              activePageId={resolvedActivePageId}
              kind={mode === "slides" ? "slide" : undefined}
              onSelectPage={pageId => switchActivePage(pageId)}
              onAddPage={page => {
                setActivePageId(page.id);
                clear();
              }}
              onDocumentChange={nextDoc => {
                const nextPages = nextDoc.pages ?? [];
                const targetPage =
                  (resolvedActivePageId
                    ? nextPages.find(page => page.id === resolvedActivePageId)
                    : undefined) ?? nextPages[0];
                if (targetPage && targetPage.id !== resolvedActivePageId) {
                  setActivePageId(targetPage.id);
                  clear();
                }
                const synced: GraphicsDocument = targetPage
                  ? { ...nextDoc, layers: [...targetPage.layers] }
                  : nextDoc;
                rawExecuteCommand({ document: synced, operation: { type: "batch", operations: [] } });
              }}
            />
          </div>
          {showPresentationTrigger ? (
            <button type="button" onClick={() => setPresenting(true)}>
              Present
            </button>
          ) : null}
        </div>
      ) : null}
      {presenting ? (
        <PresentationViewer
          pages={documentPages(rawDocument)}
          activePageId={resolvedActivePageId}
          showPresenterNotes={isSlideMode}
          onSelectPage={pageId => switchActivePage(pageId)}
          onNotesChange={(pageId, notes) => {
            rawExecuteCommand({
              document: updatePageNotes(rawGetDocument(), pageId, notes),
              operation: { type: "batch", operations: [] },
            });
          }}
          onExit={() => setPresenting(false)}
          renderSlide={page => (
            <div
              style={{
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: page.width ?? rawDocument.width,
                  height: page.height ?? rawDocument.height,
                  background: page.background ?? rawDocument.background ?? "#111",
                  overflow: "hidden",
                }}
              >
                <CanvasLayerStack
                  layers={page.layers}
                  selectedIds={new Set()}
                  worlds3d={rawDocument.worlds3d ?? []}
                  views3d={rawDocument.views3d ?? []}
                  assets={projectAssets}
                  onLayerPointerDown={() => {}}
                />
              </div>
            </div>
          )}
        />
      ) : null}
      <CanvasContextMenu
        menu={contextMenu}
        locked={Boolean(
          contextMenu?.layerId && document.layers.find(item => item.id === contextMenu.layerId)?.locked,
        )}
        canToggleLock={mode !== "template-fill"}
        personalInfoMarked={Boolean(
          contextMenu?.layerId &&
          isPersonalInfoLayer(document.layers.find(item => item.id === contextMenu.layerId)),
        )}
        canPasteStyle={Boolean(styleClipboard) && selectedIds.size > 0}
        canGroup={selectedIds.size >= 2}
        canUngroup={Boolean(
          contextMenu?.layerId &&
          document.layers.some(layer => layer.id === contextMenu.layerId && layer.type === "group"),
        )}
        canDelete={Boolean(
          contextMenu?.layerId &&
          [...selectedIds].some(id => {
            const target = document.layers.find(item => item.id === id);
            return target ? canDeleteLayer(target, mode) : false;
          }),
        )}
        selectedLayerType={
          contextMenu?.layerId
            ? document.layers.find(item => item.id === contextMenu.layerId)?.type
            : selectedLayer?.type
        }
        selectionCount={selectedIds.size}
        canAlign={selectedIds.size >= 1}
        canDistribute={selectedIds.size >= 3}
        canJoinPaths={
          selectedIds.size === 2 &&
          [...selectedIds].every(id => {
            const l = document.layers.find(x => x.id === id);
            return l?.type === "path" && !l.closed;
          })
        }
        canFlatten={
          Boolean(contextMenu?.layerId ?? primaryId) &&
          document.layers.some(
            layer =>
              layer.id === (contextMenu?.layerId ?? primaryId) &&
              layer.type === "path" &&
              Boolean(layer.nodes?.length),
          )
        }
        canStartCrop={Boolean(
          contextMenu?.layerId &&
          document.layers.some(
            layer =>
              layer.id === contextMenu.layerId &&
              layer.type === "image" &&
              Boolean(layer.src) &&
              canTransformLayer(layer, mode),
          ),
        )}
        canResetRotation={Boolean(
          contextMenu?.layerId &&
          document.layers.some(
            layer =>
              layer.id === contextMenu.layerId && Boolean(layer.rotation) && canTransformLayer(layer, mode),
          ),
        )}
        onStartCrop={() => {
          if (contextMenu?.layerId) startImageCrop(contextMenu.layerId);
        }}
        onResetRotation={() => {
          if (contextMenu?.layerId) changeLayer(contextMenu.layerId, { rotation: 0 });
        }}
        onEdit3DWorld={
          show3DControls && selected3DWorld && selectedLayer?.type === "3d-view"
            ? () => setEditingWorldId(selected3DWorld.id)
            : undefined
        }
        onAlign={commands.applyAlign}
        onDistribute={commands.applyDistribute}
        onBoolean={commands.applyBoolean}
        onJoinPaths={commands.applyJoinPaths}
        onFlattenPath={() => {
          const id = contextMenu?.layerId ?? primaryId;
          if (id) commands.flattenPath(id);
        }}
        onConvertToPath={() => {
          const id = contextMenu?.layerId ?? primaryId;
          if (id) commands.convertToPath(id);
        }}
        onConvertToShape={() => {
          const id = contextMenu?.layerId ?? primaryId;
          if (id) commands.convertToShape(id);
        }}
        activeTool={drawing.activeTool}
        onTool={drawing.resetTool}
        onAddLayer={(type, point) =>
          activeCompositionId ? addElementLayer(type, point) : commands.addLayer(type, point)
        }
        onAddTextPairing={addTextPairing}
        onAdd3DView={add3DView}
        show3DTools={show3DControls}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onSelectAll={() => {
          const selectable = editorLayers.filter(layer => !layer.locked && layer.visible !== false);
          selectable.forEach((layer, idx) => select(layer.id, idx > 0));
        }}
        onDeselect={clear}
        grid={grid}
        safe={safe}
        zoom={viewport.viewport.zoom}
        onToggleGrid={() => setGrid(v => !v)}
        onToggleSafe={() => setSafe(v => !v)}
        onZoomIn={viewport.zoomIn}
        onZoomOut={viewport.zoomOut}
        onZoomReset={() => viewport.setZoom(1)}
        onFit={viewport.fit}
        onClose={() => setContextMenu(null)}
        onDuplicate={() => {
          const ids = selectedIds.size
            ? selectedIds
            : contextMenu?.layerId
              ? new Set([contextMenu.layerId])
              : new Set<string>();
          const copies = duplicateLayers(ids);
          if (copies[0]) select(copies[0]);
        }}
        onCopyStyle={copyStyle}
        onPasteStyle={pasteStyle}
        onToggleLock={() => {
          if (!contextMenu?.layerId || mode === "template-fill") return;
          const targetId = contextMenu.layerId;
          setDocument(
            d => ({
              ...d,
              layers: d.layers.map(layer =>
                layer.id === targetId ? { ...layer, locked: !layer.locked } : layer,
              ),
            }),
            true,
          );
        }}
        onTogglePersonalInfo={() => {
          if (contextMenu?.layerId) toggleLayerPersonalInfo(contextMenu.layerId);
        }}
        onBringForward={() => {
          const ids = selectedIds.size ? [...selectedIds] : contextMenu?.layerId ? [contextMenu.layerId] : [];
          ids.forEach(commands.bringForward);
        }}
        onSendBackward={() => {
          const ids = selectedIds.size ? [...selectedIds] : contextMenu?.layerId ? [contextMenu.layerId] : [];
          ids.forEach(commands.sendBackward);
        }}
        onBringToFront={() => {
          const ids = selectedIds.size ? [...selectedIds] : contextMenu?.layerId ? [contextMenu.layerId] : [];
          ids.forEach(commands.bringToFront);
        }}
        onSendToBack={() => {
          const ids = selectedIds.size ? [...selectedIds] : contextMenu?.layerId ? [contextMenu.layerId] : [];
          ids.forEach(commands.sendToBack);
        }}
        onGroup={() => {
          const id = groupActiveLayers();
          if (id) select(id);
        }}
        onUngroup={() => {
          if (contextMenu?.layerId) ungroupActiveLayer(contextMenu.layerId);
        }}
        onDelete={() => {
          const ids = selectedIds.size
            ? selectedIds
            : contextMenu?.layerId
              ? new Set([contextMenu.layerId])
              : new Set<string>();
          removeLayers(ids);
          clear();
        }}
      />
      {editingWorldId && document.worlds3d?.some(world => world.id === editingWorldId) && (
        <div
          role="dialog"
          aria-label="3D world editor"
          style={{
            position: "fixed",
            inset: 24,
            zIndex: 2000,
            display: "grid",
            gridTemplateRows: "auto minmax(0, 1fr)",
            overflow: "hidden",
            background: "#101216",
            border: "1px solid #4b5563",
            borderRadius: 8,
            boxShadow: "0 20px 60px rgba(0,0,0,.6)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "8px 12px",
              color: "#eee",
              borderBottom: "1px solid #30343b",
            }}
          >
            <strong>
              Edit 3D World ·{" "}
              {document.worlds3d.find(world => world.id === editingWorldId)?.name ?? editingWorldId}
            </strong>
            <button type="button" onClick={() => setEditingWorldId(null)}>
              Close
            </button>
          </div>
          <ThreeDWorkspace
            world={document.worlds3d.find(world => world.id === editingWorldId)!}
            history={worldHistories.find(history => history.worldId === editingWorldId)}
            assets={projectAssets}
            onUploadAsset={onUploadAsset}
            onAssetsChange={items =>
              setDocument(current => {
                return {
                  ...current,
                  assets: [
                    ...(current.assets ?? []).filter(asset => !items.some(item => item.id === asset.id)),
                    ...items,
                  ],
                };
              }, false)
            }
            onChange={nextWorld => {
              let resolvedWorld = nextWorld;
              if (
                resolvedWorld.id !== editingWorldId &&
                document.worlds3d?.some(world => world.id === resolvedWorld.id)
              ) {
                let suffix = 0;
                let id = `${resolvedWorld.id}-${++suffix}`;
                const used = new Set((document.worlds3d ?? []).map(world => world.id));
                while (used.has(id)) id = `${resolvedWorld.id}-${++suffix}`;
                worldIdAliasRef.current.set(resolvedWorld.id, id);
                resolvedWorld = { ...resolvedWorld, id };
              }
              if (!resolvedWorld.cameras.length) {
                resolvedWorld = {
                  ...resolvedWorld,
                  cameras: [{ ...DEFAULT_CAMERA, id: `camera-${Date.now()}` }],
                };
              }
              if (resolvedWorld.id !== editingWorldId) setEditingWorldId(resolvedWorld.id);
              setDocument(
                current => ({
                  ...current,
                  worlds3d: (current.worlds3d ?? []).map(world =>
                    world.id === editingWorldId ? resolvedWorld : world,
                  ),
                  views3d: (current.views3d ?? []).map(view =>
                    view.worldId === editingWorldId
                      ? {
                          ...view,
                          worldId: resolvedWorld.id,
                          cameraId: resolvedWorld.cameras.some(camera => camera.id === view.cameraId)
                            ? view.cameraId
                            : (resolvedWorld.cameras[0]?.id ?? view.cameraId),
                        }
                      : view,
                  ),
                }),
                false,
              );
            }}
            onHistoryChange={history => {
              const worldId = worldIdAliasRef.current.get(history.worldId) ?? history.worldId;
              const normalized = { ...history, worldId };
              const next = [
                ...worldHistories.filter(item => item.worldId !== normalized.worldId),
                normalized,
              ];
              setWorldHistories(next);
              setDocument(current => ({ ...current, worldHistories: next }), false);
            }}
          />
        </div>
      )}
    </div>
  );
}

export const defaultGraphicsDocument: GraphicsDocument = {
  width: 1920,
  height: 1080,
  background: "#111",
  layers: [
    {
      id: "title",
      type: "text",
      x: 160,
      y: 300,
      width: 1600,
      height: 180,
      text: "Hello graphics editor",
      style: { "font-size": "92px", "font-weight": 700, color: "#fff", "text-align": "center" },
    },
  ],
};
