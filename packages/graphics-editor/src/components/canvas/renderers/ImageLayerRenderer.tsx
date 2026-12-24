import type { Layer } from "../../../types";
import { styleValue } from "../../../geometry";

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
  return (
    <img
      src={layer.src}
      alt=""
      draggable={false}
      style={{
        width: "100%",
        height: "100%",
        objectFit: styleValue(layer, "object-fit", "contain") as React.CSSProperties["objectFit"],
        objectPosition: styleValue(layer, "object-position", "50% 50%"),
        pointerEvents: "none",
        display: "block",
      }}
    />
  );
}
