import { describe, expect, it } from "vitest";
import { evaluateComposition, evaluateScene } from "./composition-evaluator";
import type { GraphicsDocument } from "./types";

const document: GraphicsDocument = {
  width: 1920,
  height: 1080,
  layers: [
    { id: "bg", type: "rectangle", x: 0, y: 0, width: 1920, height: 1080 },
    {
      id: "group",
      type: "group",
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      children: ["title"],
    },
    { id: "title", type: "text", x: 100, y: 100, width: 600, height: 100, text: "Hello", parentId: "group" },
  ],
  compositions: [{ id: "main", name: "Main", layerIds: ["bg", "group", "title"], duration: 5, loop: true }],
  timeline: {
    scenes: [{ id: "intro", name: "Intro", compositionId: "main", start: 0, duration: 10 }],
    currentSceneId: "intro",
    currentTime: 0,
    tracks: [],
  },
};

describe("composition evaluation boundary", () => {
  it("evaluates a composition into a renderer-ready snapshot", () => {
    const result = evaluateComposition(document, "main", 2.5);

    expect(result?.kind).toBe("composition");
    expect(result?.time).toBe(2.5);
    expect(result?.composition.id).toBe("main");
    expect(result?.layers.map(layer => layer.id)).toEqual(["bg", "group", "title"]);
    expect(result?.renderTree.map(node => node.layer.id)).toEqual(["bg", "group"]);
    expect(result?.renderTree[1]?.children.map(node => node.layer.id)).toEqual(["title"]);
  });

  it("clamps invalid composition times without mutating the document", () => {
    const result = evaluateComposition(document, "main", -5);
    expect(result?.time).toBe(0);
    expect(document.timeline?.currentTime).toBe(0);

    expect(evaluateComposition(document, "main", Number.NaN)?.time).toBe(0);
  });

  it("evaluates composition-local duration and looping", () => {
    expect(evaluateComposition(document, "main", 7)?.time).toBe(2);
    expect(evaluateComposition(document, "main", 5)?.time).toBe(0);
  });

  it("evaluates nested composition layers and maps their local time", () => {
    const nested: GraphicsDocument = {
      ...document,
      layers: [
        {
          id: "outer",
          type: "composition",
          compositionId: "child",
          x: 0,
          y: 0,
          width: 800,
          height: 600,
          timeOffset: 1,
        },
        { id: "child-title", type: "text", x: 10, y: 20, width: 100, height: 40, text: "Child" },
      ],
      compositions: [
        { id: "main", name: "Main", layerIds: ["outer"], duration: 10 },
        { id: "child", name: "Child", layerIds: ["child-title"], duration: 4 },
      ],
    };
    const result = evaluateComposition(nested, "main", 2);
    expect(result?.renderTree[0]?.layer.id).toBe("outer");
    expect(result?.renderTree[0]?.children[0]?.layer.id).toBe("child-title");
  });

  it("keeps nested 3D views in evaluated frame metadata", () => {
    const nested: GraphicsDocument = {
      ...document,
      layers: [
        { id: "outer", type: "composition", compositionId: "child", x: 0, y: 0, width: 800, height: 600 },
        {
          id: "view-layer",
          type: "3d-view",
          view3dId: "view",
          x: 0,
          y: 0,
          width: 300,
          height: 200,
        },
      ],
      compositions: [
        { id: "main", name: "Main", layerIds: ["outer"], duration: 10 },
        { id: "child", name: "Child", layerIds: ["view-layer"], duration: 4 },
      ],
      worlds3d: [
        {
          id: "world",
          meshes: [],
          cameras: [
            {
              id: "camera",
              position: [0, 0, 5],
              rotation: [0, 0, 0],
              projection: "perspective",
            },
          ],
        },
      ],
      views3d: [
        {
          id: "view",
          worldId: "world",
          cameraId: "camera",
          x: 0,
          y: 0,
          width: 300,
          height: 200,
        },
      ],
      timeline: {
        ...document.timeline!,
        tracks3d: [
          {
            id: "nested-view-opacity",
            targetType: "view",
            targetId: "view",
            property: "opacity",
            keyframes: [
              { id: "start", time: 0, value: 0 },
              { id: "end", time: 2, value: 1 },
            ],
          },
        ],
      },
    };
    const result = evaluateComposition(nested, "main", 2);
    expect(result?.renderTree[0]?.children[0]?.layer.id).toBe("view-layer");
    expect(result?.views3d.map(view => view.id)).toEqual(["view"]);
    expect(result?.views3d[0].opacity).toBe(1);
    expect(result?.renderTree[0]?.children[0]?.layer.opacity).toBe(1);
  });

  it("prevents recursive composition cycles", () => {
    const cyclic: GraphicsDocument = {
      ...document,
      layers: [
        { id: "a", type: "composition", compositionId: "a-comp", x: 0, y: 0, width: 100, height: 100 },
      ],
      compositions: [{ id: "a-comp", name: "A", layerIds: ["a"], duration: 1 }],
    };
    const result = evaluateComposition(cyclic, "a-comp", 0);
    expect(result?.renderTree[0]?.children).toEqual([]);
  });

  it("returns undefined for an unknown composition", () => {
    expect(evaluateComposition(document, "missing", 1)).toBeUndefined();
  });

  it("evaluates a scene using global and local time", () => {
    const result = evaluateScene(document, 3);

    expect(result?.kind).toBe("scene");
    expect(result?.globalTime).toBe(3);
    expect(result?.localTime).toBe(3);
    expect(result?.time).toBe(3);
    expect(result?.composition.id).toBe("main");
    expect(result?.scene.id).toBe("intro");
  });

  it("keeps evaluation separate from the persistent document", () => {
    const result = evaluateComposition(document, "main", 4);
    expect(result).toBeDefined();
    expect(result?.layers).not.toBe(document.layers);
    expect(result?.composition).not.toBe(document.compositions?.[0]);
    expect(result?.layers[0]).not.toBe(document.layers[0]);
  });

  it("evaluates composition-local animation tracks", () => {
    const animated = {
      ...document,
      compositions: [
        {
          id: "main",
          name: "Main",
          layerIds: ["bg", "group", "title"],
          duration: 5,
          timeline: {
            tracks: [
              {
                id: "track-x",
                targetId: "title",
                property: "x",
                keyframes: [
                  { id: "k0", time: 0, value: 10 },
                  { id: "k1", time: 4, value: 110 },
                ],
              },
              {
                id: "track-opacity",
                targetId: "title",
                property: "opacity",
                keyframes: [
                  { id: "o0", time: 0, value: 0 },
                  { id: "o1", time: 2, value: 1 },
                ],
              },
            ],
          },
        },
      ],
    };
    const result = evaluateComposition(animated, "main", 1);
    const title = result?.layers.find(layer => layer.id === "title");
    expect(title?.x).toBe(35);
    expect(title?.opacity).toBe(0.5);
  });

  it("does not mutate the document while evaluating animation", () => {
    const original = document.layers.find(layer => layer.id === "title")!;
    const animated = {
      ...document,
      compositions: [
        {
          id: "main",
          name: "Main",
          layerIds: ["title"],
          timeline: {
            tracks: [
              {
                id: "track",
                targetId: "title",
                property: "style.color",
                keyframes: [
                  { id: "a", time: 0, value: "#000000" },
                  { id: "b", time: 1, value: "#ffffff" },
                ],
              },
            ],
          },
        },
      ],
    };
    const result = evaluateComposition(animated, "main", 0.5);
    expect(result?.layers[0].style?.color).toBe("#808080ff");
    expect(original.style?.color).toBeUndefined();
  });

  it("evaluates 3D view presentation on main time and leaves world time mapping for the world", () => {
    const animated: GraphicsDocument = {
      ...document,
      layers: [
        ...document.layers,
        {
          id: "view-layer",
          type: "3d-view",
          view3dId: "view",
          x: 10,
          y: 20,
          width: 200,
          height: 100,
        },
      ],
      compositions: [
        {
          ...document.compositions![0],
          layerIds: [...document.compositions![0].layerIds, "view-layer"],
        },
      ],
      worlds3d: [
        {
          id: "world",
          meshes: [],
          cameras: [
            {
              id: "camera",
              position: [0, 0, 5],
              rotation: [0, 0, 0],
              projection: "perspective",
            },
          ],
          timeline: { tracks: [], duration: 10 },
        },
      ],
      views3d: [
        {
          id: "view",
          worldId: "world",
          cameraId: "camera",
          x: 10,
          y: 20,
          width: 200,
          height: 100,
          worldTime: { offset: 4, rate: 0.5 },
        },
      ],
      timeline: {
        ...document.timeline!,
        tracks: [
          {
            id: "view-width",
            layerId: "view",
            targetId: "view",
            property: "width",
            keyframes: [
              { id: "a", time: 0, value: 200 },
              { id: "b", time: 2, value: 400 },
            ],
          },
        ],
        tracks3d: [
          {
            id: "view-opacity",
            targetType: "view",
            targetId: "view",
            property: "opacity",
            keyframes: [
              { id: "a", time: 0, value: 1 },
              { id: "b", time: 2, value: 0 },
            ],
          },
          {
            id: "view-offset",
            targetType: "view",
            targetId: "view",
            property: "worldTimeOffset",
            keyframes: [
              { id: "a", time: 0, value: 4 },
              { id: "b", time: 2, value: 8 },
            ],
          },
        ],
      },
    };
    const result = evaluateComposition(animated, "main", 1);
    expect(result?.views3d[0]).toMatchObject({
      width: 300,
      opacity: 0.5,
      worldTime: { offset: 6, rate: 0.5 },
    });
    expect(result?.layers.find(layer => layer.id === "view-layer")).toMatchObject({
      width: 300,
      opacity: 0.5,
    });
  });
});
