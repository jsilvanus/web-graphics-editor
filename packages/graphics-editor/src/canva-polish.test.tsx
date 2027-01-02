import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  CanvasContextMenu,
  GraphicsEditor,
  ImageCropOverlay,
  ImageLayerRenderer,
  PHOTO_FRAME_PRESETS,
  TEXT_PAIRINGS,
  createPhotoFrameLayer,
  createQrLayer,
  createTextPairingLayers,
  imageLayerStyle,
  normalizeImageCrop,
  photoFrameClipPath,
  recolorSvgDataUrl,
  type GraphicsDocument,
  type Layer,
} from "./index";
import { LayerList } from "./components/LayerList";
import { LayerFrame } from "./components/canvas/LayerFrame";
import { LayerProperties } from "./components/properties/LayerProperties";
import { ImageProperties } from "./components/properties/ImageProperties";

describe("Canva-like UX polish & PII UI", () => {
  it("renders PII controls in LayerProperties, badge in LayerList, and badge on LayerFrame", () => {
    const piiLayer: Layer = {
      id: "member-photo",
      name: "Jäsenkuva",
      type: "image",
      x: 50,
      y: 60,
      width: 300,
      height: 300,
      src: "https://example.test/photo.jpg",
      personalInfo: { marked: true, category: "face", note: "Consent #12" },
    };

    const propsHtml = renderToStaticMarkup(
      <LayerProperties
        layer={piiLayer}
        assets={[]}
        aspectLock={true}
        assetPicker={false}
        onLayer={vi.fn()}
        onStyle={vi.fn()}
        onChooseAsset={vi.fn()}
        onToggleAssetPicker={vi.fn()}
        onAspectLock={vi.fn()}
        onFont={vi.fn()}
        brandColors={["#1d4ed8", "#d97706"]}
      />,
    );
    expect(propsHtml).toContain("Privacy / Personal Info");
    expect(propsHtml).toContain("Contains personal info");
    expect(propsHtml).toContain("Personal info category");
    expect(propsHtml).toContain("Consent #12");
    expect(propsHtml).toContain("PII · face");

    const listHtml = renderToStaticMarkup(
      <LayerList layers={[piiLayer]} selectedIds={new Set(["member-photo"])} onSelect={vi.fn()} />,
    );
    expect(listHtml).toContain("ge-pii-badge");
    expect(listHtml).toContain("PII");

    const frameHtml = renderToStaticMarkup(
      <LayerFrame layer={piiLayer} selected={true} multiSelected={false} onPointerDown={vi.fn()}>
        <div />
      </LayerFrame>,
    );
    expect(frameHtml).toContain('data-pii="true"');
    expect(frameHtml).toContain("ge-canvas-pii-badge");
    expect(frameHtml).toContain("PII · face");
  });

  it("renders an accessible CanvasContextMenu with all required actions", () => {
    const html = renderToStaticMarkup(
      <CanvasContextMenu
        menu={{ layerId: "title", x: 120, y: 180 }}
        locked={false}
        canToggleLock={true}
        personalInfoMarked={false}
        canPasteStyle={true}
        canGroup={true}
        canUngroup={false}
        canDelete={true}
        onClose={vi.fn()}
        onDuplicate={vi.fn()}
        onCopyStyle={vi.fn()}
        onPasteStyle={vi.fn()}
        onToggleLock={vi.fn()}
        onTogglePersonalInfo={vi.fn()}
        onBringForward={vi.fn()}
        onSendBackward={vi.fn()}
        onBringToFront={vi.fn()}
        onSendToBack={vi.fn()}
        onGroup={vi.fn()}
        onUngroup={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(html).toContain('role="menu"');
    expect(html).toContain("Duplicate");
    expect(html).toContain("Copy Style");
    expect(html).toContain("Paste Style");
    expect(html).toContain("Lock");
    expect(html).toContain("Mark as Personal Info");
    expect(html).toContain("Bring Forward");
    expect(html).toContain("Send Backward");
    expect(html).toContain("Bring to Front");
    expect(html).toContain("Send to Back");
    expect(html).toContain("Group");
    expect(html).toContain("Ungroup");
    expect(html).toContain("Delete");

    const canvasMenuHtml = renderToStaticMarkup(
      <CanvasContextMenu
        menu={{ kind: "canvas", layerId: null, x: 240, y: 200, canvasX: 500, canvasY: 400 }}
        locked={false}
        canToggleLock={true}
        personalInfoMarked={false}
        canPasteStyle={false}
        canGroup={false}
        canUngroup={false}
        canDelete={false}
        onClose={vi.fn()}
        onDuplicate={vi.fn()}
        onCopyStyle={vi.fn()}
        onPasteStyle={vi.fn()}
        onToggleLock={vi.fn()}
        onTogglePersonalInfo={vi.fn()}
        onBringForward={vi.fn()}
        onSendBackward={vi.fn()}
        onBringToFront={vi.fn()}
        onSendToBack={vi.fn()}
        onGroup={vi.fn()}
        onUngroup={vi.fn()}
        onDelete={vi.fn()}
        onAddLayer={vi.fn()}
        onTool={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onSelectAll={vi.fn()}
        zoom={1.5}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onZoomReset={vi.fn()}
        onFit={vi.fn()}
        onToggleGrid={vi.fn()}
        onToggleSafe={vi.fn()}
      />,
    );
    expect(canvasMenuHtml).toContain('aria-label="Canvas actions"');
    expect(canvasMenuHtml).toContain("Insert");
    expect(canvasMenuHtml).toContain("Draw Tools");
    expect(canvasMenuHtml).toContain("Undo");
    expect(canvasMenuHtml).toContain("Select All");
    expect(canvasMenuHtml).toContain("View &amp; Zoom (150%)");
  });

  it("supports drop-in Photo Frames and on-canvas Image Crop styles & overlay", () => {
    expect(PHOTO_FRAME_PRESETS.map(p => p.id)).toEqual(["circle", "arch", "rounded-card", "hexagon"]);
    expect(photoFrameClipPath("circle")).toContain("circle(");
    expect(photoFrameClipPath("arch")).toContain("round 50% 50% 0% 0%");
    expect(photoFrameClipPath("rounded-card")).toContain("inset(");
    expect(photoFrameClipPath("hexagon")).toContain("polygon(");

    const frameLayer = createPhotoFrameLayer("arch", { width: 1080, height: 1080 });
    expect(frameLayer.type).toBe("image");
    expect(frameLayer.photoFrame).toBe("arch");

    const placeholderHtml = renderToStaticMarkup(<ImageLayerRenderer layer={frameLayer} />);
    expect(placeholderHtml).toContain("Drop photo");
    expect(placeholderHtml).toContain("Photo frame (arch)");

    const normalized = normalizeImageCrop({ top: 60, bottom: 60, left: -10, right: 15, panX: 80, zoom: 5 });
    expect(normalized.top + normalized.bottom).toBeLessThanOrEqual(90);
    expect(normalized.left).toBe(0);
    expect(normalized.panX).toBe(50);
    expect(normalized.zoom).toBe(3);

    const croppedLayer: Layer = {
      id: "photo-1",
      type: "image",
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      src: "https://example.test/church.jpg",
      crop: { top: 10, right: 5, bottom: 10, left: 5, panX: 12, panY: -8, zoom: 1.5 },
    };
    const style = imageLayerStyle(croppedLayer);
    expect(style.clipPath).toBe("inset(10% 5% 10% 5%)");
    expect(style.transform).toBe("translate(12%, -8%) scale(1.5)");

    const cropOverlayHtml = renderToStaticMarkup(
      <ImageCropOverlay layer={croppedLayer} onChange={vi.fn()} onCommit={vi.fn()} />,
    );
    expect(cropOverlayHtml).toContain('aria-label="Image crop mode"');
    expect(cropOverlayHtml).toContain('data-crop-handle="nw"');
    expect(cropOverlayHtml).toContain('data-crop-handle="se"');
    expect(cropOverlayHtml).toContain("Done");
  });

  it("recolors inline SVG data URLs (preserving QR backgrounds) and external SVG URLs via mask-image", () => {
    const qrLayer = createQrLayer("https://riihimaenseurakunta.fi", {
      foreground: "#000000",
      background: "#ffffff",
    });
    const tinted = recolorSvgDataUrl(qrLayer.src!, "#2563eb");
    expect(tinted).not.toBeNull();
    const decoded = decodeURIComponent(tinted!.split(",")[1] ?? "");
    expect(decoded).toContain('data-qr-bg="true"');
    expect(decoded).toContain('fill="#ffffff"');
    expect(decoded).toContain('fill="#2563eb"');

    const externalSvgLayer: Layer = {
      id: "cross-icon",
      name: "Cross Symbol",
      type: "image",
      x: 0,
      y: 0,
      width: 120,
      height: 120,
      src: "https://valopankki.example/symbols/cross.svg",
      svgTint: "#7c3aed",
    };
    const html = renderToStaticMarkup(<ImageLayerRenderer layer={externalSvgLayer} />);
    expect(html).toContain('data-svg-tint="#7c3aed"');
    expect(html).toContain("background-color:#7c3aed");
    expect(html).toContain("mask-image");

    const imgPropsHtml = renderToStaticMarkup(
      <ImageProperties
        layer={qrLayer}
        assets={[]}
        onLayer={vi.fn()}
        onTogglePicker={vi.fn()}
        onChooseAsset={vi.fn()}
        pickerOpen={false}
        brandColors={["#1d4ed8", "#0f766e"]}
        onStartCrop={vi.fn()}
      />,
    );
    expect(imgPropsHtml).toContain("QR Code");
    expect(imgPropsHtml).toContain("Photo Frame");
    expect(imgPropsHtml).toContain("SVG / Icon Recolor");
    expect(imgPropsHtml).toContain("Brand icon colors");
  });

  it("creates curated Text Pairings and wires Elements rail + Toolbar controls in GraphicsEditor", () => {
    expect(TEXT_PAIRINGS.length).toBeGreaterThanOrEqual(3);
    const layers = createTextPairingLayers(
      "hymn-number-title",
      { width: 1920, height: 1080 },
      {
        id: "brand-1",
        name: "Riihimäen seurakunta",
        primaryColors: ["#0369a1"],
        fonts: [
          { name: "Playfair Display", family: "Playfair Display", style: "serif" },
          { name: "Inter", family: "Inter", style: "sans-serif" },
        ],
      },
    );
    expect(layers).toHaveLength(2);
    expect(layers[0].text).toContain("VIRSI");
    expect(layers[0].style?.color).toBe("#0369a1");
    expect(layers[1].textStyle?.fontFamily).toBe("Playfair Display");

    const doc: GraphicsDocument = {
      width: 1080,
      height: 1080,
      background: "#111827",
      layers: [],
    };
    const html = renderToStaticMarkup(<GraphicsEditor document={doc} mode="design" onChange={vi.fn()} />);
    expect(html).toContain('aria-label="Add text pairing"');
    expect(html).toContain("Event Title + Date/Time");
    expect(html).toContain("Hymn Number + Title");
    expect(html).toContain("Quote + Attribution");
  });
});
