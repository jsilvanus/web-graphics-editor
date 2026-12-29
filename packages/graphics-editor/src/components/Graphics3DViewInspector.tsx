import type { Graphics3DView, Graphics3DWorld, WorldTimeMapping } from "../types";
import { Graphics3DRenderSettingsPanel } from "./Graphics3DRenderSettingsPanel";

export interface Graphics3DViewInspectorProps {
  view: Graphics3DView;
  worlds: Graphics3DWorld[];
  onChange: (patch: Partial<Omit<Graphics3DView, "id">>) => void;
  onEditWorld?: (worldId: string) => void;
  onEditWorldAnimation?: (worldId: string) => void;
  onCreateWorld?: () => void;
}

export function Graphics3DViewInspector({
  view,
  worlds,
  onChange,
  onEditWorld,
  onEditWorldAnimation,
  onCreateWorld,
}: Graphics3DViewInspectorProps) {
  const world = worlds.find(item => item.id === view.worldId);
  const mapping: WorldTimeMapping = view.worldTime ?? { offset: 0, rate: 1 };
  const cameras = world?.cameras ?? [];
  const setMapping = (patch: Partial<WorldTimeMapping>) => onChange({ worldTime: { ...mapping, ...patch } });
  const visibility = view.visibility ?? { mode: "all" as const, objects: [] };
  const updateVisibility = (patch: Partial<NonNullable<Graphics3DView["visibility"]>>) =>
    onChange({ visibility: { ...visibility, ...patch } });

  return (
    <aside style={{ padding: 12, display: "grid", gap: 8, fontSize: 13 }}>
      <strong>3D View</strong>
      <label>
        World{" "}
        <select
          value={view.worldId}
          onChange={e =>
            onChange({
              worldId: e.target.value,
              cameraId: worlds.find(w => w.id === e.target.value)?.cameras[0]?.id ?? view.cameraId,
            })
          }
        >
          {worlds.map(item => (
            <option key={item.id} value={item.id}>
              {item.name ?? item.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Camera{" "}
        <select value={view.cameraId} onChange={e => onChange({ cameraId: e.target.value })}>
          {cameras.map(camera => (
            <option key={camera.id} value={camera.id}>
              {camera.name ?? camera.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Render{" "}
        <select
          value={view.renderMode ?? "auto"}
          onChange={event => onChange({ renderMode: event.target.value as Graphics3DView["renderMode"] })}
        >
          <option value="auto">Auto / prerender in 2D</option>
          <option value="prerender">Prerender</option>
          <option value="live">Live</option>
        </select>
      </label>
      <fieldset style={{ border: "1px solid #ccc", padding: 8 }}>
        <legend>Object visibility</legend>
        <label>
          Mode{" "}
          <select
            value={visibility.mode}
            onChange={event =>
              updateVisibility({
                mode: event.target.value as NonNullable<Graphics3DView["visibility"]>["mode"],
                objects: event.target.value === "all" ? [] : visibility.objects,
              })
            }
          >
            <option value="all">All</option>
            <option value="include">Include only</option>
            <option value="exclude">Exclude</option>
          </select>
        </label>
        {visibility.mode !== "all" &&
          world?.meshes.map(mesh => (
            <label key={mesh.id} style={{ display: "block", marginTop: 4 }}>
              <input
                type="checkbox"
                checked={visibility.objects.includes(mesh.id)}
                onChange={event =>
                  updateVisibility({
                    objects: event.target.checked
                      ? [...visibility.objects, mesh.id]
                      : visibility.objects.filter(id => id !== mesh.id),
                  })
                }
              />{" "}
              {mesh.name ?? mesh.id}
            </label>
          ))}
      </fieldset>
      <fieldset style={{ border: "1px solid #ccc", padding: 8 }}>
        <legend>World Time</legend>
        <label style={{ display: "block" }}>
          World time at view start{" "}
          <input
            type="number"
            step="0.1"
            value={mapping.offset}
            onChange={e => setMapping({ offset: Number(e.target.value) || 0 })}
          />
        </label>
        <label style={{ display: "block" }}>
          Speed{" "}
          <input
            type="number"
            step="0.1"
            value={mapping.rate}
            onChange={e => setMapping({ rate: Number(e.target.value) || 0 })}
          />{" "}
          ×
        </label>
        <label style={{ display: "block" }}>
          <input
            type="checkbox"
            checked={!!mapping.loop}
            onChange={e => setMapping({ loop: e.target.checked })}
          />{" "}
          Loop
        </label>
        <label style={{ display: "block" }}>
          In point{" "}
          <input
            type="number"
            min="0"
            step="0.1"
            value={mapping.inPoint ?? 0}
            onChange={e => setMapping({ inPoint: Number(e.target.value) || 0 })}
          />
        </label>
        <label style={{ display: "block" }}>
          Out point{" "}
          <input
            type="number"
            min="0"
            step="0.1"
            value={mapping.outPoint ?? ""}
            onChange={e =>
              setMapping({ outPoint: e.target.value === "" ? undefined : Number(e.target.value) })
            }
          />
        </label>
      </fieldset>
      <Graphics3DRenderSettingsPanel
        settings={view.renderSettings}
        onChange={renderSettings => onChange({ renderSettings })}
      />
      <div style={{ display: "grid", gap: 6 }}>
        {onCreateWorld && (
          <button type="button" onClick={onCreateWorld}>
            Create new 3D World
          </button>
        )}
        <button
          type="button"
          disabled={!world || !onEditWorld}
          title={!onEditWorld ? "3D World workspace integration is supplied by the host" : undefined}
          onClick={() => world && onEditWorld?.(world.id)}
        >
          Edit 3D World
        </button>
        {world && onEditWorldAnimation && (
          <button type="button" onClick={() => onEditWorldAnimation(world.id)}>
            Edit World Animation
          </button>
        )}
      </div>
      <p style={{ margin: 0, opacity: 0.7 }}>
        The view is a window into the selected World. World animation is edited in the World; this view
        controls how it is sampled.
      </p>
    </aside>
  );
}
