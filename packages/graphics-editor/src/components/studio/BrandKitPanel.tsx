import { useEffect, useRef, useState, type DragEvent, type FC } from "react";
import type {
  MediaLibrary,
  MediaLibraryAsset,
  MediaLibraryBrandFont,
  MediaLibraryBrandKit,
  MediaLibraryStatus,
} from "../../media-library";
import { BrandColorPicker } from "./BrandColorPicker";
import { MediaLibraryPreviewImage } from "./MediaLibraryPreviewImage";

export const MEDIA_LIBRARY_ASSET_DRAG_TYPE = "application/x-wegra-media-library-asset+json";

export interface BrandKitPanelProps {
  mediaLibrary: MediaLibrary;
  onApplyLayerColor?: (color: string) => void;
  onApplyBackgroundColor?: (color: string) => void;
  onApplyFont?: (font: MediaLibraryBrandFont) => void;
  onAddAsset?: (asset: MediaLibraryAsset) => void | Promise<void>;
  onStatusChange?: (status: MediaLibraryStatus) => void;
}

export type BrandKitLoadResult =
  | { status: "available"; kit: MediaLibraryBrandKit; error: null }
  | { status: "unavailable"; kit: null; error: string };

export async function loadBrandKitPanelData(mediaLibrary: MediaLibrary): Promise<BrandKitLoadResult> {
  try {
    return { status: "available", kit: await mediaLibrary.getBrandKit(), error: null };
  } catch (failure) {
    return {
      status: "unavailable",
      kit: null,
      error: failure instanceof Error ? failure.message : "The brand kit could not be loaded.",
    };
  }
}

export function brandAssetDragPayload(asset: MediaLibraryAsset) {
  return JSON.stringify({ type: "media-library-asset", asset });
}

export function putBrandAssetOnTransfer(event: DragEvent, asset: MediaLibraryAsset) {
  const payload = brandAssetDragPayload(asset);
  event.dataTransfer.effectAllowed = "copy";
  event.dataTransfer.setData(MEDIA_LIBRARY_ASSET_DRAG_TYPE, payload);
  event.dataTransfer.setData("application/json", payload);
  event.dataTransfer.setData("text/plain", asset.id);
}

export interface BrandKitPanelViewProps extends Omit<BrandKitPanelProps, "mediaLibrary" | "onStatusChange"> {
  kit: MediaLibraryBrandKit | null;
  status: MediaLibraryStatus;
  error?: string | null;
  fetchPreviewUrl?: MediaLibrary["fetchPreviewUrl"];
}

export const BrandKitPanelView: FC<BrandKitPanelViewProps> = ({
  kit,
  status,
  error,
  onApplyLayerColor,
  onApplyBackgroundColor,
  onApplyFont,
  onAddAsset,
  fetchPreviewUrl,
}) => (
  <section className="ge-section" aria-labelledby="brand-kit-title">
    <h2 id="brand-kit-title">Brand kit</h2>
    {status === "loading" ? <p role="status">Loading brand kit…</p> : null}
    {status === "unavailable" ? (
      <div role="alert">
        <p>The brand kit is unavailable. Reconnect to the media library to continue.</p>
        {error ? <p>{error}</p> : null}
      </div>
    ) : null}
    {status === "available" && kit ? (
      <>
        <h3>{kit.name}</h3>
        <div>
          {onApplyLayerColor ? (
            <BrandColorPicker
              colors={kit.primaryColors}
              label="Apply brand color to selection"
              onChange={onApplyLayerColor}
            />
          ) : null}
          {onApplyBackgroundColor ? (
            <BrandColorPicker
              colors={kit.primaryColors}
              label="Apply brand color to background"
              onChange={onApplyBackgroundColor}
            />
          ) : null}
          {!onApplyLayerColor && !onApplyBackgroundColor ? (
            <BrandColorPicker colors={kit.primaryColors} onChange={() => undefined} />
          ) : null}
        </div>
        {kit.fonts.length > 0 ? (
          <div>
            <h4>Brand fonts</h4>
            {kit.fonts.map(font => (
              <button
                type="button"
                key={`${font.family}-${font.style}`}
                aria-label={`Apply font ${font.name}`}
                disabled={!onApplyFont}
                onClick={() => onApplyFont?.(font)}
              >
                {font.name}
                <small>
                  {" "}
                  {font.family} · {font.style}
                </small>
              </button>
            ))}
          </div>
        ) : (
          <p>No brand fonts are configured.</p>
        )}
        {kit.guidelines ? (
          <details>
            <summary>Brand guidelines</summary>
            <p>{kit.guidelines}</p>
          </details>
        ) : null}
        <div>
          <h4>Pinned assets</h4>
          {(kit.assets ?? []).length === 0 ? <p>No pinned brand assets.</p> : null}
          {(kit.assets ?? []).map(asset => (
            <button
              type="button"
              key={asset.id}
              aria-label={`Add ${asset.title}`}
              draggable={Boolean(onAddAsset)}
              disabled={!onAddAsset}
              onDragStart={event => putBrandAssetOnTransfer(event, asset)}
              onClick={() => void onAddAsset?.(asset)}
            >
              {asset.previewUrl ? (
                <MediaLibraryPreviewImage
                  asset={asset}
                  fetchPreviewUrl={fetchPreviewUrl}
                  alt={asset.title}
                  style={{ maxWidth: 72, maxHeight: 72 }}
                />
              ) : null}
              <span>{asset.title}</span>
            </button>
          ))}
        </div>
      </>
    ) : null}
  </section>
);

export const BrandKitPanel: FC<BrandKitPanelProps> = props => {
  const [status, setStatus] = useState<MediaLibraryStatus>("loading");
  const [kit, setKit] = useState<MediaLibraryBrandKit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const statusChangeRef = useRef(props.onStatusChange);
  statusChangeRef.current = props.onStatusChange;

  useEffect(() => {
    let active = true;
    setStatus("loading");
    setKit(null);
    setError(null);
    statusChangeRef.current?.("loading");
    void loadBrandKitPanelData(props.mediaLibrary).then(result => {
      if (!active) return;
      setStatus(result.status);
      setKit(result.kit);
      setError(result.error);
      statusChangeRef.current?.(result.status);
    });
    return () => {
      active = false;
    };
  }, [props.mediaLibrary]);

  const addAsset = async (asset: MediaLibraryAsset) => {
    if (!props.onAddAsset) return;
    try {
      await props.onAddAsset(asset);
      setError(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The asset could not be added.");
    }
  };

  return (
    <BrandKitPanelView
      onApplyLayerColor={props.onApplyLayerColor}
      onApplyBackgroundColor={props.onApplyBackgroundColor}
      onApplyFont={props.onApplyFont}
      onAddAsset={props.onAddAsset ? asset => void addAsset(asset) : undefined}
      kit={kit}
      status={status}
      error={error}
      fetchPreviewUrl={props.mediaLibrary.fetchPreviewUrl}
    />
  );
};
