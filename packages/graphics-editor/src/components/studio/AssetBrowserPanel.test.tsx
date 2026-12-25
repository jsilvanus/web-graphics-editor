import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaLibrary, MediaLibraryAsset, MediaLibraryCollection } from "../../media-library";
import {
  AssetBrowserPanelView,
  brandAssetDragPayload,
  buildAssetBrowserQuery,
  debounceCallback,
  loadAssetBrowserCollections,
  loadAssetBrowserPage,
} from "./AssetBrowserPanel";

const asset: MediaLibraryAsset = {
  id: "photo-1",
  title: "Spring church",
  format: "jpeg",
  kind: "photo",
  mimeType: "image/jpeg",
  fileName: "spring.jpg",
  fileSizeBytes: "2048",
  isBrandAsset: false,
  tags: ["spring"],
  status: "available",
  createdAt: "2026-12-25T00:00:00Z",
  previewUrl: "https://assets.example.test/spring.jpg",
};

const collection: MediaLibraryCollection = {
  id: "events",
  name: "Events",
  type: "collection",
  assetCount: 8,
};

function elements(node: ReactNode): Array<ReactElement<Record<string, any>>> {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<Record<string, any>>;
  return [element, ...elements(element.props.children as ReactNode)];
}

afterEach(() => vi.useRealTimers());

describe("AssetBrowserPanel", () => {
  it("debounces search and sends kind, collection, page and limit", async () => {
    vi.useFakeTimers();
    const listAssets = vi.fn().mockResolvedValue({
      items: [asset],
      pagination: { page: 3, limit: 12, totalItems: 25, totalPages: 3 },
    });
    const mediaLibrary = { listAssets } as unknown as MediaLibrary;
    const search = vi.fn((value: string) => {
      return listAssets(buildAssetBrowserQuery(value, "photo", "events", 3, 12));
    });
    const debounced = debounceCallback(search, 300);

    debounced("ch");
    debounced("church");
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(299);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(search).toHaveBeenCalledOnce();
    expect(listAssets).toHaveBeenCalledWith({
      search: "church",
      kind: "photo",
      collectionId: "events",
      page: 3,
      limit: 12,
    });
    expect(mediaLibrary.listAssets).toHaveBeenCalledOnce();
  });

  it("loads collections and converts request failures to an offline state", async () => {
    const getCollections = vi.fn().mockResolvedValue([collection]);
    const listAssets = vi.fn().mockRejectedValue(new Error("Network offline"));
    const mediaLibrary = { getCollections, listAssets } as unknown as MediaLibrary;

    await expect(loadAssetBrowserCollections(mediaLibrary)).resolves.toEqual({
      collections: [collection],
      error: null,
    });
    await expect(
      loadAssetBrowserPage(mediaLibrary, buildAssetBrowserQuery("", "photo", "", 1, 24)),
    ).resolves.toEqual({ status: "unavailable", page: null, error: "Network offline" });
    expect(getCollections).toHaveBeenCalledOnce();
    expect(listAssets).toHaveBeenCalledWith({
      search: undefined,
      kind: "photo",
      collectionId: undefined,
      page: 1,
      limit: 24,
    });
  });

  it("renders thumbnails, collection filters and pagination callbacks", () => {
    const onSelect = vi.fn();
    const onPage = vi.fn();
    const onCollection = vi.fn();
    const view = AssetBrowserPanelView({
      assets: [asset],
      collections: [collection],
      search: "",
      kind: "",
      collectionId: "events",
      page: 2,
      totalPages: 3,
      status: "available",
      onSearch: vi.fn(),
      onKind: vi.fn(),
      onCollection,
      onPage,
      onSelectAsset: onSelect,
    }) as unknown as ReactNode;
    const allElements = elements(view);
    const collectionSelect = allElements.find(
      element => element.type === "select" && element.props.value === "events",
    );
    collectionSelect?.props.onChange({ currentTarget: { value: "" } });
    const assetButton = allElements.find(
      element => element.type === "button" && element.props["aria-label"] === "Add Spring church",
    );
    assetButton?.props.onClick();
    const next = allElements.find(element => element.type === "button" && element.props.children === "Next");
    next?.props.onClick();

    expect(onCollection).toHaveBeenCalledWith("");
    expect(onSelect).toHaveBeenCalledWith(asset);
    expect(onPage).toHaveBeenCalledWith(3);
    const html = renderToStaticMarkup(
      createElement(AssetBrowserPanelView, {
        assets: [asset],
        collections: [collection],
        search: "",
        kind: "",
        collectionId: "",
        page: 1,
        totalPages: 1,
        status: "available",
        onSearch: vi.fn(),
        onKind: vi.fn(),
        onCollection: vi.fn(),
        onPage: vi.fn(),
        onSelectAsset: vi.fn(),
      }),
    );
    expect(html).toContain('aria-label="Library assets"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain("Events (8)");
  });

  it("exposes upload and a portable drag payload", () => {
    const onUpload = vi.fn();
    const view = AssetBrowserPanelView({
      assets: [asset],
      collections: [],
      search: "",
      kind: "",
      collectionId: "",
      page: 1,
      totalPages: 1,
      status: "available",
      canUpload: true,
      onSearch: vi.fn(),
      onKind: vi.fn(),
      onCollection: vi.fn(),
      onPage: vi.fn(),
      onSelectAsset: vi.fn(),
      onUpload,
    }) as unknown as ReactNode;
    const upload = elements(view).find(element => element.type === "input" && element.props.type === "file");
    const fileEvent = { currentTarget: { files: [] } };
    upload?.props.onChange(fileEvent);
    expect(onUpload).toHaveBeenCalledWith(fileEvent);
    expect(JSON.parse(brandAssetDragPayload(asset))).toMatchObject({
      type: "media-library-asset",
      asset: { id: "photo-1" },
    });
  });

  it("renders an offline alert without throwing", () => {
    const html = renderToStaticMarkup(
      createElement(AssetBrowserPanelView, {
        assets: [],
        collections: [],
        search: "",
        kind: "",
        collectionId: "",
        page: 1,
        totalPages: 0,
        status: "unavailable",
        error: "Network offline",
        onSearch: vi.fn(),
        onKind: vi.fn(),
        onCollection: vi.fn(),
        onPage: vi.fn(),
        onSelectAsset: vi.fn(),
      }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Existing document assets remain available");
    expect(html).toContain("Network offline");
  });
});
