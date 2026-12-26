import type { FC } from "react";
import type { EditorMode, Layer } from "../../types";
import { isLayerTemplateLocked } from "../../template-lock";

export interface TemplateLockBannerProps {
  mode?: EditorMode;
  selectedLayer?: Layer;
  lockedLayerCount?: number;
}

export const TemplateLockBanner: FC<TemplateLockBannerProps> = ({
  mode,
  selectedLayer,
  lockedLayerCount = 0,
}) => {
  if (mode !== "template-fill") return null;
  const lockedSelection = selectedLayer ? isLayerTemplateLocked(selectedLayer, mode) : false;
  return (
    <aside className="ge-template-lock-banner" aria-labelledby="template-lock-banner-title">
      <strong id="template-lock-banner-title">Protected template</strong>
      {lockedSelection ? (
        <p role="alert">This layer is locked. Choose a fill-in field or an unlocked photo slot to edit.</p>
      ) : (
        <p>Edit fill-in fields and unlocked photo slots. Brand and layout layers remain protected.</p>
      )}
      {lockedLayerCount > 0 ? (
        <small>
          {lockedLayerCount} protected {lockedLayerCount === 1 ? "layer" : "layers"}
        </small>
      ) : null}
    </aside>
  );
};
