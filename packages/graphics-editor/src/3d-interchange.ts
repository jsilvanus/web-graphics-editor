import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type {
  AnimationKeyframe,
  Graphics3DAnimatedProperty,
  Graphics3DAnimationTarget,
  Graphics3DCamera,
  Graphics3DLight,
  Graphics3DMaterial,
  Graphics3DMesh,
  Graphics3DTrack,
  Graphics3DWorld,
  GraphicsAsset,
  Provenance,
} from "./types";
import { createThreeGeometry } from "./3d-renderer";
import { evaluateWorldAtTime } from "./world-animation";

export interface Graphics3DInterchangeResult {
  data: ArrayBuffer | object;
  warnings: string[];
}

export interface Graphics3DImportResult {
  world: Graphics3DWorld;
  assets: GraphicsAsset[];
  warnings: string[];
}

export async function export3DWorld(
  world: Graphics3DWorld,
  binary = true,
  assets: GraphicsAsset[] = [],
): Promise<Graphics3DInterchangeResult> {
  const warnings: string[] = [];
  const scene = new THREE.Scene();
  scene.name = world.name ?? world.id;
  scene.userData.wegraWorldId = world.id;
  scene.userData.wegraTimeline = world.timeline;
  scene.userData.wegraProvenance = world.provenance;
  const worldMaterials = new Map(
    (world.materials ?? []).flatMap(material => (material.id ? [[material.id, material] as const] : [])),
  );
  const assetMap = new Map(assets.map(asset => [asset.id, asset]));
  const animationObjects = new Map<string, THREE.Object3D>();

  for (const [index, mesh] of world.meshes.entries()) {
    const slotMaterials = mesh.materialSlots?.map(id => worldMaterials.get(id)) ?? [];
    const sources = mesh.geometry.faceMaterials?.length ? slotMaterials : [mesh.material ?? slotMaterials[0]];
    const materialObjects: THREE.MeshStandardMaterial[] = [];
    for (const source of sources) materialObjects.push(await exportMaterial(source, assetMap, warnings));
    const object = new THREE.Mesh(
      createThreeGeometry(mesh),
      materialObjects.length === 1 ? materialObjects[0] : materialObjects,
    );
    object.name = `wegra-mesh-${index}`;
    object.userData.graphics3DId = mesh.id;
    object.userData.wegraMaterialSlots = mesh.materialSlots;
    object.userData.wegraProvenance = mesh.provenance;
    object.userData.wegraVisible = mesh.visible !== false;
    object.position.set(...mesh.transform.position);
    object.rotation.set(...mesh.transform.rotation);
    object.scale.set(...mesh.transform.scale);
    object.visible = mesh.visible !== false;
    scene.add(object);
    animationObjects.set(`mesh:${mesh.id}`, object);
  }

  for (const [index, light] of (world.lights ?? []).entries()) {
    if (light.type === "ambient") {
      warnings.push(`Ambient light "${light.id}" is editor-only in glTF.`);
      continue;
    }
    const object = createLight(light);
    object.name = `wegra-light-${index}`;
    object.userData.graphics3DId = light.id;
    if (light.position) object.position.set(...light.position);
    if (light.rotation) object.rotation.set(...light.rotation);
    if (object instanceof THREE.DirectionalLight || object instanceof THREE.SpotLight) {
      const direction = new THREE.Vector3(0, 0, -1).applyEuler(object.rotation);
      object.target.position.copy(object.position).add(direction);
      scene.add(object.target);
    }
    scene.add(object);
    animationObjects.set(`light:${light.id}`, object);
  }

  for (const [index, camera] of world.cameras.entries()) {
    const object =
      camera.projection === "orthographic"
        ? new THREE.OrthographicCamera(-5, 5, 5, -5, camera.near ?? 0.1, camera.far ?? 2000)
        : new THREE.PerspectiveCamera(camera.fov ?? 50, 1, camera.near ?? 0.1, camera.far ?? 2000);
    object.name = `wegra-camera-${index}`;
    object.userData.graphics3DId = camera.id;
    if (camera.projection === "orthographic") object.zoom = camera.zoom ?? 1;
    object.position.set(...camera.position);
    object.rotation.set(...camera.rotation);
    scene.add(object);
    animationObjects.set(`camera:${camera.id}`, object);
  }

  if (world.provenance)
    warnings.push("World provenance is stored in glTF extras and may be ignored by other consumers.");
  const animations = buildAnimationClips(world, animationObjects);
  const exporter = new GLTFExporter();
  const restoreFileReader = installFileReaderFallback();
  try {
    const data = await new Promise<ArrayBuffer | object>((resolve, reject) =>
      exporter.parse(scene, result => resolve(result as ArrayBuffer | object), reject, {
        binary,
        animations,
        onlyVisible: false,
      }),
    );
    return { data, warnings };
  } finally {
    restoreFileReader();
    disposeScene(scene);
  }
}

export async function import3DWorldDetailed(
  data: ArrayBuffer | string,
  id: string,
  name?: string,
): Promise<Graphics3DImportResult> {
  rejectExternalGltfResources(data);
  const warnings: string[] = [];
  const loader = new GLTFLoader();
  const gltf = await new Promise<any>((resolve, reject) => loader.parse(data, "", resolve, reject));
  gltf.scene.updateMatrixWorld(true);
  let nodeIndex = 0;
  gltf.scene.traverse((object: THREE.Object3D) => {
    if (
      (object instanceof THREE.Mesh ||
        object instanceof THREE.Camera ||
        object instanceof THREE.Light ||
        (object instanceof THREE.Group && object.children.some(child => child instanceof THREE.Mesh))) &&
      !object.userData.graphics3DId
    )
      object.userData.graphics3DId = object.name || `gltf-node-${nodeIndex++}`;
  });
  const assets: GraphicsAsset[] = [];
  const materials: Graphics3DMaterial[] = [];
  const materialIds = new WeakMap<THREE.Material, string>();
  const textureAssets = new WeakMap<THREE.Texture, GraphicsAsset>();
  const materialPromises: Array<Promise<void>> = [];
  const meshes: Graphics3DMesh[] = [];
  const cameras: Graphics3DCamera[] = [];
  const lights: Graphics3DLight[] = [];

  gltf.scene.traverse((object: THREE.Object3D) => {
    if (object instanceof THREE.Mesh) {
      const values = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of values) {
        if (materialIds.has(material)) continue;
        const materialId =
          (material.userData.wegraMaterialId as string | undefined) ??
          `material-${materialPromises.length + 1}`;
        materialIds.set(material, materialId);
        materialPromises.push(
          readMaterial(material, assets, textureAssets, warnings).then(async value => {
            const existing = materials.find(item => item.id === materialId);
            if (!existing) materials.push({ ...value, id: materialId, name: material.name || materialId });
          }),
        );
      }
    }
  });
  await Promise.all(materialPromises);

  gltf.scene.traverse((object: THREE.Object3D) => {
    if (
      object instanceof THREE.Group &&
      object.userData.graphics3DId &&
      object.children.some(child => child instanceof THREE.Mesh)
    ) {
      meshes.push(readMeshGroup(object, materialIds, materials));
      return;
    }
    if (
      object instanceof THREE.Mesh &&
      !(object.parent instanceof THREE.Group && object.parent.userData.graphics3DId)
    )
      meshes.push(readMesh(object, materialIds, materials));
    if (object instanceof THREE.PerspectiveCamera) cameras.push(readPerspectiveCamera(object));
    if (object instanceof THREE.OrthographicCamera) cameras.push(readOrthographicCamera(object));
    const light = readLight(object);
    if (light) lights.push(light);
  });
  const timeline = isTimeline(gltf.scene.userData.wegraTimeline)
    ? gltf.scene.userData.wegraTimeline
    : timelineFromClips(gltf.animations ?? [], gltf.scene, warnings);
  return {
    world: {
      id: String(gltf.scene.userData.wegraWorldId ?? id),
      name: name ?? (gltf.scene.name || id),
      meshes,
      materials: materials.length ? materials : undefined,
      cameras,
      lights: lights.length ? lights : undefined,
      timeline,
      provenance: gltf.scene.userData.wegraProvenance as Provenance | undefined,
    },
    assets,
    warnings,
  };
}

export async function import3DWorld(
  data: ArrayBuffer | string,
  id: string,
  name?: string,
): Promise<Graphics3DWorld> {
  return (await import3DWorldDetailed(data, id, name)).world;
}

function createLight(light: Graphics3DLight): THREE.Light {
  const color = light.color ?? "#ffffff";
  const intensity = light.intensity ?? 1;
  if (light.type === "ambient") return new THREE.AmbientLight(color, intensity);
  if (light.type === "directional") return new THREE.DirectionalLight(color, intensity);
  if (light.type === "point") return new THREE.PointLight(color, intensity, light.distance ?? 0);
  return new THREE.SpotLight(
    color,
    intensity,
    light.distance ?? 0,
    light.angle ?? Math.PI / 3,
    light.penumbra ?? 0,
  );
}

async function exportMaterial(
  material: Graphics3DMaterial | undefined,
  assets: Map<string, GraphicsAsset>,
  warnings: string[],
): Promise<THREE.MeshStandardMaterial> {
  const value = material ?? {};
  const result = new THREE.MeshStandardMaterial({
    color: value.color ?? "#ffffff",
    opacity: value.opacity ?? 1,
    transparent: (value.opacity ?? 1) < 1,
    metalness: value.metalness ?? 0,
    roughness: value.roughness ?? 0.8,
    wireframe: value.wireframe ?? false,
    flatShading: !value.smoothShading,
    emissive: value.emissiveColor ?? "#000000",
    emissiveIntensity: value.emissiveIntensity ?? 1,
  });
  result.userData.wegraMaterialId = value.id;
  result.name = value.name ?? value.id ?? "";
  await Promise.all([
    attachTexture(
      value.textureAssetId,
      assets,
      texture => {
        result.map = texture;
      },
      warnings,
    ),
    attachTexture(
      value.normalAssetId,
      assets,
      texture => {
        result.normalMap = texture;
      },
      warnings,
    ),
    attachTexture(
      value.roughnessAssetId,
      assets,
      texture => {
        result.roughnessMap = texture;
      },
      warnings,
    ),
    attachTexture(
      value.emissiveAssetId,
      assets,
      texture => {
        result.emissiveMap = texture;
      },
      warnings,
    ),
  ]);
  for (const texture of [result.map, result.normalMap, result.roughnessMap, result.emissiveMap])
    if (texture) {
      texture.repeat.set(...(value.uvScale ?? [1, 1]));
      texture.offset.set(...(value.uvOffset ?? [0, 0]));
      texture.center.set(0.5, 0.5);
      texture.rotation = value.uvRotation ?? 0;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
    }
  return result;
}

async function attachTexture(
  assetId: string | undefined,
  assets: Map<string, GraphicsAsset>,
  apply: (texture: THREE.Texture) => void,
  warnings: string[],
): Promise<void> {
  if (!assetId) return;
  const asset = assets.get(assetId);
  if (!asset) {
    warnings.push(`Texture asset "${assetId}" is not available for GLB export.`);
    return;
  }
  try {
    apply(await new THREE.TextureLoader().loadAsync(asset.url));
  } catch {
    warnings.push(`Texture asset "${assetId}" could not be loaded for GLB export.`);
  }
}

function buildAnimationClips(
  world: Graphics3DWorld,
  objects: Map<string, THREE.Object3D>,
): THREE.AnimationClip[] {
  if (!world.timeline?.tracks.length) return [];
  const times = [
    ...new Set(world.timeline.tracks.flatMap(track => track.keyframes.map(key => key.time))),
  ].sort((a, b) => a - b);
  const tracks: THREE.KeyframeTrack[] = [];
  for (const target of [
    ...new Set(world.timeline.tracks.map(track => `${track.targetType}:${track.targetId}`)),
  ]) {
    const [targetType, targetId] = target.split(":", 2);
    const object = objects.get(target);
    if (!object || !times.length) continue;
    const animated = world.timeline.tracks.some(
      track => track.targetType === targetType && track.targetId === targetId,
    );
    if (!animated) continue;
    const samples = times.map(time => evaluateWorldAtTime(world, time, { offset: 0, rate: 1 }));
    const meshes = samples.map(result => result.meshes.find(item => item.id === targetId));
    const cameras = samples.map(result => result.cameras.find(item => item.id === targetId));
    const lights = samples.map(result => result.lights.find(item => item.id === targetId));
    if (targetType === "mesh" && meshes.every(Boolean)) {
      tracks.push(
        new THREE.VectorKeyframeTrack(
          `${object.name}.position`,
          times,
          meshes.flatMap(item => item!.transform.position),
        ),
      );
      tracks.push(
        new THREE.VectorKeyframeTrack(
          `${object.name}.scale`,
          times,
          meshes.flatMap(item => item!.transform.scale),
        ),
      );
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${object.name}.quaternion`,
          times,
          meshes.flatMap(item =>
            new THREE.Quaternion().setFromEuler(new THREE.Euler(...item!.transform.rotation)).toArray(),
          ),
        ),
      );
    } else if (targetType === "camera" && cameras.every(Boolean)) {
      tracks.push(
        new THREE.VectorKeyframeTrack(
          `${object.name}.position`,
          times,
          cameras.flatMap(item => item!.position),
        ),
      );
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${object.name}.quaternion`,
          times,
          cameras.flatMap(item =>
            new THREE.Quaternion().setFromEuler(new THREE.Euler(...item!.rotation)).toArray(),
          ),
        ),
      );
      if (world.timeline.tracks.some(track => track.targetId === targetId && track.property === "fov"))
        tracks.push(
          new THREE.NumberKeyframeTrack(
            `${object.name}.fov`,
            times,
            cameras.map(item => item!.fov ?? 50),
          ),
        );
    } else if (targetType === "light" && lights.every(Boolean)) {
      tracks.push(
        new THREE.VectorKeyframeTrack(
          `${object.name}.position`,
          times,
          lights.flatMap(item => item!.position ?? [0, 0, 0]),
        ),
      );
    }
  }
  if (!tracks.length) return [];
  return [
    new THREE.AnimationClip(
      "WEGRA World Timeline",
      world.timeline.duration ?? times[times.length - 1] ?? 0,
      tracks,
    ),
  ];
}

function readMesh(
  object: THREE.Mesh,
  materialIds: WeakMap<THREE.Material, string>,
  materials: Graphics3DMaterial[],
): Graphics3DMesh {
  const geometry = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const normal = geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute | undefined;
  const indices = Array.from({ length: position.count }, (_, index) => index);
  const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
  const serializedSlots = Array.isArray(object.userData.wegraMaterialSlots)
    ? (object.userData.wegraMaterialSlots as string[])
    : [];
  const materialSlots = serializedSlots.length
    ? serializedSlots
    : ([...new Set(sourceMaterials.map(material => materialIds.get(material)).filter(Boolean))] as string[]);
  const faceMaterials =
    sourceMaterials.length > 1 && geometry.groups.length
      ? faceMaterialsFromGroups(geometry.groups, position.count / 3)
      : undefined;
  const transform = worldTransform(object);
  return {
    id: String(object.userData.graphics3DId ?? object.uuid),
    name: object.name || undefined,
    geometry: {
      vertices: Array.from(position.array as ArrayLike<number>),
      indices,
      normals: normal ? Array.from(normal.array as ArrayLike<number>) : undefined,
      uv: uv ? Array.from(uv.array as ArrayLike<number>) : undefined,
      faceUv: uv ? Array.from(uv.array as ArrayLike<number>) : undefined,
      faceMaterials,
    },
    transform,
    visible:
      typeof object.userData.wegraVisible === "boolean" ? object.userData.wegraVisible : object.visible,
    materialSlots: materialSlots.length ? materialSlots : undefined,
    material: materialSlots.length > 1 ? undefined : materials.find(item => item.id === materialSlots[0]),
    provenance: object.userData.wegraProvenance as Provenance | undefined,
  };
}

function readMeshGroup(
  group: THREE.Group,
  materialIds: WeakMap<THREE.Material, string>,
  materials: Graphics3DMaterial[],
): Graphics3DMesh {
  const childMeshes = group.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  group.updateWorldMatrix(true, true);
  const groupInverse = group.matrixWorld.clone().invert();
  const parts = childMeshes.map(mesh => {
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geometry.applyMatrix4(groupInverse.clone().multiply(mesh.matrixWorld));
    return {
      geometry,
      materials: Array.isArray(mesh.material) ? mesh.material : [mesh.material],
    };
  });
  const positions = parts.flatMap(part =>
    Array.from((part.geometry.getAttribute("position") as THREE.BufferAttribute).array),
  );
  const normals: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const faceMaterials: number[] = [];
  const materialSlots = [
    ...new Set(
      parts.flatMap(part => part.materials.map(material => materialIds.get(material)).filter(Boolean)),
    ),
  ] as string[];
  let vertexOffset = 0;
  for (const part of parts) {
    const position = part.geometry.getAttribute("position") as THREE.BufferAttribute;
    const normal = part.geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
    const texture = part.geometry.getAttribute("uv") as THREE.BufferAttribute | undefined;
    if (normal) normals.push(...Array.from(normal.array));
    if (texture) uv.push(...Array.from(texture.array));
    for (let index = 0; index < position.count; index++) indices.push(vertexOffset + index);
    for (let face = 0; face < position.count / 3; face++) {
      const group = part.geometry.groups.find(
        item => face * 3 >= item.start && face * 3 < item.start + item.count,
      );
      const material = part.materials[group?.materialIndex ?? 0] ?? part.materials[0];
      const slot = Math.max(0, materialSlots.indexOf(materialIds.get(material) as string));
      faceMaterials.push(slot);
    }
    vertexOffset += position.count;
  }
  return {
    id: String(group.userData.graphics3DId ?? group.uuid),
    name: group.name || undefined,
    geometry: {
      vertices: positions,
      indices,
      normals: normals.length ? normals : undefined,
      uv: uv.length ? uv : undefined,
      faceUv: uv.length ? uv : undefined,
      faceMaterials: faceMaterials.length ? faceMaterials : undefined,
    },
    transform: worldTransform(group),
    visible: typeof group.userData.wegraVisible === "boolean" ? group.userData.wegraVisible : group.visible,
    materialSlots: materialSlots.length ? materialSlots : undefined,
    provenance: group.userData.wegraProvenance as Provenance | undefined,
  };
}

async function readMaterial(
  material: THREE.Material,
  assets: GraphicsAsset[],
  textureAssets: WeakMap<THREE.Texture, GraphicsAsset>,
  warnings: string[],
): Promise<Graphics3DMaterial> {
  const standard = material as THREE.MeshStandardMaterial;
  const [textureAssetId, normalAssetId, roughnessAssetId, emissiveAssetId] = await Promise.all([
    textureAsset(standard.map, assets, textureAssets, warnings),
    textureAsset(standard.normalMap, assets, textureAssets, warnings),
    textureAsset(standard.roughnessMap, assets, textureAssets, warnings),
    textureAsset(standard.emissiveMap, assets, textureAssets, warnings),
  ]);
  const texture = standard.map ?? standard.normalMap ?? standard.roughnessMap ?? standard.emissiveMap;
  return {
    color: standard.color?.getHexString() ? `#${standard.color.getHexString()}` : undefined,
    opacity: standard.opacity,
    metalness: standard.metalness,
    roughness: standard.roughness,
    wireframe: standard.wireframe,
    smoothShading: !standard.flatShading,
    emissiveColor: standard.emissive?.getHexString() ? `#${standard.emissive.getHexString()}` : undefined,
    emissiveIntensity: standard.emissiveIntensity,
    textureAssetId,
    normalAssetId,
    roughnessAssetId,
    emissiveAssetId,
    uvScale: texture ? [texture.repeat.x, texture.repeat.y] : undefined,
    uvOffset: texture ? [texture.offset.x, texture.offset.y] : undefined,
    uvRotation: texture?.rotation,
  };
}

async function textureAsset(
  texture: THREE.Texture | null,
  assets: GraphicsAsset[],
  known: WeakMap<THREE.Texture, GraphicsAsset>,
  warnings: string[],
): Promise<string | undefined> {
  if (!texture?.image) return undefined;
  const existing = known.get(texture);
  if (existing) return existing.id;
  const image = texture.image as CanvasImageSource & { width: number; height: number };
  if (typeof document === "undefined") {
    warnings.push("Texture extraction requires a browser canvas; texture assets were not imported.");
    return undefined;
  }
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) {
    warnings.push("Texture extraction could not create a 2D canvas.");
    return undefined;
  }
  try {
    context.drawImage(image, 0, 0);
    const asset: GraphicsAsset = {
      id: `texture-${assets.length + 1}`,
      name: texture.name || `Imported texture ${assets.length + 1}`,
      type: "image",
      url: canvas.toDataURL("image/png"),
      mimeType: "image/png",
    };
    assets.push(asset);
    known.set(texture, asset);
    return asset.id;
  } catch {
    warnings.push("A GLB texture could not be copied into the document.");
    return undefined;
  }
}

function faceMaterialsFromGroups(groups: THREE.BufferGeometry["groups"], faceCount: number): number[] {
  const result = Array.from({ length: faceCount }, () => 0);
  for (const group of groups)
    for (let index = group.start; index < group.start + group.count; index += 3)
      result[Math.floor(index / 3)] = group.materialIndex ?? 0;
  return result;
}

function readPerspectiveCamera(object: THREE.PerspectiveCamera): Graphics3DCamera {
  const transform = worldTransform(object);
  return {
    id: String(object.userData.graphics3DId ?? object.uuid),
    name: object.name || undefined,
    ...transform,
    projection: "perspective",
    fov: object.fov,
    near: object.near,
    far: object.far,
  };
}

function readOrthographicCamera(object: THREE.OrthographicCamera): Graphics3DCamera {
  const transform = worldTransform(object);
  return {
    id: String(object.userData.graphics3DId ?? object.uuid),
    name: object.name || undefined,
    ...transform,
    projection: "orthographic",
    zoom: object.zoom,
    near: object.near,
    far: object.far,
  };
}

function readLight(object: THREE.Object3D): Graphics3DLight | undefined {
  if (
    !(object instanceof THREE.AmbientLight) &&
    !(object instanceof THREE.DirectionalLight) &&
    !(object instanceof THREE.PointLight) &&
    !(object instanceof THREE.SpotLight)
  )
    return undefined;
  const type =
    object instanceof THREE.AmbientLight
      ? "ambient"
      : object instanceof THREE.DirectionalLight
        ? "directional"
        : object instanceof THREE.PointLight
          ? "point"
          : "spot";
  const transform = worldTransform(object);
  const distance = (object as THREE.PointLight).distance;
  const angle = (object as THREE.SpotLight).angle;
  const penumbra = (object as THREE.SpotLight).penumbra;
  return {
    id: String(object.userData.graphics3DId ?? object.uuid),
    type,
    position: transform.position,
    rotation: transform.rotation,
    color: `#${object.color.getHexString()}`,
    intensity: object.intensity,
    ...(Number.isFinite(distance) ? { distance } : {}),
    ...(Number.isFinite(angle) ? { angle } : {}),
    ...(Number.isFinite(penumbra) ? { penumbra } : {}),
  };
}

function worldTransform(object: THREE.Object3D): Graphics3DMesh["transform"] {
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  object.matrixWorld.decompose(position, quaternion, scale);
  const rotation = new THREE.Euler().setFromQuaternion(quaternion, object.rotation.order);
  return {
    position: position.toArray(),
    rotation: [rotation.x, rotation.y, rotation.z],
    scale: scale.toArray(),
  };
}

function isTimeline(value: unknown): value is Graphics3DWorld["timeline"] {
  return Boolean(value && typeof value === "object" && Array.isArray((value as { tracks?: unknown }).tracks));
}

function timelineFromClips(
  animations: THREE.AnimationClip[],
  scene: THREE.Scene,
  warnings: string[],
): Graphics3DWorld["timeline"] {
  if (!animations.length) return undefined;
  const tracks: Graphics3DTrack[] = [];
  const nodes = new Map<string, { type: Graphics3DAnimationTarget; id: string }>();
  scene.traverse(object => {
    if (object.userData.graphics3DId) {
      const type: Graphics3DAnimationTarget =
        object instanceof THREE.Mesh ||
        (object instanceof THREE.Group && object.children.some(child => child instanceof THREE.Mesh))
          ? "mesh"
          : object instanceof THREE.Camera
            ? "camera"
            : "light";
      const target = { type, id: String(object.userData.graphics3DId) };
      nodes.set(object.name, target);
      nodes.set(object.uuid, target);
    }
  });
  for (const animation of animations)
    for (const track of animation.tracks) {
      const parsed = parseTrack(track.name);
      const directTarget = nodes.get(parsed.node);
      const ancestor = directTarget ? undefined : scene.getObjectByName(parsed.node);
      const targets = directTarget
        ? [{ ...directTarget, object: scene.getObjectByName(parsed.node) }]
        : descendantTargets(ancestor, nodes);
      if (!targets.length) {
        warnings.push(`Animation track "${track.name}" targets a node with no imported descendants.`);
        continue;
      }
      const properties = targetProperties(parsed.property, targets[0].type);
      if (!properties.length) {
        warnings.push(`Animation track "${track.name}" could not be mapped to WEGRA.`);
        continue;
      }
      for (const target of targets) {
        const values = directTarget
          ? componentValues(track, properties.length)
          : sampledHierarchyValues(scene, animation, target.object, parsed.property, track.times);
        properties.forEach((property, component) => {
          tracks.push({
            id: `import-${tracks.length + 1}`,
            targetType: target.type,
            targetId: target.id,
            property,
            keyframes: Array.from(track.times).map((time, index) => ({
              id: `import-key-${tracks.length}-${index}`,
              time,
              value: values[index * properties.length + component],
            })),
          });
        });
      }
    }
  return tracks.length
    ? { tracks, duration: Math.max(0.1, ...animations.map(item => item.duration)) }
    : undefined;
}

function parseTrack(name: string): { node: string; property: string } {
  const separator = name.indexOf(".");
  return separator < 0
    ? { node: name, property: "" }
    : { node: name.slice(0, separator), property: name.slice(separator + 1) };
}

function targetProperties(property: string, type: Graphics3DAnimationTarget): Graphics3DAnimatedProperty[] {
  if (property === "position") return ["positionX", "positionY", "positionZ"];
  if (property === "rotation" || property === "quaternion") return ["rotationX", "rotationY", "rotationZ"];
  if (property === "scale") return ["scaleX", "scaleY", "scaleZ"];
  if (property === "fov" && type === "camera") return ["fov"];
  if (property === "intensity" && type === "light") return ["intensity"];
  return [];
}

function componentValues(track: THREE.KeyframeTrack, count: number): number[] {
  if (track instanceof THREE.QuaternionKeyframeTrack)
    return Array.from(track.times).flatMap((_, index) => {
      const quaternion = new THREE.Quaternion().fromArray(
        Array.from(track.values.slice(index * 4, index * 4 + 4)),
      );
      const euler = new THREE.Euler().setFromQuaternion(quaternion);
      return [euler.x, euler.y, euler.z];
    });
  if (track.getValueSize() === count) return Array.from(track.values);
  return Array.from(track.times).flatMap((_, index) =>
    Array.from({ length: count }, () => Number(track.values[index] ?? 0)),
  );
}

function descendantTargets(
  ancestor: THREE.Object3D | undefined,
  nodes: Map<string, { type: Graphics3DAnimationTarget; id: string }>,
): Array<{ type: Graphics3DAnimationTarget; id: string; object: THREE.Object3D }> {
  if (!ancestor) return [];
  const descendants: Array<{
    type: Graphics3DAnimationTarget;
    id: string;
    object: THREE.Object3D;
  }> = [];
  ancestor.traverse(object => {
    if (
      object.parent instanceof THREE.Group &&
      object.parent.userData.graphics3DId &&
      object instanceof THREE.Mesh
    )
      return;
    const target = nodes.get(object.name) ?? nodes.get(object.uuid);
    if (target && object !== ancestor) descendants.push({ ...target, object });
  });
  return descendants;
}

function sampledHierarchyValues(
  scene: THREE.Scene,
  animation: THREE.AnimationClip,
  target: THREE.Object3D | undefined,
  property: string,
  times: Float32Array | number[],
): number[] {
  if (!target) return [];
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(animation);
  action.play();
  const values: number[] = [];
  for (const time of Array.from(times)) {
    mixer.setTime(time);
    scene.updateMatrixWorld(true);
    const transform = worldTransform(target);
    if (property === "position") values.push(...transform.position);
    else if (property === "quaternion" || property === "rotation") values.push(...transform.rotation);
    else if (property === "scale") values.push(...transform.scale);
  }
  action.stop();
  mixer.uncacheRoot(scene);
  return values;
}

function disposeScene(scene: THREE.Scene): void {
  scene.traverse(object => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach(material => disposeMaterial(material));
    else if (mesh.material) disposeMaterial(mesh.material);
  });
  scene.clear();
}

function disposeMaterial(material: THREE.Material): void {
  const standard = material as THREE.MeshStandardMaterial;
  standard.map?.dispose();
  standard.normalMap?.dispose();
  standard.roughnessMap?.dispose();
  standard.emissiveMap?.dispose();
  material.dispose();
}

function installFileReaderFallback(): () => void {
  if (typeof globalThis.FileReader !== "undefined") return () => undefined;
  class ArrayBufferFileReader {
    result: ArrayBuffer | null = null;
    error: DOMException | null = null;
    onloadend: ((event: ProgressEvent<FileReader>) => void) | null = null;
    onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;
    onload: ((event: ProgressEvent<FileReader>) => void) | null = null;

    readAsArrayBuffer(blob: Blob): void {
      void blob.arrayBuffer().then(
        result => {
          this.result = result;
          this.onload?.({ type: "load" } as ProgressEvent<FileReader>);
          this.onloadend?.({ type: "loadend" } as ProgressEvent<FileReader>);
        },
        error => {
          this.error = error;
          this.onerror?.({ type: "error" } as ProgressEvent<FileReader>);
          this.onloadend?.({ type: "loadend" } as ProgressEvent<FileReader>);
        },
      );
    }

    readAsDataURL(blob: Blob): void {
      void blob.arrayBuffer().then(
        result => {
          const bytes = new Uint8Array(result);
          let binary = "";
          for (const byte of bytes) binary += String.fromCharCode(byte);
          this.result =
            `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}` as unknown as ArrayBuffer;
          this.onload?.({ type: "load" } as ProgressEvent<FileReader>);
          this.onloadend?.({ type: "loadend" } as ProgressEvent<FileReader>);
        },
        error => {
          this.error = error;
          this.onerror?.({ type: "error" } as ProgressEvent<FileReader>);
          this.onloadend?.({ type: "loadend" } as ProgressEvent<FileReader>);
        },
      );
    }
  }
  const target = globalThis as { FileReader?: typeof FileReader };
  target.FileReader = ArrayBufferFileReader as unknown as typeof FileReader;
  return () => {
    delete target.FileReader;
  };
}

function rejectExternalGltfResources(data: ArrayBuffer | string): void {
  if (typeof data !== "string") return;
  let document: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  try {
    document = JSON.parse(data);
  } catch {
    throw new Error("The selected glTF file is not valid JSON.");
  }
  const external = [...(document.buffers ?? []), ...(document.images ?? [])].some(
    resource => resource.uri && !resource.uri.startsWith("data:") && !resource.uri.startsWith("blob:"),
  );
  if (external)
    throw new Error(
      "This glTF file uses external buffers or images. Export an embedded glTF/GLB file before importing it.",
    );
}
