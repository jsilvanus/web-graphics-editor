import { describe, expect, it } from "vitest";
import { REDACTED_PERSONAL_INFO, isPersonalInfoLayer, redactDocumentForAi, redactLayerForAi } from "./pii";
import type { GraphicsDocument, Layer } from "./types";

describe("Personal Information (PII) marking & redaction", () => {
  it("identifies marked personal info layers", () => {
    const marked: Layer = {
      id: "l1",
      type: "text",
      x: 10,
      y: 20,
      width: 200,
      height: 50,
      personalInfo: { marked: true, category: "name" },
    };
    const unmarked: Layer = {
      id: "l2",
      type: "text",
      x: 10,
      y: 20,
      width: 200,
      height: 50,
      personalInfo: { marked: false, category: "name" },
    };
    const plain: Layer = { id: "l3", type: "rectangle", x: 0, y: 0, width: 100, height: 100 };

    expect(isPersonalInfoLayer(marked)).toBe(true);
    expect(isPersonalInfoLayer(unmarked)).toBe(false);
    expect(isPersonalInfoLayer(plain)).toBe(false);
    expect(isPersonalInfoLayer(null)).toBe(false);
    expect(isPersonalInfoLayer(undefined)).toBe(false);
  });

  it("redacts text, runs, name, src, assetId, eventItems, and qrText while preserving geometry and personalInfo", () => {
    const piiText = {
      id: "pastor-name",
      name: "Matti Meikäläinen",
      type: "text" as const,
      x: 120,
      y: 340,
      width: 480,
      height: 80,
      rotation: 5,
      zIndex: 4,
      locked: true,
      text: "Pastori Matti Meikäläinen, puh. 040 123 4567",
      textRuns: [{ text: "Pastori Matti Meikäläinen", fontWeight: 700 }],
      runs: [{ text: "Legacy run" }],
      personalInfo: { marked: true, category: "contact" as const, note: "Phone number" },
    } as Layer & { runs?: unknown[] };

    const redacted = redactLayerForAi(piiText);

    expect(redacted.id).toBe("pastor-name");
    expect(redacted.type).toBe("text");
    expect(redacted.x).toBe(120);
    expect(redacted.y).toBe(340);
    expect(redacted.width).toBe(480);
    expect(redacted.height).toBe(80);
    expect(redacted.rotation).toBe(5);
    expect(redacted.zIndex).toBe(4);
    expect(redacted.locked).toBe(true);
    expect(redacted.personalInfo).toEqual({ marked: true, category: "contact", note: "Phone number" });

    expect(redacted.text).toBe(REDACTED_PERSONAL_INFO);
    expect(redacted.name).toBe(REDACTED_PERSONAL_INFO);
    expect(redacted.textRuns).toBeUndefined();
    expect((redacted as unknown as Record<string, unknown>).runs).toBeUndefined();

    // Original layer is never mutated
    expect(piiText.text).toContain("Matti Meikäläinen");
  });

  it("redacts image, QR, event-list layers, pages, and referenced PII assets across a document", () => {
    const doc: GraphicsDocument = {
      width: 1080,
      height: 1080,
      layers: [
        {
          id: "public-title",
          name: "Public Heading",
          type: "text",
          x: 40,
          y: 40,
          width: 1000,
          height: 100,
          text: "Tervetuloa messuun",
        },
        {
          id: "child-photo",
          name: "Lapsen kuva",
          type: "image",
          x: 100,
          y: 200,
          width: 400,
          height: 400,
          rotation: -3,
          zIndex: 2,
          locked: false,
          src: "https://valopankki.example/private/child-face.jpg",
          assetId: "asset-child-1",
          qrText: "mailto:secret@example.com",
          personalInfo: { marked: true, category: "face" },
        },
        {
          id: "private-events",
          name: "Kotikäynnit",
          type: "event-list",
          x: 520,
          y: 200,
          width: 480,
          height: 600,
          eventItems: [{ id: "e1", date: "2026-12-27", title: "Kotikäynti Virtanen" }],
          personalInfo: { marked: true, category: "other" },
        },
      ],
      pages: [
        {
          id: "p2",
          name: "Page 2",
          layers: [
            {
              id: "page-contact",
              name: "Sähköposti",
              type: "text",
              x: 50,
              y: 50,
              width: 300,
              height: 40,
              text: "anna.esimerkki@evl.fi",
              personalInfo: { marked: true, category: "contact" },
            },
          ],
        },
      ],
      assets: [
        {
          id: "asset-child-1",
          name: "child-face.jpg",
          url: "https://valopankki.example/private/child-face.jpg",
          type: "image",
        },
        {
          id: "asset-logo",
          name: "parish-logo.svg",
          url: "https://valopankki.example/public/logo.svg",
          type: "image",
        },
      ],
    };

    const safe = redactDocumentForAi(doc);
    const serialized = JSON.stringify(safe);

    // Zero PII content anywhere in serialized document
    expect(serialized).not.toContain("child-face.jpg");
    expect(serialized).not.toContain("Lapsen kuva");
    expect(serialized).not.toContain("secret@example.com");
    expect(serialized).not.toContain("Virtanen");
    expect(serialized).not.toContain("anna.esimerkki@evl.fi");

    // Non-PII content preserved
    expect(safe.layers[0].text).toBe("Tervetuloa messuun");
    expect(safe.assets?.find(a => a.id === "asset-logo")?.url).toBe(
      "https://valopankki.example/public/logo.svg",
    );

    // PII layer geometry preserved for AI layout tools
    const redactedPhoto = safe.layers[1];
    expect(redactedPhoto.id).toBe("child-photo");
    expect(redactedPhoto.x).toBe(100);
    expect(redactedPhoto.y).toBe(200);
    expect(redactedPhoto.width).toBe(400);
    expect(redactedPhoto.height).toBe(400);
    expect(redactedPhoto.rotation).toBe(-3);
    expect(redactedPhoto.zIndex).toBe(2);
    expect(redactedPhoto.src).toBe(REDACTED_PERSONAL_INFO);
    expect(redactedPhoto.assetId).toBeUndefined();
    expect(redactedPhoto.qrText).toBeUndefined();
    expect(redactedPhoto.personalInfo).toEqual({ marked: true, category: "face" });

    // Event items stripped
    expect(safe.layers[2].eventItems).toBeUndefined();

    // Page layer redacted
    expect(safe.pages?.[0].layers[0].text).toBe(REDACTED_PERSONAL_INFO);
  });
});
