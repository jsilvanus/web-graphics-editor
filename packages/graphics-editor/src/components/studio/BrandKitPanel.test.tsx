import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MediaLibrary, MediaLibraryAsset, MediaLibraryBrandKit } from "../../media-library";
import { BrandColorPicker } from "./BrandColorPicker";
import { brandAssetDragPayload, BrandKitPanelView, loadBrandKitPanelData } from "./BrandKitPanel";

const asset: MediaLibraryAsset = {
  id: "logo",
  title: "Parish logo",
  format: "svg",
  kind: "logo",
  mimeType: "image/svg+xml",
  fileName: "logo.svg",
  fileSizeBytes: "42",
  isBrandAsset: true,
  tags: ["brand"],
  status: "available",
  createdAt: "2026-12-25T00:00:00Z",
  previewUrl: "https://assets.example.test/logo.svg",
};

const kit: MediaLibraryBrandKit = {
  id: "brand",
  name: "Riihimäki brand",
  primaryColors: ["#005aa7", "#ffcc00"],
  fonts: [{ name: "Martti", family: "Martti", style: "Regular" }],
  guidelines: "Keep clear space around the mark.",
  assets: [asset],
};

const mockLibrary = (implementation: Partial<MediaLibrary> = {}) =>
  ({
    toGraphicsAsset: vi.fn(),
    getBrandKit: vi.fn().mockResolvedValue(kit),
    listAssets: vi.fn(),
    getAsset: vi.fn(),
    getCollections: vi.fn(),
    fetchAsset: vi.fn(),
    ...implementation,
  }) satisfies MediaLibrary;

function elements(node: ReactNode): Array<ReactElement<Record<string, any>>> {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<Record<string, any>>;
  return [element, ...elements(element.props.children as ReactNode)];
}

describe("BrandKitPanel", () => {
  it("loads and renders colors, fonts, guidelines and pinned assets", async () => {
    const mediaLibrary = mockLibrary();
    const result = await loadBrandKitPanelData(mediaLibrary);
    expect(mediaLibrary.getBrandKit).toHaveBeenCalledOnce();
    expect(result.status).toBe("available");
    expect(result.kit).toBe(kit);

    const html = renderToStaticMarkup(
      createElement(BrandKitPanelView, {
        kit,
        status: "available",
        onApplyLayerColor: vi.fn(),
        onApplyFont: vi.fn(),
        onAddAsset: vi.fn(),
      }),
    );
    expect(html).toContain("Riihimäki brand");
    expect(html).toContain("#005aa7");
    expect(html).toContain("Martti");
    expect(html).toContain("Keep clear space around the mark.");
    expect(html).toContain("Parish logo");
  });

  it("invokes color, font and asset callbacks", () => {
    const onColor = vi.fn();
    const onFont = vi.fn();
    const onAsset = vi.fn();
    const picker = BrandColorPicker({ colors: kit.primaryColors, onChange: onColor }) as unknown as ReactNode;
    const colorButton = elements(picker).find(
      element => element.type === "button" && element.props["aria-label"] === "Choose #005aa7",
    );
    colorButton?.props.onClick();
    expect(onColor).toHaveBeenCalledWith("#005aa7");

    const view = BrandKitPanelView({
      kit,
      status: "available",
      onApplyFont: onFont,
      onAddAsset: onAsset,
    }) as unknown as ReactNode;
    const buttons = elements(view).filter(element => element.type === "button");
    buttons.find(element => element.props["aria-label"] === "Apply font Martti")?.props.onClick();
    buttons.find(element => element.props["aria-label"] === "Add Parish logo")?.props.onClick();
    expect(onFont).toHaveBeenCalledWith(kit.fonts[0]);
    expect(onAsset).toHaveBeenCalledWith(asset);
  });

  it("returns an offline state without throwing", async () => {
    const mediaLibrary = mockLibrary({
      getBrandKit: vi.fn().mockRejectedValue(new Error("Network offline")),
    });
    const result = await loadBrandKitPanelData(mediaLibrary);
    expect(result).toEqual({ status: "unavailable", kit: null, error: "Network offline" });
    const html = renderToStaticMarkup(
      createElement(BrandKitPanelView, { kit: null, status: "unavailable", error: result.error }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Network offline");
  });

  it("serializes pinned assets for drag-and-drop", () => {
    expect(JSON.parse(brandAssetDragPayload(asset))).toEqual({ type: "media-library-asset", asset });
  });
});
