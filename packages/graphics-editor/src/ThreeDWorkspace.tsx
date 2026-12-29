import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type {
  Graphics3DMaterial,
  Graphics3DCamera,
  Graphics3DLight,
  Graphics3DMesh,
  Graphics3DWorld,
  GraphicsAsset,
} from "./types";
import type { AssetUploadHost } from "./asset-upload";
import {
  createBoxMesh,
  createConeMesh,
  createCylinderMesh,
  createPlaneMesh,
  createSphereMesh,
  createTorusMesh,
} from "./3d-primitives";
import { DEFAULT_CAMERA } from "./3d-workspace-camera";
import { updateWorldCamera, updateWorldMesh } from "./3d-workspace-model";
import {
  applyWorldOperation,
  createWorldChangeOperation,
  type WorldHistory,
  type WorldHistoryEntry,
} from "./history/worldOperations";
import { ThreeDWorkspaceViewport } from "./components/ThreeDWorkspaceViewport";
import { ThreeDWorkspaceInspector, type WorkspacePrimitive } from "./components/ThreeDWorkspaceInspector";
import { WorldTimelinePanel } from "./components/WorldTimelinePanel";
import { evaluateWorldAtTime } from "./world-animation";
import { editWorldPropertyAtTime } from "./world-keyframe-edit";
import { export3DWorld, import3DWorldDetailed } from "./3d-interchange";
import { deserializeWegra3D, serializeWegra3D } from "./wegra3d";

export interface ThreeDWorkspaceProps {
  world: Graphics3DWorld;
  onChange: (world: Graphics3DWorld) => void;
  history?: WorldHistory;
  onHistoryChange?: (history: WorldHistory) => void;
  assets?: GraphicsAsset[];
  onUploadAsset?: AssetUploadHost;
  onAssetsChange?: (assets: GraphicsAsset[]) => void;
  className?: string;
}

const MAX_HISTORY = 100;

export function ThreeDWorkspace({
  world: inputWorld,
  onChange,
  history,
  onHistoryChange,
  assets = [],
  onUploadAsset,
  onAssetsChange,
  className,
}: ThreeDWorkspaceProps) {
  const world = inputWorld.cameras.length ? inputWorld : { ...inputWorld, cameras: [DEFAULT_CAMERA] };
  const worldRef = useRef(world);
  worldRef.current = world;
  const pastRef = useRef<WorldHistoryEntry[]>([...(history?.entries ?? [])]);
  const futureRef = useRef<WorldHistoryEntry[]>([]);
  const transactionRef = useRef<{ before: Graphics3DWorld; label: string } | null>(null);
  const [, refreshHistory] = useState(0);
  const operationId = useRef(0);
  const [uploadedAssets, setUploadedAssets] = useState<GraphicsAsset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(world.meshes[0]?.id ?? null);
  const [selectedLightId, setSelectedLightId] = useState<string | null>(null);
  const [cameraId, setCameraId] = useState(world.cameras[0]?.id ?? DEFAULT_CAMERA.id);
  const [mode, setMode] = useState<"translate" | "rotate" | "scale">("translate");
  const [editCamera, setEditCamera] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [timelineTime, setTimelineTime] = useState(0);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const availableAssets = [...uploadedAssets, ...assets].filter(
    (asset, index, all) => all.findIndex(item => item.id === asset.id) === index,
  );
  const timeline = world.timeline ?? { duration: 10, loop: false, tracks: [] };
  const evaluated = evaluateWorldAtTime(world, timelineTime, { offset: 0, rate: 1 });
  const viewportWorld = timelineOpen
    ? {
        ...world,
        meshes: evaluated.meshes,
        cameras: evaluated.cameras,
        lights: evaluated.lights,
      }
    : world;

  const publishHistory = useCallback(() => {
    refreshHistory(value => value + 1);
    onHistoryChange?.({ worldId: worldRef.current.id, entries: [...pastRef.current] });
  }, [onHistoryChange]);

  const recordChange = useCallback(
    (before: Graphics3DWorld, after: Graphics3DWorld, label: string) => {
      const operation = createWorldChangeOperation(before, after);
      if (!operation) return;
      pastRef.current.push({
        id: `workspace-${Date.now()}-${operationId.current++}`,
        timestamp: Date.now(),
        label,
        actor: "user",
        operation,
      });
      if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
      futureRef.current = [];
      publishHistory();
    },
    [publishHistory],
  );

  const changeWorld = useCallback(
    (next: Graphics3DWorld, label = "Edit 3D world") => {
      const before = worldRef.current;
      worldRef.current = next;
      onChange(next);
      if (!transactionRef.current) recordChange(before, next, label);
    },
    [onChange, recordChange],
  );

  const beginEdit = useCallback((label: string) => {
    if (!transactionRef.current) transactionRef.current = { before: worldRef.current, label };
  }, []);

  const endEdit = useCallback(() => {
    const transaction = transactionRef.current;
    transactionRef.current = null;
    if (transaction) recordChange(transaction.before, worldRef.current, transaction.label);
  }, [recordChange]);

  const undo = useCallback(() => {
    const entry = pastRef.current.pop();
    if (!entry) return;
    const previous = applyWorldOperation(worldRef.current, entry.operation, true);
    futureRef.current.push(entry);
    worldRef.current = previous;
    onChange(previous);
    publishHistory();
  }, [onChange, publishHistory]);

  const redo = useCallback(() => {
    const entry = futureRef.current.pop();
    if (!entry) return;
    const next = applyWorldOperation(worldRef.current, entry.operation);
    pastRef.current.push(entry);
    worldRef.current = next;
    onChange(next);
    publishHistory();
  }, [onChange, publishHistory]);

  const updateMesh = useCallback(
    (id: string, patch: Partial<Omit<Graphics3DMesh, "id">>) => {
      const current = worldRef.current;
      const existing = current.meshes.find(mesh => mesh.id === id);
      if (!existing) return;
      changeWorld(updateWorldMesh(current, id, patch), `Update mesh ${existing.name ?? id}`);
    },
    [changeWorld],
  );

  const updateCamera = useCallback(
    (id: string, patch: Partial<Omit<Graphics3DCamera, "id">>) => {
      const current = worldRef.current;
      const existing = current.cameras.find(camera => camera.id === id);
      if (!existing) return;
      changeWorld(updateWorldCamera(current, id, patch), `Update camera ${existing.name ?? id}`);
    },
    [changeWorld],
  );

  const updateLight = useCallback(
    (id: string, patch: Partial<Omit<Graphics3DLight, "id">>) => {
      const current = worldRef.current;
      if (!current.lights?.some(light => light.id === id)) return;
      changeWorld(
        {
          ...current,
          lights: current.lights.map(light => (light.id === id ? { ...light, ...patch } : light)),
        },
        `Update light ${id}`,
      );
    },
    [changeWorld],
  );

  const addMesh = useCallback(
    (kind: WorkspacePrimitive) => {
      const current = worldRef.current;
      const id = `${kind}-${Date.now()}`;
      const transform = {
        position: [0, 1, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      };
      const mesh =
        kind === "box"
          ? createBoxMesh(id, 2, 2, 2, transform)
          : kind === "sphere"
            ? createSphereMesh(id, 1, 24, 12, transform)
            : kind === "cylinder"
              ? createCylinderMesh(id, 1, 2, 24, transform)
              : kind === "cone"
                ? createConeMesh(id, 1, 2, 24, 0, transform)
                : kind === "plane"
                  ? createPlaneMesh(id, 4, 4, transform)
                  : createTorusMesh(id, 1, 0.35, 12, 24, transform);
      changeWorld(
        { ...current, meshes: [...current.meshes, { ...mesh, name: kind[0].toUpperCase() + kind.slice(1) }] },
        `Add ${kind}`,
      );
      setSelectedId(id);
      setSelectedLightId(null);
      setEditCamera(false);
    },
    [changeWorld],
  );

  const deleteMesh = useCallback(() => {
    if (!selectedId) return;
    const current = worldRef.current;
    const mesh = current.meshes.find(item => item.id === selectedId);
    if (!mesh) return;
    changeWorld(
      { ...current, meshes: current.meshes.filter(item => item.id !== selectedId) },
      `Delete mesh ${mesh.name ?? mesh.id}`,
    );
    setSelectedId(null);
  }, [changeWorld, selectedId]);

  const duplicateMesh = useCallback(() => {
    if (!selectedId) return;
    const current = worldRef.current;
    const source = current.meshes.find(mesh => mesh.id === selectedId);
    if (!source) return;
    const id = `${source.id}-copy-${Date.now()}`;
    const duplicate: Graphics3DMesh = {
      ...source,
      id,
      name: `${source.name ?? source.id} copy`,
      geometry: { ...source.geometry },
      transform: {
        ...source.transform,
        position: [
          source.transform.position[0] + 1,
          source.transform.position[1],
          source.transform.position[2],
        ],
      },
    };
    changeWorld(
      { ...current, meshes: [...current.meshes, duplicate] },
      `Duplicate mesh ${source.name ?? source.id}`,
    );
    setSelectedId(id);
  }, [changeWorld, selectedId]);

  const addCamera = useCallback(() => {
    const current = worldRef.current;
    const id = `camera-${Date.now()}`;
    changeWorld(
      {
        ...current,
        cameras: [
          ...current.cameras,
          { ...DEFAULT_CAMERA, id, name: `Camera ${current.cameras.length + 1}` },
        ],
      },
      "Add camera",
    );
    setCameraId(id);
    setEditCamera(true);
    setSelectedLightId(null);
    setSelectedId(null);
  }, [changeWorld]);

  const deleteCamera = useCallback(() => {
    const current = worldRef.current;
    if (current.cameras.length <= 1) return;
    const camera = current.cameras.find(item => item.id === cameraId);
    if (!camera) return;
    const cameras = current.cameras.filter(item => item.id !== cameraId);
    changeWorld({ ...current, cameras }, `Delete camera ${camera.name ?? camera.id}`);
    setCameraId(cameras[0].id);
    setEditCamera(false);
  }, [cameraId, changeWorld]);

  const addLight = useCallback(() => {
    const current = worldRef.current;
    const id = `light-${Date.now()}`;
    const light: Graphics3DLight = {
      id,
      type: "directional",
      position: [4, 6, 4],
      rotation: [0.3, -0.5, 0],
      intensity: 2,
    };
    changeWorld({ ...current, lights: [...(current.lights ?? []), light] }, "Add light");
    setSelectedId(null);
    setSelectedLightId(id);
    setEditCamera(false);
  }, [changeWorld]);

  const deleteLight = useCallback(() => {
    if (!selectedLightId) return;
    const current = worldRef.current;
    const light = current.lights?.find(item => item.id === selectedLightId);
    if (!light) return;
    changeWorld(
      { ...current, lights: (current.lights ?? []).filter(item => item.id !== selectedLightId) },
      `Delete light ${light.id}`,
    );
    setSelectedLightId(null);
  }, [changeWorld, selectedLightId]);

  const addMaterial = useCallback(() => {
    const current = worldRef.current;
    const id = `material-${Date.now()}`;
    const material: Graphics3DMaterial = {
      id,
      name: `Material ${(current.materials?.length ?? 0) + 1}`,
      color: "#78a9ff",
    };
    const meshes = selectedId
      ? current.meshes.map(mesh =>
          mesh.id === selectedId ? { ...mesh, materialSlots: [...(mesh.materialSlots ?? []), id] } : mesh,
        )
      : current.meshes;
    changeWorld({ ...current, materials: [...(current.materials ?? []), material], meshes }, "Add material");
  }, [changeWorld, selectedId]);

  const updateMaterial = useCallback(
    (id: string, patch: Partial<Graphics3DMaterial>) => {
      const current = worldRef.current;
      changeWorld(
        {
          ...current,
          materials: (current.materials ?? []).map(material =>
            material.id === id ? { ...material, ...patch } : material,
          ),
        },
        `Update material ${id}`,
      );
    },
    [changeWorld],
  );

  const uploadAsset = useCallback(
    async (file: File) => {
      if (!onUploadAsset) throw new Error("No texture upload host is configured.");
      const asset = await onUploadAsset(file);
      if (asset.type !== "image") throw new Error("The upload host did not return an image asset.");
      setUploadedAssets(current => [...current.filter(item => item.id !== asset.id), asset]);
      onAssetsChange?.([asset]);
      return asset;
    },
    [onAssetsChange, onUploadAsset],
  );

  const importAssets = useCallback(
    (items: GraphicsAsset[]) => {
      const used = new Set(availableAssets.map(asset => asset.id));
      const idMap = new Map<string, string>();
      const remapped = items.map(asset => {
        let id = asset.id;
        let suffix = 0;
        while (used.has(id)) id = `${asset.id}-${++suffix}`;
        used.add(id);
        idMap.set(asset.id, id);
        return id === asset.id ? asset : { ...asset, id };
      });
      setUploadedAssets(current => [
        ...current.filter(asset => !remapped.some(item => item.id === asset.id)),
        ...remapped,
      ]);
      onAssetsChange?.(remapped);
      return idMap;
    },
    [availableAssets, onAssetsChange],
  );

  const exportWorldGlb = useCallback(async () => {
    const result = await export3DWorld(worldRef.current, true, availableAssets);
    if (!(result.data instanceof ArrayBuffer)) throw new Error("GLB export did not return binary data.");
    downloadBytes(
      new Uint8Array(result.data),
      `${worldRef.current.name ?? worldRef.current.id}.glb`,
      "model/gltf-binary",
    );
  }, [availableAssets]);

  const exportWorldPackage = useCallback(async () => {
    const historyEntry = history ?? { worldId: worldRef.current.id, entries: pastRef.current };
    const bytes = await serializeWegra3D({
      world: worldRef.current,
      assets: availableAssets,
      history: historyEntry,
      provenance: worldRef.current.provenance,
    });
    downloadBytes(bytes, `${worldRef.current.name ?? worldRef.current.id}.wegra3d`, "application/zip");
  }, [availableAssets, history]);

  const importWorldGlb = useCallback(
    async (file: File) => {
      const contents = file.name.toLowerCase().endsWith(".gltf")
        ? await file.text()
        : await file.arrayBuffer();
      const result = await import3DWorldDetailed(contents, `world-${Date.now()}`, file.name);
      const idMap = importAssets(result.assets);
      const cameras = result.world.cameras.length ? result.world.cameras : [DEFAULT_CAMERA];
      changeWorld({ ...remapImportedWorldAssets(result.world, idMap), cameras }, `Import ${file.name}`);
    },
    [changeWorld, importAssets],
  );

  const importWorldPackage = useCallback(
    async (file: File) => {
      const result = deserializeWegra3D(new Uint8Array(await file.arrayBuffer()));
      const idMap = result.assets ? importAssets(result.assets) : new Map<string, string>();
      const cameras = result.world.cameras.length ? result.world.cameras : [DEFAULT_CAMERA];
      changeWorld({ ...remapImportedWorldAssets(result.world, idMap), cameras }, `Import ${file.name}`);
      pastRef.current = [...(result.history?.entries ?? [])];
      futureRef.current = [];
      publishHistory();
    },
    [changeWorld, importAssets, publishHistory],
  );

  const keyframeProperty = useCallback(
    (
      targetType: "mesh" | "camera" | "light",
      targetId: string,
      property: import("./types").Graphics3DAnimatedProperty,
      value: import("./types").AnimationValue,
    ) => {
      const next = editWorldPropertyAtTime(
        worldRef.current,
        targetType,
        targetId,
        property,
        timelineTime,
        value,
      );
      changeWorld(next.world, `Keyframe ${targetType} ${property}`);
    },
    [changeWorld, timelineTime],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select")) return;
    const key = event.key.toLowerCase();
    if (!(event.metaKey || event.ctrlKey) || (key !== "z" && key !== "y")) return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) redo();
    else undo();
  };

  useEffect(() => {
    if (!world.cameras.some(camera => camera.id === cameraId)) {
      setCameraId(world.cameras[0].id);
      setEditCamera(false);
    }
    if (selectedId && !world.meshes.some(mesh => mesh.id === selectedId)) setSelectedId(null);
    if (selectedLightId && !world.lights?.some(light => light.id === selectedLightId))
      setSelectedLightId(null);
  }, [cameraId, selectedId, selectedLightId, world.cameras, world.lights, world.meshes]);

  return (
    <div
      className={className}
      onKeyDown={onKeyDown}
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0,1fr) 280px",
        minHeight: 520,
        background: "#101216",
        color: "#eee",
        border: "1px solid #30343b",
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <ThreeDWorkspaceViewport
        world={viewportWorld}
        cameraId={cameraId}
        selectedId={selectedId}
        selectedLightId={selectedLightId}
        mode={mode}
        editCamera={editCamera}
        onModeChange={setMode}
        onSelect={id => {
          setSelectedId(id);
          setSelectedLightId(null);
          setEditCamera(false);
        }}
        onChange={timelineOpen ? () => undefined : changeWorld}
        assets={availableAssets}
        onEditStart={beginEdit}
        onEditEnd={endEdit}
        onUndo={undo}
        onRedo={redo}
        canUndo={pastRef.current.length > 0}
        canRedo={futureRef.current.length > 0}
      />
      <ThreeDWorkspaceInspector
        world={viewportWorld}
        selectedId={selectedId}
        selectedLightId={selectedLightId}
        cameraId={cameraId}
        editCamera={editCamera}
        onEditCamera={setEditCamera}
        onSelect={id => {
          setSelectedId(id);
          setSelectedLightId(null);
          setEditCamera(false);
        }}
        onSelectLight={id => {
          setSelectedLightId(id);
          setSelectedId(null);
          setEditCamera(false);
        }}
        onUpdateMesh={updateMesh}
        onUpdateCamera={updateCamera}
        onUpdateLight={updateLight}
        onAddMesh={addMesh}
        onDeleteMesh={deleteMesh}
        onDuplicateMesh={duplicateMesh}
        onDeleteLight={deleteLight}
        onCameraChange={id => {
          setCameraId(id);
          setEditCamera(true);
          setSelectedLightId(null);
          setSelectedId(null);
        }}
        onAddCamera={addCamera}
        onDeleteCamera={deleteCamera}
        onAddLight={addLight}
        assets={availableAssets}
        onUploadAsset={onUploadAsset ? uploadAsset : undefined}
        onAddMaterial={addMaterial}
        onUpdateMaterial={updateMaterial}
        onExportGlb={exportWorldGlb}
        onExportWegra3D={exportWorldPackage}
        onImportGlb={importWorldGlb}
        onImportWegra3D={importWorldPackage}
        currentWorldTime={timelineOpen ? timelineTime : undefined}
        onKeyframe={keyframeProperty}
      />
      <button
        type="button"
        onClick={() => {
          setTimelineOpen(open => !open);
          setTimelinePlaying(false);
        }}
        style={{ gridColumn: "1 / -1", padding: 8 }}
      >
        {timelineOpen ? "Close World Timeline" : "Edit World Animation"}
      </button>
      {timelineOpen && (
        <div style={{ gridColumn: "1 / -1" }}>
          <WorldTimelinePanel
            world={world}
            timeline={timeline}
            currentTime={timelineTime}
            playing={timelinePlaying}
            onTogglePlaying={() => setTimelinePlaying(value => !value)}
            onSeek={time => {
              setTimelineTime(Math.max(0, time));
            }}
            onChange={next => changeWorld({ ...worldRef.current, timeline: next }, "Update world timeline")}
            onExit={() => {
              setTimelineOpen(false);
              setTimelinePlaying(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

function downloadBytes(bytes: Uint8Array, filename: string, type: string): void {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function remapImportedWorldAssets(world: Graphics3DWorld, idMap: Map<string, string>): Graphics3DWorld {
  if (!idMap.size) return world;
  const remap = (material: import("./types").Graphics3DMaterial) => ({
    ...material,
    textureAssetId: material.textureAssetId
      ? (idMap.get(material.textureAssetId) ?? material.textureAssetId)
      : undefined,
    normalAssetId: material.normalAssetId
      ? (idMap.get(material.normalAssetId) ?? material.normalAssetId)
      : undefined,
    roughnessAssetId: material.roughnessAssetId
      ? (idMap.get(material.roughnessAssetId) ?? material.roughnessAssetId)
      : undefined,
    emissiveAssetId: material.emissiveAssetId
      ? (idMap.get(material.emissiveAssetId) ?? material.emissiveAssetId)
      : undefined,
  });
  return {
    ...world,
    materials: world.materials?.map(remap),
    meshes: world.meshes.map(mesh => ({
      ...mesh,
      material: mesh.material ? remap(mesh.material) : undefined,
    })),
  };
}
