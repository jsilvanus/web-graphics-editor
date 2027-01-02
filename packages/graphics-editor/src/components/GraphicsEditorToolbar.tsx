import { useCallback, useEffect, useId, useRef, useState, type FC, type ReactNode } from "react";
import type { AlignMode, AlignReference, DistributeMode } from "../alignment";
import type { LayerType, WorkspaceMode } from "../types";
import { WORKSPACE_MODES, workspaceModeFlags } from "../workspace-mode";
import { setReferenceFromSelection, clearReference } from "../referenceStore";
import { TEXT_PAIRINGS, type TextPairingId } from "./studio/textPairings";

export type DrawingTool = "select" | "line" | "path" | "orthogonal" | "polygon" | "star" | "freehand";

const DRAWING_TOOLS: ReadonlyArray<{ id: Exclude<DrawingTool, "select">; icon: string; label: string }> = [
  { id: "line", icon: "╱", label: "Line" },
  { id: "path", icon: "⌁", label: "Path" },
  { id: "orthogonal", icon: "⌞", label: "Orthogonal" },
  { id: "polygon", icon: "△", label: "Polygon" },
  { id: "star", icon: "☆", label: "Star" },
  { id: "freehand", icon: "✎", label: "Freehand" },
];

const VECTOR_CONTEXT_LAYER_TYPES: ReadonlySet<LayerType> = new Set(["path", "line", "rectangle", "ellipse"]);

/**
 * Roving-tabindex keyboard navigation fallback for `focusgroup="toolbar wrap"`.
 * Skipped automatically when native `focusGroup` is supported by the browser.
 */
function useToolbarRovingFocus(toolbarRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const bar = toolbarRef.current;
    if (!bar || typeof HTMLElement === "undefined" || "focusGroup" in HTMLElement.prototype) return;

    const getItems = () =>
      Array.from(bar.querySelectorAll<HTMLElement>(":scope button, :scope > [role='group'] > button")).filter(
        el => !el.closest("[popover]"),
      );

    const syncTabStops = (active?: HTMLElement) => {
      const items = getItems();
      if (!items.length) return;
      const target =
        active && items.includes(active) ? active : (items.find(el => el.tabIndex === 0) ?? items[0]);
      items.forEach(item => {
        item.tabIndex = item === target ? 0 : -1;
      });
    };

    syncTabStops();

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.closest("[popover]")) return;
      const items = getItems();
      if (items.includes(target)) syncTabStops(target);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.closest("[popover]")) return;
      const items = getItems();
      const idx = items.indexOf(target);
      if (idx === -1) return;

      const rtl = getComputedStyle(bar).direction === "rtl";
      let nextIdx = -1;
      if (event.key === "ArrowRight") nextIdx = (idx + (rtl ? -1 : 1) + items.length) % items.length;
      else if (event.key === "ArrowLeft") nextIdx = (idx + (rtl ? 1 : -1) + items.length) % items.length;
      else if (event.key === "Home") nextIdx = 0;
      else if (event.key === "End") nextIdx = items.length - 1;
      else return;

      event.preventDefault();
      const next = items[nextIdx];
      syncTabStops(next);
      next?.focus();
    };

    bar.addEventListener("focusin", onFocusIn);
    bar.addEventListener("keydown", onKeyDown);
    return () => {
      bar.removeEventListener("focusin", onFocusIn);
      bar.removeEventListener("keydown", onKeyDown);
    };
  }, [toolbarRef]);
}

interface ToolbarPopoverProps {
  id: string;
  label: ReactNode;
  ariaLabel: string;
  active?: boolean;
  title?: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}

const ToolbarPopover: FC<ToolbarPopoverProps> = ({
  id,
  label,
  ariaLabel,
  active,
  title,
  className,
  children,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => {
    const el = panelRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (el && typeof el.hidePopover === "function") {
      try {
        el.hidePopover();
      } catch {
        // Ignore if already closed.
      }
    }
    setOpen(false);
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    const trigger = triggerRef.current;
    if (!panel || !trigger) return;

    const onToggle = (event: Event) => {
      const toggleEvent = event as Event & { newState?: string };
      const isOpen = toggleEvent.newState === "open";
      setOpen(isOpen);
      if (!isOpen) return;
      if (typeof CSS !== "undefined" && CSS.supports?.("position-area", "block-end")) return;
      const t = trigger.getBoundingClientRect();
      const m = panel.getBoundingClientRect();
      const below = t.bottom + m.height + 6 <= window.innerHeight;
      panel.style.top = `${Math.max(4, below ? t.bottom + 4 : t.top - m.height - 4)}px`;
      panel.style.left = `${Math.max(4, Math.min(t.left, window.innerWidth - m.width - 4))}px`;
    };

    panel.addEventListener("toggle", onToggle);
    return () => panel.removeEventListener("toggle", onToggle);
  }, []);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`ge-tb-trigger${active ? " ge-active" : ""}`}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={id}
        title={title ?? ariaLabel}
        {...({ popoverTarget: id } as Record<string, string>)}
      >
        <span>{label}</span>
        <span aria-hidden="true" className="ge-tb-caret">
          ▾
        </span>
      </button>
      <div
        ref={panelRef}
        id={id}
        className={`ge-tb-popover${className ? ` ${className}` : ""}`}
        {...({ popover: "auto" } as Record<string, string>)}
      >
        {children(close)}
      </div>
    </>
  );
};

export interface GraphicsEditorToolbarProps {
  grid: boolean;
  safe: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAdd: (type: LayerType) => void;
  onAddTextPairing?: (pairingId: TextPairingId) => void;
  onAdd3DView: () => void;
  show3DControls?: boolean;
  workspaceMode?: WorkspaceMode;
  onWorkspaceModeChange?: (mode: WorkspaceMode) => void;
  allow3DModes?: boolean;
  selectionCount?: number;
  selectedLayerType?: LayerType;
  onEditSelected3DWorld?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleGrid: () => void;
  onToggleSafe: () => void;
  onTool: (tool: DrawingTool) => void;
  activeTool: DrawingTool;
  onGroup: () => void;
  onUngroup: () => void;
  onForward: () => void;
  onBackward: () => void;
  onFront: () => void;
  onBack: () => void;
  canGroup: boolean;
  canUngroup: boolean;
  onAlign: (mode: AlignMode, reference: AlignReference) => void;
  onDistribute: (mode: DistributeMode) => void;
  onBoolean: (operation: "union" | "intersect" | "subtract") => void;
  onJoinPaths: () => void;
  onFlattenPath: () => void;
  canFlatten: boolean;
  onConvertToPath: () => void;
  onConvertToShape: () => void;
  onCopyStyle: () => void;
  onPasteStyle: () => void;
  canPasteStyle: boolean;
  canAlign: boolean;
  canJoinPaths: boolean;
  canDistribute: boolean;
  onSaveWegra: () => void;
  onOpenWegra: (file: File) => void;
  onNewDocument: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
}

export const GraphicsEditorToolbar: FC<GraphicsEditorToolbarProps> = p => {
  const uid = useId();
  const primaryBarRef = useRef<HTMLDivElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const wegraInputRef = useRef<HTMLInputElement>(null);

  useToolbarRovingFocus(primaryBarRef);

  const resolvedMode: WorkspaceMode = p.workspaceMode ?? (p.show3DControls !== false ? "3d-timeline" : "2d");
  const { is3D } = workspaceModeFlags(resolvedMode);
  const show3DTools = p.workspaceMode ? is3D : p.show3DControls !== false;
  const visibleModes = p.allow3DModes === false ? WORKSPACE_MODES.filter(m => !m.is3D) : WORKSPACE_MODES;

  const activeDrawTool = DRAWING_TOOLS.find(t => t.id === p.activeTool);
  const selectionCount = p.selectionCount ?? (p.canAlign ? 1 : 0);
  const hasSelection = selectionCount > 0 || p.canAlign;
  const showVectorContext =
    p.canGroup ||
    p.canJoinPaths ||
    p.canFlatten ||
    Boolean(p.selectedLayerType && VECTOR_CONTEXT_LAYER_TYPES.has(p.selectedLayerType));
  const show3DSelectionAction =
    show3DTools && p.selectedLayerType === "3d-view" && Boolean(p.onEditSelected3DWorld);

  return (
    <div className="ge-toolbar-shell" data-workspace-mode={resolvedMode}>
      <div
        ref={primaryBarRef}
        className="ge-toolbar"
        role="toolbar"
        aria-label="Graphic tools"
        {...({ focusgroup: "toolbar wrap" } as Record<string, string>)}
      >
        {p.onWorkspaceModeChange ? (
          <>
            <div role="group" aria-label="Workspace mode" className="ge-mode-switcher">
              {visibleModes.map(modeDef => (
                <button
                  key={modeDef.id}
                  type="button"
                  className={`ge-mode-btn${resolvedMode === modeDef.id ? " ge-active" : ""}`}
                  aria-pressed={resolvedMode === modeDef.id}
                  title={modeDef.description}
                  data-mode={modeDef.id}
                  onClick={() => p.onWorkspaceModeChange?.(modeDef.id)}
                >
                  {modeDef.shortLabel}
                </button>
              ))}
            </div>
            <span role="separator" aria-orientation="vertical" className="ge-toolbar-sep" />
          </>
        ) : null}

        <div role="group" aria-label="Document" className="ge-tb-group">
          <ToolbarPopover id={`${uid}-file`} label="File" ariaLabel="File menu" title="Document actions">
            {close => (
              <div className="ge-tb-menu-list">
                <button
                  type="button"
                  onClick={() => {
                    close();
                    p.onNewDocument();
                  }}
                >
                  New
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    wegraInputRef.current?.click();
                  }}
                >
                  Open .wegra
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    p.onSaveWegra();
                  }}
                >
                  Save .wegra
                </button>
                <div className="ge-tb-menu-divider" />
                <button
                  type="button"
                  onClick={() => {
                    close();
                    jsonInputRef.current?.click();
                  }}
                >
                  Import JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    p.onExportJson();
                  }}
                >
                  Export JSON
                </button>
              </div>
            )}
          </ToolbarPopover>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) p.onImportJson(file);
              e.currentTarget.value = "";
            }}
          />
          <input
            ref={wegraInputRef}
            type="file"
            accept=".wegra,application/zip"
            hidden
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) p.onOpenWegra(file);
              e.currentTarget.value = "";
            }}
          />
        </div>

        <div role="group" aria-label="History" className="ge-tb-group">
          <button
            type="button"
            onClick={p.onUndo}
            disabled={!p.canUndo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
          >
            ↶
          </button>
          <button
            type="button"
            onClick={p.onRedo}
            disabled={!p.canRedo}
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
          >
            ↷
          </button>
        </div>

        <span role="separator" aria-orientation="vertical" className="ge-toolbar-sep" />

        <div role="group" aria-label="Tools menu" className="ge-tb-group">
          <ToolbarPopover
            id={`${uid}-tools`}
            label="Tools"
            ariaLabel="Tools menu"
            title="Insert, drawing, view, and selection tools (also available via right-click)"
            className="ge-tb-popover-wide"
          >
            {close => (
              <div className="ge-tb-menu-sections">
                <div className="ge-tb-menu-heading">Insert</div>
                <div className="ge-tb-menu-grid ge-tb-menu-grid-2">
                  <button
                    type="button"
                    onClick={() => {
                      p.onAdd("text");
                      close();
                    }}
                  >
                    ＋ Text
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      p.onAdd("rectangle");
                      close();
                    }}
                  >
                    ＋ Rectangle
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      p.onAdd("ellipse");
                      close();
                    }}
                  >
                    ＋ Ellipse
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      p.onAdd("image");
                      close();
                    }}
                  >
                    ＋ Image
                  </button>
                  {show3DTools ? (
                    <button
                      type="button"
                      className="ge-tb-3d-btn"
                      onClick={() => {
                        p.onAdd3DView();
                        close();
                      }}
                    >
                      ＋ 3D View
                    </button>
                  ) : null}
                </div>
                {p.onAddTextPairing ? (
                  <label className="ge-tb-menu-field">
                    <span>Text pairing</span>
                    <select
                      aria-label="Add text pairing"
                      value=""
                      onChange={event => {
                        const val = event.currentTarget.value as TextPairingId | "";
                        if (val) {
                          p.onAddTextPairing?.(val);
                          close();
                        }
                      }}
                    >
                      <option value="">＋ Text pairing…</option>
                      {TEXT_PAIRINGS.map(pairing => (
                        <option key={pairing.id} value={pairing.id}>
                          {pairing.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <div className="ge-tb-menu-divider" />
                <div className="ge-tb-menu-heading">Draw Tools</div>
                <div className="ge-tb-menu-grid ge-tb-menu-grid-2">
                  <button
                    type="button"
                    className={p.activeTool === "select" ? "ge-active" : ""}
                    aria-pressed={p.activeTool === "select"}
                    onClick={() => {
                      p.onTool("select");
                      close();
                    }}
                  >
                    ↖ Select
                  </button>
                  {DRAWING_TOOLS.map(tool => (
                    <button
                      key={tool.id}
                      type="button"
                      className={p.activeTool === tool.id ? "ge-active" : ""}
                      aria-pressed={p.activeTool === tool.id}
                      onClick={() => {
                        p.onTool(tool.id);
                        close();
                      }}
                    >
                      {tool.icon} {tool.label}
                    </button>
                  ))}
                </div>

                {hasSelection ? (
                  <>
                    <div className="ge-tb-menu-divider" />
                    <div className="ge-tb-menu-heading">Selection</div>
                    <div className="ge-tb-menu-grid ge-tb-menu-grid-2">
                      {show3DSelectionAction ? (
                        <button
                          type="button"
                          className="ge-tb-3d-btn"
                          onClick={() => {
                            p.onEditSelected3DWorld?.();
                            close();
                          }}
                        >
                          Edit 3D World
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          p.onDuplicate();
                          close();
                        }}
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        className="ge-tb-danger"
                        onClick={() => {
                          p.onDelete();
                          close();
                        }}
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        disabled={!p.canGroup}
                        onClick={() => {
                          p.onGroup();
                          close();
                        }}
                      >
                        Group
                      </button>
                      <button
                        type="button"
                        disabled={!p.canUngroup}
                        onClick={() => {
                          p.onUngroup();
                          close();
                        }}
                      >
                        Ungroup
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          p.onForward();
                          close();
                        }}
                      >
                        ↑ Forward
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          p.onBackward();
                          close();
                        }}
                      >
                        ↓ Back
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          p.onFront();
                          close();
                        }}
                      >
                        ⇈ Frontmost
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          p.onBack();
                          close();
                        }}
                      >
                        ⇊ Backmost
                      </button>
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          p.onCopyStyle();
                          close();
                        }}
                      >
                        Copy style
                      </button>
                      <button
                        type="button"
                        disabled={!p.canPasteStyle}
                        onClick={() => {
                          p.onPasteStyle();
                          close();
                        }}
                      >
                        Paste style
                      </button>
                    </div>

                    <div className="ge-tb-menu-heading">Align to Canvas</div>
                    <div className="ge-tb-menu-grid">
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          p.onAlign("left", "canvas");
                          close();
                        }}
                      >
                        Left
                      </button>
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          p.onAlign("center-x", "canvas");
                          close();
                        }}
                      >
                        Center X
                      </button>
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          p.onAlign("right", "canvas");
                          close();
                        }}
                      >
                        Right
                      </button>
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          p.onAlign("top", "canvas");
                          close();
                        }}
                      >
                        Top
                      </button>
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          p.onAlign("center-y", "canvas");
                          close();
                        }}
                      >
                        Center Y
                      </button>
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          p.onAlign("bottom", "canvas");
                          close();
                        }}
                      >
                        Bottom
                      </button>
                    </div>
                    <div className="ge-tb-menu-grid ge-tb-menu-grid-2">
                      <button
                        type="button"
                        disabled={!p.canDistribute}
                        onClick={() => {
                          p.onDistribute("horizontal");
                          close();
                        }}
                      >
                        Distribute H
                      </button>
                      <button
                        type="button"
                        disabled={!p.canDistribute}
                        onClick={() => {
                          p.onDistribute("vertical");
                          close();
                        }}
                      >
                        Distribute V
                      </button>
                      <button
                        type="button"
                        disabled={!p.canAlign}
                        onClick={() => {
                          setReferenceFromSelection();
                          close();
                        }}
                      >
                        Set reference
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearReference();
                          close();
                        }}
                      >
                        Clear reference
                      </button>
                    </div>

                    {showVectorContext ? (
                      <>
                        <div className="ge-tb-menu-heading">Path &amp; Vector</div>
                        <div className="ge-tb-menu-grid ge-tb-menu-grid-2">
                          <button
                            type="button"
                            disabled={!p.canGroup}
                            onClick={() => {
                              p.onBoolean("union");
                              close();
                            }}
                          >
                            Union
                          </button>
                          <button
                            type="button"
                            disabled={!p.canGroup}
                            onClick={() => {
                              p.onBoolean("intersect");
                              close();
                            }}
                          >
                            Intersect
                          </button>
                          <button
                            type="button"
                            disabled={!p.canGroup}
                            onClick={() => {
                              p.onBoolean("subtract");
                              close();
                            }}
                          >
                            Subtract
                          </button>
                          <button
                            type="button"
                            disabled={!p.canJoinPaths}
                            onClick={() => {
                              p.onJoinPaths();
                              close();
                            }}
                          >
                            Join paths
                          </button>
                          <button
                            type="button"
                            disabled={!p.canFlatten}
                            onClick={() => {
                              p.onFlattenPath();
                              close();
                            }}
                          >
                            Flatten path
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              p.onConvertToPath();
                              close();
                            }}
                          >
                            Shape → Path
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              p.onConvertToShape();
                              close();
                            }}
                          >
                            Path → Shape
                          </button>
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}

                <div className="ge-tb-menu-divider" />
                <div className="ge-tb-menu-heading">Canvas Guides</div>
                <div className="ge-tb-menu-grid ge-tb-menu-grid-2">
                  <button
                    type="button"
                    className={p.grid ? "ge-active" : ""}
                    aria-pressed={p.grid}
                    onClick={() => {
                      p.onToggleGrid();
                      close();
                    }}
                  >
                    {p.grid ? "✓ Grid" : "Grid"}
                  </button>
                  <button
                    type="button"
                    className={p.safe ? "ge-active" : ""}
                    aria-pressed={p.safe}
                    onClick={() => {
                      p.onToggleSafe();
                      close();
                    }}
                  >
                    {p.safe ? "✓ Safe area" : "Safe area"}
                  </button>
                </div>
              </div>
            )}
          </ToolbarPopover>

          {activeDrawTool ? (
            <button
              type="button"
              className="ge-active"
              title="Click to return to Select tool (V / Esc)"
              onClick={() => p.onTool("select")}
            >
              {activeDrawTool.icon} {activeDrawTool.label} ×
            </button>
          ) : null}
        </div>

        <span className="ge-spacer" />

        <span className="ge-context-hint">Right-click for tools · Scroll to zoom · Space+drag to pan</span>
      </div>
    </div>
  );
};
