import { useCallback, useRef } from "react";
import type { GraphicsDocument, Layer, LayerType } from "../types";
import {
  updateLayerCommand,
  updateLayerStyleCommand,
  addLayerCommand,
  removeLayerCommand,
  reorderLayerCommand,
  groupLayersCommand,
  ungroupLayerCommand,
  moveLayerCommand,
} from "../document/commands";
import type { DocumentOperation } from "../history/operations";
import type { EditorOperationOptions } from "./useEditorHistory";
import { linePath } from "../geometry/path";

type Command = { document: GraphicsDocument; operation?: DocumentOperation };
type ExecuteCommand = (command: Command, options?: EditorOperationOptions) => GraphicsDocument | undefined;

function createLayer(type: LayerType): Layer {
  const id = `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (type === "text")
    return {
      id,
      type,
      x: 160,
      y: 300,
      width: 1600,
      height: 180,
      text: "Text",
      style: { "font-size": "92px", "font-weight": 700, color: "#fff", "text-align": "center" },
    };
  if (type === "image") return { id, type, x: 460, y: 300, width: 1000, height: 500 };
  if (type === "line")
    return {
      id,
      type,
      x: 660,
      y: 500,
      width: 600,
      height: 0,
      style: { stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round" },
      path: linePath(0, 0, 600, 0),
    };
  if (type === "path")
    return {
      id,
      type,
      x: 660,
      y: 400,
      width: 600,
      height: 300,
      pathCommands: [
        { type: "M", x: 0, y: 0 },
        { type: "L", x: 300, y: 0 },
        { type: "L", x: 600, y: 300 },
      ],
      style: {
        fill: "none",
        stroke: "#fff",
        "stroke-width": 4,
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      },
    };
  if (type === "group") return { id, type, x: 0, y: 0, width: 0, height: 0, children: [] };
  return {
    id,
    type,
    x: 460,
    y: 300,
    width: 1000,
    height: type === "ellipse" ? 440 : 500,
    style: { background: type === "ellipse" ? "#fff" : "#111" },
  };
}

/**
 * Layer editing commands. `source` should be a getter for the latest document (see
 * `useEditorHistory().getDocument`), so several operations in one event build on each other
 * instead of on the document captured at render time.
 */
export function useLayerOperations(
  executeCommand: ExecuteCommand,
  source: GraphicsDocument | (() => GraphicsDocument),
) {
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const current = useCallback(() => {
    const value = sourceRef.current;
    return typeof value === "function" ? value() : value;
  }, []);
  const execute = useCallback(
    (command: Command, label: string) => executeCommand(command, { label }),
    [executeCommand],
  );

  const updateLayer = useCallback(
    (id: string, patch: Partial<Layer>) => execute(updateLayerCommand(current(), id, patch), "Update layer"),
    [current, execute],
  );
  const updateStyle = useCallback(
    (id: string, key: string, value: string | number | undefined) =>
      execute(updateLayerStyleCommand(current(), id, key, value), `Set ${key}`),
    [current, execute],
  );

  const add = useCallback(
    (type: LayerType, position?: { x: number; y: number }) => {
      const base = createLayer(type);
      const layer = position
        ? {
            ...base,
            x: Math.round(position.x - base.width / 2),
            y: Math.round(position.y - base.height / 2),
          }
        : base;
      execute(addLayerCommand(current(), layer), `Add ${type}`);
      return layer.id;
    },
    [current, execute],
  );

  const remove = useCallback(
    (ids: Set<string>) => {
      const selected = current().layers.filter(layer => ids.has(layer.id));
      let next = current();
      const operations: DocumentOperation[] = [];
      for (const layer of [...selected].sort(
        (a, b) =>
          current().layers.findIndex(item => item.id === b.id) -
          current().layers.findIndex(item => item.id === a.id),
      )) {
        const result = removeLayerCommand(next, layer.id);
        next = result.document;
        if (result.operation) operations.push(result.operation);
      }
      if (operations.length)
        execute(
          {
            document: next,
            operation: operations.length === 1 ? operations[0] : { type: "batch", operations },
          },
          "Remove layers",
        );
    },
    [current, execute],
  );

  const duplicate = useCallback(
    (ids: Set<string>, offset: { x: number; y: number } = { x: 30, y: 30 }) => {
      const selected = current().layers.filter(layer => ids.has(layer.id));
      const copies = selected.map(layer => ({
        ...layer,
        id: `${layer.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: layer.x + offset.x,
        y: layer.y + offset.y,
        style: layer.style ? { ...layer.style } : undefined,
        pathCommands: layer.pathCommands?.map(command => ({ ...command })),
        nodes: layer.nodes?.map(node => ({
          ...node,
          handleIn: node.handleIn && { ...node.handleIn },
          handleOut: node.handleOut && { ...node.handleOut },
        })),
      }));
      let next = current();
      const operations: DocumentOperation[] = [];
      for (const layer of copies) {
        const result = addLayerCommand(next, layer);
        next = result.document;
        if (result.operation) operations.push(result.operation);
      }
      if (operations.length)
        execute(
          {
            document: next,
            operation: operations.length === 1 ? operations[0] : { type: "batch", operations },
          },
          "Duplicate layers",
        );
      return copies.map(layer => layer.id);
    },
    [current, execute],
  );

  const reorder = useCallback(
    (id: string, action: "forward" | "backward" | "front" | "back") =>
      execute(
        reorderLayerCommand(current(), id, action),
        action === "forward"
          ? "Bring layer forward"
          : action === "backward"
            ? "Send layer backward"
            : action === "front"
              ? "Bring layer to front"
              : "Send layer to back",
      ),
    [current, execute],
  );
  const bringForward = useCallback((id: string) => reorder(id, "forward"), [reorder]);
  const sendBackward = useCallback((id: string) => reorder(id, "backward"), [reorder]);
  const bringToFront = useCallback((id: string) => reorder(id, "front"), [reorder]);
  const sendToBack = useCallback((id: string) => reorder(id, "back"), [reorder]);
  const group = useCallback(
    (ids: Set<string>) => {
      const result = groupLayersCommand(current(), ids);
      execute(result, "Group layers");
      return result.operation?.type === "group-layers" ? result.operation.group.id : "";
    },
    [current, execute],
  );
  const ungroup = useCallback(
    (id: string) => execute(ungroupLayerCommand(current(), id), "Ungroup layer"),
    [current, execute],
  );
  const move = useCallback(
    (id: string, targetId: string, position: "inside" | "before" | "after") =>
      execute(moveLayerCommand(current(), id, targetId, position), "Move layer"),
    [current, execute],
  );

  return {
    updateLayer,
    updateStyle,
    add,
    remove,
    duplicate,
    bringForward,
    sendBackward,
    bringToFront,
    sendToBack,
    group,
    ungroup,
    move,
  };
}
