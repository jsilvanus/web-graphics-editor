import type { Layer, PhotoFramePreset } from "../../types";

export interface PhotoFrameDefinition {
  id: Exclude<PhotoFramePreset, "none">;
  label: string;
  clipPath: string;
  aspectRatio: number;
}

export const PHOTO_FRAME_PRESETS: readonly PhotoFrameDefinition[] = [
  {
    id: "circle",
    label: "Circle",
    clipPath: "circle(50% at 50% 50%)",
    aspectRatio: 1,
  },
  {
    id: "arch",
    label: "Arch",
    clipPath: "inset(0% 0% 0% 0% round 50% 50% 0% 0%)",
    aspectRatio: 0.78,
  },
  {
    id: "rounded-card",
    label: "Rounded Card",
    clipPath: "inset(0% round 12%)",
    aspectRatio: 1.2,
  },
  {
    id: "hexagon",
    label: "Hexagon",
    clipPath: "polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0% 50%)",
    aspectRatio: 1.15,
  },
];

export function photoFrameClipPath(preset: PhotoFramePreset | undefined): string {
  if (!preset || preset === "none") return "none";
  const match = PHOTO_FRAME_PRESETS.find(item => item.id === preset);
  return match ? match.clipPath : "none";
}

export function createPhotoFrameLayer(
  preset: Exclude<PhotoFramePreset, "none">,
  canvasSize: { width: number; height: number },
  overrides: Partial<Layer> = {},
): Layer {
  const def = PHOTO_FRAME_PRESETS.find(item => item.id === preset) ?? PHOTO_FRAME_PRESETS[0];
  const base = Math.round(Math.min(420, Math.max(200, Math.min(canvasSize.width, canvasSize.height) * 0.35)));
  const width = def.aspectRatio >= 1 ? base : Math.round(base * def.aspectRatio);
  const height = def.aspectRatio >= 1 ? Math.round(base / def.aspectRatio) : base;
  return {
    id: `frame-${preset}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `${def.label} Frame`,
    type: "image",
    x: Math.round((canvasSize.width - width) / 2),
    y: Math.round((canvasSize.height - height) / 2),
    width,
    height,
    photoFrame: preset,
    style: {
      "object-fit": "cover",
      "object-position": "50% 50%",
      "clip-path": def.clipPath,
    },
    ...overrides,
  };
}
