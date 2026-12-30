import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  GraphicsEditor,
  createMediaLibraryClient,
  deriveInitialWorkspaceMode,
  hasDocumentAnimations,
  listSissiScreens,
  requestVideoExport,
  workspaceModeFlags,
  workspaceModeFromFlags,
} from "@jsilvanus/graphics-editor";
import type {
  ActorVocabulary,
  DocumentHistory,
  GraphicsDocument,
  MediaLibrary,
  MediaLibraryCollection,
  SissiScreen,
  WorkspaceMode,
} from "@jsilvanus/graphics-editor";
import { ApiError, studioApi } from "./api";
import { AiChatPanel } from "./AiChatPanel";
import {
  CommentsDrawer,
  ConflictBanner,
  PresenceBar,
  ProvenanceDrawer,
  SaveTemplateModal,
  ShareModal,
  VersionHistoryDrawer,
} from "./CollaborationPanels";
import type {
  CollaboratorPresence,
  DesignComment,
  DesignRecord,
  DesignVersion,
  FolderRecord,
  ProjectProvenanceResponse,
  StudioUser,
} from "./types";
import {
  SOCIAL_TARGETS,
  createBatchExportZip,
  downloadBlob,
  downloadPrintPdf,
  exportPresentationPdf,
  exportSocialPack,
  importProjectorTemplate,
  publishParishLeafletToSipsi,
  publishSissiMedia,
  pushProjectorDeck,
  renderAndUploadCurrentSlide,
  renderPageItems,
  saveDesignToValopankki,
  type StudioConfig,
} from "./workflows";

type SaveState = "saved" | "saving" | "unsaved" | "conflict" | "error";

type EditorModal = "social" | "projector" | "sissi" | "print" | "sipsi" | "valopankki" | "share" | "template";
type EditorDrawer = "versions" | "comments" | "ai" | "provenance";

interface ConflictState {
  latest: DesignRecord;
  updatedBy?: string;
}

function createClientId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      <section aria-labelledby="modal-title" aria-modal="true" className="studio-modal" role="dialog">
        <header>
          <h2 id="modal-title">{title}</h2>
          <button aria-label="Close" className="icon-button" onClick={onClose} type="button">
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

function normaliseDocument(project: DesignRecord): GraphicsDocument {
  const source = project.document;
  const pages = Array.isArray(source.pages) ? (source.pages as GraphicsDocument["pages"]) : undefined;
  const sourceLayers = Array.isArray(source.layers) ? (source.layers as GraphicsDocument["layers"]) : [];
  const document: GraphicsDocument = {
    ...(source as unknown as GraphicsDocument),
    width: typeof source.width === "number" ? source.width : 1920,
    height: typeof source.height === "number" ? source.height : 1080,
    background: typeof source.background === "string" ? source.background : "#ffffff",
    layers: pages?.[0]?.layers?.length ? pages[0].layers : sourceLayers,
  };
  return document;
}

function ActionStatus({ value }: { value: string }) {
  return value ? (
    <p className="workflow-status" role="status">
      {value}
    </p>
  ) : null;
}

function SocialExportModal({
  document,
  renderServiceUrl,
  mediaLibrary,
  onClose,
}: {
  document: GraphicsDocument;
  renderServiceUrl: string;
  mediaLibrary?: MediaLibrary;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(() => SOCIAL_TARGETS.map(target => target.id));
  const [format, setFormat] = useState<"png" | "jpeg" | "mp4">("png");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) =>
    setSelected(current =>
      current.includes(id) ? current.filter(candidate => candidate !== id) : [...current, id],
    );

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await exportSocialPack(renderServiceUrl, document, selected, format, {
        mediaLibrary,
        onProgress: (completed, total) => setProgress(`Rendered ${completed} of ${total}`),
      });
      downloadBlob(result.blob, "studio-social-pack.zip");
      setProgress(`Downloaded ${result.items.length} files`);
    } catch (cause) {
      setError(message(cause, "The social pack could not be exported."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} title="Social batch export">
      <p>Select the platforms to include in the ZIP pack.</p>
      <div className="target-list">
        {SOCIAL_TARGETS.map(target => (
          <label key={target.id}>
            <input
              checked={selected.includes(target.id)}
              disabled={busy}
              onChange={() => toggle(target.id)}
              type="checkbox"
            />
            <span>{target.name}</span>
            <small>
              {target.width} × {target.height}
            </small>
          </label>
        ))}
      </div>
      <label className="field">
        Format
        <select value={format} onChange={event => setFormat(event.target.value as typeof format)}>
          <option value="png">PNG</option>
          <option value="jpeg">JPEG</option>
          <option value="mp4">MP4</option>
        </select>
      </label>
      <ActionStatus value={progress} />
      {error && <p className="error">{error}</p>}
      <footer>
        <button disabled={busy} onClick={onClose} type="button">
          Cancel
        </button>
        <button className="primary" disabled={busy || !selected.length} onClick={run} type="button">
          {busy ? "Rendering…" : "Download ZIP"}
        </button>
      </footer>
    </Modal>
  );
}

function PrintPdfModal({
  document,
  projectName,
  renderServiceUrl,
  mediaLibrary,
  onClose,
}: {
  document: GraphicsDocument;
  projectName: string;
  renderServiceUrl: string;
  mediaLibrary?: MediaLibrary;
  onClose: () => void;
}) {
  const [bleedAndCropMarks, setBleedAndCropMarks] = useState(true);
  const [bleedMm, setBleedMm] = useState(3);
  const [colorProfile, setColorProfile] = useState<"rgb" | "cmyk">("cmyk");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    setStatus("Preparing print PDF…");
    setError("");
    try {
      await downloadPrintPdf(
        renderServiceUrl,
        document,
        `${projectName || "print-design"}.pdf`,
        { bleedAndCropMarks, bleedMm, colorProfile },
        { mediaLibrary },
      );
      setStatus("Print PDF downloaded");
    } catch (cause) {
      setStatus("");
      setError(message(cause, "The print PDF could not be exported."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} title="Print PDF">
      <p>Production PDF with a 300 DPI physical print profile.</p>
      <div className="print-summary">
        <span>Resolution</span>
        <strong>300 DPI</strong>
        <span>Output</span>
        <strong>PDF</strong>
      </div>
      <label className="check-field">
        <input
          checked={bleedAndCropMarks}
          disabled={busy}
          onChange={event => setBleedAndCropMarks(event.target.checked)}
          type="checkbox"
        />
        Add bleed and crop marks
      </label>
      {bleedAndCropMarks && (
        <label className="field">
          Bleed (mm)
          <input
            min="0"
            step="0.5"
            type="number"
            value={bleedMm}
            onChange={event => setBleedMm(Math.max(0, Number(event.target.value)))}
          />
        </label>
      )}
      <label className="field">
        Color profile
        <select
          value={colorProfile}
          onChange={event => setColorProfile(event.target.value as typeof colorProfile)}
        >
          <option value="rgb">RGB (digital proof)</option>
          <option value="cmyk">CMYK (professional print)</option>
        </select>
      </label>
      <p className="field-help">CMYK output requires the render service's configured ICC profile.</p>
      <ActionStatus value={status} />
      {error && <p className="error">{error}</p>}
      <footer>
        <button disabled={busy} onClick={onClose} type="button">
          Cancel
        </button>
        <button className="primary" disabled={busy} onClick={download} type="button">
          {busy ? "Preparing…" : "Download PDF"}
        </button>
      </footer>
    </Modal>
  );
}

function ProjectorModal({
  baseUrl,
  document,
  projectName,
  renderServiceUrl,
  token,
  mediaLibrary,
  onClose,
}: {
  baseUrl: string;
  document: GraphicsDocument;
  projectName: string;
  renderServiceUrl: string;
  token: string;
  mediaLibrary?: MediaLibrary;
  onClose: () => void;
}) {
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const push = async () => {
    setBusy(true);
    setError("");
    try {
      await pushProjectorDeck({
        baseUrl,
        renderServiceUrl,
        document,
        token,
        mediaLibrary,
        useDate: date || undefined,
        useRange: from && to ? { from, to } : undefined,
        onRenderProgress: (completed, total) => setStatus(`Rendered ${completed} of ${total} slides`),
        onTaskProgress: task => {
          const progress =
            typeof task.progress === "number"
              ? `${Math.round(task.progress <= 1 ? task.progress * 100 : task.progress)}%`
              : "";
          setStatus(`PiGateway: ${task.status}${progress ? ` (${progress})` : ""}`);
        },
      });
      setStatus("Projector deck published");
    } catch (cause) {
      setError(message(cause, "The projector deck could not be published."));
    } finally {
      setBusy(false);
    }
  };

  const importTemplate = async () => {
    setBusy(true);
    setError("");
    try {
      await importProjectorTemplate(
        baseUrl,
        renderServiceUrl,
        document,
        projectName,
        token,
        undefined,
        mediaLibrary,
      );
      setStatus("Template imported into PiGraphics");
    } catch (cause) {
      setError(message(cause, "The template could not be imported."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} title="Church projector">
      <p>Slides are rendered and sent to PiGateway in document order.</p>
      <div className="form-grid">
        <label className="field">
          Use date
          <input type="date" value={date} onChange={event => setDate(event.target.value)} />
        </label>
        <label className="field">
          From
          <input type="time" value={from} onChange={event => setFrom(event.target.value)} />
        </label>
        <label className="field">
          To
          <input type="time" value={to} onChange={event => setTo(event.target.value)} />
        </label>
      </div>
      <ActionStatus value={status} />
      {error && <p className="error">{error}</p>}
      <footer>
        <button disabled={busy} onClick={importTemplate} type="button">
          Import to PiGraphics
        </button>
        <button className="primary" disabled={busy} onClick={push} type="button">
          {busy ? "Publishing…" : "Push to PiGateway"}
        </button>
      </footer>
    </Modal>
  );
}

function PresentationOverlay({
  blobs,
  title,
  onClose,
}: {
  blobs: Blob[];
  title: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const urls = useMemo(() => blobs.map(blob => URL.createObjectURL(blob)), [blobs]);

  useEffect(() => () => urls.forEach(URL.revokeObjectURL), [urls]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight" || event.key === " ")
        setIndex(value => Math.min(blobs.length - 1, value + 1));
      if (event.key === "ArrowLeft") setIndex(value => Math.max(0, value - 1));
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [blobs.length, onClose]);

  return (
    <div className="presentation">
      <button aria-label="Close presentation" className="presentation-close" onClick={onClose}>
        ×
      </button>
      <img alt={`${title}, slide ${index + 1}`} src={urls[index]} />
      <div className="presentation-controls">
        <button disabled={index === 0} onClick={() => setIndex(value => value - 1)}>
          Previous
        </button>
        <span>
          {index + 1} / {blobs.length}
        </span>
        <button disabled={index === blobs.length - 1} onClick={() => setIndex(value => value + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

function SissiModal({
  baseUrl,
  document,
  renderServiceUrl,
  projectName,
  token,
  mediaLibrary,
  onClose,
}: {
  baseUrl: string;
  document: GraphicsDocument;
  renderServiceUrl: string;
  projectName: string;
  token: string;
  mediaLibrary?: MediaLibrary;
  onClose: () => void;
}) {
  const [screens, setScreens] = useState<SissiScreen[]>([]);
  const [screenId, setScreenId] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [kind, setKind] = useState<"image" | "video">("image");
  const [useCurrent, setUseCurrent] = useState(true);
  const [status, setStatus] = useState("Loading screens…");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listSissiScreens(baseUrl, { accessToken: token })
      .then(result => {
        setScreens(result);
        setScreenId(result.find(screen => screen.writable !== false)?.id ?? result[0]?.id ?? "");
        setStatus("");
      })
      .catch(cause => {
        setStatus("");
        setError(message(cause, "SiSSi screens could not be loaded."));
      });
  }, [baseUrl, token]);

  const publish = async () => {
    setBusy(true);
    setError("");
    try {
      let url = mediaUrl;
      if (useCurrent) {
        if (!mediaLibrary) throw new Error("Valopankki is not configured, so the slide cannot be uploaded.");
        setStatus("Rendering and uploading slide…");
        url = await renderAndUploadCurrentSlide(renderServiceUrl, document, mediaLibrary, projectName);
      }

      setStatus("Publishing to SiSSi…");
      await publishSissiMedia({ baseUrl, token, screenId, title: projectName, mediaUrl: url, kind });
      setStatus("Published to SiSSi");
    } catch (cause) {
      setStatus("");
      setError(message(cause, "The infoscreen content could not be published."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} title="Publish to infoscreens">
      <label className="field">
        Screen
        <select value={screenId} onChange={event => setScreenId(event.target.value)}>
          {screens.map(screen => (
            <option key={screen.id} value={screen.id}>
              {screen.name}
            </option>
          ))}
        </select>
      </label>
      <label className="check-field">
        <input checked={useCurrent} onChange={event => setUseCurrent(event.target.checked)} type="checkbox" />{" "}
        Render and upload the first slide with Valopankki
      </label>
      {!useCurrent && (
        <>
          <label className="field">
            Media type
            <select value={kind} onChange={event => setKind(event.target.value as typeof kind)}>
              <option value="image">PNG image</option>
              <option value="video">MP4 video</option>
            </select>
          </label>
          <label className="field">
            Published media URL
            <input
              type="url"
              value={mediaUrl}
              onChange={event => setMediaUrl(event.target.value)}
              placeholder="https://…"
            />
          </label>
        </>
      )}
      <ActionStatus value={status} />
      {error && <p className="error">{error}</p>}
      <footer>
        <button disabled={busy} onClick={onClose} type="button">
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || !screenId || (!useCurrent && !mediaUrl)}
          onClick={publish}
          type="button"
        >
          {busy ? "Publishing…" : "Publish to SiSSi"}
        </button>
      </footer>
    </Modal>
  );
}

function SipsiPublishModal({
  baseUrl,
  document,
  projectName,
  renderServiceUrl,
  token,
  mediaLibrary,
  onClose,
}: {
  baseUrl: string;
  document: GraphicsDocument;
  projectName: string;
  renderServiceUrl: string;
  token: string;
  mediaLibrary?: MediaLibrary;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(projectName);
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const publish = async () => {
    setBusy(true);
    setStatus("Rendering print PDF…");
    setError("");
    try {
      await publishParishLeafletToSipsi({
        sipsiUrl: baseUrl,
        renderServiceUrl,
        token,
        title,
        description,
        document,
        printOptions: { bleedAndCropMarks: true, bleedMm: 3, colorProfile: "cmyk" },
        mediaLibrary,
      });
      setStatus("Published to SiPSi parish leaflets");
    } catch (cause) {
      setStatus("");
      setError(message(cause, "The leaflet could not be published to SiPSi."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} title="Publish to SiPSi">
      <p>Publish a 300 DPI CMYK PDF with 3 mm bleed to the Parish Leaflets library.</p>
      <label className="field">
        Title
        <input value={title} onChange={event => setTitle(event.target.value)} />
      </label>
      <label className="field">
        Description
        <textarea value={description} onChange={event => setDescription(event.target.value)} />
      </label>
      <ActionStatus value={status} />
      {error && <p className="error">{error}</p>}
      <footer>
        <button disabled={busy} onClick={onClose} type="button">
          Cancel
        </button>
        <button className="primary" disabled={busy || !title.trim()} onClick={publish} type="button">
          {busy ? "Publishing…" : "Publish to SiPSi"}
        </button>
      </footer>
    </Modal>
  );
}

function ValopankkiSaveModal({
  document,
  projectId,
  projectName,
  mediaLibrary,
  renderServiceUrl,
  onClose,
}: {
  document: GraphicsDocument;
  projectId: string;
  projectName: string;
  mediaLibrary: MediaLibrary;
  renderServiceUrl?: string;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(projectName);
  const [description, setDescription] = useState("");
  const [format, setFormat] = useState<"wegra" | "png" | "jpeg" | "webp">("wegra");
  const [collectionId, setCollectionId] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [collections, setCollections] = useState<MediaLibraryCollection[]>([]);
  const [includeIdentities, setIncludeIdentities] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    mediaLibrary
      .getCollections?.()
      .then(list => setCollections(Array.isArray(list) ? list : []))
      .catch(() => setCollections([]));
  }, [mediaLibrary]);

  const save = async () => {
    setBusy(true);
    setStatus(format === "wegra" ? "Packaging .wegra archive…" : "Rendering and uploading…");
    setError("");
    try {
      const tags = tagsText
        .split(",")
        .map(tag => tag.trim())
        .filter(Boolean);
      let history;
      let actors;
      let provenance;
      if (format === "wegra") {
        try {
          const prov = await studioApi.provenance(projectId, {
            includeManifest: true,
            includeHistory: true,
            includeIdentities,
          });
          history = prov.history;
          actors = prov.actors;
          provenance = prov.manifest;
        } catch {
          // Proceed without server provenance if unavailable.
        }
      }
      const asset = await saveDesignToValopankki({
        mediaLibrary,
        document,
        history,
        actors,
        provenance,
        title: title.trim() || projectName,
        description,
        collectionId: collectionId || undefined,
        tags,
        format,
        renderServiceUrl,
      });
      setStatus(`Saved "${asset.title || title}" (${asset.fileName}) to Valopankki`);
    } catch (cause) {
      setStatus("");
      setError(message(cause, "Could not save design to Valopankki."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} title="Save to Valopankki">
      <p>Save this design as a .wegra project file or rendered image in your Valopankki folder/collection.</p>
      <label className="field">
        Title
        <input value={title} onChange={event => setTitle(event.target.value)} />
      </label>
      <label className="field">
        Format
        <select value={format} onChange={event => setFormat(event.target.value as typeof format)}>
          <option value="wegra">.wegra design file (editable)</option>
          <option value="png">PNG image</option>
          <option value="jpeg">JPEG image</option>
          <option value="webp">WebP image</option>
        </select>
      </label>
      <label className="field">
        Collection / Folder
        <select value={collectionId} onChange={event => setCollectionId(event.target.value)}>
          <option value="">Default / Unfiled</option>
          {collections.map(collection => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Description
        <textarea rows={2} value={description} onChange={event => setDescription(event.target.value)} />
      </label>
      <label className="field">
        Tags (comma-separated)
        <input
          placeholder="church, poster, autumn"
          value={tagsText}
          onChange={event => setTagsText(event.target.value)}
        />
      </label>
      {format === "wegra" && (
        <label className="check-field">
          <input
            checked={includeIdentities}
            onChange={event => setIncludeIdentities(event.target.checked)}
            type="checkbox"
          />
          Include contributor identities (Tunnus ID, email, name) in .wegra export
        </label>
      )}
      <ActionStatus value={status} />
      {error && <p className="error">{error}</p>}
      <footer>
        <button disabled={busy} onClick={onClose} type="button">
          Close
        </button>
        <button className="primary" disabled={busy || !title.trim()} onClick={save} type="button">
          {busy ? "Saving…" : "Save to Valopankki"}
        </button>
      </footer>
    </Modal>
  );
}

export function EditorScreen({
  projectId,
  token,
  config,
  currentUser,
}: {
  projectId: string;
  token?: string;
  config: StudioConfig;
  currentUser?: StudioUser;
}) {
  const [project, setProject] = useState<DesignRecord>();
  const [document, setDocument] = useState<GraphicsDocument>();
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [error, setError] = useState("");
  const [syncNotice, setSyncNotice] = useState("");
  const [conflict, setConflict] = useState<ConflictState>();
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [editorSyncNonce, setEditorSyncNonce] = useState(0);
  const [modal, setModal] = useState<EditorModal | undefined>();
  const [drawer, setDrawer] = useState<EditorDrawer | undefined>();
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("2d");
  const { hasTimeline: motionMode } = workspaceModeFlags(workspaceMode);
  const [exportingVideo, setExportingVideo] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [editingFolder, setEditingFolder] = useState(false);
  const [presentation, setPresentation] = useState<Blob[]>();
  const [collaborators, setCollaborators] = useState<CollaboratorPresence[]>([]);
  const [versions, setVersions] = useState<DesignVersion[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [comments, setComments] = useState<DesignComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [provenance, setProvenance] = useState<ProjectProvenanceResponse>();
  const [provenanceLoading, setProvenanceLoading] = useState(false);

  const clientIdRef = useRef<string>(createClientId());
  const latestSave = useRef<Promise<void>>(Promise.resolve());
  const projectRef = useRef<DesignRecord | undefined>(undefined);
  const documentRef = useRef<GraphicsDocument | undefined>(undefined);
  const historyRef = useRef<DocumentHistory | undefined>(undefined);
  const actorsRef = useRef<ActorVocabulary | undefined>(undefined);
  const saveStateRef = useRef<SaveState>("saved");
  const drawerRef = useRef<EditorDrawer | undefined>(undefined);

  useEffect(() => {
    saveStateRef.current = saveState;
  }, [saveState]);

  useEffect(() => {
    drawerRef.current = drawer;
  }, [drawer]);

  const canEdit = project?.accessRole !== "viewer";
  const isOwner = project?.accessRole === "owner" || (currentUser && project?.ownerId === currentUser.id);
  const openCommentCount = useMemo(
    () => comments.filter(comment => !comment.parentId && !comment.resolved).length,
    [comments],
  );
  const unreviewedAiCount = provenance?.summary?.aiUnreviewedLayers ?? 0;

  const refreshProvenance = useCallback(async () => {
    setProvenanceLoading(true);
    try {
      setProvenance(await studioApi.provenance(projectId));
    } catch {
      // ignore background provenance load errors
    } finally {
      setProvenanceLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void studioApi
      .folders()
      .then(setFolders)
      .catch(() => setFolders([]));
  }, []);

  const renameProject = useCallback(
    async (rawName: string) => {
      setEditingName(false);
      if (!project || !canEdit) return;
      const trimmed = rawName.trim();
      if (!trimmed || trimmed === project.name) return;
      try {
        const updated = await studioApi.updateProject(project.id, {
          name: trimmed,
          expectedRevision: project.revision,
          clientId: clientIdRef.current,
        });
        setProject(updated);
        projectRef.current = updated;
        setStatus(`Renamed to ${updated.name}`);
      } catch (cause) {
        setStatus(message(cause, "Could not rename project"));
      }
    },
    [project, canEdit],
  );

  const changeProjectFolder = useCallback(
    async (folderId: string | null) => {
      setEditingFolder(false);
      if (!project || !canEdit) return;
      try {
        const updated = await studioApi.updateProject(project.id, {
          folderId,
          expectedRevision: project.revision,
          clientId: clientIdRef.current,
        });
        setProject(updated);
        projectRef.current = updated;
        const folderName = folders.find(item => item.id === folderId)?.name ?? "Unfiled";
        setStatus(`Moved to ${folderName}`);
      } catch (cause) {
        setStatus(message(cause, "Could not change folder"));
      }
    },
    [project, canEdit, folders],
  );

  const activeFolderName = useMemo(() => {
    if (!project?.folderId) return "Unfiled";
    return folders.find(item => item.id === project.folderId)?.name ?? "Folder";
  }, [project?.folderId, folders]);

  const mediaLibrary = useMemo(() => {
    if (!config.valopankkiUrl || !token) return undefined;
    return createMediaLibraryClient({
      baseUrl: config.valopankkiUrl,
      getAccessToken: () => token,
    });
  }, [config.valopankkiUrl, token]);

  const refreshVersions = useCallback(async () => {
    setVersionsLoading(true);
    try {
      setVersions(await studioApi.versions(projectId));
    } catch {
      // ignore background refresh error
    } finally {
      setVersionsLoading(false);
    }
  }, [projectId]);

  const refreshComments = useCallback(async () => {
    setCommentsLoading(true);
    try {
      setComments(await studioApi.comments(projectId));
    } catch {
      // ignore background refresh error
    } finally {
      setCommentsLoading(false);
    }
  }, [projectId]);

  const applyServerProject = useCallback((nextProject: DesignRecord, notice?: string) => {
    const nextDocument = normaliseDocument(nextProject);
    setProject(nextProject);
    projectRef.current = nextProject;
    setDocument(nextDocument);
    documentRef.current = nextDocument;
    setEditorSyncNonce(value => value + 1);
    setConflict(undefined);
    setSaveState("saved");
    if (notice) {
      setSyncNotice(notice);
    }
  }, []);

  useEffect(() => {
    if (!syncNotice) return;
    const timer = window.setTimeout(() => setSyncNotice(""), 4_000);
    return () => window.clearTimeout(timer);
  }, [syncNotice]);

  useEffect(() => {
    studioApi
      .project(projectId)
      .then(result => {
        const nextDocument = normaliseDocument(result);
        setProject(result);
        projectRef.current = result;
        setDocument(nextDocument);
        documentRef.current = nextDocument;
        setWorkspaceMode(
          deriveInitialWorkspaceMode(nextDocument, {
            mode: "design",
            enable3D: false,
            detectDocumentContent: true,
          }),
        );
        setSaveState("saved");
      })
      .catch(cause => setError(message(cause, "Could not load project")));
    void refreshComments();
  }, [projectId, refreshComments]);

  useEffect(() => {
    if (drawer === "versions") {
      void refreshVersions();
    } else if (drawer === "comments") {
      void refreshComments();
    }
  }, [drawer, refreshVersions, refreshComments]);

  // Real-time SSE sync and presence heartbeat
  useEffect(() => {
    const clientId = clientIdRef.current;
    let closed = false;

    const sendHeartbeat = () => {
      void studioApi
        .sendPresence(projectId, { clientId, status: "active" })
        .then(list => {
          if (!closed) setCollaborators(list);
        })
        .catch(() => undefined);
    };

    sendHeartbeat();
    const heartbeatInterval = window.setInterval(sendHeartbeat, 15_000);

    let source: EventSource | undefined;
    if (typeof EventSource !== "undefined") {
      source = new EventSource(studioApi.eventsUrl(projectId, clientId));

      source.addEventListener("connected", event => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            collaborators?: CollaboratorPresence[];
          };
          if (Array.isArray(data.collaborators)) {
            setCollaborators(data.collaborators);
          }
        } catch {
          // ignore malformed payload
        }
      });

      source.addEventListener("presence", event => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            collaborators?: CollaboratorPresence[];
          };
          if (Array.isArray(data.collaborators)) {
            setCollaborators(data.collaborators);
          }
        } catch {
          // ignore malformed payload
        }
      });

      source.addEventListener("project.updated", event => {
        void (async () => {
          try {
            const data = JSON.parse((event as MessageEvent<string>).data) as {
              revision?: number;
              name?: string;
              updatedAt?: string;
              updatedBy?: { id: string; name: string };
              clientId?: string | null;
              document?: Record<string, unknown>;
            };
            if (data.clientId && data.clientId === clientId) return;
            const current = projectRef.current;
            if (!current) return;
            if (typeof data.revision === "number" && (current.revision ?? 0) >= data.revision) return;

            const latestProject: DesignRecord = data.document
              ? {
                  ...current,
                  name: data.name ?? current.name,
                  revision: data.revision ?? (current.revision ?? 1) + 1,
                  updatedAt: data.updatedAt ?? new Date().toISOString(),
                  document: data.document,
                }
              : await studioApi.getProject(projectId);

            if (saveStateRef.current === "saved") {
              applyServerProject(
                latestProject,
                data.updatedBy?.name
                  ? `Synced changes from ${data.updatedBy.name}`
                  : "Synced latest changes",
              );
            } else {
              setConflict({ latest: latestProject, updatedBy: data.updatedBy?.name });
              setSaveState("conflict");
            }
          } catch {
            // ignore malformed payload or transient fetch failure
          }
        })();
      });

      source.addEventListener("version.created", () => {
        if (drawerRef.current === "versions") {
          void refreshVersions();
        }
      });

      const handleCommentEvent = () => {
        void refreshComments();
      };
      source.addEventListener("comment.created", handleCommentEvent);
      source.addEventListener("comment.updated", handleCommentEvent);
      source.addEventListener("comment.deleted", handleCommentEvent);
      source.addEventListener("provenance.updated", () => {
        void refreshProvenance();
      });
    }

    const handleBeforeUnload = () => {
      void studioApi.sendPresence(projectId, { clientId, status: "leaving" }).catch(() => undefined);
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      closed = true;
      window.clearInterval(heartbeatInterval);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      source?.close();
      void studioApi.sendPresence(projectId, { clientId, status: "leaving" }).catch(() => undefined);
    };
  }, [projectId, applyServerProject, refreshVersions, refreshComments]);

  const save = useCallback(async (overrideExpectedRevision?: number) => {
    const currentProject = projectRef.current;
    const currentDocument = documentRef.current;
    if (!currentProject || !currentDocument || currentProject.accessRole === "viewer") return;
    setSaveState("saving");
    setError("");
    const queued = latestSave.current.then(async () => {
      const expectedRevision = overrideExpectedRevision ?? currentProject.revision;
      const saved = await studioApi.updateProject(currentProject.id, {
        document: currentDocument as unknown as Record<string, unknown>,
        expectedRevision,
        clientId: clientIdRef.current,
        ...(historyRef.current ? { history: historyRef.current } : {}),
        ...(actorsRef.current ? { actors: actorsRef.current } : {}),
      });
      void refreshProvenance();
      projectRef.current = saved;
      setConflict(undefined);
      if (documentRef.current === currentDocument) {
        setProject(saved);
        setSaveState("saved");
      } else {
        setSaveState("unsaved");
      }
    });
    latestSave.current = queued.catch(() => undefined);
    try {
      await queued;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && cause.latest) {
        setConflict({ latest: cause.latest });
        setSaveState("conflict");
        return;
      }
      setSaveState("error");
      setError(message(cause, "Could not save project"));
    }
  }, []);

  const updateDocument = useCallback((next: GraphicsDocument) => {
    if (projectRef.current?.accessRole === "viewer") return;
    setDocument(next);
    documentRef.current = next;
    if (saveStateRef.current !== "conflict") {
      setSaveState("unsaved");
    }
  }, []);

  useEffect(() => {
    if (saveState !== "unsaved" || !canEdit) return;
    const timer = window.setTimeout(() => void save(), 1_000);
    return () => window.clearTimeout(timer);
  }, [document, saveState, save, canEdit]);

  const resolveLoadLatest = useCallback(() => {
    if (!conflict) return;
    applyServerProject(conflict.latest, "Loaded latest collaborator version");
  }, [conflict, applyServerProject]);

  const resolveOverwriteMine = useCallback(async () => {
    if (!conflict) return;
    setResolvingConflict(true);
    try {
      await save(conflict.latest.revision);
      setSyncNotice("Saved your version over the conflict");
    } finally {
      setResolvingConflict(false);
    }
  }, [conflict, save]);

  const resolveSnapshotAndLoadLatest = useCallback(async () => {
    if (!conflict || !documentRef.current) return;
    setResolvingConflict(true);
    try {
      await studioApi.createVersion(projectId, {
        label: "Local edits saved before sync",
        document: documentRef.current as unknown as Record<string, unknown>,
      });
      applyServerProject(conflict.latest, "Saved your edits as a version and loaded latest");
      if (drawerRef.current === "versions") {
        void refreshVersions();
      }
    } catch (cause) {
      setError(message(cause, "Could not save snapshot before syncing"));
    } finally {
      setResolvingConflict(false);
    }
  }, [conflict, projectId, applyServerProject, refreshVersions]);

  const requireService = (url: string | undefined, name: string) => {
    if (!url) throw new Error(`${name} is not configured. Add its Studio environment URL.`);
    return url;
  };

  const present = async () => {
    if (!document) return;
    setError("");
    try {
      const items = await renderPageItems(
        requireService(config.renderServiceUrl, "Render service"),
        document,
        { mediaLibrary },
      );
      setPresentation(items.map(item => item.blob));
    } catch (cause) {
      setError(message(cause, "Could not render the presentation."));
    }
  };

  const exportPdf = async () => {
    if (!document) return;
    setError("");
    try {
      const pdf = await exportPresentationPdf(
        requireService(config.renderServiceUrl, "Render service"),
        document,
        undefined,
        mediaLibrary,
      );
      downloadBlob(pdf, `${project?.name ?? "presentation"}.pdf`);
    } catch (cause) {
      setError(message(cause, "Could not export the presentation PDF."));
    }
  };

  const exportPng = async () => {
    if (!document) return;
    setError("");
    try {
      const items = await renderPageItems(
        requireService(config.renderServiceUrl, "Render service"),
        document,
        { mediaLibrary },
      );
      downloadBlob(await createBatchExportZip(items), `${project?.name ?? "presentation"}-slides.zip`);
    } catch (cause) {
      setError(message(cause, "Could not export the slide bundle."));
    }
  };

  const exportMp4 = async () => {
    if (!document || exportingVideo) return;
    setError("");
    setExportingVideo(true);
    try {
      const video = await requestVideoExport(
        requireService(config.renderServiceUrl, "Render service"),
        { document },
        { mediaLibrary },
      );
      downloadBlob(video, `${project?.name ?? "animation"}.mp4`);
    } catch (cause) {
      setError(message(cause, "Could not export the MP4 video."));
    } finally {
      setExportingVideo(false);
    }
  };

  const isDeck =
    project?.category === "Church Projector Slides" || project?.category === "Internal Presentation";
  const isPrint = project?.category === "Poster / Leaflet" || project?.category === "Monthly Newspaper";

  return (
    <main className="editor-shell">
      <aside className="editor-rail">
        <a href="/" className="brand-link">
          Studio
        </a>
        <button
          type="button"
          className={`tool ${!drawer && !motionMode ? "active" : ""}`}
          onClick={() => {
            setDrawer(undefined);
            setWorkspaceMode(current => workspaceModeFromFlags(workspaceModeFlags(current).is3D, false));
          }}
        >
          Design
        </button>
        <button
          type="button"
          className={`tool ${!drawer && motionMode ? "active" : ""}`}
          aria-pressed={motionMode}
          onClick={() => {
            setDrawer(undefined);
            setWorkspaceMode(current => {
              const flags = workspaceModeFlags(current);
              return workspaceModeFromFlags(flags.is3D, !flags.hasTimeline);
            });
          }}
        >
          Motion
        </button>
        <button
          type="button"
          className={`tool ${drawer === "versions" ? "active" : ""}`}
          onClick={() => setDrawer(current => (current === "versions" ? undefined : "versions"))}
        >
          History
        </button>
        <button
          type="button"
          className={`tool ${drawer === "provenance" ? "active" : ""}`}
          onClick={() => {
            if (drawer !== "provenance") void refreshProvenance();
            setDrawer(current => (current === "provenance" ? undefined : "provenance"));
          }}
        >
          Provenance{unreviewedAiCount > 0 ? ` (${unreviewedAiCount} AI)` : ""}
        </button>
        <button
          type="button"
          className={`tool ${drawer === "comments" ? "active" : ""}`}
          onClick={() => setDrawer(current => (current === "comments" ? undefined : "comments"))}
        >
          Comments{openCommentCount > 0 ? ` (${openCommentCount})` : ""}
        </button>
        <button
          type="button"
          className={`tool ${drawer === "ai" ? "active" : ""}`}
          onClick={() => setDrawer(current => (current === "ai" ? undefined : "ai"))}
        >
          AI Assistant
        </button>
        <button type="button" className="tool" onClick={() => setModal("share")}>
          Share
        </button>
        <button type="button" className="tool" onClick={() => setModal("social")}>
          Export
        </button>
        {project?.category === "Church Projector Slides" && (
          <button type="button" className="tool" onClick={() => setModal("projector")}>
            Projector
          </button>
        )}
        {project?.category === "Infoscreen" && (
          <button type="button" className="tool" onClick={() => setModal("sissi")}>
            Publish
          </button>
        )}
        {isPrint && (
          <button type="button" className="tool" onClick={() => setModal("print")}>
            Print
          </button>
        )}
      </aside>
      <section className="editor-stage">
        <header className="editor-toolbar">
          <div className="editor-toolbar-top">
            <div className="editor-title-row">
              {editingName && canEdit ? (
                <input
                  aria-label="Project name"
                  autoFocus
                  className="editor-title-input"
                  onBlur={() => void renameProject(draftName)}
                  onChange={event => setDraftName(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void renameProject(draftName);
                    } else if (event.key === "Escape") {
                      setEditingName(false);
                    }
                  }}
                  value={draftName}
                />
              ) : (
                <button
                  className="editor-title-btn"
                  disabled={!canEdit}
                  onClick={() => {
                    if (!project) return;
                    setDraftName(project.name);
                    setEditingName(true);
                  }}
                  title={canEdit ? "Click to rename" : undefined}
                  type="button"
                >
                  {project?.name || "Loading project…"}
                </button>
              )}
              <div className="export-menu-wrap">
                <button
                  aria-expanded={exportMenuOpen}
                  className="export-menu-trigger"
                  onClick={() => setExportMenuOpen(open => !open)}
                  type="button"
                >
                  Export ▾
                </button>
                {exportMenuOpen && (
                  <div className="export-menu-dropdown" role="menu">
                    {project && document && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          setModal("template");
                        }}
                      >
                        Save as template
                      </button>
                    )}
                    {project && document && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          setModal("valopankki");
                        }}
                      >
                        Save to Valopankki
                      </button>
                    )}
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        setModal("social");
                      }}
                    >
                      Social pack
                    </button>
                    {(motionMode || (document && hasDocumentAnimations(document))) && (
                      <button
                        disabled={exportingVideo}
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          void exportMp4();
                        }}
                      >
                        {exportingVideo ? "Exporting MP4…" : "Export MP4"}
                      </button>
                    )}
                    {isDeck && (
                      <>
                        <button
                          role="menuitem"
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            present();
                          }}
                        >
                          Present
                        </button>
                        <button
                          role="menuitem"
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            exportPdf();
                          }}
                        >
                          PDF
                        </button>
                        <button
                          role="menuitem"
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            exportPng();
                          }}
                        >
                          PNG slides
                        </button>
                      </>
                    )}
                    {project?.category === "Church Projector Slides" && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          setModal("projector");
                        }}
                      >
                        PiGateway
                      </button>
                    )}
                    {project?.category === "Infoscreen" && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          setModal("sissi");
                        }}
                      >
                        Publish SiSSi
                      </button>
                    )}
                    {isPrint && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          setModal("print");
                        }}
                      >
                        Print PDF
                      </button>
                    )}
                    {project?.category === "Poster / Leaflet" && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          setModal("sipsi");
                        }}
                      >
                        Publish SiPSi
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="editor-profile-top">
              <PresenceBar collaborators={collaborators} currentUserId={currentUser?.id} />
            </div>
          </div>
          <div className="editor-toolbar-meta">
            <span className="editor-meta-row">
              <span>
                {project?.category}
                {project?.revision ? ` · rev ${project.revision}` : ""}
                {!canEdit ? " · View only" : ""}
              </span>
              {project?.id && (
                <button
                  className="mcp-id-pill"
                  onClick={() => {
                    void navigator.clipboard?.writeText(project.id);
                    setCopiedId(true);
                    window.setTimeout(() => setCopiedId(false), 1800);
                  }}
                  title={`Copy project ID for MCP: ${project.id}`}
                  type="button"
                >
                  {copiedId ? "Copied MCP ID" : `MCP ID: ${project.id.slice(0, 8)}…`}
                </button>
              )}
              {editingFolder && canEdit ? (
                <select
                  aria-label="Project folder"
                  autoFocus
                  className="folder-chip-select"
                  onBlur={() => setEditingFolder(false)}
                  onChange={event => void changeProjectFolder(event.target.value || null)}
                  value={project?.folderId ?? ""}
                >
                  <option value="">Unfiled</option>
                  {folders.map(folder => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              ) : (
                <button
                  className="folder-chip"
                  disabled={!canEdit}
                  onClick={() => setEditingFolder(true)}
                  title={canEdit ? "Click to change folder" : undefined}
                  type="button"
                >
                  📁 {activeFolderName}
                </button>
              )}
            </span>
            <div className="editor-actions">
              {canEdit ? (
                <>
                  <span className={`save-state ${saveState}`}>
                    {saveState === "saving"
                      ? "Saving…"
                      : saveState === "error"
                        ? "Save failed"
                        : saveState === "conflict"
                          ? "Conflict"
                          : saveState}
                  </span>
                  <button disabled={saveState === "saving"} onClick={() => void save()} type="button">
                    Save
                  </button>
                </>
              ) : (
                <span className="badge muted-badge">View only</span>
              )}
              <button className="mobile-rail-dup" onClick={() => setDrawer("versions")} type="button">
                History
              </button>
              <button
                className="mobile-rail-dup"
                onClick={() => {
                  if (drawer !== "provenance") void refreshProvenance();
                  setDrawer(current => (current === "provenance" ? undefined : "provenance"));
                }}
                type="button"
              >
                Provenance{unreviewedAiCount > 0 ? ` (${unreviewedAiCount} AI)` : ""}
              </button>
              <button className="mobile-rail-dup" onClick={() => setDrawer("comments")} type="button">
                Comments{openCommentCount > 0 ? ` (${openCommentCount})` : ""}
              </button>
              <button
                className="mobile-rail-dup"
                onClick={() => setDrawer(current => (current === "ai" ? undefined : "ai"))}
                type="button"
              >
                AI Assistant
              </button>
              <button className="mobile-rail-dup" onClick={() => setModal("share")} type="button">
                Share
              </button>
            </div>
          </div>
        </header>
        {syncNotice && (
          <div className="sync-notice" role="status">
            {syncNotice}
          </div>
        )}
        {conflict && (
          <ConflictBanner
            busy={resolvingConflict}
            latestRevision={conflict.latest.revision}
            updatedBy={conflict.updatedBy}
            onLoadLatest={resolveLoadLatest}
            onOverwriteMine={() => void resolveOverwriteMine()}
            onSnapshotAndLoadLatest={() => void resolveSnapshotAndLoadLatest()}
          />
        )}
        {error && <div className="global-error">{error}</div>}
        <div className="graphics-editor-host">
          {project && document ? (
            <GraphicsEditor
              key={`${project.id}-${editorSyncNonce}`}
              actor={
                currentUser
                  ? {
                      type: "human",
                      userId: currentUser.actorId || "anonymous",
                      name: currentUser.actorPseudonym || "Contributor",
                      source: "wegra",
                    }
                  : undefined
              }
              document={document}
              initialActors={project.actors}
              initialHistory={project.history ?? undefined}
              mediaLibrary={mediaLibrary}
              mode={motionMode ? "motion" : isDeck ? "slides" : "design"}
              workspaceMode={workspaceMode}
              onWorkspaceModeChange={setWorkspaceMode}
              allow3DModes={canEdit}
              onChange={updateDocument}
              onHistoryChange={(nextHistory, nextActors) => {
                historyRef.current = nextHistory;
                actorsRef.current = nextActors;
              }}
              onUploadAsset={
                canEdit && mediaLibrary?.uploadAsset
                  ? async file => {
                      const asset = await mediaLibrary.uploadAsset!(file);
                      return mediaLibrary.toGraphicsAsset(asset);
                    }
                  : undefined
              }
            />
          ) : (
            <div className="loading">Opening document…</div>
          )}
        </div>
      </section>
      {drawer === "versions" && (
        <VersionHistoryDrawer
          canEdit={canEdit}
          clientId={clientIdRef.current}
          document={document}
          loading={versionsLoading}
          onClose={() => setDrawer(undefined)}
          onRefresh={refreshVersions}
          onRestored={(restoredProject, restoredVersion) =>
            applyServerProject(
              restoredProject,
              `Restored snapshot (${restoredVersion.label || `v${restoredVersion.versionNumber}`})`,
            )
          }
          projectId={projectId}
          versions={versions}
        />
      )}
      {drawer === "comments" && (
        <CommentsDrawer
          comments={comments}
          currentUser={currentUser}
          document={document}
          isOwner={Boolean(isOwner)}
          loading={commentsLoading}
          onClose={() => setDrawer(undefined)}
          onRefresh={refreshComments}
          projectId={projectId}
        />
      )}
      {drawer === "ai" && (
        <AiChatPanel
          canEdit={canEdit}
          onClose={() => setDrawer(undefined)}
          onProjectUpdated={updatedProject => {
            if (updatedProject.id === projectId) {
              applyServerProject(updatedProject, "Synced changes from AI Assistant");
              void refreshProvenance();
            }
          }}
          projectId={projectId}
          projectName={project?.name}
        />
      )}
      {drawer === "provenance" && (
        <ProvenanceDrawer
          canEdit={canEdit}
          clientId={clientIdRef.current}
          loading={provenanceLoading}
          onClose={() => setDrawer(undefined)}
          onProjectUpdated={updatedProject => {
            if (updatedProject.id === projectId) {
              applyServerProject(updatedProject, "Reverted AI edit");
            }
          }}
          onRefresh={refreshProvenance}
          onUpdated={setProvenance}
          projectId={projectId}
          provenance={provenance}
        />
      )}
      {project && modal === "share" && (
        <ShareModal onClose={() => setModal(undefined)} projectId={project.id} projectName={project.name} />
      )}
      {project && document && modal === "template" && (
        <SaveTemplateModal document={document} onClose={() => setModal(undefined)} project={project} />
      )}
      {document && modal === "social" && config.renderServiceUrl && (
        <SocialExportModal
          document={document}
          mediaLibrary={mediaLibrary}
          renderServiceUrl={config.renderServiceUrl}
          onClose={() => setModal(undefined)}
        />
      )}
      {document &&
        project &&
        token &&
        modal === "projector" &&
        config.renderServiceUrl &&
        config.piGatewayUrl && (
          <ProjectorModal
            baseUrl={config.piGatewayUrl}
            document={document}
            projectName={project.name}
            renderServiceUrl={config.renderServiceUrl}
            token={token}
            mediaLibrary={mediaLibrary}
            onClose={() => setModal(undefined)}
          />
        )}
      {document && project && token && modal === "sissi" && config.renderServiceUrl && config.sissiUrl && (
        <SissiModal
          baseUrl={config.sissiUrl}
          document={document}
          mediaLibrary={mediaLibrary}
          projectName={project.name}
          renderServiceUrl={config.renderServiceUrl}
          token={token}
          onClose={() => setModal(undefined)}
        />
      )}
      {document && project && modal === "print" && config.renderServiceUrl && (
        <PrintPdfModal
          document={document}
          mediaLibrary={mediaLibrary}
          projectName={project.name}
          renderServiceUrl={config.renderServiceUrl}
          onClose={() => setModal(undefined)}
        />
      )}
      {document && project && token && modal === "sipsi" && config.renderServiceUrl && config.sipsiUrl && (
        <SipsiPublishModal
          baseUrl={config.sipsiUrl}
          document={document}
          mediaLibrary={mediaLibrary}
          projectName={project.name}
          renderServiceUrl={config.renderServiceUrl}
          token={token}
          onClose={() => setModal(undefined)}
        />
      )}
      {document && project && modal === "valopankki" && mediaLibrary && (
        <ValopankkiSaveModal
          document={document}
          mediaLibrary={mediaLibrary}
          onClose={() => setModal(undefined)}
          projectId={project.id}
          projectName={project.name}
          renderServiceUrl={config.renderServiceUrl}
        />
      )}
      {modal &&
        modal !== "share" &&
        modal !== "template" &&
        ((modal === "valopankki" && !mediaLibrary) ||
          (modal !== "valopankki" &&
            (!config.renderServiceUrl ||
              (modal === "projector" && (!config.piGatewayUrl || !token)) ||
              (modal === "sissi" && (!config.sissiUrl || !token)) ||
              (modal === "sipsi" && (!config.sipsiUrl || !token))))) && (
          <Modal onClose={() => setModal(undefined)} title="Publishing unavailable">
            <p className="error">Configure the Studio render, connector and Tunnus URLs before publishing.</p>
          </Modal>
        )}
      {presentation && (
        <PresentationOverlay
          blobs={presentation}
          title={project?.name ?? "Presentation"}
          onClose={() => setPresentation(undefined)}
        />
      )}
    </main>
  );
}
