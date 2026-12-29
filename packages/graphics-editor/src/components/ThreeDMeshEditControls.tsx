import { useEffect, useState } from "react";
import type { Graphics3DMaterial, Graphics3DMesh } from "../types";
import { inspectGraphicsMeshHealth } from "../mesh/validate";
import type { MeshEditMode, ThreeDMeshEditController } from "./ThreeDMeshEditOverlay";

export interface ThreeDMeshEditControlsProps {
  mode: MeshEditMode;
  controller: ThreeDMeshEditController | null;
  mesh?: Graphics3DMesh;
  materials?: Graphics3DMaterial[];
  disabled?: boolean;
}

export function ThreeDMeshEditControls({
  mode,
  controller,
  mesh,
  materials = [],
  disabled = false,
}: ThreeDMeshEditControlsProps) {
  const [distance, setDistance] = useState(0.5);
  const [bevelAmount, setBevelAmount] = useState(0.2);
  const [insetAmount, setInsetAmount] = useState(0.2);
  const [materialSlot, setMaterialSlot] = useState(0);
  const [weldTolerance, setWeldTolerance] = useState(0.05);
  const [, refreshHistory] = useState(0);
  useEffect(() => controller?.subscribeHistory(() => refreshHistory(value => value + 1)), [controller]);
  if (mode === "object") return null;

  const selectionPivot = controller?.getSelectionPivot() ?? null;
  const health = mesh ? inspectGraphicsMeshHealth(mesh) : null;
  const issueCount = health ? health.manifoldEdges + health.windingEdges + health.degenerateFaces : 0;
  const activeMaterialSlot = mesh?.materialSlots?.length
    ? Math.min(materialSlot, mesh.materialSlots.length - 1)
    : -1;

  return (
    <div
      style={{
        position: "absolute",
        top: 42,
        left: 10,
        zIndex: 2,
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: 6,
        background: "rgba(16,18,22,.9)",
        border: "1px solid #30343b",
        borderRadius: 6,
      }}
    >
      {health && (
        <span
          title={
            health.valid
              ? `${health.boundaryEdges} boundary edges`
              : `${health.manifoldEdges} non-manifold, ${health.windingEdges} winding, ${health.degenerateFaces} degenerate`
          }
          style={{ fontSize: 12, color: health.valid ? "#8fdaa2" : "#ff9b87" }}
        >
          {health.valid ? "Healthy" : `${issueCount} issues`}
        </span>
      )}
      <button disabled={disabled || !controller || !health} onClick={() => controller?.recalculateNormals()}>
        Fix normals
      </button>
      {mode === "vertices" && (
        <>
          <span style={{ fontSize: 12 }}>Vertex</span>
          <button
            disabled={disabled || !controller}
            onClick={() => controller?.addVertex(selectionPivot ?? [0, 0, 0])}
          >
            Add
          </button>
          <button
            disabled={disabled || !controller}
            onClick={() => controller?.addFaceFromSelection()}
            title="Create a triangle from exactly three selected vertices"
          >
            Add Face
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("translate")}>
            Move
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("scale")}>
            Scale
          </button>
          {(["X", "Y", "Z"] as const).map((axis, index) => (
            <label key={axis} style={{ fontSize: 12 }}>
              {axis}{" "}
              <input
                aria-label={`Vertex ${axis} position`}
                type="number"
                step="0.1"
                disabled={!selectionPivot}
                value={selectionPivot?.[index] ?? 0}
                onChange={event => {
                  if (!selectionPivot) return;
                  const next = [...selectionPivot] as [number, number, number];
                  next[index] = Number(event.target.value);
                  controller?.setSelectedVertexPosition(next);
                }}
                style={{ width: 58 }}
              />
            </label>
          ))}
          <button
            disabled={disabled || !controller}
            onClick={() => controller?.moveSelectedVertices([0, distance, 0])}
          >
            Move +Y
          </button>
          <label style={{ fontSize: 12 }}>
            Step{" "}
            <input
              aria-label="Vertex move step"
              type="number"
              step="0.1"
              value={distance}
              onChange={event => setDistance(Number(event.target.value) || 0)}
              style={{ width: 64 }}
            />
          </label>
          <button
            disabled={disabled || !controller}
            onClick={() => controller?.weldSelectedVertices(weldTolerance)}
          >
            Weld
          </button>
          <label style={{ fontSize: 12 }}>
            Tol.{" "}
            <input
              aria-label="Weld tolerance"
              type="number"
              min="0"
              step="0.01"
              value={weldTolerance}
              onChange={event => setWeldTolerance(Number(event.target.value) || 0)}
              style={{ width: 56 }}
            />
          </label>
          <button disabled={disabled || !controller} onClick={() => controller?.deleteSelectedVertices()}>
            Delete
          </button>
        </>
      )}
      {mode === "edges" && (
        <>
          <span style={{ fontSize: 12 }}>Edge</span>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("translate")}>
            Move
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("scale")}>
            Scale
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("bevel")}>
            Bevel
          </button>
          <label style={{ fontSize: 12 }}>
            Amount{" "}
            <input
              aria-label="Bevel amount"
              type="number"
              min="0"
              step="0.05"
              value={bevelAmount}
              onChange={event => setBevelAmount(Number(event.target.value) || 0)}
              style={{ width: 64 }}
            />
          </label>
          <button
            disabled={disabled || !controller}
            onClick={() => controller?.bevelSelectedEdges(bevelAmount)}
          >
            Apply bevel
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.selectEdgeLoop()}>
            Loop
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.selectEdgeRing()}>
            Ring
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.splitSelectedEdges()}>
            Split
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.connectSelectedEdges()}>
            Connect (2)
          </button>
        </>
      )}
      {mode === "faces" && (
        <>
          <span style={{ fontSize: 12 }}>Face</span>
          <label style={{ fontSize: 12 }}>
            Amount{" "}
            <input
              aria-label="Face operation amount"
              type="number"
              step="0.1"
              value={distance}
              onChange={event => setDistance(Number(event.target.value) || 0)}
              style={{ width: 64 }}
            />
          </label>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("translate")}>
            Move
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("scale")}>
            Scale
          </button>
          <button
            disabled={disabled || !controller}
            onClick={() => controller?.extrudeSelectedFaces(distance)}
          >
            Extrude
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.setFaceAction("inset")}>
            Inset
          </button>
          <label style={{ fontSize: 12 }}>
            Inset{" "}
            <input
              aria-label="Inset amount"
              type="number"
              min="0"
              step="0.05"
              value={insetAmount}
              onChange={event => setInsetAmount(Number(event.target.value) || 0)}
              style={{ width: 64 }}
            />
          </label>
          <button
            disabled={disabled || !controller}
            onClick={() => controller?.insetSelectedFace(insetAmount)}
          >
            Apply inset
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.growSelectedFaces()}>
            Grow
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.shrinkSelectedFaces()}>
            Shrink
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.duplicateSelectedFaces()}>
            Duplicate
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.extractSelectedFaces()}>
            Extract
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.deleteSelectedFaces()}>
            Delete
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.flipSelectedFaces()}>
            Flip
          </button>
          <button disabled={disabled || !controller} onClick={() => controller?.recalculateNormals()}>
            Recalc Normals
          </button>
          {!!mesh?.materialSlots?.length && (
            <>
              <label style={{ fontSize: 12 }}>
                Material{" "}
                <select
                  aria-label="Face material slot"
                  value={activeMaterialSlot}
                  onChange={event => setMaterialSlot(Number(event.target.value))}
                >
                  {mesh.materialSlots.map((id, index) => (
                    <option key={id} value={index}>
                      {materials.find(material => material.id === id)?.name ?? id}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={disabled || !controller}
                onClick={() =>
                  activeMaterialSlot >= 0 && controller?.assignSelectedFacesMaterial(activeMaterialSlot)
                }
              >
                Assign material
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
