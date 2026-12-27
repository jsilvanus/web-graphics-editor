import type { MediaLibraryBrandKit } from "../../media-library";
import type { Layer } from "../../types";

export type TextPairingId =
  | "event-title-datetime"
  | "hymn-number-title"
  | "quote-attribution"
  | "heading-body";

export interface TextPairingDefinition {
  id: TextPairingId;
  label: string;
  previewPrimary: string;
  previewSecondary: string;
}

export const TEXT_PAIRINGS: readonly TextPairingDefinition[] = [
  {
    id: "event-title-datetime",
    label: "Event Title + Date/Time",
    previewPrimary: "Kevätkonsertti",
    previewSecondary: "Su 17.5. klo 18 · Keskuskirkko",
  },
  {
    id: "hymn-number-title",
    label: "Hymn Number + Title",
    previewPrimary: "VIRSI 517",
    previewSecondary: "Herra, kädelläsi",
  },
  {
    id: "quote-attribution",
    label: "Quote + Attribution",
    previewPrimary: "”Rakkaus on kärsivällinen ja lempeä.”",
    previewSecondary: "— 1. Kor. 13:4",
  },
  {
    id: "heading-body",
    label: "Heading + Body",
    previewPrimary: "Tervetuloa mukaan",
    previewSecondary: "Kaikille avoin tilaisuus seurakuntatalolla.",
  },
];

export function createTextPairingLayers(
  pairingId: TextPairingId,
  canvasSize: { width: number; height: number },
  brandKit?: MediaLibraryBrandKit | null,
): Layer[] {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const headingFont = brandKit?.fonts[0]?.family ?? "Georgia, serif";
  const bodyFont = brandKit?.fonts[1]?.family ?? brandKit?.fonts[0]?.family ?? "Arial, sans-serif";
  const accentColor = brandKit?.primaryColors[0] ?? "#38bdf8";
  const primaryColor = "#ffffff";
  const mutedColor = "#e2e8f0";

  const width = Math.round(Math.min(1100, Math.max(360, canvasSize.width * 0.72)));
  const x = Math.round((canvasSize.width - width) / 2);
  const centerY = Math.round(canvasSize.height * 0.4);
  const scale = Math.max(0.55, Math.min(1.2, canvasSize.width / 1200));

  switch (pairingId) {
    case "event-title-datetime": {
      const titleH = Math.round(110 * scale);
      const subH = Math.round(64 * scale);
      return [
        {
          id: `pairing-title-${stamp}`,
          name: "Event Title",
          type: "text",
          x,
          y: centerY - titleH,
          width,
          height: titleH,
          text: "Kevätkonsertti",
          textStyle: {
            fontFamily: headingFont,
            fontSize: Math.round(68 * scale),
            fontWeight: 700,
            textAlign: "center",
          },
          style: {
            "font-family": headingFont,
            "font-size": `${Math.round(68 * scale)}px`,
            "font-weight": 700,
            "text-align": "center",
            color: primaryColor,
          },
        },
        {
          id: `pairing-datetime-${stamp}`,
          name: "Event Date & Time",
          type: "text",
          x,
          y: centerY + Math.round(12 * scale),
          width,
          height: subH,
          text: "Su 17.5. klo 18 · Keskuskirkko",
          textStyle: {
            fontFamily: bodyFont,
            fontSize: Math.round(32 * scale),
            fontWeight: 500,
            textAlign: "center",
          },
          style: {
            "font-family": bodyFont,
            "font-size": `${Math.round(32 * scale)}px`,
            "font-weight": 500,
            "text-align": "center",
            color: accentColor,
          },
        },
      ];
    }

    case "hymn-number-title": {
      const numH = Math.round(56 * scale);
      const titleH = Math.round(110 * scale);
      return [
        {
          id: `pairing-hymn-num-${stamp}`,
          name: "Hymn Number",
          type: "text",
          x,
          y: centerY - numH - Math.round(12 * scale),
          width,
          height: numH,
          text: "VIRSI 517",
          textStyle: {
            fontFamily: bodyFont,
            fontSize: Math.round(30 * scale),
            fontWeight: 700,
            letterSpacing: "0.14em",
            textAlign: "center",
          },
          style: {
            "font-family": bodyFont,
            "font-size": `${Math.round(30 * scale)}px`,
            "font-weight": 700,
            "letter-spacing": "0.14em",
            "text-align": "center",
            color: accentColor,
          },
        },
        {
          id: `pairing-hymn-title-${stamp}`,
          name: "Hymn Title",
          type: "text",
          x,
          y: centerY,
          width,
          height: titleH,
          text: "Herra, kädelläsi",
          textStyle: {
            fontFamily: headingFont,
            fontSize: Math.round(64 * scale),
            fontWeight: 700,
            textAlign: "center",
          },
          style: {
            "font-family": headingFont,
            "font-size": `${Math.round(64 * scale)}px`,
            "font-weight": 700,
            "text-align": "center",
            color: primaryColor,
          },
        },
      ];
    }

    case "quote-attribution": {
      const quoteH = Math.round(140 * scale);
      const attrH = Math.round(54 * scale);
      return [
        {
          id: `pairing-quote-${stamp}`,
          name: "Quote",
          type: "text",
          x,
          y: centerY - Math.round(quoteH * 0.7),
          width,
          height: quoteH,
          text: "”Rakkaus on kärsivällinen, rakkaus on lempeä.”",
          textStyle: {
            fontFamily: headingFont,
            fontSize: Math.round(48 * scale),
            fontWeight: 500,
            fontStyle: "italic",
            textAlign: "center",
          },
          style: {
            "font-family": headingFont,
            "font-size": `${Math.round(48 * scale)}px`,
            "font-weight": 500,
            "font-style": "italic",
            "text-align": "center",
            color: primaryColor,
          },
        },
        {
          id: `pairing-attribution-${stamp}`,
          name: "Attribution",
          type: "text",
          x,
          y: centerY + Math.round(quoteH * 0.35),
          width,
          height: attrH,
          text: "— 1. Kor. 13:4",
          textStyle: {
            fontFamily: bodyFont,
            fontSize: Math.round(28 * scale),
            fontWeight: 600,
            textAlign: "center",
          },
          style: {
            "font-family": bodyFont,
            "font-size": `${Math.round(28 * scale)}px`,
            "font-weight": 600,
            "text-align": "center",
            color: mutedColor,
          },
        },
      ];
    }

    case "heading-body":
    default: {
      const headingH = Math.round(92 * scale);
      const bodyH = Math.round(120 * scale);
      return [
        {
          id: `pairing-heading-${stamp}`,
          name: "Heading",
          type: "text",
          x,
          y: centerY - headingH,
          width,
          height: headingH,
          text: "Tervetuloa mukaan",
          textStyle: {
            fontFamily: headingFont,
            fontSize: Math.round(58 * scale),
            fontWeight: 700,
            textAlign: "left",
          },
          style: {
            "font-family": headingFont,
            "font-size": `${Math.round(58 * scale)}px`,
            "font-weight": 700,
            "text-align": "left",
            color: primaryColor,
          },
        },
        {
          id: `pairing-body-${stamp}`,
          name: "Body text",
          type: "text",
          x,
          y: centerY + Math.round(12 * scale),
          width,
          height: bodyH,
          text: "Kaikille avoin tilaisuus seurakuntatalolla. Kahvitarjoilu klo 17.30 alkaen.",
          textStyle: {
            fontFamily: bodyFont,
            fontSize: Math.round(28 * scale),
            fontWeight: 400,
            textAlign: "left",
            lineHeight: "1.4",
          },
          style: {
            "font-family": bodyFont,
            "font-size": `${Math.round(28 * scale)}px`,
            "font-weight": 400,
            "text-align": "left",
            color: mutedColor,
          },
        },
      ];
    }
  }
}
