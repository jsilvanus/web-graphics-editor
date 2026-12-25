import type { ChangeEvent, FC } from "react";
import { dimensionsToPixels, documentPresets, presetDocumentPatch, type DocumentPreset } from "../../presets";
import type { GraphicsDocument, PrintSpec } from "../../types";

export type DocumentSettingsPatch = Partial<
  Pick<GraphicsDocument, "width" | "height" | "background" | "print">
>;

export interface DocumentSettingsPanelProps {
  width: number;
  height: number;
  background?: string;
  print?: PrintSpec;
  presets?: readonly DocumentPreset[];
  onChange: (patch: DocumentSettingsPatch) => void;
}

const presetCategories: ReadonlyArray<{ id: DocumentPreset["category"]; label: string }> = [
  { id: "social", label: "Social Media" },
  { id: "projector", label: "Church Projectors" },
  { id: "presentation", label: "Presentations" },
  { id: "signage", label: "Infoscreens (SiSSi)" },
  { id: "print", label: "Print" },
  { id: "newspaper", label: "Print & Newspaper" },
];

export function dimensionsForUnit(widthPx: number, heightPx: number, unit: "px" | "mm", dpi: number) {
  if (unit === "px") return { width: widthPx, height: heightPx };
  return {
    width: Number(((widthPx * 25.4) / dpi).toFixed(2)),
    height: Number(((heightPx * 25.4) / dpi).toFixed(2)),
  };
}

export function customDimensionPatch(
  axis: "width" | "height",
  value: number,
  current: Pick<DocumentSettingsPanelProps, "width" | "height" | "print">,
): DocumentSettingsPatch {
  const unit = current.print?.unit ?? "px";
  const dpi = current.print?.dpi ?? 96;
  const otherAxis = axis === "width" ? "height" : "width";
  const dimensions = dimensionsForUnit(current.width, current.height, unit, dpi);
  const next = { ...dimensions, [axis]: value };
  return {
    [otherAxis]: current[otherAxis],
    [axis]: dimensionsToPixels(next.width, next.height, unit, dpi)[axis],
  };
}

export const DocumentSettingsPanel: FC<DocumentSettingsPanelProps> = ({
  width,
  height,
  background = "#ffffff",
  print,
  presets = documentPresets,
  onChange,
}) => {
  const unit = print?.unit ?? "px";
  const dpi = print?.dpi ?? 96;
  const display = dimensionsForUnit(width, height, unit, dpi);
  const selectedPreset = presets.find(preset => {
    if (preset.unit !== unit) return false;
    const pixels = dimensionsToPixels(preset.width, preset.height, preset.unit, preset.dpi);
    return pixels.width === width && pixels.height === height;
  });

  const updateDimension = (axis: "width" | "height") => (event: ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.currentTarget.value);
    if (Number.isFinite(value) && value > 0)
      onChange(customDimensionPatch(axis, value, { width, height, print }));
  };

  return (
    <section className="ge-section" aria-labelledby="document-settings-title">
      <h2 id="document-settings-title">Document settings</h2>
      <label>
        Preset
        <select
          aria-label="Document preset"
          value={selectedPreset?.id ?? ""}
          onChange={event => {
            const preset = presets.find(item => item.id === event.currentTarget.value);
            if (preset) onChange(presetDocumentPatch(preset));
          }}
        >
          <option value="">Custom size</option>
          {presetCategories.map(category => {
            const items = presets.filter(preset => preset.category === category.id);
            if (items.length === 0) return null;
            return (
              <optgroup key={category.id} label={category.label}>
                {items.map(preset => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name} ({preset.width} × {preset.height} {preset.unit})
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </label>
      {selectedPreset?.safeZone ? (
        <p>
          Projector safe area: {selectedPreset.safeZone.horizontalPercent}% horizontal,{" "}
          {selectedPreset.safeZone.verticalPercent}% vertical.
        </p>
      ) : null}
      <fieldset>
        <legend>Custom size</legend>
        <label>
          Unit
          <select
            value={unit}
            onChange={event =>
              onChange({
                print: {
                  ...(print ?? {}),
                  unit: event.currentTarget.value as "px" | "mm",
                  dpi,
                },
              })
            }
          >
            <option value="px">Pixels</option>
            <option value="mm">Millimetres</option>
          </select>
        </label>
        <label>
          Width
          <input
            type="number"
            min="1"
            step={unit === "mm" ? "0.1" : "1"}
            value={display.width}
            onChange={updateDimension("width")}
          />
        </label>
        <label>
          Height
          <input
            type="number"
            min="1"
            step={unit === "mm" ? "0.1" : "1"}
            value={display.height}
            onChange={updateDimension("height")}
          />
        </label>
        <label>
          DPI
          <input
            type="number"
            min="1"
            value={dpi}
            disabled={unit === "px"}
            onChange={event => {
              const nextDpi = Number(event.currentTarget.value);
              if (!Number.isFinite(nextDpi) || nextDpi <= 0) return;
              const pixels = dimensionsToPixels(display.width, display.height, "mm", nextDpi);
              onChange({ ...pixels, print: { ...(print ?? {}), unit, dpi: nextDpi } });
            }}
          />
        </label>
      </fieldset>
      <label>
        Background
        <input
          type="color"
          value={/^#[\da-f]{6}$/i.test(background) ? background : "#ffffff"}
          onChange={event => onChange({ background: event.currentTarget.value })}
        />
      </label>
    </section>
  );
};
