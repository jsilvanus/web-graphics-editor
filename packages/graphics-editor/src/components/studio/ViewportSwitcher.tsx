import { useState, type FC } from "react";
import type { Viewport } from "../../types";

export interface ViewportSwitcherProps {
  viewports: readonly Viewport[];
  activeViewportId?: string;
  selectedViewportIds?: readonly string[];
  onActiveViewportChange?: (viewportId: string) => void;
  onSelectViewport?: (viewportId: string) => void;
  onSelectedViewportIdsChange?: (viewportIds: string[]) => void;
  onBatchExport?: (viewportIds: string[]) => void;
  batchLabel?: string;
}

export const ViewportSwitcher: FC<ViewportSwitcherProps> = ({
  viewports,
  activeViewportId,
  selectedViewportIds,
  onActiveViewportChange,
  onSelectViewport,
  onSelectedViewportIdsChange,
  onBatchExport,
  batchLabel = "Batch export selected platforms",
}) => {
  const [uncontrolledActive, setUncontrolledActive] = useState<string>();
  const [uncontrolledSelected, setUncontrolledSelected] = useState<string[]>([]);
  const active = activeViewportId ?? uncontrolledActive ?? viewports[0]?.id ?? "";
  const selected = selectedViewportIds ? [...selectedViewportIds] : uncontrolledSelected;
  const selectedSet = new Set(selected);
  const activeCallback = onActiveViewportChange ?? onSelectViewport;

  const toggle = (viewportId: string) => {
    const next = selectedSet.has(viewportId)
      ? selected.filter(id => id !== viewportId)
      : [...selected, viewportId];
    if (selectedViewportIds === undefined) setUncontrolledSelected(next);
    onSelectedViewportIdsChange?.(next);
  };

  return (
    <section className="ge-section" aria-labelledby="viewport-switcher-title">
      <h2 id="viewport-switcher-title">Platforms &amp; viewports</h2>
      {viewports.length === 0 ? <p>No viewports are configured.</p> : null}
      <label>
        Active viewport
        <select
          aria-label="Active viewport"
          value={active}
          onChange={event => {
            if (activeViewportId === undefined) setUncontrolledActive(event.currentTarget.value);
            activeCallback?.(event.currentTarget.value);
          }}
        >
          {viewports.map(viewport => (
            <option key={viewport.id} value={viewport.id}>
              {viewport.name ?? viewport.platform ?? viewport.id}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Batch export targets</legend>
        {viewports.map(viewport => (
          <label key={viewport.id}>
            <input
              type="checkbox"
              value={viewport.id}
              checked={selectedSet.has(viewport.id)}
              onChange={() => toggle(viewport.id)}
            />
            {viewport.name ?? viewport.platform ?? viewport.id} ({viewport.width} × {viewport.height})
          </label>
        ))}
      </fieldset>
      {onBatchExport ? (
        <button type="button" disabled={selected.length === 0} onClick={() => onBatchExport(selected)}>
          {batchLabel}
        </button>
      ) : null}
    </section>
  );
};
