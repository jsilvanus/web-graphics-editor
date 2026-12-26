import { useState, type FC } from "react";
import { styleValue } from "../../geometry";
import type { MediaLibraryBrandFont } from "../../media-library";
import type { GraphicsAsset, Layer, TextAlign, TextRun, VerticalAlign } from "../../types";
import { BrandColorPicker } from "../studio/BrandColorPicker";

export function toggleTextRunDecoration(
  layer: Layer,
  runIndex: number,
  decoration: "underline" | "line-through",
): TextRun[] {
  const inheritedValue = String(styleValue(layer, "text-decoration", "none"));
  const inherited: TextRun["textDecoration"] =
    inheritedValue === "underline" || inheritedValue === "line-through" ? inheritedValue : undefined;
  const runs: TextRun[] = layer.textRuns?.length
    ? layer.textRuns.map(run => ({
        ...run,
        textDecoration: run.textDecoration ?? inherited,
      }))
    : [
        {
          text: layer.text ?? "",
          textDecoration: inherited,
        },
      ];
  const selected = Math.max(0, Math.min(runIndex, runs.length - 1));
  runs[selected] = {
    ...runs[selected],
    textDecoration: runs[selected]?.textDecoration === decoration ? "none" : decoration,
  };
  return runs;
}

export function replaceTextRunContent(layer: Layer, text: string): TextRun[] | undefined {
  return layer.textRuns?.length ? [{ ...layer.textRuns[0], text }] : undefined;
}

export function textPropertyValue(layer: Layer): string {
  return layer.textRuns?.length ? layer.textRuns.map(run => run.text).join("") : (layer.text ?? "");
}

export const TextProperties: FC<{
  layer: Layer;
  assets: GraphicsAsset[];
  onStyle: (key: string, value: string) => void;
  onText: (text: string) => void;
  onTextStyle: (patch: Partial<NonNullable<Layer["textStyle"]>>) => void;
  onFont: (asset: GraphicsAsset) => void;
  onRuns: (runs: TextRun[]) => void;
  brandColors?: readonly string[];
  brandFonts?: readonly MediaLibraryBrandFont[];
}> = ({ layer, assets, onStyle, onText, onTextStyle, onFont, onRuns, brandColors, brandFonts }) => {
  const [selectedRun, setSelectedRun] = useState(0);
  const ts = layer.textStyle ?? {};
  const fonts = assets.filter(a => a.type === "font");
  const setTextStyle = (key: string, value: string) => onStyle(key, value);
  const uploadFont = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const id = `font-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const family =
        file.name
          .replace(/\.(woff2?|ttf|otf)$/i, "")
          .replace(/[-_]+/g, " ")
          .trim() || "Project Font";
      onFont({
        id,
        name: file.name,
        url: String(reader.result),
        type: "font",
        mimeType: file.type || undefined,
        size: file.size,
        metadata: { family },
      });
    };
    reader.readAsDataURL(file);
  };
  const selectedFont = fonts.find(a => a.id === ts.fontAssetId);
  const brandFamilies = [...new Set((brandFonts ?? []).map(font => font.family.trim()).filter(Boolean))];
  const weight = String(ts.fontWeight ?? styleValue(layer, "font-weight", "400"));
  const fontStyle =
    ts.fontStyle ?? (styleValue(layer, "font-style", "normal") === "italic" ? "italic" : "normal");
  const align = (ts.textAlign ?? styleValue(layer, "text-align", "left")) as TextAlign;
  const pathDirection = styleValue(layer, "text-path-direction", "forward");
  const runIndex = Math.max(0, Math.min(selectedRun, (layer.textRuns?.length ?? 1) - 1));
  const decoration =
    layer.textRuns?.[runIndex]?.textDecoration ?? styleValue(layer, "text-decoration", "none");
  return (
    <div className="ge-section">
      <b>Text</b>
      <label>
        Content
        <textarea value={textPropertyValue(layer)} rows={5} onChange={e => onText(e.target.value)} />
      </label>
      <div
        className="ge-text-toolbar"
        role="toolbar"
        aria-label="Typography"
        style={{ display: "flex", flexWrap: "wrap", gap: 4, margin: "6px 0" }}
      >
        <button
          type="button"
          aria-pressed={weight === "700" || weight === "800" || weight === "900"}
          title="Bold"
          onClick={() =>
            setTextStyle(
              "font-weight",
              weight === "700" || weight === "800" || weight === "900" ? "400" : "700",
            )
          }
        >
          B
        </button>
        <button
          type="button"
          aria-pressed={fontStyle === "italic"}
          title="Italic"
          onClick={() => onTextStyle({ fontStyle: fontStyle === "italic" ? "normal" : "italic" })}
        >
          I
        </button>
        <button
          type="button"
          aria-pressed={decoration === "underline"}
          title="Underline"
          onClick={() => onRuns(toggleTextRunDecoration(layer, runIndex, "underline"))}
        >
          U
        </button>
        <button
          type="button"
          aria-pressed={decoration === "line-through"}
          title="Strikethrough"
          onClick={() => onRuns(toggleTextRunDecoration(layer, runIndex, "line-through"))}
        >
          S
        </button>
        <button
          type="button"
          aria-pressed={align === "left"}
          title="Align left"
          onClick={() => setTextStyle("text-align", "left")}
        >
          L
        </button>
        <button
          type="button"
          aria-pressed={align === "center"}
          title="Align center"
          onClick={() => setTextStyle("text-align", "center")}
        >
          C
        </button>
        <button
          type="button"
          aria-pressed={align === "right"}
          title="Align right"
          onClick={() => setTextStyle("text-align", "right")}
        >
          R
        </button>
        <span style={{ width: 1, background: "currentColor", opacity: 0.25 }} />
        <label style={{ margin: 0 }}>
          Size{" "}
          <input
            aria-label="Font size"
            type="number"
            min="1"
            value={ts.fontSize ?? parseFloat(styleValue(layer, "font-size", "72px"))}
            onChange={e => setTextStyle("font-size", e.target.value)}
            style={{ width: 64 }}
          />
        </label>
      </div>
      {layer.textRuns && layer.textRuns.length > 1 && (
        <label>
          Text run
          <select value={runIndex} onChange={e => setSelectedRun(Number(e.target.value))}>
            {layer.textRuns.map((run, index) => (
              <option key={index} value={index}>
                {index + 1}: {run.text || "(empty)"}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Font family
        <select
          value={ts.fontAssetId ?? ts.fontFamily ?? String(styleValue(layer, "font-family", ""))}
          onChange={e => {
            const a = fonts.find(x => x.id === e.target.value);
            if (a) {
              onFont(a);
            } else {
              onTextStyle({ fontFamily: e.target.value, fontAssetId: undefined });
            }
          }}
        >
          <option value="">{ts.fontFamily ?? styleValue(layer, "font-family", "Arial, sans-serif")}</option>
          <option value="Arial, sans-serif">Arial</option>
          <option value="Helvetica, Arial, sans-serif">Helvetica</option>
          <option value="Georgia, serif">Georgia</option>
          <option value="Times New Roman, serif">Times New Roman</option>
          <option value="Verdana, sans-serif">Verdana</option>
          {brandFamilies.length ? (
            <optgroup label="Brand fonts">
              {brandFamilies.map(family => (
                <option key={family} value={family}>
                  {family}
                </option>
              ))}
            </optgroup>
          ) : null}
          {fonts.map(a => (
            <option key={a.id} value={a.id}>
              {String(a.metadata?.family ?? a.name)}
            </option>
          ))}
        </select>
      </label>
      {selectedFont && <small>Project font: {selectedFont.name}</small>}
      <label>
        Add font
        <input
          type="file"
          accept=".woff,.woff2,.ttf,.otf,font/woff,font/woff2,font/ttf,font/otf"
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) uploadFont(f);
            e.currentTarget.value = "";
          }}
        />
      </label>
      <div className="ge-two">
        <label>
          Weight
          <select value={weight} onChange={e => setTextStyle("font-weight", e.target.value)}>
            {["300", "400", "500", "600", "700", "800", "900"].map(x => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Style
          <select
            value={fontStyle}
            onChange={e => onTextStyle({ fontStyle: e.target.value as "normal" | "italic" })}
          >
            <option value="normal">Normal</option>
            <option value="italic">Italic</option>
          </select>
        </label>
      </div>
      <div className="ge-two">
        <label>
          Align
          <select value={align} onChange={e => setTextStyle("text-align", e.target.value)}>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </label>
        <label>
          Vertical
          <select
            value={ts.verticalAlign ?? "top"}
            onChange={e => setTextStyle("vertical-align", e.target.value as VerticalAlign)}
          >
            <option value="top">Top</option>
            <option value="middle">Middle</option>
            <option value="bottom">Bottom</option>
          </select>
        </label>
      </div>
      <div className="ge-two">
        <label>
          List
          <select
            value={ts.listStyle ?? "none"}
            onChange={e => onTextStyle({ listStyle: e.target.value as "none" | "bullet" | "number" })}
          >
            <option value="none">None</option>
            <option value="bullet">Bullets</option>
            <option value="number">Numbered</option>
          </select>
        </label>
        <label>
          Line height
          <input
            value={ts.lineHeight ?? styleValue(layer, "line-height", "1.2")}
            onChange={e => onTextStyle({ lineHeight: e.target.value })}
          />
        </label>
      </div>
      <div className="ge-two">
        <label>
          Letter spacing
          <input
            value={ts.letterSpacing ?? styleValue(layer, "letter-spacing", "0px")}
            onChange={e => onTextStyle({ letterSpacing: e.target.value })}
          />
        </label>
      </div>
      <div className="ge-two">
        <label>
          Wrap
          <select
            value={ts.wrap ?? "word"}
            onChange={e => setTextStyle("white-space", e.target.value === "none" ? "nowrap" : "pre-wrap")}
          >
            <option value="word">Word</option>
            <option value="none">No wrap</option>
            <option value="character">Character</option>
          </select>
        </label>
        <label>
          Overflow
          <select
            value={ts.overflow ?? (ts.wrap === "none" ? "visible" : "hidden")}
            onChange={e => setTextStyle("overflow", e.target.value)}
          >
            <option value="hidden">Clip</option>
            <option value="visible">Visible</option>
          </select>
        </label>
      </div>
      <div className="ge-two">
        <label>
          Text path layer ID
          <input
            value={styleValue(layer, "text-path-layer-id", "")}
            placeholder="e.g. path-1"
            onChange={e => onStyle("text-path-layer-id", e.target.value)}
          />
        </label>
        <label>
          Path offset %
          <input
            type="number"
            min="-100"
            max="200"
            value={styleValue(layer, "text-path-start-offset", "0")}
            onChange={e => onStyle("text-path-start-offset", String(Number(e.target.value)))}
          />
        </label>
      </div>
      <label>
        Path direction
        <select value={pathDirection} onChange={e => onStyle("text-path-direction", e.target.value)}>
          <option value="forward">Forward</option>
          <option value="reverse">Reverse</option>
        </select>
      </label>
      <small>
        Attach the text to a path or line layer. Direction changes text traversal without changing the path
        geometry.
      </small>
      <small>
        Resize the selected text box with its handles. Double-click the text on the canvas to edit it
        directly.
      </small>
      <label>
        Color
        <input value={styleValue(layer, "color", "#fff")} onChange={e => onStyle("color", e.target.value)} />
      </label>
      {brandColors?.length ? (
        <BrandColorPicker
          colors={brandColors}
          value={String(styleValue(layer, "color", ""))}
          label="Brand text colors"
          onChange={color => onStyle("color", color)}
        />
      ) : null}
      <label>
        Text shadow
        <input
          value={styleValue(layer, "text-shadow")}
          onChange={e => onStyle("text-shadow", e.target.value)}
        />
      </label>
      <label>
        Text stroke
        <input
          value={styleValue(layer, "-webkit-text-stroke")}
          onChange={e => onStyle("-webkit-text-stroke", e.target.value)}
        />
      </label>
    </div>
  );
};
