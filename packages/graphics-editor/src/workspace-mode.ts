import { hasDocumentAnimations } from "./layer-animations";
import type { EditorMode, GraphicsDocument, WorkspaceDimension, WorkspaceMode } from "./types";

export interface WorkspaceModeDefinition {
  id: WorkspaceMode;
  label: string;
  shortLabel: string;
  description: string;
  dimension: WorkspaceDimension;
  is3D: boolean;
  hasTimeline: boolean;
}

export const WORKSPACE_MODES: readonly WorkspaceModeDefinition[] = [
  {
    id: "2d",
    label: "2D",
    shortLabel: "2D",
    description: "2D layout and vector design tools",
    dimension: "2d",
    is3D: false,
    hasTimeline: false,
  },
  {
    id: "timeline",
    label: "Timeline",
    shortLabel: "Timeline",
    description: "2D design with animation timeline and playback",
    dimension: "2d",
    is3D: false,
    hasTimeline: true,
  },
  {
    id: "3d",
    label: "3D",
    shortLabel: "3D",
    description: "2D layout with 3D views and world editor tools",
    dimension: "3d",
    is3D: true,
    hasTimeline: false,
  },
  {
    id: "3d-timeline",
    label: "3D Timeline",
    shortLabel: "3D + Time",
    description: "3D views and worlds with animation timeline and playback",
    dimension: "3d",
    is3D: true,
    hasTimeline: true,
  },
] as const;

export function workspaceModeFlags(mode: WorkspaceMode): {
  dimension: WorkspaceDimension;
  is3D: boolean;
  hasTimeline: boolean;
} {
  const is3D = mode === "3d" || mode === "3d-timeline";
  const hasTimeline = mode === "timeline" || mode === "3d-timeline";
  return {
    dimension: is3D ? "3d" : "2d",
    is3D,
    hasTimeline,
  };
}

export function workspaceModeFromFlags(is3D: boolean, hasTimeline: boolean): WorkspaceMode {
  if (is3D && hasTimeline) return "3d-timeline";
  if (is3D) return "3d";
  if (hasTimeline) return "timeline";
  return "2d";
}

export function hasDocument3DContent(doc: GraphicsDocument | undefined): boolean {
  if (!doc) return false;
  return Boolean(
    doc.worlds3d?.length ||
      doc.views3d?.length ||
      doc.layers.some(layer => layer.type === "3d-view"),
  );
}

export function deriveInitialWorkspaceMode(
  doc: GraphicsDocument | undefined,
  options?: {
    mode?: EditorMode;
    enable3D?: boolean;
    detectDocumentContent?: boolean;
  },
): WorkspaceMode {
  const mode = options?.mode ?? "motion";
  const detect = options?.detectDocumentContent ?? false;
  const hasTimeline = mode === "motion" || (detect && Boolean(doc && hasDocumentAnimations(doc)));
  const is3D =
    Boolean(options?.enable3D) ||
    (detect && hasDocument3DContent(doc));
  return workspaceModeFromFlags(is3D, hasTimeline);
}
