import type { FC, ReactNode } from "react";
import type {
  Graphics3DAnimatedProperty,
  Graphics3DAnimationTarget,
  Graphics3DView,
  Graphics3DWorld,
  Layer,
} from "../types";

export interface ThreeDTimelineTreeProps {
  views: Layer[];
  viewData: Graphics3DView[];
  worlds: Graphics3DWorld[];
  expanded: Set<string>;
  toggle: (id: string) => void;
  renderTrack: (
    targetType: Graphics3DAnimationTarget,
    targetId: string,
    property: Graphics3DAnimatedProperty,
  ) => ReactNode;
  onEditWorldAnimation?: (worldId: string) => void;
}

/** The 3D timeline tree is world-driven: unanimated entities are visible immediately. */
export const ThreeDTimelineTree: FC<ThreeDTimelineTreeProps> = ({
  views,
  viewData,
  worlds,
  expanded,
  toggle,
  renderTrack,
  onEditWorldAnimation,
}) => (
  <>
    {views.map(layer => {
      const viewId = layer.view3dId ?? layer.id;
      const view = viewData.find(candidate => candidate.id === viewId);
      const world = view ? worlds.find(candidate => candidate.id === view.worldId) : undefined;
      const key = `view:${viewId}`;
      return (
        <div className="ge-3d-tree" key={layer.id}>
          <button className="ge-tree-row ge-tree-view" onClick={() => toggle(key)}>
            {expanded.has(key) ? "▾" : "▸"} ◈ {layer.text || view?.name || "3D View"}
          </button>
          {expanded.has(key) && (
            <div className="ge-3d-children">
              <div className="ge-tree-label">View</div>
              {(["opacity", "visibility"] as Graphics3DAnimatedProperty[]).map(p =>
                renderTrack("view", viewId, p),
              )}
              {world && onEditWorldAnimation && (
                <button type="button" onClick={() => onEditWorldAnimation(world.id)}>
                  Edit World Timeline →
                </button>
              )}
            </div>
          )}
        </div>
      );
    })}
  </>
);
