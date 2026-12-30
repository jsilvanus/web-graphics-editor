const textLayer = (id, text, x, y, width, height, fontSize, color = "#18322b") => ({
  id,
  type: "text",
  x,
  y,
  width,
  height,
  text,
  textStyle: {
    fontFamily: "Arial, sans-serif",
    fontSize,
    fontWeight: 800,
    color,
    textAlign: "left",
    verticalAlign: "middle",
  },
});

const slide = (id, name, title, subtitle, width, height) => ({
  id,
  name,
  kind: "slide",
  width,
  height,
  background: "#f6f7f2",
  layers: [
    textLayer(`${id}-title`, title, width * 0.08, height * 0.12, width * 0.84, height * 0.22, 72),
    textLayer(
      `${id}-subtitle`,
      subtitle,
      width * 0.08,
      height * 0.4,
      width * 0.75,
      height * 0.22,
      36,
      "#175b4c",
    ),
  ],
});

const deckDocument = (name, slides) => ({
  version: 1,
  name,
  width: 1920,
  height: 1080,
  background: "#f6f7f2",
  layers: slides[0].layers,
  pages: slides,
});

const printSpec = (fold = "none") => ({
  unit: "mm",
  dpi: 300,
  bleedMm: 3,
  marginMm: 5,
  fold,
  colorProfile: "cmyk",
});

const socialDocument = {
  version: 1,
  name: "Multi-Platform Social Campaign",
  width: 1080,
  height: 1080,
  background: "#175b4c",
  layers: [
    textLayer("social-kicker", "PARISH EVENT", 84, 120, 912, 100, 34, "#d4efe5"),
    textLayer("social-title", "Campaign title", 84, 330, 912, 260, 84, "#ffffff"),
    textLayer("social-date", "Saturday · 18:00", 84, 790, 912, 90, 42, "#ffffff"),
  ],
  compositions: [
    {
      id: "social-campaign",
      name: "Social campaign",
      layerIds: ["social-kicker", "social-title", "social-date"],
    },
  ],
  viewports: [
    {
      id: "instagram-square",
      name: "Instagram Square",
      width: 1080,
      height: 1080,
      platform: "instagram-square",
      category: "social",
      compositionIds: ["social-campaign"],
    },
    {
      id: "instagram-portrait",
      name: "Instagram Portrait",
      width: 1080,
      height: 1350,
      platform: "instagram-portrait",
      category: "social",
      compositionIds: ["social-campaign"],
    },
    {
      id: "story",
      name: "Story / Reel",
      width: 1080,
      height: 1920,
      platform: "story-reel",
      category: "social",
      compositionIds: ["social-campaign"],
    },
    {
      id: "facebook-event",
      name: "Facebook Event",
      width: 1920,
      height: 1005,
      platform: "facebook-event",
      category: "social",
      compositionIds: ["social-campaign"],
    },
  ],
};

const churchSlides = [
  slide("welcome", "Welcome", "Welcome", "Sunday service", 1920, 1080),
  slide("reading", "Reading", "Reading", "Insert Bible reading", 1920, 1080),
  slide("hymn", "Hymn", "Hymn title", "Verse one", 1920, 1080),
  slide("closing", "Closing", "Peace be with you", "Next gathering", 1920, 1080),
];

const internalSlides = [
  slide("internal-title", "Title", "Presentation title", "Parish team", 1920, 1080),
  slide("internal-update", "Update", "Key update", "What changed this month", 1920, 1080),
  slide("internal-photo", "Photo", "Story from the parish", "Add a supporting image", 1920, 1080),
  slide("internal-close", "Closing", "Next steps", "Owners · dates · decisions", 1920, 1080),
];

const infoscreenDocument = (width, height, name) => ({
  version: 1,
  name,
  width,
  height,
  background: "#18322b",
  layers: [
    textLayer(
      "screen-kicker",
      "THIS WEEK AT THE PARISH",
      width * 0.08,
      height * 0.1,
      width * 0.84,
      100,
      34,
      "#d4efe5",
    ),
    textLayer(
      "screen-title",
      "Event headline",
      width * 0.08,
      height * 0.34,
      width * 0.84,
      height * 0.24,
      72,
      "#ffffff",
    ),
    textLayer(
      "screen-detail",
      "Wednesday · 18:30 · Parish hall",
      width * 0.08,
      height * 0.76,
      width * 0.84,
      120,
      38,
      "#ffffff",
    ),
  ],
  viewports: [
    {
      id: width > height ? "infoscreen-16-9" : "infoscreen-9-16",
      name,
      width,
      height,
      category: "signage",
    },
  ],
});

const posterDocument = {
  version: 1,
  name: "A4 Parish Poster",
  width: 2480,
  height: 3508,
  background: "#f6f0e4",
  print: printSpec(),
  layers: [
    textLayer("poster-kicker", "YOU ARE WELCOME", 220, 260, 2040, 140, 48, "#9a542f"),
    textLayer("poster-title", "Event title", 220, 760, 2040, 620, 180),
    textLayer("poster-date", "Saturday 18:00", 220, 2600, 2040, 180, 72, "#175b4c"),
    textLayer("poster-place", "Parish church", 220, 2870, 2040, 140, 52),
  ],
};

const leafletDocument = {
  version: 1,
  name: "A5 Bi-Fold Parish Leaflet",
  width: 1748,
  height: 2480,
  background: "#ffffff",
  print: printSpec("bifold"),
  layers: [
    textLayer("leaflet-title", "Parish leaflet", 120, 160, 700, 280, 92),
    textLayer("leaflet-front", "Welcome", 980, 1640, 620, 280, 84, "#175b4c"),
    textLayer("leaflet-details", "Service · groups · contact", 120, 1900, 1450, 180, 48),
  ],
};

const newspaperDocument = {
  version: 1,
  name: "Monthly Parish Newspaper",
  width: 3000,
  height: 4311,
  background: "#fffdf8",
  print: printSpec(),
  layers: [
    textLayer("newspaper-name", "PARISH MONTHLY", 180, 130, 2640, 260, 160),
    {
      id: "newspaper-events",
      name: "Monthly events",
      type: "event-list",
      x: 180,
      y: 540,
      width: 2640,
      height: 3540,
      columns: 3,
      columnGap: 80,
      eventItems: [
        {
          id: "event-1",
          date: "2027-01-03",
          time: "10:00",
          title: "Sunday service",
          venue: "Parish church",
        },
        {
          id: "event-2",
          date: "2027-01-08",
          time: "18:30",
          title: "Choir rehearsal",
          venue: "Parish hall",
        },
      ],
      textStyle: { fontFamily: "Arial, sans-serif", fontSize: 42, lineHeight: 1.25 },
      style: {
        "event-date-font-size": 56,
        "event-time-font-size": 40,
        "event-title-font-size": 44,
        "event-venue-font-size": 38,
        "event-body-font-size": 38,
        "event-date-line-height": 1.12,
        "event-time-line-height": 1.15,
        "event-title-line-height": 1.2,
        "event-venue-line-height": 1.2,
        "event-body-line-height": 1.28,
      },
    },
  ],
};

export const STARTER_TEMPLATES = [
  {
    id: "starter-social-campaign",
    name: "Multi-Platform Social Campaign",
    category: "Social Media",
    description: "Instagram square and portrait, Story and Facebook Event formats.",
    document: socialDocument,
  },
  {
    id: "starter-youtube-thumbnail",
    name: "YouTube Thumbnail 16:9",
    category: "YouTube Thumbnail",
    description: "1280 × 720 high-contrast video thumbnail for parish streams.",
    document: infoscreenDocument(1280, 720, "YouTube Thumbnail 16:9"),
  },
  {
    id: "starter-church-deck",
    name: "Church Service / Hymn Deck",
    category: "Church Projector Slides",
    description: "Four editable 16:9 slides for welcome, reading, hymn and closing.",
    document: deckDocument("Church Service / Hymn Deck", churchSlides),
  },
  {
    id: "starter-internal-deck",
    name: "Internal Presentation Deck",
    category: "Internal Presentation",
    description: "Title, update, photo and closing slides for parish planning.",
    document: deckDocument("Internal Presentation Deck", internalSlides),
  },
  {
    id: "starter-infoscreen-landscape",
    name: "Infoscreen 16:9",
    category: "Infoscreen",
    description: "Landscape signage with event title and schedule.",
    document: infoscreenDocument(1920, 1080, "Infoscreen 16:9"),
  },
  {
    id: "starter-infoscreen-portrait",
    name: "Infoscreen 9:16",
    category: "Infoscreen",
    description: "Portrait signage for lobby and mobile-format screens.",
    document: infoscreenDocument(1080, 1920, "Infoscreen 9:16"),
  },
  {
    id: "starter-a4-poster",
    name: "A4 Poster",
    category: "Poster / Leaflet",
    description: "300 DPI A4 poster with bleed-safe content.",
    document: posterDocument,
  },
  {
    id: "starter-a5-bifold",
    name: "A5 Bi-Fold Leaflet",
    category: "Poster / Leaflet",
    description: "300 DPI A5 leaflet with a centre fold guide.",
    document: leafletDocument,
  },
  {
    id: "starter-monthly-newspaper",
    name: "Monthly Newspaper",
    category: "Monthly Newspaper",
    description: "A print-ready multi-column parish event page.",
    document: newspaperDocument,
  },
];
