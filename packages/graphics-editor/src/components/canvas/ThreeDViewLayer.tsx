import { useEffect, useRef, useState } from "react";
import type { Layer, Graphics3DView, Graphics3DWorld, GraphicsAsset } from "../../types";
import { create3DRenderCacheKey, get3DRenderCache, set3DRenderCache } from "../../3d-render-cache";
import { get3DOutputSize } from "../../3d-render-resolution";
import { evaluateWorldAtTime } from "../../world-animation";
import { render3DOffscreen } from "../../3d-offscreen-renderer";

export interface ThreeDViewLayerProps {
  layer: Layer;
  view: Graphics3DView;
  world: Graphics3DWorld;
  currentTime: number;
  assets?: GraphicsAsset[];
}

export function ThreeDViewLayer({ layer, view, world, currentTime, assets = [] }: ThreeDViewLayerProps) {
  const [cachedImage, setCachedImage] = useState<string | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mappedWorld = evaluateWorldAtTime(world, currentTime, view.worldTime ?? { offset: 0, rate: 1 });
  const camera = mappedWorld.cameras.find(item => item.id === view.cameraId);
  const mode = view.renderMode ?? "auto";
  const live = mode === "live";
  const settings = view.renderSettings ?? {};
  const output = get3DOutputSize(layer.width, layer.height, settings);
  const basePixelRatio = Math.min(window.devicePixelRatio || 1, settings.maxPixelRatio ?? 2);
  const pixelRatio = Math.max(0.25, basePixelRatio);
  const renderOptions = {
    pixelRatio,
    width: output.width,
    height: output.height,
    background: settings.background,
    backgroundOpacity: settings.backgroundOpacity,
    shadows: settings.shadows,
    environmentColor: settings.environmentColor,
    environmentIntensity: settings.environmentIntensity,
    assets,
  };
  const renderWorld = {
    ...world,
    meshes: mappedWorld.meshes,
    cameras: mappedWorld.cameras,
    lights: mappedWorld.lights,
  };
  const renderKey = camera
    ? `${create3DRenderCacheKey(renderWorld, camera, view, output.width, output.height, pixelRatio, assets)}@${mappedWorld.worldTime}`
    : "";
  useEffect(() => {
    if (!camera) return;
    let cancelled = false;
    const render = async () => {
      if (live) {
        const image = await render3DOffscreen({
          world: renderWorld,
          camera,
          view,
          assets,
          options: renderOptions,
        });
        if (!cancelled) setCachedImage(image);
        return;
      }
      const cached = get3DRenderCache(renderKey);
      if (cached) {
        if (!cancelled) setCachedImage(cached.image);
        return;
      }
      const image = await render3DOffscreen({
        world: renderWorld,
        camera,
        view,
        assets,
        options: renderOptions,
      });
      if (!cancelled) {
        set3DRenderCache(renderKey, image);
        setCachedImage(image);
      }
    };
    void render().catch(error => console.error("Failed to render textured 3D view.", error));
    return () => {
      cancelled = true;
    };
  }, [
    renderKey,
    live,
    camera,
    currentTime,
    view,
    renderWorld,
    output.width,
    output.height,
    pixelRatio,
    settings.background,
    settings.backgroundOpacity,
    settings.shadows,
    settings.environmentColor,
    settings.environmentIntensity,
    assets,
  ]);
  if (!camera || view.visible === false) return null;
  const style: React.CSSProperties = {
    width: "100%",
    height: "100%",
    overflow: "hidden",
    pointerEvents: "none",
  };
  return (
    <div ref={hostRef} id={`ge-3d-live-${layer.id}`} style={style}>
      {cachedImage && (
        <img
          src={cachedImage}
          alt=""
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "fill", display: "block" }}
        />
      )}
    </div>
  );
}
