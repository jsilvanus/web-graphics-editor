import { after, test } from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { documentToHtml, documentToPdfHtml, fontFamiliesOf } from "../src/html.mjs";
import { launchBrowser } from "../src/render.mjs";
import { createRenderServer } from "../src/server.mjs";

function events(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `event-${index + 1}`,
    date: `${index + 1}. joulukuuta 2026`,
    time: `${String(8 + (index % 11)).padStart(2, "0")}:00`,
    endTime: `${String(9 + (index % 11)).padStart(2, "0")}:00`,
    title: `Seurakunnan tapahtuma ${index + 1}`,
    venue: index % 2 ? "Riihimäen keskuskirkko" : "Monitoimitalo",
    category: index % 3 ? "Joulun aika" : "Yhteisöllisyys",
    description: "Laulu, sana ja yhteisöllisyys kokoavat meidät yhteen.",
    holyDayName: index % 7 === 0 ? "Joulukuun ensimmäinen adventti" : undefined,
  }));
}

function eventLayer(overrides = {}) {
  return {
    id: "events",
    type: "event-list",
    x: 80,
    y: 60,
    width: 1040,
    height: 1400,
    columns: 4,
    columnGap: 28,
    eventItems: events(40),
    textStyle: {
      fontFamily: "sans-serif",
      fontSize: 16,
      lineHeight: 1.12,
    },
    style: {
      color: "#172027",
      "--event-item-gap": "10px",
      "--event-date-color": "#8c2735",
      "--event-date-font-size": "17px",
      "--event-time-font-size": "14px",
      "--event-title-font-size": "16px",
      "--event-venue-font-size": "14px",
      "--event-body-font-size": "13px",
    },
    ...overrides,
  };
}

const newspaper = {
  width: 1200,
  height: 1500,
  background: "#ffffff",
  print: { unit: "px", dpi: 96, colorProfile: "rgb" },
  layers: [eventLayer()],
};

let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip = browser ? false : `no browser: ${browserError?.message ?? "unknown"}`;
const server = createRenderServer({
  env: {
    RENDER_MAX_BODY_BYTES: "2000000",
    RENDER_TIMEOUT_MS: "30000",
  },
  browser,
  fontFaces: [],
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  await new Promise(resolve => server.close(resolve));
  if (browser) await browser.close();
});

async function post(path, body) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function layoutOf(html, selector) {
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    return await page.evaluate(selector => {
      const root = document.querySelector(selector);
      if (!root) throw new Error(`missing event list: ${selector}`);
      const frame = root.getBoundingClientRect();
      const round = value => Math.round(value * 1000) / 1000;
      return {
        frame: {
          x: round(frame.x),
          y: round(frame.y),
          width: round(frame.width),
          height: round(frame.height),
        },
        language: root.lang,
        columnCount: Number(root.dataset.columnCount),
        columns: [
          ...new Set(
            [...root.querySelectorAll(".event-list-item")].map(item => round(item.getBoundingClientRect().x)),
          ),
        ],
        overflow: getComputedStyle(root).overflow,
        events: [...root.querySelectorAll(".event-list-item")].map(item => {
          const rect = item.getBoundingClientRect();
          return {
            id: item.dataset.eventId,
            x: round(rect.x - frame.x),
            y: round(rect.y - frame.y),
            width: round(rect.width),
            height: round(rect.height),
          };
        }),
      };
    }, selector);
  } finally {
    await page.close();
  }
}

function assertNoOverlap(layout) {
  for (let left = 0; left < layout.events.length; left++) {
    const a = layout.events[left];
    assert.ok(a.x >= -0.01, `${a.id} starts before the frame`);
    assert.ok(a.y >= -0.01, `${a.id} starts above the frame`);
    assert.ok(a.x + a.width <= layout.frame.width + 0.01, `${a.id} passes the right edge`);
    assert.ok(a.y + a.height <= layout.frame.height + 0.01, `${a.id} passes the bottom edge`);
    for (let right = left + 1; right < layout.events.length; right++) {
      const b = layout.events[right];
      const overlaps =
        a.x < b.x + b.width - 0.01 &&
        a.x + a.width > b.x + 0.01 &&
        a.y < b.y + b.height - 0.01 &&
        a.y + a.height > b.y + 0.01;
      assert.equal(overlaps, false, `${a.id} overlaps ${b.id}`);
    }
  }
}

test("event-list HTML defines the editor-compatible four-column Finnish contract", () => {
  const layer = eventLayer({
    id: "first-frame",
    linkedNextLayerId: "second-frame",
    textStyle: { ...eventLayer().textStyle, fontFamily: "Martti" },
    eventItems: [
      ...events(1),
      {
        id: "escaped",
        date: "2.12.",
        title: "<Aikainen> & turvallinen",
        description: 'Yhteys "sisään"',
      },
      { id: "excluded", date: "3.12.", title: "Hidden", excluded: true },
    ],
    style: {
      color: "#111",
      "--event-overflow": "true",
      "--event-title-font-weight": "600",
    },
  });
  const doc = { width: 1200, height: 1500, layers: [layer] };
  const html = documentToHtml(doc);
  const pdfHtml = documentToPdfHtml(doc);
  assert.match(html, /class="layer event-list"/);
  assert.match(html, /data-linked-next-layer-id="second-frame"/);
  assert.match(html, /data-overflow="true"/);
  assert.match(html, /data-column-count="4"/);
  assert.match(html, /lang="fi"/);
  assert.match(html, /hyphens:auto/);
  assert.match(html, /break-inside:avoid/);
  for (const role of ["date", "time", "title", "venue", "body"]) {
    assert.match(html, new RegExp(`event-list-${role}`));
    assert.match(pdfHtml, new RegExp(`event-list-${role}`));
  }
  assert.match(html, /column-gap:28px/);
  assert.match(html, /&lt;Aikainen&gt; &amp; turvallinen/);
  assert.match(html, /Yhteys &quot;sisään&quot;/);
  assert.doesNotMatch(html, /Hidden/);
  assert.deepEqual(fontFamiliesOf(doc), ["Martti"]);
  assert.equal(
    html.match(/class="event-list-item"/g)?.length,
    pdfHtml.match(/class="event-list-item"/g)?.length,
  );
});

test(
  "overflow is clipped to its frame and the linked continuation indicator is available",
  {
    skip,
  },
  async () => {
    const html = documentToHtml({
      ...newspaper,
      layers: [
        eventLayer({
          height: 180,
          linkedNextLayerId: "next",
          style: {
            ...eventLayer().style,
            "--event-overflow": "true",
          },
        }),
      ],
    });
    const page = await browser.newPage();
    try {
      await page.setContent(html, { waitUntil: "load" });
      const state = await page.locator(".event-list").evaluate(element => ({
        overflow: getComputedStyle(element).overflow,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        indicator: getComputedStyle(element.querySelector(".event-list-overflow")).display,
      }));
      assert.equal(state.overflow, "hidden");
      assert.ok(state.scrollWidth > state.clientWidth || state.scrollHeight > state.clientHeight);
      assert.notEqual(state.indicator, "none");
    } finally {
      await page.close();
    }
  },
);

test(
  "40 events render in four non-overlapping columns identically for PNG and PDF",
  {
    skip,
  },
  async () => {
    const rasterResponse = await post("/render", { document: newspaper, format: "png", scale: 1 });
    assert.equal(rasterResponse.status, 200);
    assert.equal(rasterResponse.headers.get("content-type"), "image/png");
    const png = PNG.sync.read(Buffer.from(await rasterResponse.arrayBuffer()));
    assert.equal(png.width, newspaper.width);
    assert.equal(png.height, newspaper.height);

    const pdfResponse = await post("/pdf", { document: newspaper });
    assert.equal(pdfResponse.status, 200);
    assert.equal(pdfResponse.headers.get("content-type"), "application/pdf");
    const pdf = Buffer.from(await pdfResponse.arrayBuffer());
    assert.ok(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
    assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)\b/g) ?? []).length, 1);

    const rasterLayout = await layoutOf(documentToHtml(newspaper), ".event-list");
    const pdfLayout = await layoutOf(documentToPdfHtml(newspaper), ".event-list");
    assert.equal(rasterLayout.language, "fi");
    assert.equal(rasterLayout.columnCount, 4);
    assert.equal(
      rasterLayout.columns.length,
      4,
      `unexpected event columns: ${JSON.stringify(rasterLayout.columns)}`,
    );
    assert.equal(rasterLayout.events.length, 40);
    assert.equal(rasterLayout.overflow, "hidden");
    assertNoOverlap(rasterLayout);
    assertNoOverlap(pdfLayout);
    assert.deepEqual(pdfLayout, rasterLayout);
  },
);
