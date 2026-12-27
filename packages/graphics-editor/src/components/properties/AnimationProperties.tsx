import { useState, type FC } from "react";
import {
  BASIC_ANIMATION_PRESETS,
  createLayerAnimationEffect,
  getAnimationPresetDefinition,
  resolveLayerAnimations,
} from "../../layer-animations";
import type {
  BasicAnimationPreset,
  Easing,
  Layer,
  LayerAnimationEffect,
  LayerAnimationPhase,
  LayerAnimations,
} from "../../types";

const EASING_OPTIONS: readonly { value: Easing; label: string }[] = [
  { value: "ease-out", label: "Ease out" },
  { value: "ease-in", label: "Ease in" },
  { value: "ease-in-out", label: "Ease in-out" },
  { value: "linear", label: "Linear" },
  { value: "step-start", label: "Step start" },
  { value: "step-end", label: "Step end" },
];

const PHASES: readonly { id: LayerAnimationPhase; label: string }[] = [
  { id: "in", label: "In" },
  { id: "out", label: "Out" },
  { id: "loop", label: "Loop" },
];

export interface AnimationPropertiesProps {
  layer: Layer;
  onAnimation: (animation: string | undefined) => void;
  onAnimations?: (animations: LayerAnimations | undefined) => void;
  onPreview?: () => void;
}

function cleanAnimations(next: LayerAnimations): LayerAnimations | undefined {
  const cleaned: LayerAnimations = {};
  if (next.in) cleaned.in = next.in;
  if (next.out) cleaned.out = next.out;
  if (next.loop) cleaned.loop = next.loop;
  return cleaned.in || cleaned.out || cleaned.loop ? cleaned : undefined;
}

export const AnimationProperties: FC<AnimationPropertiesProps> = ({
  layer,
  onAnimation,
  onAnimations,
  onPreview,
}) => {
  const [phase, setPhase] = useState<LayerAnimationPhase>("in");
  const current: LayerAnimations = resolveLayerAnimations(layer) ?? {};
  const activeEffect = current[phase];

  const commit = (next: LayerAnimations | undefined) => {
    if (onAnimations) {
      onAnimations(next);
    } else if (!next) {
      onAnimation(undefined);
    }
  };

  const setPreset = (preset: BasicAnimationPreset | "") => {
    if (!preset) {
      const next = { ...current };
      delete next[phase];
      commit(cleanAnimations(next));
      return;
    }
    const existing = current[phase];
    const base = createLayerAnimationEffect(preset, phase);
    const nextEffect: LayerAnimationEffect = existing
      ? {
          ...base,
          duration: existing.duration,
          delay: existing.delay ?? 0,
          intensity: existing.intensity ?? 1,
        }
      : base;
    commit(cleanAnimations({ ...current, [phase]: nextEffect }));
  };

  const patchEffect = (patch: Partial<LayerAnimationEffect>) => {
    if (!activeEffect) return;
    commit(cleanAnimations({ ...current, [phase]: { ...activeEffect, ...patch } }));
  };

  const matchInOut = () => {
    if (current.in) {
      commit(
        cleanAnimations({
          ...current,
          out: {
            ...current.in,
            easing: current.in.easing === "ease-out" ? "ease-in" : (current.in.easing ?? "ease-in"),
          },
        }),
      );
      setPhase("out");
    } else if (current.out) {
      commit(
        cleanAnimations({
          ...current,
          in: {
            ...current.out,
            easing: current.out.easing === "ease-in" ? "ease-out" : (current.out.easing ?? "ease-out"),
          },
        }),
      );
      setPhase("in");
    }
  };

  const clearAll = () => {
    commit(undefined);
    if (layer.animation) onAnimation(undefined);
  };

  return (
    <div className="ge-section" aria-label="2D Layer Animations">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <b>Animations</b>
        <div style={{ display: "flex", gap: 4 }}>
          {onPreview ? (
            <button type="button" onClick={onPreview} title="Preview animation from start">
              ▶ Preview
            </button>
          ) : null}
          {current.in || current.out || current.loop ? (
            <button type="button" onClick={clearAll} title="Clear all animations on this layer">
              Clear
            </button>
          ) : null}
        </div>
      </div>

      <div className="ge-anim-tabs" role="tablist" aria-label="Animation phase">
        {PHASES.map(tab => {
          const eff = current[tab.id];
          const active = phase === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? "ge-anim-tab ge-anim-tab-active" : "ge-anim-tab"}
              onClick={() => setPhase(tab.id)}
            >
              <span>{tab.label}</span>
              {eff ? (
                <span
                  className={`ge-anim-dot ge-anim-dot-${tab.id}`}
                  title={getAnimationPresetDefinition(eff.preset).label}
                >
                  {getAnimationPresetDefinition(eff.preset).label}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <label>
        {phase === "in" ? "In animation" : phase === "out" ? "Out animation" : "Loop animation"}
        <select
          aria-label={`${phase} animation preset`}
          value={activeEffect?.preset ?? ""}
          onChange={e => setPreset(e.currentTarget.value as BasicAnimationPreset | "")}
        >
          <option value="">None</option>
          {BASIC_ANIMATION_PRESETS.map(item => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>

      <div className="ge-anim-grid" role="group" aria-label={`${phase} animation presets`}>
        {BASIC_ANIMATION_PRESETS.map(item => {
          const selected = activeEffect?.preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={selected ? "ge-anim-pill ge-anim-pill-active" : "ge-anim-pill"}
              aria-pressed={selected}
              title={item.description}
              onClick={() => setPreset(selected ? "" : item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {activeEffect ? (
        <div className="ge-anim-controls">
          <label>
            {phase === "loop" ? "Cycle (s)" : "Duration (s)"}
            <input
              aria-label={`${phase} animation duration`}
              type="number"
              min="0.1"
              max="20"
              step="0.1"
              value={activeEffect.duration}
              onChange={e => {
                const value = Number(e.currentTarget.value);
                if (Number.isFinite(value) && value >= 0.05) patchEffect({ duration: value });
              }}
            />
          </label>
          <label>
            {phase === "out" ? "End offset (s)" : "Delay (s)"}
            <input
              aria-label={`${phase} animation delay`}
              type="number"
              min="0"
              max="30"
              step="0.1"
              value={activeEffect.delay ?? 0}
              onChange={e => {
                const value = Number(e.currentTarget.value);
                if (Number.isFinite(value) && value >= 0) patchEffect({ delay: value });
              }}
            />
          </label>
          {phase !== "loop" ? (
            <label>
              Easing
              <select
                aria-label={`${phase} animation easing`}
                value={activeEffect.easing ?? (phase === "out" ? "ease-in" : "ease-out")}
                onChange={e => patchEffect({ easing: e.currentTarget.value as Easing })}
              >
                {EASING_OPTIONS.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            Intensity ({Math.round((activeEffect.intensity ?? 1) * 100)}%)
            <input
              aria-label={`${phase} animation intensity`}
              type="range"
              min="0.25"
              max="2"
              step="0.05"
              value={activeEffect.intensity ?? 1}
              onChange={e => patchEffect({ intensity: Number(e.currentTarget.value) || 1 })}
            />
          </label>
        </div>
      ) : null}

      {(current.in && !current.out) || (!current.in && current.out) ? (
        <button type="button" onClick={matchInOut} style={{ marginTop: 4 }}>
          {current.in ? "Mirror In → Out" : "Mirror Out → In"}
        </button>
      ) : null}
    </div>
  );
};
