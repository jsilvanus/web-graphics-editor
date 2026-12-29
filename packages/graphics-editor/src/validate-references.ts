import type { GraphicsDocument } from "./types";

export interface DocumentValidationResult {
  valid: boolean;
  errors: string[];
}

const ids = <T extends { id: string }>(items: T[] | undefined): Map<string, T> =>
  new Map((items ?? []).map(item => [item.id, item]));

function duplicateIds<T extends { id: string }>(
  items: T[] | undefined,
  label: string,
  errors: string[],
): void {
  const seen = new Set<string>();
  for (const item of items ?? []) {
    if (seen.has(item.id)) errors.push(`${label} contains duplicate id "${item.id}"`);
    seen.add(item.id);
  }
}

function requireReference(map: Map<string, unknown>, id: string, path: string, errors: string[]): void {
  if (!map.has(id)) errors.push(`${path} references missing id "${id}"`);
}

function validateMaterialAssets(
  material: import("./types").Graphics3DMaterial,
  path: string,
  assets: Map<string, import("./types").GraphicsAsset>,
  document: GraphicsDocument,
  errors: string[],
) {
  for (const property of [
    "textureAssetId",
    "normalAssetId",
    "roughnessAssetId",
    "emissiveAssetId",
  ] as const) {
    const assetId = material[property];
    if (!assetId) continue;
    requireReference(assets, assetId, `${path} ${property}`, errors);
    const asset = document.assets?.find(item => item.id === assetId);
    if (asset && asset.type !== "image" && asset.type !== "video")
      errors.push(`${path} ${property} "${assetId}" is not an image or video asset`);
  }
}

export function validateDocumentReferences(document: GraphicsDocument): DocumentValidationResult {
  const errors: string[] = [];
  const layers = ids(document.layers);
  const compositions = ids(document.compositions);
  const viewports = ids(document.viewports);
  const assets = ids(document.assets);
  const worlds = ids(document.worlds3d);
  const views = ids(document.views3d);

  duplicateIds(document.layers, "layers", errors);
  duplicateIds(document.compositions, "compositions", errors);
  duplicateIds(document.viewports, "viewports", errors);
  duplicateIds(document.assets, "assets", errors);
  duplicateIds(document.worlds3d, "worlds3d", errors);
  duplicateIds(document.views3d, "views3d", errors);

  for (const layer of document.layers) {
    if (layer.parentId) requireReference(layers, layer.parentId, `layer "${layer.id}" parentId`, errors);
    for (const childId of layer.children ?? [])
      requireReference(layers, childId, `layer "${layer.id}" children`, errors);
    if (layer.type === "3d-view") {
      if (!layer.view3dId) errors.push(`3d-view layer "${layer.id}" has no view3dId`);
      else requireReference(views, layer.view3dId, `layer "${layer.id}" view3dId`, errors);
    }
    const fontAssetId = layer.textStyle?.fontAssetId;
    if (fontAssetId) {
      requireReference(assets, fontAssetId, `layer "${layer.id}" fontAssetId`, errors);
      const asset = document.assets?.find(item => item.id === fontAssetId);
      if (asset && asset.type !== "font")
        errors.push(`layer "${layer.id}" fontAssetId "${fontAssetId}" is not a font asset`);
    }
  }

  for (const composition of document.compositions ?? []) {
    for (const layerId of composition.layerIds)
      requireReference(layers, layerId, `composition "${composition.id}" layerIds`, errors);
  }

  for (const viewport of document.viewports ?? []) {
    for (const compositionId of viewport.compositionIds ?? [])
      requireReference(compositions, compositionId, `viewport "${viewport.id}" compositionIds`, errors);
  }

  const timeline = document.timeline;
  if (timeline) {
    for (const scene of timeline.scenes)
      if (scene.compositionId)
        requireReference(compositions, scene.compositionId, `scene "${scene.id}" compositionId`, errors);
    for (const track of timeline.tracks)
      requireReference(layers, track.layerId, `timeline track "${track.id}" layerId`, errors);
    for (const clip of timeline.clips ?? [])
      requireReference(layers, clip.layerId, `timeline clip "${clip.id}" layerId`, errors);
    if (timeline.currentSceneId)
      requireReference(
        new Map(timeline.scenes.map(scene => [scene.id, scene])),
        timeline.currentSceneId,
        "timeline currentSceneId",
        errors,
      );
  }

  for (const view of document.views3d ?? []) {
    requireReference(worlds, view.worldId, `3D view "${view.id}" worldId`, errors);
    const world = document.worlds3d?.find(item => item.id === view.worldId);
    if (world)
      requireReference(
        new Map(world.cameras.map(camera => [camera.id, camera])),
        view.cameraId,
        `3D view "${view.id}" cameraId`,
        errors,
      );
  }

  for (const world of document.worlds3d ?? []) {
    duplicateIds(world.meshes, `world "${world.id}" meshes`, errors);
    duplicateIds(world.cameras, `world "${world.id}" cameras`, errors);
    duplicateIds(world.lights, `world "${world.id}" lights`, errors);
    const materialIds = new Set<string>();
    for (const material of world.materials ?? []) {
      if (!material.id)
        errors.push(
          `world "${world.id}" materials contains an unnamed material "${material.name ?? "unnamed"}"`,
        );
      if (material.id && materialIds.has(material.id))
        errors.push(`world "${world.id}" materials contains duplicate id "${material.id}"`);
      if (material.id) materialIds.add(material.id);
      validateMaterialAssets(
        material,
        `world "${world.id}" material "${material.id ?? material.name ?? "unnamed"}"`,
        assets,
        document,
        errors,
      );
    }
    const meshIds = ids(world.meshes);
    const cameraIds = ids(world.cameras);
    for (const track of world.timeline?.tracks ?? []) {
      if (track.targetType === "view") {
        errors.push(`world "${world.id}" track "${track.id}" cannot target a view on the world timeline`);
        continue;
      }
      const targetMap =
        track.targetType === "mesh" ? meshIds : track.targetType === "camera" ? cameraIds : ids(world.lights);
      requireReference(
        targetMap,
        track.targetId,
        `world "${world.id}" ${track.targetType} track "${track.id}" targetId`,
        errors,
      );
    }
    for (const mesh of world.meshes) {
      if (mesh.material)
        validateMaterialAssets(
          mesh.material,
          `world "${world.id}" mesh "${mesh.id}" material`,
          assets,
          document,
          errors,
        );
      for (const slot of mesh.materialSlots ?? [])
        if (!materialIds.has(slot))
          errors.push(`world "${world.id}" mesh "${mesh.id}" materialSlots references missing id "${slot}"`);
      const faceCount = mesh.geometry.indices.length / 3;
      if (mesh.geometry.faceMaterials && mesh.geometry.faceMaterials.length !== faceCount)
        errors.push(`world "${world.id}" mesh "${mesh.id}" faceMaterials length does not match face count`);
      if (mesh.geometry.faceUv && mesh.geometry.faceUv.length !== mesh.geometry.indices.length * 2)
        errors.push(`world "${world.id}" mesh "${mesh.id}" faceUv length does not match index count`);
      for (const materialIndex of mesh.geometry.faceMaterials ?? [])
        if (
          !Number.isInteger(materialIndex) ||
          materialIndex < 0 ||
          materialIndex >= (mesh.materialSlots?.length ?? 0)
        )
          errors.push(
            `world "${world.id}" mesh "${mesh.id}" faceMaterials index "${materialIndex}" is out of range`,
          );
    }
  }

  for (const output of document.outputs ?? []) {
    if (output.viewportId)
      requireReference(viewports, output.viewportId, `output "${output.id}" viewportId`, errors);
  }

  return { valid: errors.length === 0, errors };
}

export function assertValidDocumentReferences(document: GraphicsDocument): void {
  const result = validateDocumentReferences(document);
  if (!result.valid) throw new Error(`Invalid document references:\n${result.errors.join("\n")}`);
}
