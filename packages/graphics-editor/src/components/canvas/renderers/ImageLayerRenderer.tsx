import type { CSSProperties } from "react";
import type { ImageCrop, Layer } from "../../../types";
import { styleValue } from "../../../geometry";
import { photoFrameClipPath } from "../photoFrames";

const SVG_DATA_URL_PREFIX = "data:image/svg+xml";

function decodeSvgDataUrl(src: string): string | null {
  if (!src.startsWith(SVG_DATA_URL_PREFIX)) return null;
  const comma = src.indexOf(",");
  if (comma === -1) return null;
  const meta = src.slice(0, comma).toLowerCase();
  const payload = src.slice(comma + 1);
  try {
    if (meta.includes(";base64")) {
      if (typeof atob === "function") return atob(payload);
      return Buffer.from(payload, "base64").toString("utf8");
    }
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

/**
 * Recolors an inline `data:image/svg+xml` URL to `tint`, preserving `fill="none"`,
 * `stroke="none"`, and explicit QR background `<rect data-qr-bg="true">`.
 */
export function recolorSvgDataUrl(src: string, tint: string): string | null {
  const svg = decodeSvgDataUrl(src);
  if (!svg || !tint.trim()) return null;
  const safeTint = tint.trim().replace(/"/g, "&quot;");

  // Preserve QR background rect if present by temporarily tagging it.
  const qrBgPlaceholders: string[] = [];
  let working = svg.replace(/<rect\b[^>]*data-qr-bg="true"[^>]*\/?>/gi, match => {
    const token = `__QR_BG_${qrBgPlaceholders.length}__`;
    qrBgPlaceholders.push(match);
    return token;
  });

  // Replace fill="..." and stroke="..." except "none", "transparent", and url(...).
  working = working.replace(
    /\b(fill|stroke)=("([^"]*)"|'([^']*)')/gi,
    (full, attr: string, _quoted: string, dbl?: string, sgl?: string) => {
      const value = (dbl ?? sgl ?? "").trim();
      const lower = value.toLowerCase();
      if (!value || lower === "none" || lower === "transparent" || lower.startsWith("url(")) {
        return full;
      }
      return `${attr}="${safeTint}"`;
    },
  );

  // Also replace inline style fill:/stroke: declarations.
  working = working.replace(/\b(fill|stroke)\s*:\s*([^;"]+)/gi, (full, attr: string, raw: string) => {
    const lower = raw.trim().toLowerCase();
    if (!lower || lower === "none" || lower === "transparent" || lower.startsWith("url(")) return full;
    return `${attr}:${safeTint}`;
  });

  // If the SVG has no explicit fill on shapes (default black), set fill on root <svg>.
  working = working.replace(/<svg\b([^>]*)>/i, (full, attrs: string) => {
    if (/\bfill=/i.test(attrs)) return full;
    return `<svg${attrs} fill="${safeTint}">`;
  });

  for (let i = 0; i < qrBgPlaceholders.length; i++) {
    working = working.replace(`__QR_BG_${i}__`, qrBgPlaceholders[i]);
  }

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(working)}`;
}

export function resolveImageClipPath(layer: Layer, ignoreCrop = false): string {
  const frameClip = photoFrameClipPath(layer.photoFrame);
  if (frameClip !== "none") return frameClip;
  const explicit = styleValue(layer, "clip-path", "none");
  if (explicit && explicit !== "none") return explicit;
  if (!ignoreCrop && layer.crop) {
    const { top, right, bottom, left } = layer.crop;
    if (top > 0 || right > 0 || bottom > 0 || left > 0) {
      return `inset(${top}% ${right}% ${bottom}% ${left}%)`;
    }
  }
  return "none";
}

function cropTransform(crop: ImageCrop | undefined): string | undefined {
  if (!crop) return undefined;
  const panX = crop.panX ?? 0;
  const panY = crop.panY ?? 0;
  const zoom = crop.zoom ?? 1;
  if (panX === 0 && panY === 0 && zoom === 1) return undefined;
  return `translate(${panX}%, ${panY}%) scale(${zoom})`;
}

export function imageLayerStyle(layer: Layer, options?: { cropping?: boolean }): CSSProperties {
  const hasFrame = Boolean(layer.photoFrame && layer.photoFrame !== "none");
  const defaultFit = hasFrame ? "cover" : "contain";
  const transform = cropTransform(layer.crop);
  const style: CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: styleValue(layer, "object-fit", defaultFit) as CSSProperties["objectFit"],
    objectPosition: styleValue(layer, "object-position", "50% 50%"),
    filter: styleValue(layer, "filter", "none"),
    clipPath: resolveImageClipPath(layer, options?.cropping),
    pointerEvents: "none",
    display: "block",
  };
  if (transform) style.transform = transform;
  return style;
}

export function ImageLayerRenderer({ layer, cropping = false }: { layer: Layer; cropping?: boolean }) {
  const clipPath = resolveImageClipPath(layer, cropping);

  if (!layer.src) {
    return (
      <div
        aria-label={
          layer.photoFrame && layer.photoFrame !== "none"
            ? `Photo frame (${layer.photoFrame})`
            : "No image selected"
        }
        style={{
          width: "100%",
          height: "100%",
          background:
            layer.photoFrame && layer.photoFrame !== "none"
              ? "linear-gradient(135deg, rgba(56,189,248,.22), rgba(99,102,241,.22))"
              : "rgba(255,255,255,.06)",
          border: "1px dashed rgba(255,255,255,.35)",
          clipPath,
          display: "grid",
          placeItems: "center",
          color: "rgba(255,255,255,.7)",
          fontSize: 13,
          pointerEvents: "none",
        }}
      >
        {layer.photoFrame && layer.photoFrame !== "none" ? <span>Drop photo</span> : null}
      </div>
    );
  }

  const tint = layer.svgTint?.trim();
  const recoloredDataUrl =
    tint && layer.src.startsWith(SVG_DATA_URL_PREFIX) ? recolorSvgDataUrl(layer.src, tint) : null;

  // External SVG / symbol URL tinted via CSS mask-image (CORS-safe, exact brand color).
  if (tint && !recoloredDataUrl && !layer.src.startsWith(SVG_DATA_URL_PREFIX)) {
    const baseStyle = imageLayerStyle(layer, { cropping });
    const maskSize =
      baseStyle.objectFit === "cover" ? "cover" : baseStyle.objectFit === "fill" ? "100% 100%" : "contain";
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          overflow: "hidden",
          clipPath: baseStyle.clipPath,
          pointerEvents: "none",
        }}
      >
        <div
          role="img"
          aria-label={layer.name ?? "Tinted symbol"}
          data-svg-tint={tint}
          style={{
            width: "100%",
            height: "100%",
            backgroundColor: tint,
            maskImage: `url("${layer.src.replace(/"/g, '\\"')}")`,
            WebkitMaskImage: `url("${layer.src.replace(/"/g, '\\"')}")`,
            maskSize,
            WebkitMaskSize: maskSize,
            maskPosition: String(baseStyle.objectPosition ?? "50% 50%"),
            WebkitMaskPosition: String(baseStyle.objectPosition ?? "50% 50%"),
            maskRepeat: "no-repeat",
            WebkitMaskRepeat: "no-repeat",
            filter: baseStyle.filter,
            transform: baseStyle.transform,
            pointerEvents: "none",
          }}
        />
      </div>
    );
  }

  const effectiveSrc = recoloredDataUrl ?? layer.src;
  const imgStyle = imageLayerStyle(layer, { cropping });
  const hasCropTransform = Boolean(imgStyle.transform);

  if (hasCropTransform && !cropping) {
    // Clip outer frame while letting transformed image pan/zoom inside cleanly.
    const { clipPath: outerClip, ...innerImgStyle } = imgStyle;
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          overflow: "hidden",
          clipPath: outerClip,
          pointerEvents: "none",
        }}
      >
        <img
          src={effectiveSrc}
          alt=""
          draggable={false}
          data-svg-tint={tint || undefined}
          style={innerImgStyle}
        />
      </div>
    );
  }

  return (
    <img src={effectiveSrc} alt="" draggable={false} data-svg-tint={tint || undefined} style={imgStyle} />
  );
}
