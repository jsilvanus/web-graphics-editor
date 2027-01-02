import {
  useEffect,
  useId,
  useRef,
  useState,
  type FC,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import type { AlignMode, AlignReference, DistributeMode } from "../../alignment";
import type { LayerType } from "../../types";
import type { DrawingTool } from "../GraphicsEditorToolbar";
import { clearReference, setReferenceFromSelection } from "../../referenceStore";
import { TEXT_PAIRINGS, type TextPairingId } from "../studio/textPairings";

export interface CanvasContextMenuState {
  kind?: "layer" | "canvas";
  layerId: string | null;
  x: number;
  y: number;
  canvasX?: number;
  canvasY?: number;
}

const DRAWING_TOOLS: ReadonlyArray<{ id: DrawingTool; icon: string; label: string; shortcut?: string }> = [
  { id: "select", icon: "↖", label: "Select", shortcut: "V" },
  { id: "line", icon: "╱", label: "Line" },
  { id: "path", icon: "⌁", label: "Path" },
  { id: "orthogonal", icon: "⌞", label: "Orthogonal" },
  { id: "polygon", icon: "△", label: "Polygon" },
  { id: "star", icon: "☆", label: "Star" },
  { id: "freehand", icon: "✎", label: "Freehand" },
];

export interface CanvasContextMenuProps {
  menu: CanvasContextMenuState | null;
  locked: boolean;
  canToggleLock: boolean;
  personalInfoMarked: boolean;
  canPasteStyle: boolean;
  canGroup: boolean;
  canUngroup: boolean;
  canDelete: boolean;
  onClose: () => void;
  onDuplicate: () => void;
  onCopyStyle: () => void;
  onPasteStyle: () => void;
  onToggleLock: () => void;
  onTogglePersonalInfo: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDelete: () => void;
  // Extended layer & vector tools
  selectedLayerType?: LayerType;
  selectionCount?: number;
  canAlign?: boolean;
  canDistribute?: boolean;
  canJoinPaths?: boolean;
  canFlatten?: boolean;
  canStartCrop?: boolean;
  canResetRotation?: boolean;
  onStartCrop?: () => void;
  onResetRotation?: () => void;
  onEdit3DWorld?: () => void;
  onAlign?: (mode: AlignMode, reference: AlignReference) => void;
  onDistribute?: (mode: DistributeMode) => void;
  onBoolean?: (operation: "union" | "intersect" | "subtract") => void;
  onJoinPaths?: () => void;
  onFlattenPath?: () => void;
  onConvertToPath?: () => void;
  onConvertToShape?: () => void;
  // Canvas & view tools
  activeTool?: DrawingTool;
  onTool?: (tool: DrawingTool) => void;
  onAddLayer?: (type: LayerType, point?: { x: number; y: number }) => void;
  onAddTextPairing?: (pairingId: TextPairingId) => void;
  onAdd3DView?: () => void;
  show3DTools?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onSelectAll?: () => void;
  onDeselect?: () => void;
  grid?: boolean;
  safe?: boolean;
  zoom?: number;
  onToggleGrid?: () => void;
  onToggleSafe?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  onFit?: () => void;
}

const VECTOR_LAYER_TYPES: ReadonlySet<LayerType> = new Set(["path", "line", "rectangle", "ellipse"]);

function clampMenuPosition(
  x: number,
  y: number,
  menuWidth = 232,
  menuHeight = 380,
): { left: number; top: number; flipSubmenuLeft: boolean } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(x, Math.max(8, vw - menuWidth - 8)));
  const top = Math.max(8, Math.min(y, Math.max(8, vh - menuHeight - 8)));
  const flipSubmenuLeft = left + menuWidth + 230 > vw;
  return { left, top, flipSubmenuLeft };
}

interface SubmenuProps {
  id: string;
  label: string;
  open: boolean;
  flipLeft: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
  children: ReactNode;
}

const ContextSubmenu: FC<SubmenuProps> = ({ id, label, open, flipLeft, onOpen, onClose, children }) => (
  <div
    className="ge-context-submenu-wrap"
    onPointerEnter={() => onOpen(id)}
    onPointerLeave={() => {
      if (open) onClose();
    }}
  >
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={open}
      className={open ? "ge-context-subtrigger-open" : undefined}
      onClick={() => (open ? onClose() : onOpen(id))}
      onKeyDown={event => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          event.stopPropagation();
          onOpen(id);
        } else if (event.key === "ArrowLeft" && open) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <span>{label}</span>
      <span aria-hidden="true" className="ge-context-chevron">
        ▸
      </span>
    </button>
    {open ? (
      <div
        role="menu"
        aria-label={label}
        className={`ge-context-menu ge-context-submenu${flipLeft ? " ge-context-submenu-left" : ""}`}
      >
        {children}
      </div>
    ) : null}
  </div>
);

export const CanvasContextMenu: FC<CanvasContextMenuProps> = ({
  menu,
  locked,
  canToggleLock,
  personalInfoMarked,
  canPasteStyle,
  canGroup,
  canUngroup,
  canDelete,
  onClose,
  onDuplicate,
  onCopyStyle,
  onPasteStyle,
  onToggleLock,
  onTogglePersonalInfo,
  onBringForward,
  onSendBackward,
  onBringToFront,
  onSendToBack,
  onGroup,
  onUngroup,
  onDelete,
  selectedLayerType,
  selectionCount = 0,
  canAlign = false,
  canDistribute = false,
  canJoinPaths = false,
  canFlatten = false,
  canStartCrop = false,
  canResetRotation = false,
  onStartCrop,
  onResetRotation,
  onEdit3DWorld,
  onAlign,
  onDistribute,
  onBoolean,
  onJoinPaths,
  onFlattenPath,
  onConvertToPath,
  onConvertToShape,
  activeTool = "select",
  onTool,
  onAddLayer,
  onAddTextPairing,
  onAdd3DView,
  show3DTools = false,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onSelectAll,
  onDeselect,
  grid = false,
  safe = false,
  zoom = 1,
  onToggleGrid,
  onToggleSafe,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFit,
}) => {
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);

  useEffect(() => {
    setOpenSubmenu(null);
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    if (!el) return;

    // Progressive enhancement: promote to top-layer via Popover API when natively supported.
    const supportsPopover =
      typeof HTMLElement !== "undefined" &&
      Object.hasOwn(HTMLElement.prototype, "popover") &&
      typeof (el as HTMLElement & { showPopover?: () => void }).showPopover === "function";

    if (supportsPopover) {
      try {
        (el as HTMLElement & { showPopover: () => void }).showPopover();
      } catch {
        // Ignore if already open or detached.
      }
    }

    const firstEnabled = el.querySelector<HTMLButtonElement>(
      ':scope > button[role="menuitem"]:not(:disabled), :scope > .ge-context-submenu-wrap > button[role="menuitem"]:not(:disabled)',
    );
    firstEnabled?.focus();

    const onPointerDown = (event: PointerEvent) => {
      if (!el.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "closed") onClose();
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    el.addEventListener("toggle", onToggle);

    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      el.removeEventListener("toggle", onToggle);
      if (supportsPopover) {
        try {
          (el as HTMLElement & { hidePopover?: () => void }).hidePopover?.();
        } catch {
          // Ignore if already closed.
        }
      }
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const isCanvasMenu = menu.kind === "canvas" || menu.layerId === null;
  const insertPoint =
    menu.canvasX !== undefined && menu.canvasY !== undefined
      ? { x: menu.canvasX, y: menu.canvasY }
      : undefined;
  const { left, top, flipSubmenuLeft } = clampMenuPosition(menu.x, menu.y);

  const run = (action?: () => void) => {
    action?.();
    onClose();
  };

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const activeEl = document.activeElement as HTMLButtonElement | null;
    const container = activeEl?.closest<HTMLDivElement>('[role="menu"]') ?? menuRef.current;
    if (!container) return;
    const items = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ':scope > button[role="menuitem"]:not(:disabled), :scope > .ge-context-submenu-wrap > button[role="menuitem"]:not(:disabled)',
      ),
    );
    if (!items.length) return;
    const currentIndex = items.indexOf(activeEl as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (openSubmenu) setOpenSubmenu(null);
      else onClose();
    }
  };

  const supportsPopover =
    typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");

  const showVectorSubmenu =
    Boolean(onBoolean || onJoinPaths || onFlattenPath || onConvertToPath || onConvertToShape) &&
    (canGroup ||
      canJoinPaths ||
      canFlatten ||
      Boolean(selectedLayerType && VECTOR_LAYER_TYPES.has(selectedLayerType)));

  const hasAlignSubmenu = Boolean(onAlign || onDistribute);

  return (
    <div
      id={menuId}
      ref={menuRef}
      {...(supportsPopover ? ({ popover: "auto" } as Record<string, string>) : {})}
      className="ge-context-menu"
      role="menu"
      aria-label={isCanvasMenu ? "Canvas actions" : "Layer actions"}
      data-context-kind={isCanvasMenu ? "canvas" : "layer"}
      style={{
        position: "fixed",
        left,
        top,
        margin: 0,
        zIndex: 2000,
      }}
      onKeyDown={handleMenuKeyDown}
      onContextMenu={event => event.preventDefault()}
    >
      {isCanvasMenu ? (
        <>
          {onAddLayer ? (
            <ContextSubmenu
              id="insert"
              label="Insert"
              open={openSubmenu === "insert"}
              flipLeft={flipSubmenuLeft}
              onOpen={setOpenSubmenu}
              onClose={() => setOpenSubmenu(null)}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => run(() => onAddLayer("text", insertPoint))}
              >
                <span>＋ Text</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => run(() => onAddLayer("rectangle", insertPoint))}
              >
                <span>＋ Rectangle</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => run(() => onAddLayer("ellipse", insertPoint))}
              >
                <span>＋ Ellipse</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => run(() => onAddLayer("image", insertPoint))}
              >
                <span>＋ Image</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => run(() => onAddLayer("line", insertPoint))}
              >
                <span>＋ Line</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => run(() => onAddLayer("path", insertPoint))}
              >
                <span>＋ Path</span>
              </button>
              {show3DTools && onAdd3DView ? (
                <>
                  <div role="separator" className="ge-context-separator" />
                  <button type="button" role="menuitem" onClick={() => run(onAdd3DView)}>
                    <span>＋ 3D View</span>
                  </button>
                </>
              ) : null}
              {onAddTextPairing ? (
                <>
                  <div role="separator" className="ge-context-separator" />
                  <div className="ge-context-heading">Text Pairings</div>
                  {TEXT_PAIRINGS.map(pairing => (
                    <button
                      key={pairing.id}
                      type="button"
                      role="menuitem"
                      onClick={() => run(() => onAddTextPairing(pairing.id))}
                    >
                      <span>{pairing.label}</span>
                    </button>
                  ))}
                </>
              ) : null}
            </ContextSubmenu>
          ) : null}

          {onTool ? (
            <ContextSubmenu
              id="tools"
              label="Draw Tools"
              open={openSubmenu === "tools"}
              flipLeft={flipSubmenuLeft}
              onOpen={setOpenSubmenu}
              onClose={() => setOpenSubmenu(null)}
            >
              {DRAWING_TOOLS.map(tool => (
                <button
                  key={tool.id}
                  type="button"
                  role="menuitem"
                  aria-checked={activeTool === tool.id}
                  className={activeTool === tool.id ? "ge-active" : undefined}
                  onClick={() => run(() => onTool(tool.id))}
                >
                  <span>
                    {tool.icon} {tool.label}
                  </span>
                  {tool.shortcut ? <kbd>{tool.shortcut}</kbd> : null}
                </button>
              ))}
            </ContextSubmenu>
          ) : null}

          <div role="separator" className="ge-context-separator" />

          {onUndo ? (
            <button type="button" role="menuitem" disabled={!canUndo} onClick={() => run(onUndo)}>
              <span>Undo</span>
              <kbd>Ctrl+Z</kbd>
            </button>
          ) : null}
          {onRedo ? (
            <button type="button" role="menuitem" disabled={!canRedo} onClick={() => run(onRedo)}>
              <span>Redo</span>
              <kbd>Ctrl+Y</kbd>
            </button>
          ) : null}
          {onSelectAll ? (
            <button type="button" role="menuitem" onClick={() => run(onSelectAll)}>
              <span>Select All</span>
              <kbd>Ctrl+A</kbd>
            </button>
          ) : null}
          {onDeselect && selectionCount > 0 ? (
            <button type="button" role="menuitem" onClick={() => run(onDeselect)}>
              <span>Deselect</span>
              <kbd>Esc</kbd>
            </button>
          ) : null}

          <div role="separator" className="ge-context-separator" />

          <ContextSubmenu
            id="view"
            label={`View & Zoom (${Math.round(zoom * 100)}%)`}
            open={openSubmenu === "view"}
            flipLeft={flipSubmenuLeft}
            onOpen={setOpenSubmenu}
            onClose={() => setOpenSubmenu(null)}
          >
            {onZoomIn ? (
              <button type="button" role="menuitem" onClick={() => run(onZoomIn)}>
                <span>Zoom In</span>
                <kbd>Ctrl++</kbd>
              </button>
            ) : null}
            {onZoomOut ? (
              <button type="button" role="menuitem" onClick={() => run(onZoomOut)}>
                <span>Zoom Out</span>
                <kbd>Ctrl+-</kbd>
              </button>
            ) : null}
            {onZoomReset ? (
              <button type="button" role="menuitem" onClick={() => run(onZoomReset)}>
                <span>Zoom 100%</span>
                <kbd>Ctrl+1</kbd>
              </button>
            ) : null}
            {onFit ? (
              <button type="button" role="menuitem" onClick={() => run(onFit)}>
                <span>Fit to View</span>
                <kbd>Ctrl+0</kbd>
              </button>
            ) : null}
            {onToggleGrid || onToggleSafe ? <div role="separator" className="ge-context-separator" /> : null}
            {onToggleGrid ? (
              <button type="button" role="menuitem" onClick={() => run(onToggleGrid)}>
                <span>{grid ? "✓ Grid" : "Grid"}</span>
              </button>
            ) : null}
            {onToggleSafe ? (
              <button type="button" role="menuitem" onClick={() => run(onToggleSafe)}>
                <span>{safe ? "✓ Safe Area" : "Safe Area"}</span>
              </button>
            ) : null}
          </ContextSubmenu>
        </>
      ) : (
        <>
          {onEdit3DWorld ? (
            <>
              <button type="button" role="menuitem" onClick={() => run(onEdit3DWorld)}>
                <span>Edit 3D World</span>
              </button>
              <div role="separator" className="ge-context-separator" />
            </>
          ) : null}
          {canStartCrop && onStartCrop ? (
            <button type="button" role="menuitem" onClick={() => run(onStartCrop)}>
              <span>Crop Image</span>
            </button>
          ) : null}
          {canResetRotation && onResetRotation ? (
            <button type="button" role="menuitem" onClick={() => run(onResetRotation)}>
              <span>Reset Rotation</span>
            </button>
          ) : null}
          <button type="button" role="menuitem" onClick={() => run(onDuplicate)}>
            <span>Duplicate</span>
            <kbd>Ctrl+D</kbd>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onCopyStyle)}>
            <span>Copy Style</span>
          </button>
          <button type="button" role="menuitem" disabled={!canPasteStyle} onClick={() => run(onPasteStyle)}>
            <span>Paste Style</span>
          </button>
          <div role="separator" className="ge-context-separator" />
          <button type="button" role="menuitem" disabled={!canToggleLock} onClick={() => run(onToggleLock)}>
            <span>{locked ? "Unlock" : "Lock"}</span>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onTogglePersonalInfo)}>
            <span>{personalInfoMarked ? "Unmark Personal Info" : "Mark as Personal Info"}</span>
          </button>
          <div role="separator" className="ge-context-separator" />
          <button type="button" role="menuitem" onClick={() => run(onBringForward)}>
            <span>Bring Forward</span>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onSendBackward)}>
            <span>Send Backward</span>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onBringToFront)}>
            <span>Bring to Front</span>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onSendToBack)}>
            <span>Send to Back</span>
          </button>
          <div role="separator" className="ge-context-separator" />
          <button type="button" role="menuitem" disabled={!canGroup} onClick={() => run(onGroup)}>
            <span>Group</span>
            <kbd>Ctrl+G</kbd>
          </button>
          <button type="button" role="menuitem" disabled={!canUngroup} onClick={() => run(onUngroup)}>
            <span>Ungroup</span>
            <kbd>Ctrl+⇧+G</kbd>
          </button>

          {hasAlignSubmenu ? (
            <>
              <div role="separator" className="ge-context-separator" />
              <ContextSubmenu
                id="align"
                label="Align & Distribute"
                open={openSubmenu === "align"}
                flipLeft={flipSubmenuLeft}
                onOpen={setOpenSubmenu}
                onClose={() => setOpenSubmenu(null)}
              >
                {onAlign ? (
                  <>
                    <div className="ge-context-heading">Align to Selection</div>
                    <div className="ge-tb-menu-grid">
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("left", "selection"))}
                      >
                        Left
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("center-x", "selection"))}
                      >
                        Center X
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("right", "selection"))}
                      >
                        Right
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("top", "selection"))}
                      >
                        Top
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("center-y", "selection"))}
                      >
                        Center Y
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("bottom", "selection"))}
                      >
                        Bottom
                      </button>
                    </div>
                    <div className="ge-context-heading">Align to Canvas</div>
                    <div className="ge-tb-menu-grid">
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("left", "canvas"))}
                      >
                        Canvas L
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("center-x", "canvas"))}
                      >
                        Canvas X
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("right", "canvas"))}
                      >
                        Canvas R
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("top", "canvas"))}
                      >
                        Canvas T
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("center-y", "canvas"))}
                      >
                        Canvas Y
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => onAlign("bottom", "canvas"))}
                      >
                        Canvas B
                      </button>
                    </div>
                  </>
                ) : null}
                {onDistribute ? (
                  <>
                    <div className="ge-context-heading">Distribute &amp; Reference</div>
                    <div className="ge-tb-menu-grid ge-tb-menu-grid-2">
                      <button
                        type="button"
                        disabled={!canDistribute}
                        onClick={() => run(() => onDistribute("horizontal"))}
                      >
                        Distribute H
                      </button>
                      <button
                        type="button"
                        disabled={!canDistribute}
                        onClick={() => run(() => onDistribute("vertical"))}
                      >
                        Distribute V
                      </button>
                      <button
                        type="button"
                        disabled={!canAlign}
                        onClick={() => run(() => setReferenceFromSelection())}
                      >
                        Set Reference
                      </button>
                      <button type="button" onClick={() => run(() => clearReference())}>
                        Clear Reference
                      </button>
                    </div>
                  </>
                ) : null}
              </ContextSubmenu>
            </>
          ) : null}

          {showVectorSubmenu ? (
            <ContextSubmenu
              id="path"
              label="Path & Vector"
              open={openSubmenu === "path"}
              flipLeft={flipSubmenuLeft}
              onOpen={setOpenSubmenu}
              onClose={() => setOpenSubmenu(null)}
            >
              {onBoolean ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canGroup}
                    onClick={() => run(() => onBoolean("union"))}
                  >
                    <span>Union</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canGroup}
                    onClick={() => run(() => onBoolean("intersect"))}
                  >
                    <span>Intersect</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canGroup}
                    onClick={() => run(() => onBoolean("subtract"))}
                  >
                    <span>Subtract</span>
                  </button>
                  <div role="separator" className="ge-context-separator" />
                </>
              ) : null}
              {onJoinPaths ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canJoinPaths}
                  onClick={() => run(onJoinPaths)}
                >
                  <span>Join Paths</span>
                </button>
              ) : null}
              {onFlattenPath ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canFlatten}
                  onClick={() => run(onFlattenPath)}
                >
                  <span>Flatten Path</span>
                </button>
              ) : null}
              {onConvertToPath ? (
                <button type="button" role="menuitem" onClick={() => run(onConvertToPath)}>
                  <span>Shape → Path</span>
                </button>
              ) : null}
              {onConvertToShape ? (
                <button type="button" role="menuitem" onClick={() => run(onConvertToShape)}>
                  <span>Path → Shape</span>
                </button>
              ) : null}
            </ContextSubmenu>
          ) : null}

          <div role="separator" className="ge-context-separator" />
          <button
            type="button"
            role="menuitem"
            className="ge-context-danger"
            disabled={!canDelete}
            onClick={() => run(onDelete)}
          >
            <span>Delete</span>
            <kbd>Del</kbd>
          </button>
        </>
      )}
    </div>
  );
};
