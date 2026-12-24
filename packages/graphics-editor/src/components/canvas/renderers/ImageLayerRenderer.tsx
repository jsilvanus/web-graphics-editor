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
  return <img src={layer.src || ""} alt="" draggable={false} style={imageLayerStyle(layer)} />;
}
