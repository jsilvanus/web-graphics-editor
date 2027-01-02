/**
 * Base stylesheet for `GraphicsEditor`, injected by the component itself so hosts get a usable
 * editor without importing CSS. Everything is scoped under `.graphics-editor` / `ge-*` classes.
 *
 * The artboard is scaled with a CSS transform; `--ge-zoom` is set on it so canvas chrome (handles,
 * outlines) can stay a constant on-screen size.
 */
export const EDITOR_STYLES = `
.graphics-editor {
  --ge-bg: #111827;
  --ge-bg-deep: #0b1220;
  --ge-bg-canvas: #0f172a;
  --ge-border: #263244;
  --ge-control: #1f2937;
  --ge-control-border: #374151;
  --ge-text: #e5e7eb;
  --ge-muted: #94a3b8;
  --ge-accent: #38bdf8;
  --ge-active: #164e63;
  background: var(--ge-bg);
  color: var(--ge-text);
  border: 1px solid var(--ge-border);
  border-radius: 10px;
  overflow: hidden;
  font: 13px system-ui, sans-serif;
}
.graphics-editor *, .graphics-editor *::before, .graphics-editor *::after { box-sizing: border-box; }
.graphics-editor button {
  background: var(--ge-control);
  color: var(--ge-text);
  border: 1px solid var(--ge-control-border);
  border-radius: 5px;
  padding: 5px 9px;
  font: inherit;
  cursor: pointer;
}
.graphics-editor button:hover:not(:disabled) { border-color: var(--ge-accent); }
.graphics-editor button:disabled { opacity: .45; cursor: not-allowed; }
.graphics-editor button.ge-active, .graphics-editor button[aria-pressed="true"] { background: var(--ge-active); }
.graphics-editor input, .graphics-editor select, .graphics-editor textarea {
  background: var(--ge-bg-deep);
  color: var(--ge-text);
  border: 1px solid var(--ge-control-border);
  border-radius: 5px;
  padding: 5px 7px;
  font: inherit;
  min-width: 0;
}
.graphics-editor input[type="checkbox"], .graphics-editor input[type="radio"] { width: auto; }
.graphics-editor input[type="color"] { padding: 2px; height: 30px; }

.ge-toolbar-shell {
  display: grid;
  background: var(--ge-bg-deep);
  border-bottom: 1px solid var(--ge-border);
}
.ge-toolbar {
  display: flex;
  gap: 6px;
  padding: 6px 10px;
  background: var(--ge-bg-deep);
  flex-wrap: wrap;
  align-items: center;
}
.ge-context-bar {
  display: flex;
  gap: 6px;
  padding: 5px 10px;
  background: rgba(15, 23, 42, 0.72);
  border-top: 1px solid var(--ge-border);
  flex-wrap: wrap;
  align-items: center;
}
.ge-tb-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.ge-toolbar-sep {
  display: inline-block;
  width: 0;
  height: 18px;
  border-left: 1px solid var(--ge-border);
  margin: 0 2px;
  flex-shrink: 0;
}
.ge-mode-switcher {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  gap: 2px;
  background: var(--ge-bg);
  border: 1px solid var(--ge-border);
  border-radius: 7px;
}
.ge-mode-btn {
  border-color: transparent !important;
  background: transparent !important;
  color: var(--ge-muted) !important;
  padding: 4px 8px !important;
  font-size: 12px !important;
  font-weight: 600;
  border-radius: 5px !important;
  min-block-size: 26px;
}
.ge-mode-btn[aria-pressed="true"] {
  background: var(--ge-active) !important;
  color: #f8fafc !important;
  border-color: var(--ge-accent) !important;
}
.ge-tb-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-block-size: 28px;
}
.ge-tb-caret {
  font-size: 10px;
  opacity: 0.75;
}
.ge-tb-3d-btn {
  border-color: rgba(56, 189, 248, 0.55) !important;
  background: rgba(22, 78, 99, 0.45) !important;
}
.ge-tb-danger:not(:disabled) {
  color: #fca5a5;
}
.ge-context-pill {
  font-size: 11px;
  font-weight: 600;
  color: var(--ge-muted);
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ge-bg);
  border: 1px solid var(--ge-border);
  white-space: nowrap;
}
.ge-tb-popover {
  padding: 6px;
  min-width: 170px;
  background: #0f172a;
  color: var(--ge-text);
  border: 1px solid #334155;
  border-radius: 8px;
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55);
}
.ge-tb-popover-wide {
  min-width: 248px;
}
@supports (position-area: block-end) {
  .ge-tb-popover {
    inset: auto;
    margin: 4px 0 0;
    position-area: block-end span-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  }
}
@supports not (position-area: block-end) {
  .ge-tb-popover {
    position: fixed;
    inset: auto;
    margin: 0;
  }
}
.ge-tb-menu-list {
  display: grid;
  gap: 2px;
}
.ge-tb-menu-list button {
  width: 100%;
  text-align: left;
  background: transparent;
  border-color: transparent;
  padding: 6px 9px;
}
.ge-tb-menu-list button:hover:not(:disabled),
.ge-tb-menu-list button:focus-visible {
  background: #1e293b;
  border-color: var(--ge-accent);
  outline: none;
}
.ge-tb-menu-divider {
  height: 1px;
  background: var(--ge-border);
  margin: 4px 2px;
}
.ge-tb-menu-field {
  display: grid;
  gap: 4px;
  padding: 4px 2px 2px;
  font-size: 11px;
  color: var(--ge-muted);
}
.ge-tb-menu-sections {
  display: grid;
  gap: 6px;
}
.ge-tb-menu-heading {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--ge-muted);
  padding: 2px 2px 0;
}
.ge-tb-menu-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}
.ge-tb-menu-grid-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.ge-tb-menu-grid button {
  padding: 5px 6px;
  font-size: 12px;
  text-align: center;
}
.ge-toolbar button:focus-visible,
.ge-context-bar button:focus-visible {
  outline: 2px solid var(--ge-accent);
  outline-offset: 2px;
}
.ge-spacer { flex: 1; }

.ge-layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; }

.ge-canvas-wrap { background: var(--ge-bg-canvas); min-width: 0; }
.ge-viewport { height: clamp(420px, 62vh, 900px); background: var(--ge-bg-canvas); isolation: isolate; }
.ge-viewport-controls {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 25;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid var(--ge-border);
  border-radius: 8px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.38);
  backdrop-filter: blur(6px);
}
.ge-viewport-controls button {
  padding: 3px 8px;
  min-block-size: 24px;
  font-size: 12px;
  background: transparent;
  border-color: transparent;
}
.ge-viewport-controls button:hover:not(:disabled) {
  background: var(--ge-control);
  border-color: var(--ge-accent);
}
.ge-zoom-readout {
  min-width: 48px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.ge-context-hint {
  font-size: 11px;
  color: var(--ge-muted);
  white-space: nowrap;
  user-select: none;
}
.ge-workspace-grid { display: grid; grid-template-columns: 48px minmax(0, 1fr); min-width: 0; }
.ge-left-rail { position: relative; border-right: 1px solid var(--ge-border); min-width: 0; background: var(--ge-bg); }
.ge-left-nav { display: grid; grid-template-columns: 1fr; }
.ge-left-drawer {
  position: absolute;
  z-index: 20;
  left: 48px;
  top: 0;
  bottom: 0;
  width: 260px;
  overflow: auto;
  padding: 0 10px 10px;
  background: var(--ge-bg);
  border-right: 1px solid var(--ge-border);
  box-shadow: 6px 0 18px rgba(0, 0, 0, .2);
}
.ge-mobile-drawer-head { display: none; align-items: center; justify-content: space-between; padding: 8px 0 6px; border-bottom: 1px solid var(--ge-border); margin-bottom: 6px; }
.ge-mobile-close { padding: 2px 8px; font-size: 16px; line-height: 1; }
.ge-mobile-canvas-actions { display: none; }
.ge-mobile-inspector-btn { display: none; }
.ge-canvas { overflow: hidden; touch-action: none; }
.ge-artboard {
  position: absolute;
  left: 0;
  top: 0;
  box-shadow: 0 0 0 1px #334155, 0 8px 30px rgba(0, 0, 0, .45);
}
.ge-grid {
  position: absolute;
  inset: 0;
  background-image: linear-gradient(#38bdf822 1px, transparent 1px),
    linear-gradient(90deg, #38bdf822 1px, transparent 1px);
  background-size: 20px 20px;
  pointer-events: none;
  z-index: 300;
}
.ge-guide { display: none; }
.ge-safe { position: absolute; pointer-events: none; border: 1px dashed rgba(255, 255, 0, .6); z-index: 1000; }
.safe90 { left: 5%; right: 5%; top: 5%; bottom: 5%; }
.safe80 { left: 10%; right: 10%; top: 10%; bottom: 10%; border-color: rgba(255, 140, 0, .6); }
.ge-handle, .ge-rotate {
  position: absolute;
  width: calc(10px / var(--ge-zoom, 1));
  height: calc(10px / var(--ge-zoom, 1));
  transform: translate(-50%, -50%);
  background: #fff;
  border: calc(1.5px / var(--ge-zoom, 1)) solid var(--ge-accent);
  z-index: 10;
}
.ge-rotate { border-radius: 50%; cursor: grab; }

.ge-properties {
  padding: 10px 12px;
  background: var(--ge-bg);
  border-left: 1px solid var(--ge-border);
  overflow: auto;
  max-height: clamp(420px, 62vh, 900px);
}
.ge-section { display: grid; gap: 7px; padding: 10px 0; border-bottom: 1px solid var(--ge-border); }
.ge-section:first-child { padding-top: 0; }
.ge-section > b, .ge-properties h3 {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: .08em;
  color: var(--ge-muted);
  margin: 0;
}
.ge-section label { display: grid; gap: 3px; font-size: 12px; color: var(--ge-muted); }
.ge-section label:has(> input[type="checkbox"]) { display: flex; align-items: center; gap: 6px; }
.ge-section input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
.ge-section select, .ge-section textarea { width: 100%; }
.ge-two { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.ge-property-buttons { display: flex; flex-wrap: wrap; gap: 4px; }

.ge-layer-list { display: grid; gap: 2px; }
.ge-layer-list button { text-align: left; }
.ge-layer-list .ge-layer-selected { background: var(--ge-active); }

.ge-timeline {
  position: relative;
  padding: 10px 14px 14px;
  background: var(--ge-bg-deep);
  border-top: 1px solid var(--ge-border);
  overflow: auto;
}
.ge-timeline-head { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.ge-timeline-subhead { color: var(--ge-muted); font-size: 12px; margin: 6px 0; }
.ge-timeline-ruler {
  display: flex !important;
  justify-content: space-between;
  color: #64748b;
  font-size: 11px;
  margin-bottom: 2px;
  user-select: none;
}
.ge-timeline-body {
  position: relative;
  min-height: 40px;
  background: var(--ge-bg);
  border: 1px solid var(--ge-border);
  border-radius: 4px;
  min-width: 500px;
  cursor: col-resize;
}
.ge-scene {
  position: absolute;
  top: 4px;
  bottom: 4px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  overflow: hidden;
  white-space: nowrap;
  background: #1e293b;
  border: 1px solid var(--ge-control-border);
  border-radius: 4px;
  cursor: pointer;
}
.ge-scene:focus-visible { outline: 2px solid var(--ge-accent); }
.ge-scene-actions button { padding: 1px 6px; }
.ge-clip-cell { position: relative; min-height: 30px; flex: 1 1 300px; background: var(--ge-bg); border-radius: 4px; }
.ge-clip { position: absolute; top: 0; bottom: 0; display: flex; align-items: center; gap: 4px; padding: 0 4px; overflow: hidden; }
.ge-clip input { width: 56px; padding: 2px 4px; }
.ge-clip button { padding: 1px 6px; }
.ge-scene-tree, .ge-3d-tree { display: grid; gap: 2px; margin-top: 8px; }
.ge-tree-row, .ge-tree-object, .ge-3d-object { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ge-tree-label { color: var(--ge-muted); font-size: 12px; }
.ge-tree-empty { color: #64748b; font-size: 12px; font-style: italic; }
.ge-3d-children { padding-left: 14px; }
.ge-scene-controls, .ge-scene-actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.ge-track-list { min-width: 700px; }
.ge-track-key-area { position: relative; min-height: 20px; flex: 1; }
.ge-key-editor { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-top: 8px; }
.ge-clip { background: #1e3a5f; border: 1px solid #2563eb; border-radius: 4px; }
.ge-playhead { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #f97316; pointer-events: none; z-index: 5; }
.ge-timeline-scroll { overflow-x: auto; padding-bottom: 4px; }
.ge-scene-resize {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 8px;
  padding: 0;
  border: 0;
  background: rgba(148, 163, 184, 0.25);
  cursor: ew-resize;
}
.ge-scene-resize:hover { background: var(--ge-accent); }
.ge-clip-lanes { display: grid; gap: 4px; margin-top: 6px; }
.ge-clip-lane {
  display: grid;
  grid-template-columns: 160px minmax(260px, 1fr) auto;
  align-items: center;
  gap: 8px;
}
.ge-clip-lane-label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: 12px;
}
.ge-clip-lane-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.ge-clip-lane-badges { display: flex; flex-wrap: wrap; gap: 3px; }
.ge-clip-lane-track {
  position: relative;
  height: 28px;
  background: var(--ge-bg);
  border: 1px solid var(--ge-border);
  border-radius: 4px;
  overflow: hidden;
  user-select: none;
}
.ge-clip-bar {
  position: absolute;
  top: 2px;
  bottom: 2px;
  display: flex;
  align-items: stretch;
  background: #1d4ed8;
  border: 1px solid #60a5fa;
  border-radius: 4px;
  overflow: hidden;
  min-width: 14px;
}
.ge-clip-bar-implicit {
  background: rgba(30, 58, 95, 0.6);
  border-style: dashed;
  border-color: #475569;
}
.ge-clip-bar-dragging { box-shadow: 0 0 0 2px #38bdf8; }
.ge-clip-move-handle {
  position: relative;
  z-index: 2;
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: #f8fafc;
  font-size: 11px;
  padding: 0 6px;
  cursor: grab;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ge-clip-move-handle:active { cursor: grabbing; }
.ge-clip-handle {
  position: relative;
  z-index: 3;
  width: 8px;
  padding: 0;
  border: 0;
  background: rgba(191, 219, 254, 0.35);
  cursor: ew-resize;
  flex-shrink: 0;
}
.ge-clip-handle:hover { background: #38bdf8; }
.ge-clip-in-zone {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: rgba(34, 197, 94, 0.38);
  pointer-events: none;
  z-index: 1;
}
.ge-clip-out-zone {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  background: rgba(244, 63, 94, 0.38);
  pointer-events: none;
  z-index: 1;
}
.ge-clip-lane-actions { display: flex; align-items: center; gap: 4px; }
.ge-clip-lane-actions input { width: 52px; padding: 2px 4px; font-size: 11px; }
.ge-clip-lane-actions button { padding: 2px 6px; font-size: 11px; }
.ge-anim-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  margin: 6px 0;
}
.ge-anim-tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 5px 4px;
  font-size: 11px;
}
.ge-anim-tab-active {
  border-color: var(--ge-accent);
  background: rgba(56, 189, 248, 0.16);
}
.ge-anim-dot {
  display: inline-block;
  padding: 1px 5px;
  border-radius: 999px;
  font-size: 9px;
  font-weight: 600;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ge-anim-dot-in { background: rgba(34, 197, 94, 0.22); color: #86efac; }
.ge-anim-dot-out { background: rgba(244, 63, 94, 0.22); color: #fda4af; }
.ge-anim-dot-loop { background: rgba(168, 85, 247, 0.25); color: #d8b4fe; }
.ge-anim-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 4px;
  margin: 6px 0;
}
.ge-anim-pill {
  padding: 4px 6px;
  font-size: 11px;
  text-align: center;
}
.ge-anim-pill-active {
  border-color: var(--ge-accent);
  background: rgba(56, 189, 248, 0.22);
  color: #f8fafc;
  font-weight: 600;
}
.ge-anim-controls {
  display: grid;
  gap: 6px;
  margin-top: 6px;
}

.ge-playback {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 14px;
  background: var(--ge-bg-deep);
  border-top: 1px solid var(--ge-border);
}
.ge-playback span { font-variant-numeric: tabular-nums; color: var(--ge-muted); }

.ge-pii-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .04em;
  background: rgba(245, 158, 11, 0.2);
  color: #fbbf24;
  border: 1px solid rgba(245, 158, 11, 0.55);
  white-space: nowrap;
}
.ge-canvas-pii-badge {
  position: absolute;
  top: calc(4px / var(--ge-zoom, 1));
  left: calc(4px / var(--ge-zoom, 1));
  transform-origin: top left;
  transform: scale(calc(1 / var(--ge-zoom, 1)));
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .04em;
  background: rgba(180, 83, 9, 0.92);
  color: #fef3c7;
  border: 1px solid #fbbf24;
  pointer-events: none;
  z-index: 15;
  white-space: nowrap;
}
[data-pii="true"] {
  box-shadow: inset 0 0 0 calc(2px / var(--ge-zoom, 1)) rgba(251, 191, 36, 0.75);
}

.ge-context-menu {
  min-width: 210px;
  padding: 5px;
  background: #0f172a;
  color: var(--ge-text, #e5e7eb);
  border: 1px solid #334155;
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
  display: grid;
  gap: 2px;
}
.ge-context-menu button[role="menuitem"] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  text-align: left;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 5px;
  padding: 6px 9px;
  color: inherit;
}
.ge-context-menu button[role="menuitem"]:hover:not(:disabled),
.ge-context-menu button[role="menuitem"]:focus-visible {
  background: #1e293b;
  border-color: var(--ge-accent, #38bdf8);
  outline: none;
}
.ge-context-menu button[role="menuitem"] kbd {
  font-size: 10px;
  color: var(--ge-muted, #94a3b8);
  font-family: inherit;
}
.ge-context-menu .ge-context-danger:not(:disabled) {
  color: #f87171;
}
.ge-context-separator {
  height: 1px;
  background: #263244;
  margin: 3px 4px;
}
.ge-context-heading {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--ge-muted, #94a3b8);
  padding: 4px 8px 2px;
}
.ge-context-submenu-wrap {
  position: relative;
}
.ge-context-submenu-wrap > button[role="menuitem"].ge-context-subtrigger-open {
  background: #1e293b;
  border-color: var(--ge-accent, #38bdf8);
}
.ge-context-chevron {
  font-size: 10px;
  opacity: 0.75;
}
.ge-context-submenu {
  position: absolute;
  top: -5px;
  left: calc(100% + 4px);
  min-width: 215px;
  max-height: 75vh;
  overflow-y: auto;
  z-index: 2010;
}
.ge-context-submenu.ge-context-submenu-left {
  left: auto;
  right: calc(100% + 4px);
}
.ge-context-submenu .ge-tb-menu-grid {
  padding: 2px 4px 4px;
}

.ge-frame-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.ge-frame-card {
  display: grid;
  justify-items: center;
  gap: 5px;
  padding: 8px 6px;
  font-size: 11px;
}
.ge-frame-swatch {
  width: 40px;
  height: 40px;
  background: linear-gradient(135deg, #38bdf8, #818cf8);
  display: block;
}
.ge-pairing-card {
  display: grid;
  gap: 2px;
  text-align: left;
  padding: 8px;
  width: 100%;
}

@media (max-width: 850px) {
  .graphics-editor { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .ge-layout { display: flex; flex-direction: column; flex: 1; min-height: 0; position: relative; }
  .ge-workspace-grid { grid-template-columns: 1fr; flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
  .ge-left-rail { position: static; border-right: 0; }
  .ge-left-nav { display: none; }
  .ge-left-drawer {
    position: fixed;
    left: 8px;
    right: 8px;
    top: 86px;
    bottom: 60px;
    width: auto;
    z-index: 1200;
    border: 1px solid var(--ge-border);
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, .55);
  }
  .ge-mobile-drawer-head { display: flex; }
  .ge-canvas-column { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .ge-canvas-wrap { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .ge-viewport { flex: 1; height: 100%; min-height: 220px; }
  .ge-mobile-canvas-actions {
    display: block;
    position: absolute;
    left: 24px;
    top: 20px;
    z-index: 30;
  }
  .ge-mobile-hamburger {
    padding: 4px 8px;
    font-size: 15px;
    line-height: 1.1;
    background: rgba(17, 24, 39, .92);
    border: 1px solid var(--ge-control-border);
  }
  .ge-mobile-rail-menu {
    margin-top: 4px;
    display: grid;
    gap: 2px;
    padding: 4px;
    min-width: 120px;
    background: var(--ge-bg);
    border: 1px solid var(--ge-border);
    border-radius: 8px;
    box-shadow: 0 10px 24px rgba(0, 0, 0, .45);
  }
  .ge-mobile-rail-menu button { text-align: left; padding: 6px 10px; }
  .ge-mobile-inspector-btn {
    display: inline-flex;
    position: absolute;
    right: 8px;
    bottom: 8px;
    z-index: 30;
    padding: 5px 10px;
    font-size: 11px;
    background: rgba(17, 24, 39, .92);
    border: 1px solid var(--ge-control-border);
  }
  .ge-toolbar, .ge-context-bar {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    scroll-snap-type: x proximity;
    -webkit-overflow-scrolling: touch;
    padding: 6px;
  }
  .ge-toolbar > *, .ge-context-bar > * { flex-shrink: 0; }
  .ge-context-hint { display: none; }
  .ge-properties {
    display: none;
    position: fixed;
    left: 8px;
    right: 8px;
    top: 86px;
    bottom: 60px;
    z-index: 1200;
    border: 1px solid var(--ge-border);
    border-radius: 10px;
    max-height: none;
    box-shadow: 0 12px 32px rgba(0, 0, 0, .55);
  }
  .ge-properties.ge-properties-open { display: block; }
}
`;
