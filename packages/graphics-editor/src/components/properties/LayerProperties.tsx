import type { FC } from "react";
import type { AssetUploadHost } from "../../asset-upload";
import type { MediaLibraryBrandFont, MediaLibraryStatus } from "../../media-library";
import type { GraphicsAsset, Layer } from "../../types";
import { AnimationProperties } from "./AnimationProperties";
import { VideoProperties } from "./VideoProperties";
import { ImageProperties } from "./ImageProperties";
import { PathProperties } from "./PathProperties";
import { ShapeProperties } from "./ShapeProperties";
import { replaceTextRunContent, TextProperties } from "./TextProperties";
import { TransformProperties } from "./TransformProperties";

export const LayerProperties: FC<{
  layer: Layer;
  assets: GraphicsAsset[];
  aspectLock: boolean;
  onLayer: (id: string, patch: Partial<Layer>) => void;
  onStyle: (id: string, key: string, value: string | number) => void;
  onChooseAsset: (asset: GraphicsAsset) => void | Promise<void>;
  onToggleAssetPicker: () => void;
  onAspectLock: (value: boolean) => void;
  assetPicker: boolean;
  onFont: (asset: GraphicsAsset) => void;
  onOffset?: (id: string, distance: number) => void;
  onAsset?: (asset: GraphicsAsset) => void;
  onUploadedAsset?: (asset: GraphicsAsset) => void;
  onUploadAsset?: AssetUploadHost;
  backgroundRemovalUrl?: string;
  mediaLibraryStatus?: MediaLibraryStatus;
  brandColors?: readonly string[];
  brandFonts?: readonly MediaLibraryBrandFont[];
  showMotionControls?: boolean;
}> = ({
  layer,
  assets,
  aspectLock,
  onLayer,
  onStyle,
  onChooseAsset,
  onToggleAssetPicker,
  onAspectLock,
  assetPicker,
  onFont,
  onAsset,
  onUploadedAsset,
  onUploadAsset,
  backgroundRemovalUrl,
  mediaLibraryStatus,
  onOffset,
  brandColors,
  brandFonts,
  showMotionControls = true,
}) => {
  const patch = (value: Partial<Layer>) => onLayer(layer.id, value);
  const style = (key: string, value: string) => onStyle(layer.id, key, value);
  return (
    <>
      <div className="ge-section">
        <b>Layer: {layer.id}</b>
        <label>
          Type<span>{layer.type}</span>
        </label>
      </div>
      <TransformProperties
        layer={layer}
        aspectLock={aspectLock}
        onLayer={patch}
        onAspectLock={onAspectLock}
      />
      <div className="ge-section">
        <label>
          Opacity
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={Number(layer.style?.opacity ?? 1)}
            onChange={e => style("opacity", e.target.value)}
          />
        </label>
      </div>
      {layer.type === "text" && (
        <TextProperties
          key={layer.id}
          layer={layer}
          assets={assets}
          onStyle={style}
          onText={text => patch({ text, textRuns: replaceTextRunContent(layer, text) })}
          onTextStyle={textStyle => {
            const style = { ...(layer.style ?? {}) };
            if ("fontFamily" in textStyle) style["font-family"] = textStyle.fontFamily ?? "";
            if ("lineHeight" in textStyle) delete style["line-height"];
            if ("letterSpacing" in textStyle) delete style["letter-spacing"];
            if ("fontStyle" in textStyle) delete style["font-style"];
            patch({ textStyle: { ...(layer.textStyle ?? {}), ...textStyle }, style });
          }}
          onRuns={textRuns =>
            patch({ textRuns, style: { ...(layer.style ?? {}), "text-decoration": "none" } })
          }
          onFont={onFont}
          brandColors={brandColors}
          brandFonts={brandFonts}
        />
      )}{" "}
      {(layer.type === "rectangle" || layer.type === "ellipse") && (
        <ShapeProperties
          layer={layer}
          onStyle={style}
          onGradient={gradient => patch({ gradient })}
          brandColors={brandColors}
        />
      )}{" "}
      {(layer.type === "line" || layer.type === "path") && (
        <PathProperties
          layer={layer}
          onStyle={style}
          onLayer={patch}
          onGradient={gradient => patch({ gradient })}
          onOffset={distance => onOffset?.(layer.id, distance)}
        />
      )}{" "}
      {layer.type === "video" && (
        <VideoProperties layer={layer} assets={assets} onLayer={patch} onAsset={onAsset} />
      )}{" "}
      {layer.type === "image" && (
        <ImageProperties
          layer={layer}
          assets={assets}
          onLayer={patch}
          onTogglePicker={onToggleAssetPicker}
          onChooseAsset={onChooseAsset}
          onAsset={onAsset}
          onUploadedAsset={onUploadedAsset}
          onUploadAsset={onUploadAsset}
          backgroundRemovalUrl={backgroundRemovalUrl}
          pickerOpen={assetPicker}
          mediaLibraryStatus={mediaLibraryStatus}
        />
      )}
      {layer.type === "event-list" && (
        <div className="ge-section">
          <b>Event list</b>
          <label>
            Columns
            <select
              aria-label="Event columns"
              value={String(layer.columns ?? 3)}
              onChange={e => patch({ columns: Number(e.currentTarget.value) })}
            >
              <option value="3">3 columns</option>
              <option value="4">4 columns</option>
            </select>
          </label>
          <label>
            Column gap (px)
            <input
              aria-label="Column gap"
              type="number"
              min={0}
              max={200}
              value={layer.columnGap ?? 16}
              onChange={e => {
                const value = Number(e.currentTarget.value);
                if (Number.isFinite(value) && value >= 0) patch({ columnGap: value });
              }}
            />
          </label>
          <label>
            Linked next layer ID
            <input
              aria-label="Linked next layer ID"
              type="text"
              value={layer.linkedNextLayerId ?? ""}
              placeholder="Optional frame ID"
              onChange={e => patch({ linkedNextLayerId: e.currentTarget.value || undefined })}
            />
          </label>
          <div style={{ fontSize: 12, opacity: 0.75 }}>
            Events: {(layer.eventItems ?? []).filter(item => !item.excluded).length} visible /{" "}
            {(layer.eventItems ?? []).length} total
          </div>
        </div>
      )}
      {showMotionControls ? (
        <AnimationProperties layer={layer} onAnimation={animation => patch({ animation })} />
      ) : null}
    </>
  );
};
