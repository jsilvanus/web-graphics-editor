import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  BASIC_ANIMATION_PRESETS,
  createLayerAnimationEffect,
  documentAnimationDuration,
  evaluateLayerAnimations,
  evaluateSceneTimelineLayers,
  hasDocumentAnimations,
} from "./layer-animations";
import { evaluateDocumentAtTime } from "./composition-evaluator";
import { AnimationProperties } from "./components/properties/AnimationProperties";
import { SceneTimelinePanel } from "./components/SceneTimeline";
import { createClip, moveClip, reorderScene, resizeClip } from "./timeline";
import type { GraphicsDocument, Layer, SceneTimeline } from "./types";

const baseLayer = (overrides: Partial<Layer> = {}): Layer => ({
  id: "title",
  type: "text",
  x: 200,
  y: 120,
  width: 320,
  height: 80,
  rotation: 0,
  opacity: 1,
  text: "Hello",
  ...overrides,
});

describe("2D basic animations (in, out, loop)", () => {
  it("provides at least 10 distinct basic animations", () => {
    expect(BASIC_ANIMATION_PRESETS.length).toBeGreaterThanOrEqual(10);
    const ids = new Set(BASIC_ANIMATION_PRESETS.map(p => p.id));
    expect(ids.size).toBe(BASIC_ANIMATION_PRESETS.length);
  });

  it("evaluates every basic animation preset cleanly for In, Out, and Loop", () => {
    for (const def of BASIC_ANIMATION_PRESETS) {
      const inLayer = baseLayer({
        animations: { in: createLayerAnimationEffect(def.id, "in") },
      });
      const atStart = evaluateLayerAnimations(inLayer, 0, 0, 5);
      const atRest = evaluateLayerAnimations(inLayer, 2, 0, 5);
      expect(atRest.x).toBeCloseTo(200);
      expect(atRest.y).toBeCloseTo(120);
      expect(atRest.opacity).toBeCloseTo(1);
      const inDiffers =
        Math.abs((atStart.opacity ?? 1) - 1) > 0.05 ||
        Math.abs(atStart.x - 200) > 1 ||
        Math.abs(atStart.y - 120) > 1 ||
        Math.abs((atStart.scaleX ?? 1) - 1) > 0.05 ||
        Math.abs((atStart.rotation ?? 0) - 0) > 1 ||
        Boolean(atStart.style?.filter) ||
        Boolean(atStart.style?.["clip-path"]);
      expect(inDiffers, `In preset "${def.id}" should modify the layer at start`).toBe(true);

      const outLayer = baseLayer({
        animations: { out: createLayerAnimationEffect(def.id, "out") },
      });
      const beforeOut = evaluateLayerAnimations(outLayer, 1, 0, 5);
      const atEnd = evaluateLayerAnimations(outLayer, 5, 0, 5);
      expect(beforeOut.opacity).toBeCloseTo(1);
      const outDiffers =
        Math.abs((atEnd.opacity ?? 1) - 1) > 0.05 ||
        Math.abs(atEnd.x - 200) > 1 ||
        Math.abs(atEnd.y - 120) > 1 ||
        Math.abs((atEnd.scaleX ?? 1) - 1) > 0.05 ||
        Math.abs((atEnd.rotation ?? 0) - 0) > 1 ||
        Boolean(atEnd.style?.filter) ||
        Boolean(atEnd.style?.["clip-path"]);
      expect(outDiffers, `Out preset "${def.id}" should modify the layer at end`).toBe(true);

      const loopLayer = baseLayer({
        animations: { loop: createLayerAnimationEffect(def.id, "loop") },
      });
      const samples = [0.125, 0.25, 0.5].map(f =>
        evaluateLayerAnimations(loopLayer, f * def.defaultLoopDuration, 0, 5),
      );
      const loopDiffers = samples.some(
        sample =>
          Math.abs((sample.opacity ?? 1) - 1) > 0.01 ||
          Math.abs(sample.x - 200) > 0.5 ||
          Math.abs(sample.y - 120) > 0.5 ||
          Math.abs((sample.scaleX ?? 1) - 1) > 0.01 ||
          Math.abs((sample.rotation ?? 0) - 0) > 0.5 ||
          Boolean(sample.style?.filter) ||
          Boolean(sample.style?.["clip-path"]),
      );
      expect(loopDiffers, `Loop preset "${def.id}" should animate over its cycle`).toBe(true);
    }
  });

  it("anchors In and Out animations to a layer clip as the clip moves and resizes", () => {
    const clip = createClip("title", 2, 4); // active [2s, 6s)
    const layer = baseLayer({
      style: { opacity: "0.8" },
      animations: {
        in: { preset: "fade", duration: 1, easing: "linear" },
        out: { preset: "slide-right", duration: 1, easing: "linear" },
      },
    });
    const timeline: SceneTimeline = {
      scenes: [{ id: "s1", name: "Scene 1", start: 0, duration: 10 }],
      currentSceneId: "s1",
      currentTime: 0,
      tracks: [],
      clips: [clip],
    };
    const doc: GraphicsDocument = { width: 1920, height: 1080, layers: [layer], timeline };

    const before = evaluateSceneTimelineLayers(doc, timeline, 1.5)[0];
    expect(before.opacity).toBe(0);
    expect(before.style?.opacity).toBeUndefined();

    const midIn = evaluateSceneTimelineLayers(doc, timeline, 2.5)[0];
    expect(midIn.opacity).toBeCloseTo(0.4, 2);

    const mid = evaluateSceneTimelineLayers(doc, timeline, 4)[0];
    expect(mid.opacity).toBeCloseTo(0.8, 2);
    expect(mid.x).toBeCloseTo(200, 1);

    const midOut = evaluateSceneTimelineLayers(doc, timeline, 5.5)[0];
    expect(midOut.x).toBeGreaterThan(250);
    expect(midOut.opacity).toBeLessThan(0.6);

    const moved = resizeClip(moveClip(timeline, clip.id, 4), clip.id, 4, 3);
    const movedMidIn = evaluateSceneTimelineLayers(doc, moved, 4.5)[0];
    expect(movedMidIn.opacity).toBeCloseTo(0.4, 2);
    const movedMidOut = evaluateSceneTimelineLayers(doc, moved, 6.5)[0];
    expect(movedMidOut.x).toBeGreaterThan(250);
  });

  it("evaluates root SceneTimeline documents cleanly via evaluateDocumentAtTime", () => {
    const doc: GraphicsDocument = {
      width: 1280,
      height: 720,
      layers: [
        baseLayer({
          animations: {
            in: { preset: "zoom-in", duration: 1, easing: "linear" },
            out: { preset: "fade", duration: 1, easing: "linear" },
          },
        }),
      ],
      timeline: {
        scenes: [{ id: "s1", name: "Intro", start: 0, duration: 4 }],
        currentSceneId: "s1",
        currentTime: 0,
        tracks: [
          {
            id: "tr-x",
            targetId: "title",
            layerId: "title",
            property: "x",
            keyframes: [
              { id: "k0", time: 0, value: 100 },
              { id: "k1", time: 4, value: 500 },
            ],
          },
        ],
        clips: [],
      },
    };

    expect(hasDocumentAnimations(doc)).toBe(true);
    expect(documentAnimationDuration(doc)).toBe(4);

    const frameStart = evaluateDocumentAtTime(doc, 0).layers[0];
    expect(frameStart.x).toBeCloseTo(100);
    expect(frameStart.opacity).toBeCloseTo(0);
    expect(frameStart.scaleX).toBeLessThan(0.5);

    const frameMid = evaluateDocumentAtTime(doc, 2).layers[0];
    expect(frameMid.x).toBeCloseTo(300);
    expect(frameMid.opacity).toBeCloseTo(1);
    expect(frameMid.scaleX).toBeCloseTo(1);

    const frameNearEnd = evaluateDocumentAtTime(doc, 3.5).layers[0];
    expect(frameNearEnd.opacity).toBeCloseTo(0.5);
  });

  it("evaluates tracks3d views3d on root SceneTimeline documents in evaluateDocumentAtTime", () => {
    const doc: GraphicsDocument = {
      width: 1280,
      height: 720,
      layers: [
        {
          id: "layer-3d",
          type: "3d-view",
          view3dId: "view-1",
          x: 0,
          y: 0,
          width: 640,
          height: 360,
          opacity: 1,
        },
      ],
      views3d: [
        {
          id: "view-1",
          worldId: "world-1",
          cameraId: "cam-1",
          x: 0,
          y: 0,
          width: 640,
          height: 360,
          opacity: 1,
        },
      ],
      timeline: {
        scenes: [{ id: "s1", name: "Main", start: 0, duration: 4 }],
        currentSceneId: "s1",
        currentTime: 0,
        tracks: [],
        tracks3d: [
          {
            id: "tr-v-op",
            targetType: "view",
            targetId: "view-1",
            property: "opacity",
            keyframes: [
              { id: "k0", time: 0, value: 0 },
              { id: "k1", time: 2, value: 1 },
            ],
          },
        ],
      },
    };
    const atOne = evaluateDocumentAtTime(doc, 1);
    expect(atOne.views3d?.[0].opacity).toBeCloseTo(0.5);
    expect(atOne.layers[0].opacity).toBeCloseTo(0.5);
  });

  it("reorders scenes cleanly and normalizes start times", () => {
    const timeline: SceneTimeline = {
      scenes: [
        { id: "a", name: "A", start: 0, duration: 2 },
        { id: "b", name: "B", start: 2, duration: 5 },
        { id: "c", name: "C", start: 7, duration: 3 },
      ],
      currentSceneId: "a",
      currentTime: 0,
      tracks: [],
    };
    const reordered = reorderScene(timeline, 0, 2);
    expect(reordered.scenes.map(s => [s.id, s.start, s.duration])).toEqual([
      ["b", 0, 5],
      ["c", 5, 3],
      ["a", 8, 2],
    ]);
  });

  it("renders AnimationProperties and draggable SceneTimelinePanel controls", () => {
    const layer = baseLayer({
      animations: {
        in: { preset: "slide-up", duration: 0.6, easing: "ease-out" },
        out: { preset: "zoom-out", duration: 0.5, easing: "ease-in" },
        loop: { preset: "float", duration: 2.0 },
      },
    });
    const animHtml = renderToStaticMarkup(
      <AnimationProperties layer={layer} onAnimation={vi.fn()} onAnimations={vi.fn()} onPreview={vi.fn()} />,
    );
    expect(animHtml).toContain("In");
    expect(animHtml).toContain("Out");
    expect(animHtml).toContain("Loop");
    for (const preset of BASIC_ANIMATION_PRESETS) {
      expect(animHtml).toContain(preset.label);
    }

    const timeline: SceneTimeline = {
      scenes: [
        { id: "s1", name: "Intro", start: 0, duration: 4 },
        { id: "s2", name: "Outro", start: 4, duration: 4 },
      ],
      currentSceneId: "s1",
      currentTime: 1,
      tracks: [],
      clips: [{ id: "c1", layerId: "title", start: 1, duration: 5 }],
    };
    const timelineHtml = renderToStaticMarkup(
      <SceneTimelinePanel
        timeline={timeline}
        layers={[layer]}
        playing={false}
        onTogglePlay={vi.fn()}
        onChange={vi.fn()}
        onSeek={vi.fn()}
      />,
    );
    expect(timelineHtml).toContain("Move clip for Hello");
    expect(timelineHtml).toContain("Trim clip start for Hello");
    expect(timelineHtml).toContain("Trim clip end for Hello");
    expect(timelineHtml).toContain("ge-clip-in-zone");
    expect(timelineHtml).toContain("ge-clip-out-zone");
    expect(timelineHtml).toContain("Resize scene Intro");
    expect(timelineHtml).toContain("Timeline snap");
    expect(timelineHtml).toContain("Timeline zoom");
  });
});
