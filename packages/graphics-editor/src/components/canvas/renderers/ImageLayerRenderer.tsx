import type { CSSProperties } from "react";
import type { Layer } from "../../../types";
import { styleValue } from "../../../geometry";

export function imageLayerStyle(layer: Layer): CSSProperties {
  return {
    width: "100%",
    height: "100%",
    objectFit: styleValue(layer, "object-fit", "contain") as CSSProperties["objectFit"],
    objectPosition: styleValue(layer, "object-position", "50% 50%"),
    filter: styleValue(layer, "filter", "none"),
    clipPath: styleValue(layer, "clip-path", "none"),
    pointerEvents: "none",
    display: "block",
  };
}

export function ImageLayerRenderer({ layer }: { layer: Layer }) {
  if (!layer.src) {
    return (
      <div
        aria-label="No image selected"
        style={{
          width: "100%",
          height: "100%",
          background: "rgba(255,255,255,.06)",
          border: "1px dashed rgba(255,255,255,.25)",
          pointerEvents: "none",
        }}
      />
    );
  }
  return <img src={layer.src} alt="" draggable={false} style={imageLayerStyle(layer)} />;
}
