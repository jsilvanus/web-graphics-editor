import { useRef, useState, type FC } from "react";
import { isMediaLibraryAsset, type MediaLibraryStatus } from "../../media-library";
import { uploadImageForLayer, type AssetUploadHost } from "../../asset-upload";
import { removeImageBackground } from "../../background-removal";
import type { GraphicsAsset, Layer } from "../../types";

export const ImageProperties: FC<{
  layer: Layer;
  assets: GraphicsAsset[];
  onLayer: (patch: Partial<Layer>) => void;
  onTogglePicker: () => void;
  onChooseAsset: (asset: GraphicsAsset) => void | Promise<void>;
  onAsset?: (asset: GraphicsAsset) => void;
  onUploadedAsset?: (asset: GraphicsAsset) => void;
  onUploadAsset?: AssetUploadHost;
  backgroundRemovalUrl?: string;
  pickerOpen: boolean;
  mediaLibraryStatus?: MediaLibraryStatus;
}> = ({
  layer,
  assets,
  onLayer,
  onTogglePicker,
  onChooseAsset,
  onAsset,
  onUploadedAsset,
  onUploadAsset,
  backgroundRemovalUrl,
  pickerOpen,
  mediaLibraryStatus,
}) => {
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentSource = useRef(layer.src);
  currentSource.current = layer.src;
  const choose = async (asset: GraphicsAsset) => {
    setError(null);
    try {
      await onChooseAsset(asset);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The image could not be selected.");
    }
  };
  const upload = async (file: File | undefined) => {
    if (!file || !onUploadAsset) return;
    setUploading(true);
    setError(null);
    try {
      const result = await uploadImageForLayer(layer, file, onUploadAsset);
      if (onUploadedAsset) onUploadedAsset(result.asset);
      else {
        onAsset?.(result.asset);
        onLayer(result.patch);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The image could not be uploaded.");
    } finally {
      setUploading(false);
    }
  };
  const removeBackground = async () => {
    if (!layer.src || !backgroundRemovalUrl) return;
    const source = layer.src;
    setRemoving(true);
    setError(null);
    try {
      const src = await removeImageBackground(backgroundRemovalUrl, source);
      if (currentSource.current === source) onLayer({ src, assetId: undefined });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The image background could not be removed.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <div className="ge-section">
        <b>Image</b>
        <button type="button" disabled={removing} onClick={onTogglePicker}>
          {layer.src ? "Change image" : "Choose image"}
        </button>
        {onUploadAsset ? (
          <label>
            <span>Upload image</span>
            <input
              type="file"
              accept="image/*"
              disabled={uploading || removing}
              onChange={event => void upload(event.target.files?.[0])}
            />
          </label>
        ) : null}
        {layer.src && (
          <img
            src={layer.src}
            alt="Selected asset"
            style={{ maxWidth: "100%", maxHeight: 120, objectFit: "contain" }}
          />
        )}
        {layer.src && backgroundRemovalUrl ? (
          <button type="button" disabled={removing} onClick={() => void removeBackground()}>
            {removing ? "Removing background…" : "Remove background"}
          </button>
        ) : null}
        <label>
          Crop / fit
          <select
            value={String(layer.style?.["object-fit"] ?? "contain")}
            onChange={e => onLayer({ style: { ...(layer.style ?? {}), "object-fit": e.target.value } })}
          >
            <option>contain</option>
            <option>cover</option>
            <option>fill</option>
          </select>
        </label>
        <label>
          Crop position
          <input
            value={String(layer.style?.["object-position"] ?? "50% 50%")}
            onChange={e => onLayer({ style: { ...(layer.style ?? {}), "object-position": e.target.value } })}
            placeholder="50% 50%"
          />
        </label>
        <label>
          Mask
          <select
            value={String(layer.style?.["clip-path"] ?? "none")}
            onChange={e => onLayer({ style: { ...(layer.style ?? {}), "clip-path": e.target.value } })}
          >
            <option value="none">None</option>
            <option value="circle(50%)">Circle</option>
            <option value="inset(5% round 8%)">Rounded inset</option>
            <option value="ellipse(50% 45% at 50% 50%)">Ellipse</option>
          </select>
        </label>
        <label>
          Mask CSS
          <input
            value={String(layer.style?.["clip-path"] ?? "none")}
            onChange={e => onLayer({ style: { ...(layer.style ?? {}), "clip-path": e.target.value } })}
            placeholder="polygon(...), inset(...), circle(...)"
          />
        </label>
        <label>
          Brightness
          <input
            type="range"
            min="0"
            max="2"
            step="0.01"
            value={Number(layer.style?.["--image-brightness"] ?? 1)}
            onChange={e =>
              onLayer({
                style: {
                  ...(layer.style ?? {}),
                  "--image-brightness": e.target.value,
                  filter: `brightness(${e.target.value}) contrast(${Number(layer.style?.["--image-contrast"] ?? 1)}) saturate(${Number(layer.style?.["--image-saturation"] ?? 1)})`,
                },
              })
            }
          />
        </label>
        <label>
          Contrast
          <input
            type="range"
            min="0"
            max="2"
            step="0.01"
            value={Number(layer.style?.["--image-contrast"] ?? 1)}
            onChange={e =>
              onLayer({
                style: {
                  ...(layer.style ?? {}),
                  "--image-contrast": e.target.value,
                  filter: `brightness(${Number(layer.style?.["--image-brightness"] ?? 1)}) contrast(${e.target.value}) saturate(${Number(layer.style?.["--image-saturation"] ?? 1)})`,
                },
              })
            }
          />
        </label>
        <label>
          Saturation
          <input
            type="range"
            min="0"
            max="2"
            step="0.01"
            value={Number(layer.style?.["--image-saturation"] ?? 1)}
            onChange={e =>
              onLayer({
                style: {
                  ...(layer.style ?? {}),
                  "--image-saturation": e.target.value,
                  filter: `brightness(${Number(layer.style?.["--image-brightness"] ?? 1)}) contrast(${Number(layer.style?.["--image-contrast"] ?? 1)}) saturate(${e.target.value})`,
                },
              })
            }
          />
        </label>
        {error ? <span role="alert">{error}</span> : null}
        {uploading ? <span>Uploading image…</span> : null}
      </div>
      {pickerOpen && (
        <div className="ge-section">
          <b>Assets</b>
          {mediaLibraryStatus === "loading" ? <span>Loading media library…</span> : null}
          {mediaLibraryStatus === "unavailable" ? (
            <span role="alert">
              The media library is unavailable. Library images cannot be picked until it reconnects.
            </span>
          ) : null}
          {assets.map(asset => (
            <button
              type="button"
              key={asset.id}
              disabled={removing || (mediaLibraryStatus === "unavailable" && isMediaLibraryAsset(asset))}
              onClick={() => void choose(asset)}
            >
              {asset.name}
            </button>
          ))}
          {assets.length === 0 && <span>No image assets supplied.</span>}
        </div>
      )}
    </>
  );
};
