import { useState } from "react";
import type { Graphics3DMaterial, GraphicsAsset } from "../types";

interface ThreeDMaterialEditorProps {
  material: Graphics3DMaterial;
  assets: GraphicsAsset[];
  onChange: (patch: Partial<Graphics3DMaterial>) => void;
  onUploadAsset?: (file: File) => Promise<GraphicsAsset>;
}

export function ThreeDMaterialEditor({
  material,
  assets,
  onChange,
  onUploadAsset,
}: ThreeDMaterialEditorProps) {
  const imageAssets = assets.filter(asset => asset.type === "image");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const textureField = (
    label: string,
    key: "textureAssetId" | "normalAssetId" | "roughnessAssetId" | "emissiveAssetId",
  ) => (
    <label key={key} style={{ display: "block", marginTop: 6 }}>
      {label}{" "}
      <select
        aria-label={label}
        value={material[key] ?? ""}
        onChange={event => onChange({ [key]: event.target.value || undefined })}
      >
        <option value="">None</option>
        {imageAssets.map(asset => (
          <option key={asset.id} value={asset.id}>
            {asset.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <label style={{ display: "block" }}>
        Name{" "}
        <input
          value={material.name ?? ""}
          onChange={event => onChange({ name: event.target.value || undefined })}
        />
      </label>
      <label style={{ display: "block", marginTop: 6 }}>
        Color{" "}
        <input
          type="color"
          value={material.color ?? "#78a9ff"}
          onChange={event => onChange({ color: event.target.value })}
        />
      </label>
      <label style={{ display: "block", marginTop: 6 }}>
        Opacity{" "}
        <input
          type="number"
          min="0"
          max="1"
          step="0.05"
          value={material.opacity ?? 1}
          onChange={event => onChange({ opacity: Number(event.target.value) })}
        />
      </label>
      <label style={{ display: "block", marginTop: 6 }}>
        Roughness{" "}
        <input
          type="number"
          min="0"
          max="1"
          step="0.05"
          value={material.roughness ?? 0.75}
          onChange={event => onChange({ roughness: Number(event.target.value) })}
        />
      </label>
      <label style={{ display: "block", marginTop: 6 }}>
        Metalness{" "}
        <input
          type="number"
          min="0"
          max="1"
          step="0.05"
          value={material.metalness ?? 0}
          onChange={event => onChange({ metalness: Number(event.target.value) })}
        />
      </label>
      <label style={{ display: "block", marginTop: 6 }}>
        <input
          type="checkbox"
          checked={!!material.wireframe}
          onChange={event => onChange({ wireframe: event.target.checked })}
        />{" "}
        Wireframe
      </label>
      <label style={{ display: "block", marginTop: 6 }}>
        <input
          type="checkbox"
          checked={!!material.smoothShading}
          onChange={event => onChange({ smoothShading: event.target.checked })}
        />{" "}
        Smooth shading
      </label>
      {textureField("Base texture", "textureAssetId")}
      {textureField("Normal map", "normalAssetId")}
      {textureField("Roughness map", "roughnessAssetId")}
      {textureField("Emissive map", "emissiveAssetId")}
      <label style={{ display: "block", marginTop: 6 }}>
        Emissive color{" "}
        <input
          type="color"
          value={material.emissiveColor ?? "#000000"}
          onChange={event => onChange({ emissiveColor: event.target.value })}
        />
      </label>
      <label style={{ display: "block", marginTop: 6 }}>
        Emissive intensity{" "}
        <input
          type="number"
          min="0"
          step="0.1"
          value={material.emissiveIntensity ?? 1}
          onChange={event => onChange({ emissiveIntensity: Number(event.target.value) })}
        />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, marginTop: 6 }}>
        {(["uvScale", "uvOffset"] as const).map(field =>
          [0, 1].map(index => {
            const values = material[field] ?? (field === "uvScale" ? [1, 1] : [0, 0]);
            return (
              <label key={`${field}-${index}`}>
                {field === "uvScale" ? "Scale" : "Offset"} {index === 0 ? "U" : "V"}{" "}
                <input
                  type="number"
                  step="0.1"
                  value={values[index]}
                  onChange={event => {
                    const next = [...values] as [number, number];
                    next[index] = Number(event.target.value);
                    onChange({ [field]: next });
                  }}
                />
              </label>
            );
          }),
        )}
      </div>
      <label style={{ display: "block", marginTop: 6 }}>
        UV rotation{" "}
        <input
          type="number"
          step="0.05"
          value={material.uvRotation ?? 0}
          onChange={event => onChange({ uvRotation: Number(event.target.value) })}
        />
      </label>
      {onUploadAsset && (
        <label style={{ display: "block", marginTop: 8 }}>
          Upload base texture{" "}
          <input
            type="file"
            accept="image/*"
            onChange={async event => {
              const file = event.target.files?.[0];
              if (!file) return;
              setUploadError(null);
              try {
                const asset = await onUploadAsset(file);
                onChange({ textureAssetId: asset.id });
              } catch (error) {
                setUploadError(error instanceof Error ? error.message : "Texture upload failed.");
              } finally {
                event.target.value = "";
              }
            }}
          />
        </label>
      )}
      {uploadError && <div role="alert">{uploadError}</div>}
      {material.textureAssetId && (
        <button
          type="button"
          style={{ marginTop: 6 }}
          onClick={() => onChange({ textureAssetId: undefined })}
        >
          Clear base texture
        </button>
      )}
    </>
  );
}
