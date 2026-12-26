import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  GraphicsEditor,
  PageStrip,
  PrintGuidesOverlay,
  PresentationViewer,
  ViewportSwitcher,
  TemplateLockBanner,
  addPage,
  activePageLayers,
  mmToPx,
  requestPdfExport,
  reflowDocumentViewports,
  isLayerTemplateLocked,
  createSipsiClient,
  createSieveClient,
  createAnnoClient,
  type GraphicsDocument,
} from "./index";

describe("G2 integration wiring", () => {
  it("exports Wave 3 modules and studio components from package index", () => {
    expect(PageStrip).toBeTypeOf("function");
    expect(PrintGuidesOverlay).toBeTypeOf("function");
    expect(PresentationViewer).toBeTypeOf("function");
    expect(ViewportSwitcher).toBeTypeOf("function");
    expect(TemplateLockBanner).toBeTypeOf("function");
    expect(addPage).toBeTypeOf("function");
    expect(activePageLayers).toBeTypeOf("function");
    expect(mmToPx).toBeTypeOf("function");
    expect(requestPdfExport).toBeTypeOf("function");
    expect(reflowDocumentViewports).toBeTypeOf("function");
    expect(isLayerTemplateLocked).toBeTypeOf("function");
    expect(createSipsiClient).toBeTypeOf("function");
    expect(createSieveClient).toBeTypeOf("function");
    expect(createAnnoClient).toBeTypeOf("function");
  });

  it("wires PageStrip, Present trigger, and projector safe guides in slides mode", () => {
    const doc: GraphicsDocument = {
      width: 1920,
      height: 1080,
      background: "#111",
      layers: [],
      pages: [
        {
          id: "slide-1",
          name: "Opening",
          kind: "slide",
          speakerNotes: "Welcome everyone",
          layers: [
            {
              id: "heading",
              type: "text",
              x: 100,
              y: 100,
              width: 800,
              height: 120,
              text: "Sunday Service",
            },
          ],
        },
        {
          id: "slide-2",
          name: "Hymn",
          kind: "slide",
          layers: [],
        },
      ],
    };

    const html = renderToStaticMarkup(<GraphicsEditor document={doc} mode="slides" onChange={vi.fn()} />);
    expect(html).toContain("ge-page-strip");
    expect(html).toContain("Opening");
    expect(html).toContain("Hymn");
    expect(html).toContain("Present");
    expect(html).toContain('data-guide="projector-safe"');
    expect(html).toContain("Sunday Service");
    expect(html).toContain("Platforms");
  });

  it("wires PrintGuidesOverlay when document.print is configured", () => {
    const doc: GraphicsDocument = {
      width: 1748,
      height: 2480,
      background: "#fff",
      layers: [],
      print: { unit: "mm", dpi: 300, bleedMm: 3, marginMm: 10, fold: "bifold" },
    };

    const html = renderToStaticMarkup(<GraphicsEditor document={doc} mode="design" onChange={vi.fn()} />);
    expect(html).toContain('data-guide="bleed"');
    expect(html).toContain('data-guide="trim"');
    expect(html).toContain('data-guide="safe"');
    expect(html).toContain('data-guide="fold"');
  });

  it("wires TemplateLockBanner in template-fill mode", () => {
    const doc: GraphicsDocument = {
      width: 1080,
      height: 1080,
      background: "#fff",
      layers: [
        {
          id: "brand-logo",
          type: "rectangle",
          x: 20,
          y: 20,
          width: 100,
          height: 100,
          locked: true,
        },
        {
          id: "headline",
          type: "text",
          x: 100,
          y: 200,
          width: 800,
          height: 120,
          text: "Editable",
        },
      ],
    };

    const html = renderToStaticMarkup(
      <GraphicsEditor document={doc} mode="template-fill" onChange={vi.fn()} />,
    );
    expect(html).toContain("Protected template");
    expect(html).toContain("1 protected layer");
  });
});
