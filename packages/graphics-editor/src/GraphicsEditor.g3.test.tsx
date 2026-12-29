import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  DOCUMENT_PRESETS,
  EventListRenderer,
  EventsPanel,
  GraphicsEditor,
  createEventListLayer,
  createEventMapLayer,
  createSieveClient,
  deserializeGraphicsDocument,
  eventServiceFields,
  eventTypographyForLayer,
  layoutEventFlow,
  pushSlidesToPiGateway,
  pushToSissi,
  requestBatchExport,
  requestPdfExport,
  requestPngExport,
  resolveViewportComposition,
  serializeGraphicsDocument,
  uploadPdfToSipsi,
  type GraphicsDocument,
  type Layer,
} from "./index";
import { CanvasLayerContent } from "./components/canvas/CanvasLayerContent";
import { LayerProperties } from "./components/properties/LayerProperties";
import { Graphics3DViewInspector } from "./components/Graphics3DViewInspector";

const SAMPLE_EVENTS = [
  {
    id: "ev-1",
    date: "2026-12-27",
    time: "10:00",
    title: "Messu",
    venue: "Keskuskirkko",
    category: "Jumalanpalvelukset",
    description: "Liturgia ja saarna.",
  },
  {
    id: "ev-2",
    date: "2026-12-28",
    time: "18:00",
    title: "Iltarukous",
    venue: "Kappeli",
    category: "Hartaus",
  },
];

describe("G3 integration wiring", () => {
  it("exports event-flow, EventListRenderer, and EventsPanel from package index", () => {
    expect(EventListRenderer).toBeTypeOf("function");
    expect(EventsPanel).toBeTypeOf("function");
    expect(layoutEventFlow).toBeTypeOf("function");
    expect(eventTypographyForLayer).toBeTypeOf("function");
    expect(createEventListLayer).toBeTypeOf("function");
    expect(createEventMapLayer).toBeTypeOf("function");
    expect(eventServiceFields).toBeTypeOf("function");
  });

  it("renders event-list layers in CanvasLayerContent using EventListRenderer", () => {
    const layer: Layer = {
      id: "newspaper-events",
      type: "event-list",
      x: 40,
      y: 80,
      width: 1200,
      height: 1600,
      columns: 4,
      columnGap: 20,
      eventItems: SAMPLE_EVENTS,
    };

    const html = renderToStaticMarkup(
      <CanvasLayerContent layer={layer} selected={false} multiSelected={false} onPointerDown={vi.fn()} />,
    );

    expect(html).toContain("wegra-event-list");
    expect(html).toContain('data-event-columns="4"');
    expect(html).toContain("Messu");
    expect(html).toContain("Iltarukous");
    expect(html).toContain("Keskuskirkko");
  });

  it("renders event-list controls in LayerProperties when an event-list layer is selected", () => {
    const layer: Layer = {
      id: "events-box",
      type: "event-list",
      x: 0,
      y: 0,
      width: 900,
      height: 1200,
      columns: 3,
      columnGap: 18,
      linkedNextLayerId: "events-box-2",
      eventItems: [...SAMPLE_EVENTS, { id: "ev-3", date: "2026-12-29", title: "Piiri", excluded: true }],
    };

    const html = renderToStaticMarkup(
      <LayerProperties
        layer={layer}
        assets={[]}
        aspectLock={true}
        assetPicker={false}
        onLayer={vi.fn()}
        onStyle={vi.fn()}
        onChooseAsset={vi.fn()}
        onToggleAssetPicker={vi.fn()}
        onAspectLock={vi.fn()}
        onFont={vi.fn()}
      />,
    );

    expect(html).toContain("Event list");
    expect(html).toContain("Event columns");
    expect(html).toContain("Column gap");
    expect(html).toContain("Linked next layer ID");
    expect(html).toContain("events-box-2");
    expect(html).toContain("2 visible / 3 total");
  });

  it("consolidates 3D view visibility, time mapping, rendering, and edit actions", () => {
    const html = renderToStaticMarkup(
      <Graphics3DViewInspector
        view={{
          id: "view",
          worldId: "world",
          cameraId: "camera",
          x: 0,
          y: 0,
          width: 800,
          height: 450,
          visibility: { mode: "include", objects: ["mesh"] },
        }}
        worlds={[
          {
            id: "world",
            meshes: [
              {
                id: "mesh",
                name: "Hero",
                geometry: { vertices: [], indices: [] },
                transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
              },
            ],
            cameras: [
              {
                id: "camera",
                position: [0, 0, 5],
                rotation: [0, 0, 0],
                projection: "perspective",
              },
            ],
          },
        ]}
        onChange={vi.fn()}
        onEditWorldAnimation={vi.fn()}
      />,
    );
    expect(html).toContain("Object visibility");
    expect(html).toContain("Hero");
    expect(html).toContain("World Time");
    expect(html).toContain("Render quality");
    expect(html).toContain("Edit 3D World");
    expect(html).toContain("Edit World Animation");
  });

  it("wires the Events left-rail tab and renders event-list layers in GraphicsEditor", () => {
    const doc: GraphicsDocument = {
      width: 2400,
      height: 3449,
      background: "#ffffff",
      layers: [
        {
          id: "monthly-events",
          type: "event-list",
          x: 60,
          y: 220,
          width: 2280,
          height: 3000,
          columns: 4,
          columnGap: 24,
          eventItems: SAMPLE_EVENTS,
        },
      ],
      print: { unit: "mm", dpi: 200, bleedMm: 0, marginMm: 12, colorProfile: "cmyk" },
    };

    const sieveClient = createSieveClient({ baseUrl: "https://sieve.example.test" });
    const html = renderToStaticMarkup(
      <GraphicsEditor document={doc} mode="design" sieveClient={sieveClient} onChange={vi.fn()} />,
    );

    expect(html).toContain('aria-label="Events"');
    expect(html).toContain("wegra-event-list");
    expect(html).toContain("Messu");
  });

  it("maintains cross-format export parity across all 6 output categories", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/render")) {
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      if (url.endsWith("/pdf")) {
        return new Response(new Uint8Array([37, 80, 68, 70, 45]), {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        });
      }
      if (url.includes("/api/v1/canva/push")) {
        return new Response(JSON.stringify({ taskId: "task-1", status: "queued" }), { status: 200 });
      }
      if (url.includes("/api/v1/screens/screen-1")) {
        return new Response(JSON.stringify({ ok: true, id: "slide-1" }), { status: 200 });
      }
      if (url.includes("/api/v1")) {
        return new Response(JSON.stringify({ id: "leaflet-1", url: "https://sipsi.example.test/1" }), {
          status: 201,
        });
      }
      throw new Error(`Unexpected fetch ${url} (${init?.method ?? "GET"})`);
    }) as typeof fetch;

    const igSquare = DOCUMENT_PRESETS.find(p => p.id === "instagram-feed-square")!;
    const igStory = DOCUMENT_PRESETS.find(p => p.id === "social-story-reel")!;
    const newspaperPreset = DOCUMENT_PRESETS.find(p => p.category === "newspaper")!;

    // 1. Social Media (multi-platform viewport batch export)
    const socialDoc: GraphicsDocument = {
      width: igSquare.width,
      height: igSquare.height,
      background: "#123456",
      layers: [{ id: "headline", type: "text", x: 100, y: 100, width: 880, height: 120, text: "Tervetuloa" }],
      compositions: [{ id: "main", name: "Main", layerIds: ["headline"] }],
      viewports: [
        {
          id: "vp-square",
          name: igSquare.name,
          width: igSquare.width,
          height: igSquare.height,
          category: "social",
          compositionIds: ["main"],
        },
        {
          id: "vp-story",
          name: igStory.name,
          width: igStory.width,
          height: igStory.height,
          category: "social",
          compositionIds: ["main"],
        },
      ],
    };
    const resolvedStory = resolveViewportComposition(socialDoc, "vp-story");
    expect(resolvedStory?.viewport?.width).toBe(1080);
    expect(resolvedStory?.viewport?.height).toBe(1920);
    const batch = await requestBatchExport(
      "https://render.example.test",
      {
        document: socialDoc,
        target: "viewports",
        viewportIds: ["vp-square", "vp-story"],
      },
      { fetch: fetchMock },
    );
    expect(batch).toHaveLength(2);

    // 2. Church Projector (multi-slide deck + PiGateway push)
    const projectorDoc: GraphicsDocument = {
      width: 1920,
      height: 1080,
      layers: [],
      pages: [
        { id: "s1", name: "Intro", kind: "slide", layers: [] },
        { id: "s2", name: "Hymn", kind: "slide", layers: [] },
      ],
    };
    const slidePngs = await requestBatchExport(
      "https://render.example.test",
      { document: projectorDoc, target: "pages" },
      { fetch: fetchMock },
    );
    expect(slidePngs).toHaveLength(2);
    const piResult = await pushSlidesToPiGateway(
      "https://pigateway.example.test",
      {
        slides: slidePngs.map(item => ({
          name: item.name,
          fileName: item.filename,
          blob: item.blob,
        })),
      },
      { fetch: fetchMock, token: "tok" },
    );
    expect(piResult.taskId).toBe("task-1");

    // 3. Internal Presentation (deck PDF)
    const deckPdf = await requestPdfExport(
      "https://render.example.test",
      { document: projectorDoc },
      { fetch: fetchMock },
    );
    expect(deckPdf.size).toBeGreaterThan(0);

    // 4. Infoscreen (SiSSi PNG render + push)
    const signagePng = await requestPngExport(
      "https://render.example.test",
      { document: { width: 1920, height: 1080, layers: [] } },
      { fetch: fetchMock },
    );
    expect(signagePng.size).toBeGreaterThan(0);
    const sissiRes = await pushToSissi(
      "https://sissi.example.test",
      { screenId: "screen-1", url: "https://cdn.example.test/slide.png", heading: "Info" },
      { fetch: fetchMock, token: "tok" },
    );
    expect(sissiRes).toBeTruthy();

    // 5. Leaflet / Poster (print PDF + SiPSi publish)
    const leafletDoc: GraphicsDocument = {
      width: 1748,
      height: 2480,
      layers: [],
      pages: [
        { id: "p1", name: "Front", kind: "page", layers: [] },
        { id: "p2", name: "Back", kind: "page", layers: [] },
      ],
      print: { unit: "mm", dpi: 300, bleedMm: 3, marginMm: 10, fold: "bifold" },
    };
    const leafletPdf = await requestPdfExport(
      "https://render.example.test",
      { document: leafletDoc },
      { fetch: fetchMock },
    );
    const sipsiRes = await uploadPdfToSipsi(
      "https://sipsi.example.test",
      { title: "Leaflet", file: leafletPdf },
      { fetch: fetchMock, token: "tok" },
    );
    expect(sipsiRes.id).toBe("leaflet-1");

    // 6. Monthly 1-Page Newspaper (event-list serialization + print PDF)
    const newspaperDoc: GraphicsDocument = {
      width: newspaperPreset.width,
      height: newspaperPreset.height,
      layers: [
        {
          id: "events",
          type: "event-list",
          x: 60,
          y: 200,
          width: newspaperPreset.width - 120,
          height: newspaperPreset.height - 300,
          columns: 4,
          columnGap: 20,
          eventItems: SAMPLE_EVENTS,
        },
      ],
      print: newspaperPreset.print,
    };
    const roundTripped = deserializeGraphicsDocument(serializeGraphicsDocument(newspaperDoc));
    expect(roundTripped.layers[0]?.type).toBe("event-list");
    expect(roundTripped.layers[0]?.eventItems).toHaveLength(2);
    const newspaperPdf = await requestPdfExport(
      "https://render.example.test",
      { document: roundTripped },
      { fetch: fetchMock },
    );
    expect(newspaperPdf.size).toBeGreaterThan(0);
  });
});
