import type { Graphics3DCamera, Graphics3DView, Graphics3DWorld, GraphicsAsset } from "./types";
import { ThreeGraphics3DRenderer, type Graphics3DRenderOptions } from "./3d-renderer";

export interface ThreeDOffscreenRenderRequest {
  world: Graphics3DWorld;
  camera: Graphics3DCamera;
  view?: Pick<Graphics3DView, "visibility">;
  assets?: GraphicsAsset[];
  options: Graphics3DRenderOptions;
}

class SharedThreeDOffscreenRenderer {
  private renderer: ThreeGraphics3DRenderer | null = null;
  private host: HTMLDivElement | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private contexts = 0;
  private closed = false;

  get contextCount(): number {
    return this.contexts;
  }

  render(request: ThreeDOffscreenRenderRequest): Promise<string> {
    const run = async () => {
      if (this.closed) throw new Error("Shared offscreen renderer has been released.");
      const renderer = this.getRenderer();
      await renderer.preload(request.world, request.assets ?? []);
      renderer.render(request.world, request.camera, request.view, {
        ...request.options,
        assets: request.assets,
      });
      const canvas = renderer.getCanvas();
      if (!canvas) throw new Error("Shared offscreen renderer has no canvas.");
      return canvas.toDataURL("image/png");
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private getRenderer(): ThreeGraphics3DRenderer {
    if (this.renderer && this.host?.isConnected !== false) return this.renderer;
    this.disposeResources();
    this.host = document.createElement("div");
    this.host.style.cssText = "position:fixed;left:-100000px;top:-100000px;width:1px;height:1px;";
    document.body.appendChild(this.host);
    this.renderer = new ThreeGraphics3DRenderer();
    this.renderer.mount(this.host, true);
    this.contexts++;
    const canvas = this.renderer.getCanvas();
    canvas?.addEventListener(
      "webglcontextlost",
      event => {
        event.preventDefault();
        this.disposeResources();
      },
      { once: true },
    );
    return this.renderer;
  }

  release(): void {
    this.closed = true;
    void this.queue.finally(() => this.disposeResources());
  }

  private disposeResources(): void {
    this.renderer?.dispose();
    this.renderer = null;
    this.host?.remove();
    this.host = null;
  }
}

let shared: SharedThreeDOffscreenRenderer | undefined;

export function render3DOffscreen(request: ThreeDOffscreenRenderRequest): Promise<string> {
  shared ??= new SharedThreeDOffscreenRenderer();
  return shared.render(request);
}

export function release3DOffscreenRenderer(): void {
  shared?.release();
  shared = undefined;
}

export function shared3DOffscreenContextCount(): number {
  return shared?.contextCount ?? 0;
}
