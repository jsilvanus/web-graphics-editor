import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type {
  Graphics3DCamera,
  Graphics3DLight,
  Graphics3DMesh,
  Graphics3DWorld,
  GraphicsAsset,
} from "../types";
import { createThreeGeometry } from "../3d-renderer";
import { makeWorkspaceCamera } from "../3d-workspace-camera";
import { updateWorldCamera, updateWorldMesh } from "../3d-workspace-model";
import {
  createThreeDMeshEditController,
  type MeshEditMode,
  type ThreeDMeshEditController,
} from "./ThreeDMeshEditOverlay";
import { ThreeDMeshEditControls } from "./ThreeDMeshEditControls";
import { TextureCache } from "../3d-texture-cache";
import { createThreeMaterial } from "../3d-renderer-material";
import { resolveMeshMaterials } from "../3d-renderer-scene";

type TransformMode = "translate" | "rotate" | "scale";
type Vec3 = [number, number, number];

export interface ThreeDWorkspaceViewportProps {
  world: Graphics3DWorld;
  assets: GraphicsAsset[];
  cameraId: string;
  selectedId: string | null;
  selectedLightId: string | null;
  mode: TransformMode;
  editCamera: boolean;
  onModeChange: (mode: TransformMode) => void;
  onSelect: (id: string | null) => void;
  onChange: (world: Graphics3DWorld) => void;
  onEditStart: (label: string) => void;
  onEditEnd: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** Everything the imperative Three.js scene needs from the latest React render. */
interface ViewportInputs extends ThreeDWorkspaceViewportProps {
  meshEditMode: MeshEditMode;
  lookThrough: boolean;
  showGrid: boolean;
  showAxes: boolean;
  shadows: boolean;
}

/** Imperative handle to the scene created once per mount. */
interface ViewportScene {
  sync: () => void;
  frameSelection: () => void;
  meshEdit: ThreeDMeshEditController;
  transform: TransformControls;
  meshObject: (id: string) => THREE.Mesh | undefined;
  setViewPreset: (preset: "front" | "top" | "right" | "perspective") => void;
}

const DEFAULT_MESH_COLOR = "#78a9ff";
const CAMERA_GIZMO_DEPTH = 1.5;

/**
 * Interactive 3D editing viewport.
 *
 * The viewport renders through its own editor camera (orbit with the mouse). The world's stored
 * cameras are shown as camera gizmos; "edit camera" attaches the transform gizmo to the active one,
 * and "look through" renders from it.
 */
export function ThreeDWorkspaceViewport(props: ThreeDWorkspaceViewportProps) {
  const { selectedId, mode, editCamera, onModeChange } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ViewportScene | null>(null);
  const [meshEditController, setMeshEditController] = useState<ThreeDMeshEditController | null>(null);
  const [meshEditMode, setMeshEditModeState] = useState<MeshEditMode>("object");
  const [lookThrough, setLookThrough] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [shadows, setShadows] = useState(true);

  const inputsRef = useRef<ViewportInputs>({
    ...props,
    meshEditMode,
    lookThrough,
    showGrid,
    showAxes,
    shadows,
  });
  inputsRef.current = { ...props, meshEditMode, lookThrough, showGrid, showAxes, shadows };

  // Build the Three.js scene once per mount. Everything that changes later is read from inputsRef.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const inputs = () => inputsRef.current;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#15171b");
    const grid = new THREE.GridHelper(20, 20, 0x555555, 0x333333);
    const axes = new THREE.AxesHelper(2);
    scene.add(grid, axes);

    const editorCamera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
    editorCamera.position.set(9, 7, 11);
    editorCamera.lookAt(0, 0, 0);

    const orbit = new OrbitControls(editorCamera, renderer.domElement);
    orbit.enableDamping = true;

    const transform = new TransformControls(editorCamera, renderer.domElement);
    scene.add(transform.getHelper());

    const meshObjects = new Map<string, THREE.Mesh>();
    const textures = new TextureCache();
    const lightObjects = new Map<string, THREE.Light>();
    const lightHelpers = new Map<string, THREE.Object3D>();
    // Each stored camera has a real camera (used for "camera view") and a short-range child copy that the
    // gizmo draws, so the frustum stays readable instead of stretching out to the far plane.
    const cameraObjects = new Map<
      string,
      { camera: THREE.Camera; gizmoCamera: THREE.Camera; helper: THREE.CameraHelper }
    >();
    const fallbackLights = [new THREE.AmbientLight("#ffffff", 1.1), new THREE.DirectionalLight("#ffffff", 2)];
    fallbackLights[1].position.set(5, 8, 6);
    const selectionHelper = new THREE.BoxHelper(new THREE.Object3D(), 0xffff00);
    selectionHelper.visible = false;
    scene.add(selectionHelper);

    let meshEditDragging = false;
    const meshEdit = createThreeDMeshEditController(
      scene,
      editorCamera,
      renderer,
      geometry => {
        const { world, selectedId: id, onChange } = inputs();
        if (!id || !world.meshes.some(item => item.id === id)) return;
        onChange(updateWorldMesh(world, id, { geometry }));
      },
      (extracted, sourceGeometry) => {
        const { world, selectedId: sourceId, onChange, onSelect } = inputs();
        if (!sourceId) return;
        const id = `${sourceId}-extract-${Date.now()}`;
        onChange({
          ...world,
          meshes: [
            ...world.meshes.map(mesh =>
              mesh.id === sourceId ? { ...mesh, geometry: sourceGeometry } : mesh,
            ),
            { ...extracted, id, name: `${extracted.name ?? "Mesh"} extract` },
          ],
        });
        onSelect(id);
      },
      dragging => {
        meshEditDragging = dragging;
        orbit.enabled = !dragging;
        if (dragging) inputs().onEditStart("Edit mesh geometry");
        else inputs().onEditEnd();
      },
    );
    setMeshEditController(meshEdit);

    const syncLights = (lights: Graphics3DLight[]) => {
      for (const light of lights) {
        let object = lightObjects.get(light.id);
        if (object && object.userData.lightType !== light.type) {
          scene.remove(object);
          if (object instanceof THREE.SpotLight || object instanceof THREE.DirectionalLight)
            scene.remove(object.target);
          object.dispose();
          object = undefined;
        }
        if (!object) {
          object = createLight(light.type);
          object.userData.lightType = light.type;
          scene.add(object);
          if (object instanceof THREE.SpotLight || object instanceof THREE.DirectionalLight)
            scene.add(object.target);
          lightObjects.set(light.id, object);
        }
        object.color.set(light.color ?? "#ffffff");
        object.intensity = light.intensity ?? 1;
        if (light.position) object.position.set(...light.position);
        if (light.rotation) object.rotation.set(...light.rotation);
        object.castShadow = light.type !== "ambient";
        if (object instanceof THREE.PointLight || object instanceof THREE.SpotLight)
          object.distance = light.distance ?? 0;
        if (object instanceof THREE.SpotLight) {
          object.angle = light.angle ?? 0.5;
          object.penumbra = light.penumbra ?? 0;
        }
        if (object instanceof THREE.DirectionalLight || object instanceof THREE.SpotLight) {
          const direction = new THREE.Vector3(0, 0, -1).applyEuler(object.rotation);
          object.target.position.copy(object.position).add(direction);
          object.target.updateMatrixWorld();
        }
        const helper = syncLightHelper(light, object, lightHelpers, scene);
        if (helper) helper.userData.graphics3DLightId = light.id;
      }
      for (const [id, object] of lightObjects)
        if (!lights.some(light => light.id === id)) {
          scene.remove(object);
          if (object instanceof THREE.SpotLight || object instanceof THREE.DirectionalLight)
            scene.remove(object.target);
          object.dispose();
          lightObjects.delete(id);
          const helper = lightHelpers.get(id);
          if (helper) {
            scene.remove(helper);
            disposeLightHelper(helper);
            lightHelpers.delete(id);
          }
        }
      for (const fallback of fallbackLights) {
        if (lights.length) scene.remove(fallback);
        else if (!fallback.parent) scene.add(fallback);
      }
    };

    const syncMeshes = (world: Graphics3DWorld) => {
      const materials = new Map(
        (world.materials ?? []).flatMap(material => (material.id ? [[material.id, material] as const] : [])),
      );
      const assets = new Map(inputs().assets.map(asset => [asset.id, asset]));
      for (const mesh of world.meshes) {
        let object = meshObjects.get(mesh.id);
        if (!object) {
          object = new THREE.Mesh(createThreeGeometry(mesh), new THREE.MeshStandardMaterial());
          object.userData.graphics3DId = mesh.id;
          object.userData.geometrySource = mesh.geometry;
          scene.add(object);
          meshObjects.set(mesh.id, object);
        } else if (object.userData.geometrySource !== mesh.geometry) {
          object.geometry.dispose();
          object.geometry = createThreeGeometry(mesh);
          object.userData.geometrySource = mesh.geometry;
        }
        object.name = mesh.name ?? mesh.id;
        object.position.set(...mesh.transform.position);
        object.rotation.set(...mesh.transform.rotation);
        object.scale.set(...mesh.transform.scale);
        object.visible = mesh.visible !== false;
        object.castShadow = true;
        object.receiveShadow = true;
        const materialSource = JSON.stringify({
          direct: mesh.material,
          opacity: mesh.opacity,
          slots: mesh.materialSlots,
          materials: mesh.materialSlots?.map(id => materials.get(id)),
          assets: inputs().assets.map(asset => [asset.id, asset.url]),
        });
        if (object.userData.materialSource !== materialSource) {
          if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
          else object.material.dispose();
          const materialObjects = resolveMeshMaterials(mesh, materials).map(material =>
            createThreeMaterial(material.color ? material : { ...material, color: DEFAULT_MESH_COLOR }, {
              cache: textures,
              assets,
            }),
          );
          object.material = materialObjects.length === 1 ? materialObjects[0] : materialObjects;
          object.userData.materialSource = materialSource;
        }
      }
      for (const [id, object] of meshObjects)
        if (!world.meshes.some(mesh => mesh.id === id)) {
          if (transform.object === object) transform.detach();
          scene.remove(object);
          object.geometry.dispose();
          if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
          else object.material.dispose();
          meshObjects.delete(id);
        }
    };

    const syncCameras = (cameras: Graphics3DCamera[], activeId: string) => {
      for (const data of cameras) {
        let entry = cameraObjects.get(data.id);
        if (entry && entry.camera.userData.projection !== data.projection) {
          scene.remove(entry.camera, entry.helper);
          entry.helper.dispose();
          entry = undefined;
        }
        if (!entry) {
          const camera = makeWorkspaceCamera(data, aspect());
          camera.userData.projection = data.projection;
          camera.userData.graphics3DCameraId = data.id;
          const gizmoCamera = makeWorkspaceCamera(
            { ...data, position: [0, 0, 0], rotation: [0, 0, 0], near: 0.05, far: CAMERA_GIZMO_DEPTH },
            aspect(),
          );
          camera.add(gizmoCamera);
          const helper = new THREE.CameraHelper(gizmoCamera);
          scene.add(camera, helper);
          entry = { camera, gizmoCamera, helper };
          cameraObjects.set(data.id, entry);
        }
        // Don't fight the gizmo while the user is dragging this camera.
        if (!(transform.dragging && transform.object === entry.camera)) {
          entry.camera.position.set(...data.position);
          entry.camera.rotation.set(...data.rotation);
        }
        if (entry.camera instanceof THREE.PerspectiveCamera) {
          entry.camera.fov = data.fov ?? 50;
        }
        if (
          entry.camera instanceof THREE.PerspectiveCamera ||
          entry.camera instanceof THREE.OrthographicCamera
        ) {
          entry.camera.near = data.near ?? 0.1;
          entry.camera.far = data.far ?? 2000;
        }
        if (entry.camera instanceof THREE.OrthographicCamera) entry.camera.zoom = data.zoom ?? 1;
        if (entry.gizmoCamera instanceof THREE.PerspectiveCamera) entry.gizmoCamera.fov = data.fov ?? 50;
        if (entry.gizmoCamera instanceof THREE.OrthographicCamera) entry.gizmoCamera.zoom = data.zoom ?? 1;
        updateProjection(entry.camera, aspect());
        updateProjection(entry.gizmoCamera, aspect());
        entry.camera.updateMatrixWorld();
        entry.helper.update();
        // Hide the gizmo of the camera we are looking through.
        entry.helper.visible = !(inputs().lookThrough && data.id === activeId);
      }
      for (const [id, entry] of cameraObjects)
        if (!cameras.some(camera => camera.id === id)) {
          if (transform.object === entry.camera) transform.detach();
          scene.remove(entry.camera, entry.helper);
          entry.helper.dispose();
          cameraObjects.delete(id);
        }
    };

    const syncTransformAttachment = () => {
      const {
        selectedId: id,
        selectedLightId: lightId,
        editCamera: editingCamera,
        cameraId,
        meshEditMode: editMode,
        mode,
      } = inputs();
      transform.setMode((editingCamera || lightId) && mode === "scale" ? "translate" : mode);
      const target = editingCamera
        ? cameraObjects.get(cameraId)?.camera
        : lightId
          ? lightObjects.get(lightId)
          : editMode === "object" && id
            ? meshObjects.get(id)
            : undefined;
      if (target instanceof THREE.AmbientLight) {
        transform.detach();
        return;
      }
      if (target) {
        if (transform.object !== target) transform.attach(target);
      } else if (transform.object) transform.detach();
    };

    const syncSelectionHelper = () => {
      const { selectedId: id, editCamera: editingCamera, meshEditMode: editMode } = inputs();
      const selected = id ? meshObjects.get(id) : undefined;
      selectionHelper.visible = Boolean(selected && editMode === "object" && !editingCamera);
      if (selected && selectionHelper.visible) selectionHelper.setFromObject(selected);
    };

    const sync = () => {
      const { world, cameraId, selectedId: id, meshEditMode: editMode } = inputs();
      grid.visible = inputs().showGrid;
      axes.visible = inputs().showAxes;
      renderer.shadowMap.enabled = inputs().shadows;
      syncLights(world.lights ?? []);
      syncMeshes(world);
      syncCameras(world.cameras, cameraId);
      syncTransformAttachment();
      syncSelectionHelper();
      if (editMode !== "object" && !meshEditDragging)
        meshEdit.updateData(id ? world.meshes.find(item => item.id === id) : undefined);
    };

    const aspect = () => (host.clientWidth || 1) / (host.clientHeight || 1);

    const frameSelection = () => {
      const id = inputs().selectedId;
      const object = id ? meshObjects.get(id) : undefined;
      if (!object) return;
      const box = new THREE.Box3().setFromObject(object);
      const center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(box.getSize(new THREE.Vector3()).length() * 0.6, 1);
      const direction = editorCamera.position.clone().sub(center).normalize();
      orbit.target.copy(center);
      editorCamera.position.copy(center).add(direction.multiplyScalar(radius * 2));
    };

    // Object picking (mesh editing does its own picking while a sub-object mode is active).
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownAt: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      host.focus({ preventScroll: true });
      pointerDownAt = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      const start = pointerDownAt;
      pointerDownAt = null;
      // Treat as a click only if the pointer barely moved (i.e. not an orbit drag).
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
      const { editCamera: editingCamera, meshEditMode: editMode, lookThrough: looking, onSelect } = inputs();
      if (transform.dragging || editingCamera || editMode !== "object" || looking) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, editorCamera);
      const hit = raycaster.intersectObjects([...meshObjects.values()].filter(object => object.visible))[0];
      onSelect((hit?.object.userData.graphics3DId as string | undefined) ?? null);
    };

    const onGizmoDragging = (event: { value: unknown }) => {
      const dragging = event.value === true;
      orbit.enabled = !dragging;
      if (dragging) inputs().onEditStart(inputs().editCamera ? "Move camera" : "Move scene object");
      else inputs().onEditEnd();
    };
    const onGizmoChange = () => {
      const {
        world,
        cameraId,
        selectedId: id,
        selectedLightId: lightId,
        editCamera: editingCamera,
        meshEditMode: editMode,
        onChange,
      } = inputs();
      const object = transform.object;
      if (!object) return;
      if (editingCamera) {
        if (!world.cameras.some(camera => camera.id === cameraId)) return;
        onChange(
          updateWorldCamera(world, cameraId, {
            position: object.position.toArray() as Vec3,
            rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
          }),
        );
        return;
      }
      if (lightId && object instanceof THREE.Light) {
        if (!world.lights?.some(light => light.id === lightId)) return;
        onChange({
          ...world,
          lights: world.lights.map(light =>
            light.id === lightId
              ? {
                  ...light,
                  position: object.position.toArray() as Vec3,
                  rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
                }
              : light,
          ),
        });
        return;
      }
      if (editMode !== "object" || !id || !world.meshes.some(mesh => mesh.id === id)) return;
      onChange(
        updateWorldMesh(world, id, {
          transform: {
            position: object.position.toArray() as Vec3,
            rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
            scale: object.scale.toArray() as Vec3,
          },
        }),
      );
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    transform.addEventListener("dragging-changed", onGizmoDragging);
    transform.addEventListener("objectChange", onGizmoChange);

    const resize = () => {
      renderer.setSize(host.clientWidth || 1, host.clientHeight || 1, false);
      updateProjection(editorCamera, aspect());
      for (const entry of cameraObjects.values()) {
        updateProjection(entry.camera, aspect());
        updateProjection(entry.gizmoCamera, aspect());
        entry.helper.update();
      }
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const { lookThrough: looking, cameraId } = inputs();
      const viewCamera = (looking && cameraObjects.get(cameraId)?.camera) || editorCamera;
      orbit.enabled = !looking && !transform.dragging && !meshEditDragging;
      orbit.update();
      if (selectionHelper.visible) selectionHelper.update();
      renderer.render(scene, viewCamera);
    };
    animate();

    sceneRef.current = {
      sync,
      frameSelection,
      meshEdit,
      transform,
      meshObject: id => meshObjects.get(id),
      setViewPreset: preset => {
        const target = orbit.target.clone();
        const distance = Math.max(editorCamera.position.distanceTo(target), 8);
        if (preset === "front") editorCamera.position.copy(target).add(new THREE.Vector3(0, 0, distance));
        else if (preset === "top")
          editorCamera.position.copy(target).add(new THREE.Vector3(0, distance, 0.001));
        else if (preset === "right")
          editorCamera.position.copy(target).add(new THREE.Vector3(distance, 0, 0));
        else editorCamera.position.copy(target).add(new THREE.Vector3(distance, distance, distance));
        editorCamera.lookAt(target);
        orbit.update();
      },
    };
    sync();

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      transform.removeEventListener("dragging-changed", onGizmoDragging);
      transform.removeEventListener("objectChange", onGizmoChange);
      meshEdit.dispose();
      setMeshEditController(null);
      sceneRef.current = null;
      orbit.dispose();
      transform.detach();
      transform.dispose();
      selectionHelper.dispose();
      for (const object of meshObjects.values()) {
        object.geometry.dispose();
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
        else object.material.dispose();
      }
      textures.dispose();
      for (const light of lightObjects.values()) light.dispose();
      for (const helper of lightHelpers.values()) disposeLightHelper(helper);
      for (const entry of cameraObjects.values()) entry.helper.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  // Push every React-side change into the scene.
  useEffect(() => {
    sceneRef.current?.sync();
  });

  // Leaving the selected mesh (or switching to camera editing) ends sub-object editing.
  useEffect(() => {
    sceneRef.current?.meshEdit.setMesh(undefined, undefined);
    sceneRef.current?.meshEdit.setMode("object");
    setMeshEditModeState("object");
  }, [selectedId, editCamera]);

  const setMeshEditMode = (next: MeshEditMode) => {
    const viewport = sceneRef.current;
    if (!viewport || editCamera || !selectedId) return;
    const data = props.world.meshes.find(mesh => mesh.id === selectedId);
    const object = viewport.meshObject(selectedId);
    if (next !== "object") viewport.transform.detach();
    viewport.meshEdit.setMode(next);
    viewport.meshEdit.setMesh(next === "object" ? undefined : object, next === "object" ? undefined : data);
    setMeshEditModeState(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select")) return;
    const viewport = sceneRef.current;
    const key = event.key.toLowerCase();
    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && (key === "z" || key === "y")) {
      event.preventDefault();
      event.stopPropagation();
      if (key === "y" || event.shiftKey) props.onRedo();
      else props.onUndo();
      return;
    }
    if (modifier) return;
    if (key === "w" && meshEditMode === "object") onModeChange("translate");
    else if (key === "e" && meshEditMode === "object") onModeChange("rotate");
    else if (key === "r" && meshEditMode === "object") onModeChange("scale");
    else if (key === "f") viewport?.frameSelection();
    else if (key === "1") setMeshEditMode("object");
    else if (key === "2") setMeshEditMode("vertices");
    else if (key === "3") setMeshEditMode("edges");
    else if (key === "4") setMeshEditMode("faces");
    else if (key === "escape") {
      if (meshEditMode !== "object") setMeshEditMode("object");
      else props.onSelect(null);
    } else if (
      (key === "delete" || key === "backspace") &&
      selectedId &&
      !editCamera &&
      meshEditMode === "object"
    ) {
      event.preventDefault();
      props.onChange({ ...props.world, meshes: props.world.meshes.filter(mesh => mesh.id !== selectedId) });
      props.onSelect(null);
    }
  };

  const subObjectDisabled = !selectedId || editCamera;
  return (
    <div
      ref={hostRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      style={{ minHeight: 520, height: "100%", position: "relative", outline: "none", overflow: "hidden" }}
    >
      <div style={toolbarStyle}>
        <button type="button" disabled={!props.canUndo} onClick={props.onUndo} title="Undo (Ctrl/Cmd+Z)">
          Undo
        </button>
        <button
          type="button"
          disabled={!props.canRedo}
          onClick={props.onRedo}
          title="Redo (Ctrl/Cmd+Shift+Z)"
        >
          Redo
        </button>
        <span style={{ width: 8 }} />
        {(["object", "vertices", "edges", "faces"] as const).map((item, index) => (
          <button
            key={item}
            type="button"
            onClick={() => setMeshEditMode(item)}
            disabled={item !== "object" && subObjectDisabled}
            aria-pressed={meshEditMode === item}
            title={`${item[0].toUpperCase()}${item.slice(1)} mode (${index + 1})`}
          >
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
        <span style={{ width: 8 }} />
        {(
          [
            ["translate", "Move", "W"],
            ["rotate", "Rotate", "E"],
            ["scale", "Scale", "R"],
          ] as const
        ).map(([value, label, key]) => (
          <button
            key={value}
            type="button"
            onClick={() => onModeChange(value)}
            disabled={
              meshEditMode !== "object" ||
              ((editCamera || Boolean(props.selectedLightId)) && value === "scale")
            }
            aria-pressed={mode === value}
            title={`${label} (${key})`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => sceneRef.current?.frameSelection()}
          disabled={!selectedId}
          title="Frame selected (F)"
        >
          Frame
        </button>
        <span style={{ width: 8 }} />
        <button
          type="button"
          onClick={() => setLookThrough(value => !value)}
          aria-pressed={lookThrough}
          title="Render through the active scene camera"
        >
          {lookThrough ? "Editor view" : "Camera view"}
        </button>
        <button type="button" onClick={() => setShadows(value => !value)} aria-pressed={shadows}>
          Shadows
        </button>
        <button type="button" onClick={() => setShowGrid(value => !value)} aria-pressed={showGrid}>
          Grid
        </button>
        <button type="button" onClick={() => setShowAxes(value => !value)} aria-pressed={showAxes}>
          Axes
        </button>
        {(["front", "top", "right", "perspective"] as const).map(preset => (
          <button key={preset} type="button" onClick={() => sceneRef.current?.setViewPreset(preset)}>
            {preset[0].toUpperCase() + preset.slice(1)}
          </button>
        ))}
      </div>
      <div style={hintStyle}>
        Drag: orbit · Right-drag: pan · Wheel: zoom · W/E/R · F frame · 1–4 modes · Del remove · Esc
      </div>
      <ThreeDMeshEditControls
        mode={meshEditMode}
        controller={meshEditController}
        mesh={selectedId ? props.world.meshes.find(mesh => mesh.id === selectedId) : undefined}
        materials={props.world.materials}
        disabled={subObjectDisabled}
      />
    </div>
  );
}

function createLight(type: Graphics3DLight["type"]): THREE.Light {
  if (type === "ambient") return new THREE.AmbientLight();
  if (type === "point") return new THREE.PointLight();
  if (type === "spot") return new THREE.SpotLight();
  return new THREE.DirectionalLight();
}

function createLightHelper(object: THREE.Light) {
  if (object instanceof THREE.DirectionalLight) return new THREE.DirectionalLightHelper(object, 1);
  if (object instanceof THREE.PointLight) return new THREE.PointLightHelper(object, 0.5);
  if (object instanceof THREE.SpotLight) return new THREE.SpotLightHelper(object);
  return null;
}

function syncLightHelper(
  light: Graphics3DLight,
  object: THREE.Light,
  helpers: Map<string, THREE.Object3D>,
  scene: THREE.Scene,
) {
  let helper = helpers.get(light.id);
  if (helper && helper.userData.lightType !== light.type) {
    scene.remove(helper);
    disposeLightHelper(helper);
    helpers.delete(light.id);
    helper = undefined;
  }
  if (!helper) {
    helper = createLightHelper(object) ?? undefined;
    if (helper) {
      helper.userData.lightType = light.type;
      scene.add(helper);
      helpers.set(light.id, helper);
    }
  }
  if (
    helper instanceof THREE.DirectionalLightHelper ||
    helper instanceof THREE.PointLightHelper ||
    helper instanceof THREE.SpotLightHelper
  )
    helper.update();
  return helper;
}

function disposeLightHelper(helper: THREE.Object3D) {
  if (
    helper instanceof THREE.DirectionalLightHelper ||
    helper instanceof THREE.PointLightHelper ||
    helper instanceof THREE.SpotLightHelper
  )
    helper.dispose();
}

function updateProjection(camera: THREE.Camera, aspect: number) {
  if (camera instanceof THREE.PerspectiveCamera) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  } else if (camera instanceof THREE.OrthographicCamera) {
    const halfHeight = (camera.top - camera.bottom) / 2;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.updateProjectionMatrix();
  }
}

const toolbarStyle: CSSProperties = {
  position: "absolute",
  top: 10,
  left: 10,
  right: 10,
  zIndex: 2,
  display: "flex",
  gap: 6,
  flexWrap: "wrap",
  alignItems: "center",
};

const hintStyle: CSSProperties = {
  position: "absolute",
  right: 10,
  bottom: 10,
  zIndex: 2,
  padding: "4px 7px",
  fontSize: 11,
  background: "rgba(16,18,22,.75)",
  borderRadius: 4,
  pointerEvents: "none",
};
