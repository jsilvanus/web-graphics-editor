import type { FC } from "react";

export interface BrandColorPickerProps {
  colors: readonly string[];
  value?: string;
  label?: string;
  onChange: (color: string) => void;
}

function validHexColor(value: string) {
  return /^#[\da-f]{6}$/i.test(value);
}

export const BrandColorPicker: FC<BrandColorPickerProps> = ({
  colors,
  value,
  label = "Brand colors",
  onChange,
}) => (
  <fieldset>
    <legend>{label}</legend>
    <div role="group" aria-label={label}>
      {colors.map(color => (
        <button
          type="button"
          key={color}
          aria-label={`Choose ${color}`}
          aria-pressed={value?.toLowerCase() === color.toLowerCase()}
          onClick={() => onChange(color)}
          style={{
            background: color,
            width: 28,
            height: 28,
            border:
              value?.toLowerCase() === color.toLowerCase() ? "3px solid currentColor" : "1px solid #777",
          }}
        >
          <span className="ge-sr-only">{color}</span>
        </button>
      ))}
      <label>
        Custom color
        <input
          type="color"
          aria-label="Custom color"
          value={validHexColor(value ?? "") ? value : "#000000"}
          onChange={event => onChange(event.currentTarget.value)}
        />
      </label>
    </div>
  </fieldset>
);
