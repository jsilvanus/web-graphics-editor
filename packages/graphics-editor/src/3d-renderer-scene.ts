import * as THREE from "three";
import type {
  Graphics3DLight,
  Graphics3DMaterial,
  Graphics3DMesh,
  Graphics3DView,
  Graphics3DWorld,
  GraphicsAsset,
} from "./types";
import { createThreeGeometry } from "./3d-renderer-geometry";
import { createThreeMaterial } from "./3d-renderer-material";
import { TextureCache } from "./3d-texture-cache";

function isVisible(mesh: Graphics3DMesh, view?: Pick<Graphics3DView, "visibility">): boolean {
  const filter = view?.visibility;
  if (!filter || filter.mode === "all") return true;
  const included = filter.objects.includes(mesh.id);
  return filter.mode === "include" ? included : !included;
}
function addLight(scene: THREE.Scene, light: Graphics3DLight, shadows: boolean): void {
  const color = light.color ?? "#ffffff",
    intensity = light.intensity ?? 1;
  let object: THREE.Light;
  switch (light.type) {
    case "ambient":
      object = new THREE.AmbientLight(color, intensity);
      break;
    case "directional":
      object = new THREE.DirectionalLight(color, intensity);
      break;
    case "point":
      object = new THREE.PointLight(color, intensity, light.distance ?? 0);
      break;
    case "spot":
      object = new THREE.SpotLight(
        color,
        intensity,
        light.distance ?? 0,
        light.angle ?? Math.PI / 3,
        light.penumbra ?? 0,
      );
      break;
  }
  if (light.position) object.position.set(...light.position);
  if (light.rotation) object.rotation.set(...light.rotation);
  if (
    shadows &&
    (object instanceof THREE.DirectionalLight ||
      object instanceof THREE.PointLight ||
      object instanceof THREE.SpotLight)
  )
    object.castShadow = true;
  scene.add(object);
}
export interface ThreeSceneOptions {
  shadows?: boolean;
  environmentColor?: string;
  environmentIntensity?: number;
  assets?: GraphicsAsset[];
  textureCache?: TextureCache;
}
export function createThreeScene(
  world: Graphics3DWorld,
  view?: Pick<Graphics3DView, "visibility">,
  options: ThreeSceneOptions = {},
): THREE.Scene {
  const scene = new THREE.Scene(),
    shadows = options.shadows ?? false;
  const textureCache = options.textureCache;
  const assets = new Map((options.assets ?? []).map(asset => [asset.id, asset]));
  const materials = new Map(
    (world.materials ?? []).flatMap(material => (material.id ? [[material.id, material] as const] : [])),
  );
  for (const light of world.lights ?? []) addLight(scene, light, shadows);
  if (options.environmentColor)
    scene.add(
      new THREE.HemisphereLight(options.environmentColor, "#111111", options.environmentIntensity ?? 0.35),
    );
  for (const mesh of world.meshes) {
    if (!isVisible(mesh, view)) continue;
    const materialValues = resolveMeshMaterials(mesh, materials);
    const materialObjects = materialValues.map(material =>
      textureCache
        ? createThreeMaterial(material, { cache: textureCache, assets })
        : createThreeMaterial(material),
    );
    const object = new THREE.Mesh(
      createThreeGeometry(mesh),
      materialObjects.length === 1 ? materialObjects[0] : materialObjects,
    );
    object.name = mesh.name ?? mesh.id;
    object.userData.graphics3DId = mesh.id;
    object.position.set(...mesh.transform.position);
    object.rotation.set(...mesh.transform.rotation);
    object.scale.set(...mesh.transform.scale);
    object.visible = mesh.visible !== false;
    object.castShadow = shadows;
    object.receiveShadow = shadows;
    scene.add(object);
  }
  return scene;
}

export function resolveMeshMaterials(
  mesh: Graphics3DMesh,
  worldMaterials: Map<string, Graphics3DMaterial>,
): Graphics3DMaterial[] {
  const values = !mesh.materialSlots?.length
    ? [mesh.material ?? {}]
    : mesh.geometry.faceMaterials?.length
      ? mesh.materialSlots.map(id => worldMaterials.get(id) ?? mesh.material ?? {})
      : [worldMaterials.get(mesh.materialSlots[0]) ?? mesh.material ?? {}];
  return values.map(material => ({
    ...material,
    opacity: material.opacity ?? mesh.opacity,
  }));
}

export function disposeThreeScene(scene: THREE.Scene): void {
  scene.traverse(object => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach(material => material.dispose());
    else mesh.material?.dispose();
  });
  scene.clear();
}
