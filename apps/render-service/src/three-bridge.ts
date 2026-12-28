import * as THREE from "three";
import type {
  Graphics3DView,
  Graphics3DWorld,
  GraphicsAsset,
} from "../../../packages/graphics-editor/src/types";
import { createThreeCamera } from "../../../packages/graphics-editor/src/3d-renderer-camera";
import { createThreeScene, disposeThreeScene } from "../../../packages/graphics-editor/src/3d-renderer-scene";
import {
  TextureCache,
  textureAssetsForMaterials,
} from "../../../packages/graphics-editor/src/3d-texture-cache";
import { evaluateWorldAtTime } from "../../../packages/graphics-editor/src/world-animation";

declare global {
  interface Window {
    renderWegra3D: (request: RenderRequest) => Promise<void>;
    wegra3DContextCount: () => number;
  }
}

interface RenderRequest {
  document: {
    worlds3d?: Graphics3DWorld[];
    views3d?: Graphics3DView[];
    assets?: GraphicsAsset[];
  };
  time: number;
}

const renderer = new THREE.WebGLRenderer({
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
const textures = new TextureCache();
let activeScene: THREE.Scene | undefined;
window.wegra3DContextCount = () => 1;

window.renderWegra3D = async request => {
  const worlds = new Map((request.document.worlds3d ?? []).map(world => [world.id, world]));
  const views = new Map((request.document.views3d ?? []).map(view => [view.id, view]));
  const assets = request.document.assets ?? [];
  const canvases = [...document.querySelectorAll<HTMLCanvasElement>("[data-3d-view-id]")];
  for (const canvas of canvases) {
    const view = views.get(canvas.dataset["3dViewId"] ?? "");
    if (!view) {
      clearCanvas(canvas);
      continue;
    }
    const world = worlds.get(view.worldId);
    if (!world || view.visible === false) {
      clearCanvas(canvas);
      continue;
    }
    const mapped = evaluateWorldAtTime(world, request.time, view.worldTime ?? { offset: 0, rate: 1 });
    const camera = mapped.cameras.find(item => item.id === view.cameraId);
    if (!camera) {
      clearCanvas(canvas);
      continue;
    }
    const renderWorld = {
      ...world,
      meshes: mapped.meshes,
      cameras: mapped.cameras,
      lights: mapped.lights,
    };
    await preloadTextures(renderWorld, assets);
    const settings = view.renderSettings ?? {};
    const width = Math.max(1, canvas.width);
    const height = Math.max(1, canvas.height);
    const pixelRatio = Math.max(0.25, Math.min(settings.maxPixelRatio ?? 2, 2));
    const scene = createThreeScene(renderWorld, view, {
      shadows: settings.shadows,
      environmentColor: settings.environmentColor,
      environmentIntensity: settings.environmentIntensity,
      assets,
      textureCache: textures,
    });
    if (settings.background !== undefined) scene.background = new THREE.Color(settings.background);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = Boolean(settings.shadows);
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearAlpha(settings.backgroundOpacity ?? 0);
    renderer.setClearColor(settings.background ?? 0x000000, settings.backgroundOpacity ?? 0);
    renderer.render(scene, createThreeCamera(camera, width / height));
    const context = canvas.getContext("2d");
    if (context) {
      context.clearRect(0, 0, width, height);
      context.drawImage(renderer.domElement, 0, 0, width, height);
    }
    if (activeScene) disposeThreeScene(activeScene);
    activeScene = scene;
  }
};

async function preloadTextures(world: Graphics3DWorld, assets: GraphicsAsset[]) {
  const materials = [
    ...(world.materials ?? []),
    ...world.meshes.flatMap(mesh => (mesh.material ? [mesh.material] : [])),
  ];
  await Promise.all(
    textureAssetsForMaterials(materials, assets).map(({ asset, purpose }) =>
      textures.preload([asset], purpose),
    ),
  );
}

function clearCanvas(canvas: HTMLCanvasElement) {
  canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}
