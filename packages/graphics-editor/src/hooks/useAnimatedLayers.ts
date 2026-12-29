import { useMemo } from "react";
import { evaluateSceneTimelineLayers } from "../layer-animations";
import type { GraphicsDocument, SceneTimeline } from "../types";

export function useAnimatedLayers(document: GraphicsDocument, timeline: SceneTimeline) {
  return useMemo(() => evaluateSceneTimelineLayers(document, timeline), [document.layers, timeline]);
}
