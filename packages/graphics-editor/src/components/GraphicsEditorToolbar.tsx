import type { FC } from "react";
import type { AlignMode, AlignReference, DistributeMode } from "../alignment";
import type { LayerType } from "../types";
import { setReferenceFromSelection, clearReference } from "../referenceStore";
import { TEXT_PAIRINGS, type TextPairingId } from "./studio/textPairings";
export const GraphicsEditorToolbar: FC<{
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
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleGrid: () => void;
  onToggleSafe: () => void;
  onTool: (tool: "select" | "line" | "path" | "orthogonal" | "polygon" | "star" | "freehand") => void;
  activeTool: "select" | "line" | "path" | "orthogonal" | "polygon" | "star" | "freehand";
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
}> = p => (
  <div className="ge-toolbar" aria-label="Graphic tools">
    <button onClick={p.onNewDocument}>New</button>
    <button onClick={p.onSaveWegra}>Save .wegra</button>
    <button onClick={p.onExportJson}>Export JSON</button>
    <label>
      <button type="button" onClick={() => document.getElementById("ge-json-open")?.click()}>
        Import JSON
      </button>
      <input
        id="ge-json-open"
        type="file"
        accept=".json,application/json"
        hidden
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) p.onImportJson(file);
          e.currentTarget.value = "";
        }}
      />
    </label>
    <label>
      <button type="button" onClick={() => document.getElementById("ge-wegra-open")?.click()}>
        Open .wegra
      </button>
      <input
        id="ge-wegra-open"
        type="file"
        accept=".wegra,application/zip"
        hidden
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) p.onOpenWegra(file);
          e.currentTarget.value = "";
        }}
      />
    </label>
    <span className="ge-spacer" />
    <button onClick={p.onUndo} disabled={!p.canUndo}>
      ↶ Undo
    </button>
    <button onClick={p.onRedo} disabled={!p.canRedo}>
      ↷ Redo
    </button>
    <span className="ge-spacer" />
    <button className={p.activeTool === "select" ? "ge-active" : ""} onClick={() => p.onTool("select")}>
      ↖ Select
    </button>
    <button className={p.activeTool === "line" ? "ge-active" : ""} onClick={() => p.onTool("line")}>
      ╱ Line
    </button>
    <button className={p.activeTool === "path" ? "ge-active" : ""} onClick={() => p.onTool("path")}>
      ⌁ Path
    </button>
    <button
      className={p.activeTool === "orthogonal" ? "ge-active" : ""}
      onClick={() => p.onTool("orthogonal")}
    >
      ⌞ Orthogonal
    </button>
    <button className={p.activeTool === "polygon" ? "ge-active" : ""} onClick={() => p.onTool("polygon")}>
      △ Polygon
    </button>
    <button className={p.activeTool === "star" ? "ge-active" : ""} onClick={() => p.onTool("star")}>
      ☆ Star
    </button>
    <button className={p.activeTool === "freehand" ? "ge-active" : ""} onClick={() => p.onTool("freehand")}>
      ✎ Freehand
    </button>
    <span className="ge-spacer" />
    <button onClick={p.onBackward}>↓ Back</button>
    <button onClick={p.onForward}>↑ Forward</button>
    <button onClick={p.onBack}>⇊ Backmost</button>
    <button onClick={p.onFront}>⇈ Frontmost</button>
    <button onClick={p.onGroup} disabled={!p.canGroup}>
      Group
    </button>
    <button onClick={p.onUngroup} disabled={!p.canUngroup}>
      Ungroup
    </button>
    <span className="ge-spacer" />
    <button disabled={!p.canAlign} onClick={() => p.onAlign("left", "selection")}>
      Align L
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("center-x", "selection")}>
      Center X
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("right", "selection")}>
      Align R
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("top", "selection")}>
      Align T
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("center-y", "selection")}>
      Center Y
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("bottom", "selection")}>
      Align B
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("left", "canvas")}>
      Canvas L
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("center-x", "canvas")}>
      Canvas X
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("center-y", "canvas")}>
      Canvas Y
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("right", "canvas")}>
      Canvas R
    </button>
    <button disabled={!p.canAlign} onClick={() => p.onAlign("bottom", "canvas")}>
      Canvas B
    </button>
    <button disabled={!p.canDistribute} onClick={() => p.onDistribute("horizontal")}>
      Distribute H
    </button>
    <button disabled={!p.canDistribute} onClick={() => p.onDistribute("vertical")}>
      Distribute V
    </button>
    <button disabled={!p.canGroup} onClick={() => p.onBoolean("union")}>
      Union
    </button>
    <button disabled={!p.canJoinPaths} onClick={p.onJoinPaths}>
      Join paths
    </button>
    <button disabled={!p.canFlatten} onClick={p.onFlattenPath}>
      Flatten path
    </button>
    <button onClick={p.onConvertToPath}>Shape → Path</button>
    <button onClick={p.onConvertToShape}>Path → Shape</button>
    <button onClick={p.onCopyStyle} disabled={!p.canAlign}>
      Copy style
    </button>
    <button onClick={p.onPasteStyle} disabled={!p.canPasteStyle}>
      Paste style
    </button>
    <button disabled={!p.canGroup} onClick={() => p.onBoolean("intersect")}>
      Intersect
    </button>
    <button disabled={!p.canGroup} onClick={() => p.onBoolean("subtract")}>
      Subtract
    </button>
    <span className="ge-spacer" />
    <button disabled={!p.canAlign} onClick={setReferenceFromSelection}>
      Set reference
    </button>
    <button onClick={clearReference}>Clear reference</button>
    <span className="ge-spacer" />
    <button onClick={() => p.onAdd("text")}>＋ Text</button>
    {p.onAddTextPairing ? (
      <select
        aria-label="Add text pairing"
        value=""
        onChange={event => {
          const val = event.currentTarget.value as TextPairingId | "";
          if (val) p.onAddTextPairing?.(val);
        }}
        style={{ width: "auto", padding: "4px 6px" }}
      >
        <option value="">＋ Text pairing…</option>
        {TEXT_PAIRINGS.map(pairing => (
          <option key={pairing.id} value={pairing.id}>
            {pairing.label}
          </option>
        ))}
      </select>
    ) : null}
    <button onClick={() => p.onAdd("rectangle")}>＋ Rectangle</button>
    <button onClick={() => p.onAdd("ellipse")}>＋ Ellipse</button>
    <button onClick={() => p.onAdd("image")}>＋ Image</button>
    {p.show3DControls !== false ? <button onClick={p.onAdd3DView}>＋ 3D View</button> : null}
    <button onClick={p.onDuplicate}>Duplicate</button>
    <button onClick={p.onDelete}>Delete</button>
    <button className={p.grid ? "ge-active" : ""} onClick={p.onToggleGrid}>
      Grid
    </button>
    <button className={p.safe ? "ge-active" : ""} onClick={p.onToggleSafe}>
      Safe area
    </button>
  </div>
);
