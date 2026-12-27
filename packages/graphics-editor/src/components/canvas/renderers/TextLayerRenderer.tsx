import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Layer, TextRun } from "../../../types";
import { pathCommandsToD, nodesToD, styleValue, reversePathNodes } from "../../../geometry";
import { linePath } from "../../../geometry/path";

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;");
}
function cssLength(value: number | string) {
  if (typeof value === "number") return `${value}px`;
  const text = String(value).trim();
  return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(text) ? `${text}px` : text;
}
function fittedCssLength(value: number | string) {
  const length = cssLength(value);
  return /^(?:-?(?:\d+\.?\d*|\.\d+))(?:px|rem|vw|vh|vmin|vmax|cm|mm|in|pt|pc)$/.test(length)
    ? `calc(${length} * var(--text-fit, 1))`
    : length;
}
function fittedLineHeight(value: number | string) {
  return typeof value === "number" || /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(String(value).trim())
    ? value
    : fittedCssLength(value);
}
function runsToHtml(runs: TextRun[]) {
  return runs
    .map(
      run =>
        `<span${run.fontSize !== undefined ? ` data-font-size="${run.fontSize}"` : ""} style="${run.fontWeight ? `font-weight:${run.fontWeight};` : ""}${run.fontStyle ? `font-style:${run.fontStyle};` : ""}${run.textDecoration ? `text-decoration:${run.textDecoration};` : ""}${run.fontFamily ? `font-family:${escapeHtml(run.fontFamily)};` : ""}${run.fontSize !== undefined ? `font-size:calc(${run.fontSize}px * var(--text-fit, 1));` : ""}${run.color ? `color:${escapeHtml(run.color)};` : ""}${run.letterSpacing !== undefined ? `letter-spacing:${escapeHtml(fittedCssLength(run.letterSpacing))};` : ""}">${escapeHtml(run.text).replace(/\n/g, "<br>")}</span>`,
    )
    .join("");
}
function domToRuns(root: HTMLElement): TextRun[] {
  const runs: TextRun[] = [];
  const blockTags = new Set(["ADDRESS", "ARTICLE", "BLOCKQUOTE", "DIV", "H1", "H2", "H3", "P", "LI"]);
  const addBoundary = (inherited: Omit<TextRun, "text">) => {
    if (!runs.length || !runs[runs.length - 1]?.text.endsWith("\n")) runs.push({ text: "\n", ...inherited });
  };
  const visit = (node: Node, inherited: Omit<TextRun, "text"> = {}) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? "";
      if (text) runs.push({ text, ...inherited });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === "BR") {
      const parent = node.parentElement;
      if (parent && blockTags.has(parent.tagName) && parent.childNodes.length === 1 && !parent.nextSibling)
        return;
      runs.push({ text: "\n", ...inherited });
      return;
    }
    const next = { ...inherited } as Omit<TextRun, "text">;
    const style = node.style;
    if (node.tagName === "B" || node.tagName === "STRONG" || style.fontWeight)
      next.fontWeight = style.fontWeight || "700";
    if (node.tagName === "I" || node.tagName === "EM") next.fontStyle = "italic";
    else if (style.fontStyle === "normal" || style.fontStyle === "italic") next.fontStyle = style.fontStyle;
    if (style.fontFamily) next.fontFamily = style.fontFamily;
    if (style.textDecoration || node.tagName === "U" || node.tagName === "S" || node.tagName === "STRIKE")
      next.textDecoration = (style.textDecoration ||
        (node.tagName === "U" ? "underline" : "line-through")) as TextRun["textDecoration"];
    const storedFontSize = node.dataset.fontSize;
    if (storedFontSize !== undefined || style.fontSize) {
      const parsed = Number.parseFloat(storedFontSize ?? style.fontSize);
      if (Number.isFinite(parsed)) next.fontSize = parsed;
    }
    if (style.color) next.color = style.color;
    if (style.letterSpacing) next.letterSpacing = style.letterSpacing;
    const children = Array.from(node.childNodes);
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      const block = child instanceof HTMLElement && blockTags.has(child.tagName);
      if (block && index > 0) addBoundary(next);
      visit(child, next);
      if (block && index < children.length - 1) addBoundary(next);
    }
  };
  visit(root);
  return runs;
}
function normalizeRuns(runs: TextRun[]) {
  const result: TextRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const previous = result[result.length - 1];
    const same =
      previous &&
      JSON.stringify({ ...previous, text: undefined }) === JSON.stringify({ ...run, text: undefined });
    if (same) previous.text += run.text;
    else result.push({ ...run });
  }
  return result;
}

export function textRunLines(runs: TextRun[]): TextRun[][] {
  const lines: TextRun[][] = [[]];
  for (const run of runs) {
    const parts = run.text.split("\n");
    for (let index = 0; index < parts.length; index++) {
      if (parts[index]) lines[lines.length - 1].push({ ...run, text: parts[index] });
      if (index < parts.length - 1) lines.push([]);
    }
  }
  return lines;
}

export function textRunText(runs: TextRun[]): string {
  return runs.map(run => run.text).join("");
}

export function fitTextElement(element: HTMLElement) {
  element.style.setProperty("--text-fit", "1");
  const availableWidth = element.clientWidth;
  const availableHeight = element.clientHeight;
  if (!availableWidth || !availableHeight) return;
  const fits = () => {
    const root = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const tolerance = Math.max(0.5, Number.parseFloat(getComputedStyle(element).fontSize) * 0.2);
    return (
      element.scrollWidth <= availableWidth + 0.5 &&
      element.scrollHeight <= availableHeight + 0.5 &&
      [...range.getClientRects()].every(
        rect =>
          rect.left >= root.left - tolerance &&
          rect.right <= root.right + tolerance &&
          rect.top >= root.top - tolerance &&
          rect.bottom <= root.bottom + tolerance,
      )
    );
  };
  if (fits()) return;
  element.style.setProperty("--text-fit", "0");
  let low = 0;
  let high = 1;
  for (let index = 0; index < 16; index++) {
    const scale = (low + high) / 2;
    element.style.setProperty("--text-fit", String(scale));
    if (fits()) low = scale;
    else high = scale;
  }
  element.style.setProperty("--text-fit", String(low));
}

export function TextLayerRenderer({
  layer,
  layers = [],
  editRequest = 0,
  brandColors,
  onTextCommit,
  onTextRunsCommit,
}: {
  layer: Layer;
  layers?: Layer[];
  editRequest?: number;
  brandColors?: readonly string[];
  onTextCommit?: (text: string) => void;
  onTextRunsCommit?: (runs: TextRun[] | undefined) => void;
}) {
  const text = layer.textStyle ?? {};
  const align = text.textAlign ?? styleValue(layer, "text-align", "left");
  const textPathLayerId = styleValue(layer, "text-path-layer-id", "");
  const textPathStartOffset = Number.parseFloat(styleValue(layer, "text-path-start-offset", "0"));
  const pathDirection = styleValue(layer, "text-path-direction", "forward");
  const pathLayer = textPathLayerId
    ? layers.find(
        candidate =>
          candidate.id === textPathLayerId && (candidate.type === "path" || candidate.type === "line"),
      )
    : undefined;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(layer.text ?? "");
  const [inlineColor, setInlineColor] = useState(() => String(styleValue(layer, "color", "#ffffff")));
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const originalRef = useRef(layer.text ?? "");
  const cancelRef = useRef(false);
  const style: CSSProperties = {
    width: "100%",
    height: "100%",
    boxSizing: "border-box",
    pointerEvents: editing ? "auto" : "none",
    overflow: text.overflow ?? (text.wrap === "none" ? "visible" : "hidden"),
    display: "flex",
    flexDirection: "column",
    justifyContent:
      text.verticalAlign === "middle"
        ? "center"
        : text.verticalAlign === "bottom"
          ? "flex-end"
          : "flex-start",
    textAlign: align as CSSProperties["textAlign"],
    fontFamily: text.fontFamily ?? styleValue(layer, "font-family", "Arial, sans-serif"),
    fontSize: `calc(${text.fontSize ?? Number.parseFloat(styleValue(layer, "font-size", "72"))}px * var(--text-fit, 1))`,
    fontWeight: text.fontWeight ?? styleValue(layer, "font-weight", "400"),
    fontStyle:
      text.fontStyle ?? (styleValue(layer, "font-style", "normal") === "italic" ? "italic" : "normal"),
    textDecoration: styleValue(layer, "text-decoration", "none"),
    lineHeight: fittedLineHeight(text.lineHeight ?? styleValue(layer, "line-height", "1.2")),
    letterSpacing: fittedCssLength(text.letterSpacing ?? styleValue(layer, "letter-spacing", "0px")),
    whiteSpace: text.wrap === "none" ? "pre" : "pre-wrap",
    overflowWrap: text.wrap === "character" ? "anywhere" : "break-word",
    color: styleValue(layer, "color", "#fff"),
    userSelect: editing ? "text" : "none",
    cursor: editing ? "text" : "default",
  };

  useEffect(() => {
    if (!editing) {
      setDraft(layer.text ?? "");
      originalRef.current = layer.text ?? "";
    }
  }, [layer.text, editing]);
  useLayoutEffect(() => {
    const element = fitRef.current;
    if (!element || editing || pathLayer) return;
    const fit = () => fitTextElement(element);
    fit();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    observer?.observe(element);
    void document.fonts?.ready.then(fit);
    return () => observer?.disconnect();
  }, [editing, layer, pathLayer]);
  useEffect(() => {
    if (!editing || !editorRef.current) return;
    editorRef.current.innerHTML = layer.textRuns?.length
      ? runsToHtml(layer.textRuns)
      : escapeHtml(draft).replace(/\n/g, "<br>");
    editorRef.current.focus();
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(editorRef.current);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }, [editing]);

  const finishEditing = (commit: boolean) => {
    const runs = commit && editorRef.current ? normalizeRuns(domToRuns(editorRef.current)) : undefined;
    const value = commit ? (runs ? textRunText(runs) : draft) : originalRef.current;
    setDraft(value);
    setEditing(false);
    if (commit) {
      if (value !== originalRef.current) onTextCommit?.(value);
      if (runs?.length) onTextRunsCommit?.(runs);
      else onTextRunsCommit?.(undefined);
    }
  };
  const saveSelection = () => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && editorRef.current?.contains(selection.anchorNode)) {
      savedRangeRef.current = selection.getRangeAt(0).cloneRange();
    }
  };
  const restoreSelection = () => {
    const range = savedRangeRef.current;
    const selection = window.getSelection();
    if (range && selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  };
  const format = (command: "bold" | "italic" | "underline" | "strikeThrough") => {
    editorRef.current?.focus();
    restoreSelection();
    document.execCommand(command);
    saveSelection();
    setDraft(editorRef.current?.textContent ?? draft);
  };
  const formatColor = (color: string) => {
    setInlineColor(color);
    editorRef.current?.focus();
    restoreSelection();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand("foreColor", false, color);
    saveSelection();
    setDraft(editorRef.current?.textContent ?? draft);
  };
  const quickColors = (
    brandColors?.length ? brandColors : ["#ffffff", "#111827", "#38bdf8", "#f59e0b", "#ef4444"]
  ).slice(0, 6);
  const beginEdit = (event?: React.MouseEvent) => {
    event?.stopPropagation();
    originalRef.current = layer.text ?? "";
    setDraft(layer.text ?? "");
    setEditing(true);
  };
  useEffect(() => {
    if (editRequest > 0) beginEdit();
    // Only a new request should start editing, not re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest]);

  const displayedRuns = layer.textRuns?.length ? layer.textRuns : [{ text: layer.text ?? "" }];
  const ListElement = text.listStyle === "number" ? "ol" : "ul";
  const renderRuns = (runs: TextRun[]) =>
    runs.map((run, index) => {
      const runStyle: CSSProperties = {
        fontFamily: run.fontFamily,
        fontSize: run.fontSize === undefined ? undefined : `calc(${run.fontSize}px * var(--text-fit, 1))`,
        fontWeight: run.fontWeight,
        fontStyle: run.fontStyle,
        color: run.color,
        letterSpacing: run.letterSpacing === undefined ? undefined : fittedCssLength(run.letterSpacing),
        textDecoration: run.textDecoration,
      };
      return Object.values(runStyle).some(value => value !== undefined) ? (
        <span key={index} style={runStyle}>
          {run.text}
        </span>
      ) : (
        <Fragment key={index}>{run.text}</Fragment>
      );
    });

  if (editing || !pathLayer) {
    if (!editing)
      return (
        <div ref={fitRef} style={style} onDoubleClick={beginEdit}>
          {text.listStyle && text.listStyle !== "none" ? (
            <ListElement
              style={{ boxSizing: "border-box", margin: 0, paddingInlineStart: "1.5em", width: "100%" }}
            >
              {textRunLines(displayedRuns).map((line, index) => (
                <li key={index}>{line.length ? renderRuns(line) : "\u00a0"}</li>
              ))}
            </ListElement>
          ) : layer.textRuns?.length ? (
            <span>{renderRuns(layer.textRuns)}</span>
          ) : (
            layer.text
          )}
        </div>
      );
    return (
      <div ref={containerRef} style={{ position: "relative", width: "100%", height: "100%" }}>
        <div
          className="ge-inline-text-toolbar"
          role="toolbar"
          aria-label="Inline text formatting"
          style={{
            position: "absolute",
            bottom: "calc(100% + 8px / var(--ge-zoom, 1))",
            left: 0,
            transformOrigin: "bottom left",
            transform: "scale(calc(1 / var(--ge-zoom, 1)))",
            zIndex: 20,
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 6px",
            background: "rgba(15, 23, 42, 0.96)",
            border: "1px solid #38bdf8",
            borderRadius: 6,
            boxShadow: "0 4px 16px rgba(0, 0, 0, .4)",
            whiteSpace: "nowrap",
          }}
          onPointerDown={event => {
            event.stopPropagation();
            if (!(event.target instanceof HTMLInputElement)) {
              event.preventDefault();
            }
          }}
        >
          <button
            type="button"
            title="Bold"
            aria-label="Bold"
            style={{ fontWeight: 700, padding: "2px 7px" }}
            onMouseDown={event => {
              event.preventDefault();
              format("bold");
            }}
          >
            B
          </button>
          <button
            type="button"
            title="Italic"
            aria-label="Italic"
            style={{ fontStyle: "italic", padding: "2px 7px" }}
            onMouseDown={event => {
              event.preventDefault();
              format("italic");
            }}
          >
            I
          </button>
          <button
            type="button"
            title="Underline"
            aria-label="Underline"
            style={{ textDecoration: "underline", padding: "2px 7px" }}
            onMouseDown={event => {
              event.preventDefault();
              format("underline");
            }}
          >
            U
          </button>
          <button
            type="button"
            title="Strikethrough"
            aria-label="Strikethrough"
            style={{ textDecoration: "line-through", padding: "2px 7px" }}
            onMouseDown={event => {
              event.preventDefault();
              format("strikeThrough");
            }}
          >
            S
          </button>
          <span aria-hidden="true" style={{ width: 1, height: 18, background: "rgba(255,255,255,.2)" }} />
          {quickColors.map(color => (
            <button
              key={color}
              type="button"
              title={`Color ${color}`}
              aria-label={`Set text color ${color}`}
              style={{
                width: 18,
                height: 18,
                padding: 0,
                borderRadius: "50%",
                background: color,
                border: "1px solid rgba(255,255,255,.55)",
              }}
              onMouseDown={event => {
                event.preventDefault();
                formatColor(color);
              }}
            />
          ))}
          <input
            type="color"
            aria-label="Text run color"
            title="Custom text color"
            value={/^#[\da-f]{6}$/i.test(inlineColor) ? inlineColor : "#ffffff"}
            onMouseDown={() => saveSelection()}
            onChange={event => formatColor(event.currentTarget.value)}
            style={{ width: 24, height: 22, padding: 1, borderRadius: 4, cursor: "pointer" }}
          />
        </div>
        <div
          ref={editorRef}
          style={{ ...style, display: "block", outline: "1px dashed currentColor" }}
          contentEditable
          role="textbox"
          aria-label="Edit rich text"
          aria-multiline="true"
          suppressContentEditableWarning
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          onMouseUp={saveSelection}
          onKeyUp={saveSelection}
          onInput={event => setDraft(event.currentTarget.textContent ?? "")}
          onBlur={event => {
            if (containerRef.current?.contains(event.relatedTarget as Node | null)) return;
            if (cancelRef.current) {
              cancelRef.current = false;
              return;
            }
            finishEditing(true);
          }}
          onKeyDown={event => {
            if (event.key === "Escape") {
              event.preventDefault();
              cancelRef.current = true;
              finishEditing(false);
            }
          }}
        />
      </div>
    );
  }

  const sourceNodes = pathLayer.nodes?.length ? pathLayer.nodes : undefined;
  const nodes = pathDirection === "reverse" && sourceNodes ? reversePathNodes(sourceNodes) : sourceNodes;
  const d =
    pathLayer.type === "line"
      ? pathDirection === "reverse"
        ? linePath(pathLayer.width, pathLayer.height, 0, 0)
        : linePath(0, 0, pathLayer.width, pathLayer.height)
      : nodes?.length
        ? nodesToD(nodes, pathLayer.closed)
        : pathLayer.path || (pathLayer.pathCommands ? pathCommandsToD(pathLayer.pathCommands) : "");
  const sx = layer.width ? pathLayer.width / layer.width : 1;
  const sy = layer.height ? pathLayer.height / layer.height : 1;
  const tx = pathLayer.x - layer.x;
  const ty = pathLayer.y - layer.y;
  const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
  const offset = Number.isFinite(textPathStartOffset) ? textPathStartOffset : 0;
  const runs = layer.textRuns?.length ? layer.textRuns : [{ text: layer.text ?? "" }];
  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${Math.max(layer.width, 1)} ${Math.max(layer.height, 1)}`}
      preserveAspectRatio="none"
      style={{ display: "block", overflow: "visible", pointerEvents: "auto" }}
      onDoubleClick={beginEdit}
    >
      <defs>
        <path id={`${layer.id}-text-path`} d={d} transform={`translate(${tx} ${ty}) scale(${sx} ${sy})`} />
      </defs>
      <text
        textAnchor={anchor}
        fontFamily={style.fontFamily}
        fontSize={style.fontSize}
        fontWeight={style.fontWeight}
        fontStyle={style.fontStyle}
        fill={style.color}
        letterSpacing={style.letterSpacing}
      >
        <textPath href={`#${layer.id}-text-path`} startOffset={`${offset}%`}>
          {runs.map((run, index) => (
            <tspan
              key={index}
              fontFamily={run.fontFamily}
              fontSize={run.fontSize}
              fontWeight={run.fontWeight}
              fontStyle={run.fontStyle}
              textDecoration={run.textDecoration}
              fill={run.color}
              letterSpacing={run.letterSpacing}
            >
              {run.text}
            </tspan>
          ))}
        </textPath>
      </text>
    </svg>
  );
}
