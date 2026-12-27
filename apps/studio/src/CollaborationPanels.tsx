import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { GraphicsDocument } from "@jsilvanus/graphics-editor";
import { studioApi, withBasePath } from "./api";
import {
  DESIGN_CATEGORIES,
  type CollaboratorPresence,
  type DesignCategory,
  type DesignComment,
  type DesignRecord,
  type DesignVersion,
  type ProjectProvenanceResponse,
  type ProjectSharingInfo,
  type StudioUser,
} from "./types";

function formatTimestamp(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

export function Drawer({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const headingId = useId();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      <aside aria-labelledby={headingId} aria-modal="true" className="studio-drawer" role="dialog">
        <header className="drawer-header">
          <h2 id={headingId}>{title}</h2>
          <button aria-label="Close" className="icon-button" onClick={onClose} type="button">
            ×
          </button>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function PresenceBar({
  collaborators,
  currentUserId,
}: {
  collaborators: CollaboratorPresence[];
  currentUserId?: string;
}) {
  if (collaborators.length === 0) return null;
  const visible = collaborators.slice(0, 5);
  const overflow = collaborators.length - visible.length;
  return (
    <div aria-label="Active collaborators" className="presence-bar" role="group">
      {visible.map(person => {
        const isSelf = currentUserId && person.userId === currentUserId;
        const label = `${person.name}${isSelf ? " (you)" : ""} — ${person.role}`;
        return (
          <span
            className="presence-avatar"
            key={person.userId}
            style={{ backgroundColor: person.color }}
            title={label}
          >
            {initialsFor(person.name)}
          </span>
        );
      })}
      {overflow > 0 && <span className="presence-overflow">+{overflow}</span>}
    </div>
  );
}

export function ConflictBanner({
  updatedBy,
  latestRevision,
  busy,
  onLoadLatest,
  onOverwriteMine,
  onSnapshotAndLoadLatest,
}: {
  updatedBy?: string;
  latestRevision?: number;
  busy: boolean;
  onLoadLatest: () => void;
  onOverwriteMine: () => void;
  onSnapshotAndLoadLatest: () => void;
}) {
  return (
    <div className="conflict-banner" role="alert">
      <div className="conflict-banner-text">
        <strong>Sync conflict detected</strong>
        <span>
          {updatedBy ? `${updatedBy} saved a newer revision` : "Another collaborator saved a newer revision"}
          {latestRevision ? ` (rev ${latestRevision})` : ""}. Choose how to resolve your unsaved edits.
        </span>
      </div>
      <div className="conflict-banner-actions">
        <button disabled={busy} onClick={onSnapshotAndLoadLatest} type="button">
          Save mine as version &amp; load latest
        </button>
        <button disabled={busy} onClick={onLoadLatest} type="button">
          Load latest
        </button>
        <button className="primary" disabled={busy} onClick={onOverwriteMine} type="button">
          Overwrite with mine
        </button>
      </div>
    </div>
  );
}

export function VersionHistoryDrawer({
  projectId,
  versions,
  loading,
  canEdit,
  document,
  onRefresh,
  onRestored,
  onClose,
  clientId,
}: {
  projectId: string;
  versions: DesignVersion[];
  loading: boolean;
  canEdit: boolean;
  document?: GraphicsDocument;
  onRefresh: () => Promise<void>;
  onRestored: (project: DesignRecord, version: DesignVersion) => void;
  onClose: () => void;
  clientId: string;
}) {
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const createSnapshot = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || !document) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await studioApi.createVersion(projectId, {
        label: label.trim() || undefined,
        document: document as unknown as Record<string, unknown>,
      });
      setLabel("");
      setStatus("Saved version snapshot");
      await onRefresh();
    } catch (cause) {
      setError(errorMessage(cause, "Could not save version"));
    } finally {
      setBusy(false);
    }
  };

  const restore = async (versionId: string) => {
    if (!canEdit) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await studioApi.restoreVersion(projectId, versionId, clientId);
      setConfirmRestoreId(null);
      setStatus(`Restored v${result.restoredFrom.versionNumber}`);
      onRestored(result.project, result.version);
      await onRefresh();
    } catch (cause) {
      setError(errorMessage(cause, "Could not restore version"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer onClose={onClose} title="Version history">
      {canEdit && (
        <form className="drawer-form" onSubmit={createSnapshot}>
          <label className="field">
            Save named version
            <input
              disabled={busy}
              onChange={event => setLabel(event.target.value)}
              placeholder="e.g. Ready for Sunday review"
              value={label}
            />
          </label>
          <button className="primary" disabled={busy || !document} type="submit">
            {busy ? "Saving…" : "Save version"}
          </button>
        </form>
      )}
      {status && (
        <p className="workflow-status" role="status">
          {status}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading versions…</p>
      ) : versions.length === 0 ? (
        <p className="muted">No saved versions yet. Save a named snapshot to create a restore point.</p>
      ) : (
        <ul className="version-list">
          {versions.map(version => (
            <li className="version-item" key={version.id}>
              <div className="version-meta">
                <strong>v{version.versionNumber}</strong>
                <span className={version.label ? "badge" : "badge muted-badge"}>
                  {version.label || "Auto-save"}
                </span>
              </div>
              <div className="version-sub">
                <span>{version.createdByName}</span>
                <span>{formatTimestamp(version.createdAt)}</span>
              </div>
              {canEdit && (
                <div className="version-actions">
                  {confirmRestoreId === version.id ? (
                    <>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => void restore(version.id)}
                        type="button"
                      >
                        Confirm restore
                      </button>
                      <button disabled={busy} onClick={() => setConfirmRestoreId(null)} type="button">
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button disabled={busy} onClick={() => setConfirmRestoreId(version.id)} type="button">
                      Restore
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}

export function CommentsDrawer({
  projectId,
  comments,
  loading,
  document,
  currentUser,
  isOwner,
  onRefresh,
  onClose,
}: {
  projectId: string;
  comments: DesignComment[];
  loading: boolean;
  document?: GraphicsDocument;
  currentUser?: StudioUser;
  isOwner: boolean;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<"open" | "resolved" | "all">("open");
  const [body, setBody] = useState("");
  const [pageId, setPageId] = useState("");
  const [layerId, setLayerId] = useState("");
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pages = useMemo(() => {
    const rawPages = Array.isArray(document?.pages) ? document.pages : [];
    return rawPages.map((page, index) => ({
      id: page.id || `page-${index + 1}`,
      name: page.name || `Page ${index + 1}`,
    }));
  }, [document]);

  const layers = useMemo(() => {
    const seen = new Map<string, string>();
    const addLayer = (layer: { id?: string; name?: string; type?: string }) => {
      if (!layer?.id || seen.has(layer.id)) return;
      seen.set(layer.id, layer.name || `${layer.type || "Layer"} (${layer.id.slice(0, 6)})`);
    };
    if (Array.isArray(document?.layers)) {
      document.layers.forEach(addLayer);
    }
    if (Array.isArray(document?.pages)) {
      document.pages.forEach(page => {
        if (Array.isArray(page.layers)) page.layers.forEach(addLayer);
      });
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [document]);

  const { roots, repliesByParent, openCount, resolvedCount } = useMemo(() => {
    const map = new Map<string, DesignComment[]>();
    const top: DesignComment[] = [];
    for (const item of comments) {
      if (item.parentId) {
        const list = map.get(item.parentId) ?? [];
        list.push(item);
        map.set(item.parentId, list);
      } else {
        top.push(item);
      }
    }
    const open = top.filter(item => !item.resolved).length;
    const resolved = top.filter(item => item.resolved).length;
    const visible = top.filter(item =>
      filter === "all" ? true : filter === "resolved" ? item.resolved : !item.resolved,
    );
    return { roots: visible, repliesByParent: map, openCount: open, resolvedCount: resolved };
  }, [comments, filter]);

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError("");
    try {
      await studioApi.createComment(projectId, {
        body: body.trim(),
        pageId: pageId || null,
        layerId: layerId || null,
      });
      setBody("");
      await onRefresh();
    } catch (cause) {
      setError(errorMessage(cause, "Could not post comment"));
    } finally {
      setBusy(false);
    }
  };

  const submitReply = async (parentId: string) => {
    if (!replyBody.trim()) return;
    setBusy(true);
    setError("");
    try {
      await studioApi.createComment(projectId, { body: replyBody.trim(), parentId });
      setReplyBody("");
      setReplyingTo(null);
      await onRefresh();
    } catch (cause) {
      setError(errorMessage(cause, "Could not post reply"));
    } finally {
      setBusy(false);
    }
  };

  const toggleResolve = async (comment: DesignComment) => {
    setBusy(true);
    setError("");
    try {
      await studioApi.updateComment(projectId, comment.id, { resolved: !comment.resolved });
      await onRefresh();
    } catch (cause) {
      setError(errorMessage(cause, "Could not update comment"));
    } finally {
      setBusy(false);
    }
  };

  const removeComment = async (commentId: string) => {
    setBusy(true);
    setError("");
    try {
      await studioApi.deleteComment(projectId, commentId);
      await onRefresh();
    } catch (cause) {
      setError(errorMessage(cause, "Could not delete comment"));
    } finally {
      setBusy(false);
    }
  };

  const pageName = (id: string) => pages.find(page => page.id === id)?.name || id;
  const layerName = (id: string) => layers.find(layer => layer.id === id)?.name || id;

  return (
    <Drawer onClose={onClose} title="Review comments">
      <div className="segmented-tabs" role="tablist">
        <button
          aria-selected={filter === "open"}
          className={filter === "open" ? "active" : ""}
          onClick={() => setFilter("open")}
          role="tab"
          type="button"
        >
          Open ({openCount})
        </button>
        <button
          aria-selected={filter === "resolved"}
          className={filter === "resolved" ? "active" : ""}
          onClick={() => setFilter("resolved")}
          role="tab"
          type="button"
        >
          Resolved ({resolvedCount})
        </button>
        <button
          aria-selected={filter === "all"}
          className={filter === "all" ? "active" : ""}
          onClick={() => setFilter("all")}
          role="tab"
          type="button"
        >
          All
        </button>
      </div>

      <form className="drawer-form" onSubmit={submitComment}>
        <label className="field">
          Add a comment
          <textarea
            disabled={busy}
            onChange={event => setBody(event.target.value)}
            placeholder="Share feedback or request an edit…"
            value={body}
          />
        </label>
        {(pages.length > 0 || layers.length > 0) && (
          <div className="anchor-row">
            {pages.length > 0 && (
              <label className="field">
                Page (optional)
                <select value={pageId} onChange={event => setPageId(event.target.value)}>
                  <option value="">All pages</option>
                  {pages.map(page => (
                    <option key={page.id} value={page.id}>
                      {page.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {layers.length > 0 && (
              <label className="field">
                Layer (optional)
                <select value={layerId} onChange={event => setLayerId(event.target.value)}>
                  <option value="">Any layer</option>
                  {layers.map(layer => (
                    <option key={layer.id} value={layer.id}>
                      {layer.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        <button className="primary" disabled={busy || !body.trim()} type="submit">
          {busy ? "Posting…" : "Post comment"}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading comments…</p>
      ) : roots.length === 0 ? (
        <p className="muted">No comments in this view.</p>
      ) : (
        <ul className="comment-list">
          {roots.map(comment => {
            const replies = repliesByParent.get(comment.id) ?? [];
            const canDelete = isOwner || (currentUser && currentUser.id === comment.authorId);
            return (
              <li className={`comment-thread ${comment.resolved ? "resolved" : ""}`} key={comment.id}>
                <div className="comment-header">
                  <strong>{comment.authorName}</strong>
                  <span>{formatTimestamp(comment.createdAt)}</span>
                </div>
                {(comment.pageId || comment.layerId) && (
                  <div className="comment-anchors">
                    {comment.pageId && <span className="badge">Page: {pageName(comment.pageId)}</span>}
                    {comment.layerId && <span className="badge">Layer: {layerName(comment.layerId)}</span>}
                  </div>
                )}
                <p className="comment-body">{comment.body}</p>
                <div className="comment-actions">
                  <button disabled={busy} onClick={() => void toggleResolve(comment)} type="button">
                    {comment.resolved ? "Reopen" : "Resolve"}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => setReplyingTo(replyingTo === comment.id ? null : comment.id)}
                    type="button"
                  >
                    Reply
                  </button>
                  {canDelete && (
                    <button disabled={busy} onClick={() => void removeComment(comment.id)} type="button">
                      Delete
                    </button>
                  )}
                </div>
                {replies.length > 0 && (
                  <ul className="reply-list">
                    {replies.map(reply => (
                      <li className="reply-item" key={reply.id}>
                        <div className="comment-header">
                          <strong>{reply.authorName}</strong>
                          <span>{formatTimestamp(reply.createdAt)}</span>
                        </div>
                        <p className="comment-body">{reply.body}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {replyingTo === comment.id && (
                  <div className="reply-form">
                    <input
                      disabled={busy}
                      onChange={event => setReplyBody(event.target.value)}
                      placeholder="Write a reply…"
                      value={replyBody}
                    />
                    <button
                      className="primary"
                      disabled={busy || !replyBody.trim()}
                      onClick={() => void submitReply(comment.id)}
                      type="button"
                    >
                      Send
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}

export function ShareModal({
  projectId,
  projectName,
  onClose,
}: {
  projectId: string;
  projectName: string;
  onClose: () => void;
}) {
  const headingId = useId();
  const [sharing, setSharing] = useState<ProjectSharingInfo>();
  const [loading, setLoading] = useState(true);
  const [inviteTarget, setInviteTarget] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [linkRole, setLinkRole] = useState<"editor" | "viewer">("viewer");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      setSharing(await studioApi.sharing(projectId));
    } catch (cause) {
      setError(errorMessage(cause, "Could not load sharing settings"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    const target = inviteTarget.trim();
    if (!target) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const isEmail = target.includes("@");
      await studioApi.addCollaborator(projectId, {
        userId: isEmail ? undefined : target,
        email: isEmail ? target : undefined,
        role: inviteRole,
      });
      setInviteTarget("");
      setStatus(`Shared with ${target} as ${inviteRole}`);
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Could not add collaborator"));
    } finally {
      setBusy(false);
    }
  };

  const removeCollaborator = async (userId: string) => {
    setBusy(true);
    setError("");
    try {
      await studioApi.removeCollaborator(projectId, userId);
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Could not remove collaborator"));
    } finally {
      setBusy(false);
    }
  };

  const createLink = async () => {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await studioApi.createShareLink(projectId, { role: linkRole });
      setStatus(`Created ${linkRole} share link`);
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Could not create share link"));
    } finally {
      setBusy(false);
    }
  };

  const revokeLink = async (linkId: string) => {
    setBusy(true);
    setError("");
    try {
      await studioApi.revokeShareLink(projectId, linkId);
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Could not revoke share link"));
    } finally {
      setBusy(false);
    }
  };

  const copyUrl = async (linkId: string, url: string) => {
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${withBasePath(url)}` : withBasePath(url);
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(linkId);
      window.setTimeout(() => setCopiedId(current => (current === linkId ? null : current)), 2000);
    } catch {
      setStatus(fullUrl);
    }
  };

  const isOwner = sharing?.accessRole === "owner";

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      <section aria-labelledby={headingId} aria-modal="true" className="studio-modal" role="dialog">
        <header>
          <h2 id={headingId}>Share “{projectName}”</h2>
          <button aria-label="Close" className="icon-button" onClick={onClose} type="button">
            ×
          </button>
        </header>

        {loading ? (
          <p className="muted">Loading sharing settings…</p>
        ) : (
          <>
            {isOwner ? (
              <form className="share-invite-form" onSubmit={invite}>
                <label className="field">
                  Invite parish colleague (email or user ID)
                  <input
                    disabled={busy}
                    onChange={event => setInviteTarget(event.target.value)}
                    placeholder="colleague@riihimaenseurakunta.fi"
                    value={inviteTarget}
                  />
                </label>
                <div className="share-row">
                  <select
                    aria-label="Collaborator role"
                    disabled={busy}
                    value={inviteRole}
                    onChange={event => setInviteRole(event.target.value as "editor" | "viewer")}
                  >
                    <option value="editor">Can edit</option>
                    <option value="viewer">Can view &amp; comment</option>
                  </select>
                  <button className="primary" disabled={busy || !inviteTarget.trim()} type="submit">
                    Add person
                  </button>
                </div>
              </form>
            ) : (
              <p className="muted">
                Your access level: <strong>{sharing?.accessRole}</strong>. Only the project owner can change
                sharing permissions.
              </p>
            )}

            <div className="share-section">
              <h3>People with access</h3>
              {sharing?.collaborators.length ? (
                <ul className="share-list">
                  {sharing.collaborators.map(person => (
                    <li key={person.userId}>
                      <div>
                        <strong>{person.userName}</strong>
                        {person.userEmail && <small>{person.userEmail}</small>}
                      </div>
                      <div className="share-item-actions">
                        <span className="badge">{person.role}</span>
                        {isOwner && (
                          <button
                            disabled={busy}
                            onClick={() => void removeCollaborator(person.userId)}
                            type="button"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No collaborators added yet.</p>
              )}
            </div>

            {isOwner && (
              <div className="share-section">
                <h3>Share links</h3>
                <div className="share-row">
                  <select
                    aria-label="Share link access"
                    disabled={busy}
                    value={linkRole}
                    onChange={event => setLinkRole(event.target.value as "editor" | "viewer")}
                  >
                    <option value="viewer">Viewer link (read &amp; comment)</option>
                    <option value="editor">Editor link (co-author)</option>
                  </select>
                  <button disabled={busy} onClick={() => void createLink()} type="button">
                    Create link
                  </button>
                </div>
                {sharing?.shareLinks.length ? (
                  <ul className="share-list">
                    {sharing.shareLinks.map(link => (
                      <li key={link.id}>
                        <div className="share-link-info">
                          <span className="badge">{link.role}</span>
                          <code>{withBasePath(link.url)}</code>
                        </div>
                        <div className="share-item-actions">
                          <button onClick={() => void copyUrl(link.id, link.url)} type="button">
                            {copiedId === link.id ? "Copied" : "Copy link"}
                          </button>
                          <button disabled={busy} onClick={() => void revokeLink(link.id)} type="button">
                            Revoke
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No active share links.</p>
                )}
              </div>
            )}
          </>
        )}

        {status && (
          <p className="workflow-status" role="status">
            {status}
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <footer>
          <button onClick={onClose} type="button">
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}

export function SaveTemplateModal({
  project,
  document,
  onClose,
}: {
  project: DesignRecord;
  document: GraphicsDocument;
  onClose: () => void;
}) {
  const headingId = useId();
  const [name, setName] = useState(`${project.name} template`);
  const [category, setCategory] = useState<DesignCategory>(project.category);
  const [description, setDescription] = useState(project.description || "");
  const [isShared, setIsShared] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await studioApi.createTemplate({
        name: name.trim(),
        category,
        description: description.trim(),
        document: document as unknown as Record<string, unknown>,
        isShared,
      });
      setStatus(isShared ? "Saved as shared parish template" : "Saved to your private templates");
    } catch (cause) {
      setError(errorMessage(cause, "Could not save template"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      <section aria-labelledby={headingId} aria-modal="true" className="studio-modal" role="dialog">
        <header>
          <h2 id={headingId}>Save as template</h2>
          <button aria-label="Close" className="icon-button" onClick={onClose} type="button">
            ×
          </button>
        </header>
        <form onSubmit={submit}>
          <label className="field">
            Template name
            <input disabled={busy} onChange={event => setName(event.target.value)} value={name} />
          </label>
          <label className="field">
            Category
            <select
              disabled={busy}
              value={category}
              onChange={event => setCategory(event.target.value as DesignCategory)}
            >
              {DESIGN_CATEGORIES.map(item => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Description
            <textarea
              disabled={busy}
              onChange={event => setDescription(event.target.value)}
              placeholder="When should parish staff use this template?"
              value={description}
            />
          </label>
          <label className="check-field">
            <input
              checked={isShared}
              disabled={busy}
              onChange={event => setIsShared(event.target.checked)}
              type="checkbox"
            />
            Share with all parish users in Template Gallery
          </label>
          {status && (
            <p className="workflow-status" role="status">
              {status}
            </p>
          )}
          {error && <p className="error">{error}</p>}
          <footer>
            <button disabled={busy} onClick={onClose} type="button">
              Close
            </button>
            <button className="primary" disabled={busy || !name.trim()} type="submit">
              {busy ? "Saving…" : isShared ? "Save shared template" : "Save private template"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

export function ProvenanceDrawer({
  projectId,
  provenance,
  loading,
  canEdit,
  clientId,
  onRefresh,
  onUpdated,
  onProjectUpdated,
  onClose,
}: {
  projectId: string;
  provenance?: ProjectProvenanceResponse;
  loading: boolean;
  canEdit: boolean;
  clientId: string;
  onRefresh: () => void;
  onUpdated: (next: ProjectProvenanceResponse) => void;
  onProjectUpdated?: (project: DesignRecord) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "ai" | "unreviewed" | "human">("all");
  const [busyLayerId, setBusyLayerId] = useState<string>();
  const [error, setError] = useState("");
  const [downloadingManifest, setDownloadingManifest] = useState(false);
  const [includeIdentities, setIncludeIdentities] = useState(false);

  const layers = provenance?.layers ?? [];
  const filtered = layers.filter(layer => {
    if (filter === "ai") return layer.summary.hasAiContent;
    if (filter === "unreviewed") return layer.summary.reviewStatus === "unreviewed";
    if (filter === "human") return !layer.summary.hasAiContent;
    return true;
  });

  const handleReview = async (layerId: string, decision: "accept" | "reject", revertToPrevious = false) => {
    setBusyLayerId(layerId);
    setError("");
    try {
      const result = await studioApi.reviewLayerProvenance(projectId, layerId, {
        decision,
        revertToPrevious,
        clientId,
      });
      if (result.project) {
        onProjectUpdated?.(result.project);
      }
      const next = await studioApi.provenance(projectId);
      onUpdated(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not record provenance review.");
    } finally {
      setBusyLayerId(undefined);
    }
  };

  const handleDownloadManifest = async () => {
    setDownloadingManifest(true);
    setError("");
    try {
      const data = await studioApi.provenance(projectId, {
        includeManifest: true,
        includeIdentities,
      });
      if (!data.manifest) return;
      const blob = new Blob([JSON.stringify(data.manifest, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(blob);
      const a = window.document.createElement("a");
      a.href = href;
      a.download = `provenance-${projectId.slice(0, 8)}.c2pa.json`;
      a.click();
      URL.revokeObjectURL(href);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not download C2PA manifest.");
    } finally {
      setDownloadingManifest(false);
    }
  };

  const summary = provenance?.summary;
  const actors = provenance?.actors?.actors ?? {};

  return (
    <Drawer onClose={onClose} title="Edit provenance & audit">
      {summary && (
        <div className="provenance-summary">
          <div className="provenance-bar-header">
            <strong>{summary.aiContentPercentage}% AI-assisted</strong>
            <span className="muted">
              {summary.humanLayers} human · {summary.aiGeneratedLayers} AI created ·{" "}
              {summary.aiModifiedLayers} AI edited
            </span>
          </div>
          <div
            aria-label="Human vs AI layer proportion"
            className="provenance-bar"
            role="progressbar"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={summary.aiContentPercentage}
          >
            <div className="provenance-bar-ai" style={{ width: `${summary.aiContentPercentage}%` }} />
          </div>
          <div className="provenance-metrics">
            <span className="badge">Layers: {summary.totalLayers}</span>
            {summary.aiUnreviewedLayers > 0 && (
              <span className="badge warning">Needs review: {summary.aiUnreviewedLayers}</span>
            )}
            {summary.aiAcceptedLayers > 0 && (
              <span className="badge success">Accepted: {summary.aiAcceptedLayers}</span>
            )}
            <label className="check-field" style={{ fontSize: "12px" }}>
              <input
                checked={includeIdentities}
                onChange={event => setIncludeIdentities(event.target.checked)}
                type="checkbox"
              />
              Include contributor IDs &amp; names
            </label>
            <button
              className="secondary-btn"
              disabled={downloadingManifest}
              onClick={handleDownloadManifest}
              type="button"
            >
              {downloadingManifest ? "Exporting…" : "C2PA manifest"}
            </button>
          </div>
        </div>
      )}

      <div className="segmented-tabs" role="tablist" aria-label="Filter layer provenance">
        {(
          [
            ["all", "All"],
            ["ai", "AI-touched"],
            ["unreviewed", "Needs review"],
            ["human", "Human"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            aria-selected={filter === id}
            className={filter === id ? "active" : ""}
            onClick={() => setFilter(id)}
            role="tab"
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading provenance…</p>
      ) : filtered.length === 0 ? (
        <p className="muted">No layers match this filter.</p>
      ) : (
        <ul className="version-list">
          {filtered.map(layer => {
            const s = layer.summary;
            const busy = busyLayerId === layer.layerId;
            return (
              <li className="version-item" key={layer.layerId}>
                <div className="version-meta">
                  <strong>{layer.layerName || layer.layerId}</strong>
                  <span className="badge">{layer.layerType || "layer"}</span>
                  <span className="muted-badge">
                    {s.aiOrigin === "ai-generated"
                      ? "AI generated"
                      : s.aiOrigin === "ai-modified"
                        ? "AI modified"
                        : "Human"}
                  </span>
                  {s.reviewStatus !== "not-applicable" && (
                    <span className={`badge ${s.reviewStatus === "unreviewed" ? "warning" : ""}`}>
                      {s.reviewStatus === "unreviewed"
                        ? "Needs review"
                        : s.reviewStatus === "accepted"
                          ? "Accepted"
                          : "Rejected"}
                    </span>
                  )}
                  <span className="muted-badge" title={s.currentContentHash}>
                    sha256:{s.currentContentHash?.slice(0, 8) || "—"} {s.hashChainValid ? "✓" : "⚠"}
                  </span>
                </div>
                {canEdit && s.hasAiContent && (
                  <div className="version-actions">
                    <button
                      disabled={busy}
                      onClick={() => handleReview(layer.layerId, "accept", false)}
                      type="button"
                    >
                      Accept AI edit
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => handleReview(layer.layerId, "reject", false)}
                      type="button"
                    >
                      Reject
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => handleReview(layer.layerId, "reject", true)}
                      type="button"
                    >
                      Reject &amp; revert
                    </button>
                  </div>
                )}
                <ul className="provenance-events">
                  {layer.events.map((ev, index) => {
                    const actorLabel = actors[ev.actorId]?.pseudonym || ev.actorId;
                    return (
                      <li key={ev.id || `${layer.layerId}-${index}`}>
                        <span className="badge">{ev.eventType}</span> <span>{actorLabel}</span>{" "}
                        {ev.aiProvider && (
                          <span className="muted">
                            ({ev.aiProvider}/{ev.aiModel || "default"}
                            {ev.aiTool ? ` · ${ev.aiTool}` : ""})
                          </span>
                        )}
                        <span className="muted">
                          {" "}
                          · {formatTimestamp(ev.createdAt || new Date(ev.timestamp).toISOString())}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      <div className="drawer-footer">
        <button onClick={onRefresh} type="button">
          Refresh
        </button>
      </div>
    </Drawer>
  );
}
