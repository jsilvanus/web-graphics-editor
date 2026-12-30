import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FC } from "react";
import type {
  MediaLibrary,
  MediaLibraryAsset,
  MediaLibraryAssetPage,
  MediaLibraryAssetQuery,
  MediaLibraryCollection,
  MediaLibraryStatus,
} from "../../media-library";
import {
  brandAssetDragPayload,
  MEDIA_LIBRARY_ASSET_DRAG_TYPE,
  putBrandAssetOnTransfer,
} from "./BrandKitPanel";
import { MediaLibraryPreviewImage } from "./MediaLibraryPreviewImage";

export type AssetKindFilter = MediaLibraryAsset["kind"] | "";

export interface AssetBrowserPanelProps {
  mediaLibrary: MediaLibrary;
  onSelectAsset: (asset: MediaLibraryAsset) => void | Promise<void>;
  onUpload?: (files: File[]) => void | Promise<void>;
  onStatusChange?: (status: MediaLibraryStatus) => void;
  pageSize?: number;
  debounceMs?: number;
}

export function buildAssetBrowserQuery(
  search: string,
  kind: AssetKindFilter,
  collectionId: string,
  page: number,
  limit: number,
): MediaLibraryAssetQuery {
  return {
    search: search.trim() || undefined,
    kind: kind || undefined,
    collectionId: collectionId || undefined,
    page,
    limit,
  };
}

export function debounceCallback<T extends unknown[]>(callback: (...args: T) => void, delayMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const debounced = (...args: T) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      callback(...args);
    }, delayMs);
  };
  debounced.cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return debounced;
}

export async function loadAssetBrowserCollections(mediaLibrary: MediaLibrary) {
  try {
    return { collections: await mediaLibrary.getCollections(), error: null as string | null };
  } catch (failure) {
    return {
      collections: [] as MediaLibraryCollection[],
      error: failure instanceof Error ? failure.message : "Collections could not be loaded.",
    };
  }
}

export type AssetBrowserPageResult =
  | { status: "available"; page: MediaLibraryAssetPage; error: null }
  | { status: "unavailable"; page: null; error: string };

export async function loadAssetBrowserPage(
  mediaLibrary: MediaLibrary,
  query: MediaLibraryAssetQuery,
): Promise<AssetBrowserPageResult> {
  try {
    return { status: "available", page: await mediaLibrary.listAssets(query), error: null };
  } catch (failure) {
    return {
      status: "unavailable",
      page: null,
      error: failure instanceof Error ? failure.message : "Assets could not be loaded.",
    };
  }
}

export interface AssetBrowserPanelViewProps {
  assets: readonly MediaLibraryAsset[];
  collections: readonly MediaLibraryCollection[];
  search: string;
  kind: AssetKindFilter;
  collectionId: string;
  page: number;
  totalPages: number;
  status: MediaLibraryStatus;
  error?: string | null;
  collectionError?: string | null;
  uploading?: boolean;
  canUpload?: boolean;
  onSearch: (value: string) => void;
  onKind: (value: AssetKindFilter) => void;
  onCollection: (value: string) => void;
  onPage: (value: number) => void;
  onSelectAsset: (asset: MediaLibraryAsset) => void;
  onUpload?: (event: ChangeEvent<HTMLInputElement>) => void;
  fetchPreviewUrl?: MediaLibrary["fetchPreviewUrl"];
}

export const AssetBrowserPanelView: FC<AssetBrowserPanelViewProps> = ({
  assets,
  collections,
  search,
  kind,
  collectionId,
  page,
  totalPages,
  status,
  error,
  collectionError,
  uploading = false,
  canUpload = false,
  onSearch,
  onKind,
  onCollection,
  onPage,
  onSelectAsset,
  onUpload,
  fetchPreviewUrl,
}) => (
  <section className="ge-section" aria-labelledby="asset-browser-title">
    <h2 id="asset-browser-title">Asset browser</h2>
    <div>
      <label>
        Search assets
        <input
          type="search"
          value={search}
          disabled={status === "unavailable"}
          onChange={event => onSearch(event.currentTarget.value)}
          placeholder="Search photos and graphics"
        />
      </label>
      <label>
        Kind
        <select
          value={kind}
          disabled={status === "unavailable"}
          onChange={event => onKind(event.currentTarget.value as AssetKindFilter)}
        >
          <option value="">All kinds</option>
          <option value="photo">Photo</option>
          <option value="logo">Logo</option>
          <option value="symbol">Symbol</option>
          <option value="graphic">Graphic</option>
          <option value="badge">Badge</option>
        </select>
      </label>
      <label>
        Collection
        <select
          value={collectionId}
          disabled={status === "unavailable"}
          onChange={event => onCollection(event.currentTarget.value)}
        >
          <option value="">All collections</option>
          {collections.map(collection => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
              {collection.assetCount === undefined ? "" : ` (${collection.assetCount})`}
            </option>
          ))}
        </select>
      </label>
      <label>
        Upload assets
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={!canUpload || uploading || status === "unavailable"}
          onChange={onUpload}
        />
      </label>
    </div>
    {status === "loading" ? <p role="status">Loading assets…</p> : null}
    {status === "unavailable" ? (
      <div role="alert">
        <p>The asset library is unavailable. Existing document assets remain available.</p>
        {error ? <p>{error}</p> : null}
      </div>
    ) : null}
    {status !== "unavailable" && error ? <p role="alert">{error}</p> : null}
    {collectionError ? <p role="alert">Collection filters are unavailable: {collectionError}</p> : null}
    {uploading ? <p role="status">Uploading…</p> : null}
    {status !== "unavailable" ? (
      <>
        <div role="grid" aria-label="Library assets" aria-busy={status === "loading"}>
          {assets.map(asset => (
            <button
              role="gridcell"
              type="button"
              key={asset.id}
              aria-label={`Add ${asset.title}`}
              draggable
              onDragStart={event => {
                putBrandAssetOnTransfer(event, asset);
              }}
              onClick={() => onSelectAsset(asset)}
            >
              {asset.previewUrl ? (
                <MediaLibraryPreviewImage
                  asset={asset}
                  fetchPreviewUrl={fetchPreviewUrl}
                  alt=""
                  loading="lazy"
                  style={{ width: 120, height: 90, objectFit: "contain" }}
                />
              ) : (
                <span>Preview unavailable</span>
              )}
              <span>{asset.title}</span>
              <small>{asset.kind}</small>
            </button>
          ))}
        </div>
        {status === "available" && assets.length === 0 ? <p>No assets match the current filters.</p> : null}
        <nav aria-label="Asset pages">
          <button type="button" disabled={page <= 1 || status === "loading"} onClick={() => onPage(page - 1)}>
            Previous
          </button>
          <span>
            Page {page} of {Math.max(totalPages, 1)}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || status === "loading"}
            onClick={() => onPage(page + 1)}
          >
            Next
          </button>
        </nav>
      </>
    ) : null}
  </section>
);

const emptyPage = (page: number, limit: number): MediaLibraryAssetPage => ({
  items: [],
  pagination: { page, limit, totalItems: 0, totalPages: 0 },
});

export const AssetBrowserPanel: FC<AssetBrowserPanelProps> = ({
  mediaLibrary,
  onSelectAsset,
  onUpload,
  onStatusChange,
  pageSize = 24,
  debounceMs = 300,
}) => {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [kind, setKind] = useState<AssetKindFilter>("");
  const [collectionId, setCollectionId] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<MediaLibraryAssetPage>(() => emptyPage(1, pageSize));
  const [collections, setCollections] = useState<MediaLibraryCollection[]>([]);
  const [status, setStatus] = useState<MediaLibraryStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const statusRef = useRef(onStatusChange);
  statusRef.current = onStatusChange;
  const setLibraryStatus = (next: MediaLibraryStatus) => {
    setStatus(next);
    statusRef.current?.(next);
  };
  const updateSearch = useMemo(() => debounceCallback(setDebouncedSearch, debounceMs), [debounceMs]);

  useEffect(() => {
    updateSearch(search);
    return () => updateSearch.cancel();
  }, [search, updateSearch]);

  useEffect(() => {
    let active = true;
    void loadAssetBrowserCollections(mediaLibrary).then(value => {
      if (!active) return;
      setCollections(value.collections);
      setCollectionError(value.error);
    });
    return () => {
      active = false;
    };
  }, [mediaLibrary]);

  useEffect(() => {
    let active = true;
    setLibraryStatus("loading");
    setError(null);
    const query = buildAssetBrowserQuery(debouncedSearch, kind, collectionId, page, pageSize);
    void loadAssetBrowserPage(mediaLibrary, query).then(loadResult => {
      if (!active) return;
      if (loadResult.status === "available") {
        setResult(loadResult.page);
        setLibraryStatus("available");
      } else {
        setResult(emptyPage(page, pageSize));
        setError(loadResult.error);
        setLibraryStatus("unavailable");
      }
    });
    return () => {
      active = false;
    };
  }, [mediaLibrary, debouncedSearch, kind, collectionId, page, pageSize, refreshKey]);

  const performUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!onUpload || !event.currentTarget.files?.length) return;
    const files = Array.from(event.currentTarget.files);
    setUploading(true);
    setError(null);
    try {
      await onUpload(files);
      event.currentTarget.value = "";
      setRefreshKey(value => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The upload could not be completed.");
    } finally {
      setUploading(false);
    }
  };

  const selectAsset = async (asset: MediaLibraryAsset) => {
    setError(null);
    try {
      await onSelectAsset(asset);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The asset could not be added.");
    }
  };

  return (
    <AssetBrowserPanelView
      assets={result.items}
      collections={collections}
      search={search}
      kind={kind}
      collectionId={collectionId}
      page={result.pagination.page}
      totalPages={result.pagination.totalPages}
      status={status}
      error={error}
      collectionError={collectionError}
      uploading={uploading}
      canUpload={Boolean(onUpload)}
      onSearch={value => {
        setSearch(value);
        setPage(1);
      }}
      onKind={value => {
        setKind(value);
        setPage(1);
      }}
      onCollection={value => {
        setCollectionId(value);
        setPage(1);
      }}
      onPage={setPage}
      onSelectAsset={asset => void selectAsset(asset)}
      onUpload={event => void performUpload(event)}
      fetchPreviewUrl={mediaLibrary.fetchPreviewUrl}
    />
  );
};

export { brandAssetDragPayload, MEDIA_LIBRARY_ASSET_DRAG_TYPE };
