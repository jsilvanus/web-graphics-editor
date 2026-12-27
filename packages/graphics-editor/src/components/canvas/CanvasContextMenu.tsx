import { useEffect, useId, useRef, type FC, type KeyboardEvent as ReactKeyboardEvent } from "react";

export interface CanvasContextMenuState {
  layerId: string;
  x: number;
  y: number;
}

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
}

function clampMenuPosition(x: number, y: number): { left: number; top: number } {
  const menuWidth = 220;
  const menuHeight = 360;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  return {
    left: Math.max(8, Math.min(x, Math.max(8, vw - menuWidth - 8))),
    top: Math.max(8, Math.min(y, Math.max(8, vh - menuHeight - 8))),
  };
}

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
}) => {
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);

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

    const firstEnabled = el.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)');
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

  const { left, top } = clampMenuPosition(menu.x, menu.y);

  const run = (action: () => void) => {
    action();
    onClose();
  };

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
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
      onClose();
    }
  };

  const supportsPopover =
    typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");

  return (
    <div
      id={menuId}
      ref={menuRef}
      {...(supportsPopover ? ({ popover: "auto" } as Record<string, string>) : {})}
      className="ge-context-menu"
      role="menu"
      aria-label="Layer actions"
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
      </button>
      <button type="button" role="menuitem" disabled={!canUngroup} onClick={() => run(onUngroup)}>
        <span>Ungroup</span>
      </button>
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
    </div>
  );
};
