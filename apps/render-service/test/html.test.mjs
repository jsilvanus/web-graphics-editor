import { after, test } from "node:test";
import assert from "node:assert/strict";
import { documentToHtml, escapeHtml, fontFamiliesOf, styleDeclarations } from "../src/html.mjs";
import { launchBrowser, renderPng } from "../src/render.mjs";

let browser;
let browserError;
try {
  browser = await launchBrowser({ chromiumPath: process.env.CHROMIUM_PATH });
} catch (error) {
  browserError = error;
}
const skip = browser ? false : `no browser: ${browserError?.message ?? "unknown"}`;

after(async () => {
  if (browser) await browser.close();
});

async function textBounds(png) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(
      async dataUrl => {
        const image = new Image();
        image.src = dataUrl;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let minX = canvas.width;
        let minY = canvas.height;
        let maxX = -1;
        let maxY = -1;
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index] < 100 && pixels[index + 1] < 100 && pixels[index + 2] < 100) continue;
          const pixel = index / 4;
          const x = pixel % canvas.width;
          const y = Math.floor(pixel / canvas.width);
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
        return { width: maxX - minX + 1, height: maxY - minY + 1 };
      },
      `data:image/png;base64,${png.toString("base64")}`,
    );
  } finally {
    await page.close();
  }
}

const doc = {
  width: 1920,
  height: 1080,
  background: "#102030",
  layers: [
    {
      id: "t",
      type: "text",
      binding: "Title",
      x: 10,
      y: 20,
      width: 500,
      height: 80,
      text: "{Title}",
      textStyle: { fontSize: 64, textAlign: "center" },
    },
    {
      id: "r",
      type: "rectangle",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      style: { "background-color": "#ff0000" },
    },
    { id: "h", type: "text", visible: false, x: 0, y: 0, width: 10, height: 10, text: "hidden" },
  ],
};

test("text layers show the bound value and escape it", () => {
  const html = documentToHtml(doc, { values: { Title: "<b>Ann & Bo</b>" } });
  assert.ok(html.includes("&lt;b&gt;Ann &amp; Bo&lt;/b&gt;"));
  assert.ok(!html.includes("<b>Ann"));
});

test("unbound text keeps its own text", () => {
  const html = documentToHtml({
    width: 10,
    height: 10,
    layers: [{ id: "x", type: "text", x: 0, y: 0, width: 5, height: 5, text: "Fixed" }],
  });
  assert.ok(html.includes(">Fixed<"));
});

test("hidden layers are left out", () => {
  assert.ok(!documentToHtml(doc).includes(">hidden<"));
});

test("page size and background come from the document", () => {
  const html = documentToHtml(doc);
  assert.ok(html.includes("width:1920px;height:1080px;background:#102030"));
});

test("a bad background falls back to black", () => {
  const html = documentToHtml({ ...doc, background: "red;}</style><script>" });
  assert.ok(html.includes("background:#000000"));
  assert.ok(!html.includes("<script>"));
});

test("style properties must be plain names and safe values", () => {
  assert.deepEqual(
    styleDeclarations({ "background-color": "#fff", "x;y": "1", color: "red}</style>", "border-radius": 4 }),
    ["background-color:#fff", "border-radius:4"],
  );
});

test("font faces are embedded", () => {
  const html = documentToHtml(doc, {
    fontFaces: [{ family: "Church", dataUrl: "data:font/woff2;base64,AAAA" }],
  });
  assert.ok(html.includes('@font-face{font-family:"Church";src:url(data:font/woff2;base64,AAAA);}'));
});

test("images only from embedded png, jpeg and webp; no https", () => {
  const images = documentToHtml({
    width: 10,
    height: 10,
    layers: [
      { id: "a", type: "image", x: 0, y: 0, width: 5, height: 5, src: "javascript:alert(1)" },
      { id: "b", type: "image", x: 0, y: 0, width: 5, height: 5, src: "https://example.org/a.png" },
    ],
  });
  assert.ok(!images.includes("javascript:"));
  assert.ok(!images.includes("https://example.org/a.png"));
});

test("a document without a size is refused", () => {
  assert.throws(() => documentToHtml({ layers: [] }), TypeError);
});

test("escapeHtml covers the five characters", () => {
  assert.equal(escapeHtml(`<&>"'`), "&lt;&amp;&gt;&quot;&#39;");
});

test("text defaults match the editor: font stack, size, weight, line height, colour", () => {
  const html = documentToHtml({
    width: 100,
    height: 100,
    layers: [{ id: "t", type: "text", x: 0, y: 0, width: 100, height: 50, text: "Hi" }],
  });
  assert.ok(html.includes("font-family:Arial, sans-serif"));
  assert.ok(html.includes("font-size:calc(72px * var(--text-fit, 1))"));
  assert.ok(html.includes("line-height:1.2"));
  assert.ok(html.includes("color:#fff"));
  assert.ok(html.includes("display:flex"));
  assert.ok(html.includes("overflow:hidden"));
});

test("line height and letter spacing change rendered text dimensions", { skip }, async () => {
  const render = async (text, lineHeight, letterSpacing) =>
    renderPng(
      browser,
      documentToHtml({
        width: 320,
        height: 180,
        background: "#000000",
        layers: [
          {
            id: "text",
            type: "text",
            x: 10,
            y: 10,
            width: 300,
            height: 160,
            text,
            textStyle: { fontSize: 30, lineHeight, letterSpacing, wrap: "none" },
            style: { color: "#ffffff" },
          },
        ],
      }),
      { width: 320, height: 180 },
    );

  const tightLines = await textBounds(await render("A\nA", "1", "0px"));
  const tallLines = await textBounds(await render("A\nA", "2", "0px"));
  assert.ok(tallLines.height > tightLines.height + 20, JSON.stringify({ tightLines, tallLines }));

  const tightLetters = await textBounds(await render("WWW", "1", "0px"));
  const spacedLetters = await textBounds(await render("WWW", "1", "8"));
  assert.ok(spacedLetters.width > tightLetters.width + 12, JSON.stringify({ tightLetters, spacedLetters }));
  assert.ok(
    documentToHtml({
      width: 10,
      height: 10,
      layers: [
        {
          id: "text",
          type: "text",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          text: "X",
          textStyle: { letterSpacing: 8 },
        },
      ],
    }).includes("letter-spacing:calc(8px * var(--text-fit, 1))"),
  );
  assert.ok(
    documentToHtml({
      width: 10,
      height: 10,
      layers: [
        {
          id: "text",
          type: "text",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          text: "X",
          style: { "letter-spacing": "8" },
        },
      ],
    }).includes("letter-spacing:calc(8px * var(--text-fit, 1))"),
  );
  const precedence = documentToHtml({
    width: 10,
    height: 10,
    layers: [
      {
        id: "text",
        type: "text",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        text: "X",
        textStyle: { lineHeight: 1, letterSpacing: 8 },
        style: { "line-height": "2", "letter-spacing": "1px" },
      },
    ],
  });
  assert.ok(precedence.includes("line-height:1;letter-spacing:calc(8px * var(--text-fit, 1))"));
  assert.doesNotMatch(precedence, /line-height:2|letter-spacing:1px/);

  const plainRuns = await render("WW", "1", "0px");
  const splitRuns = await renderPng(
    browser,
    documentToHtml({
      width: 320,
      height: 180,
      background: "#000000",
      layers: [
        {
          id: "runs",
          type: "text",
          x: 10,
          y: 10,
          width: 300,
          height: 160,
          text: "ignored",
          textStyle: { fontSize: 30, lineHeight: "1", letterSpacing: "0px", wrap: "none" },
          textRuns: [{ text: "W" }, { text: "W" }],
          style: { color: "#ffffff" },
        },
      ],
    }),
    { width: 320, height: 180 },
  );
  const plainBounds = await textBounds(plainRuns);
  const splitBounds = await textBounds(splitRuns);
  assert.ok(Math.abs(splitBounds.width - plainBounds.width) <= 1);
  assert.ok(Math.abs(splitBounds.height - plainBounds.height) <= 1);
});

test("long text fits inside its layer and uses a smaller font size", { skip }, async () => {
  const page = await browser.newPage();
  try {
    const { fitTextLayers } = await import("../src/render.mjs");
    const inspect = async layer => {
      await page.setContent(
        documentToHtml({
          width: 160,
          height: 40,
          background: "#000000",
          layers: [{ ...layer, id: "long", type: "text", x: 0, y: 0 }],
        }),
      );
      await page.evaluate(() => document.fonts.ready);
      await fitTextLayers(page);
      return page.locator("[data-fit-text]").evaluate(element => {
        const root = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const bounds = [...range.getClientRects()];
        return {
          fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
          fits: bounds.every(
            rect =>
              rect.left >= root.left - 0.5 &&
              rect.right <= root.right + 0.5 &&
              rect.top >= root.top - 0.5 &&
              rect.bottom <= root.bottom + 0.5,
          ),
        };
      });
    };

    const result = await inspect({
      width: 160,
      height: 40,
      text: "This text is far wider than its box",
      textStyle: { fontSize: 60, wrap: "none" },
      style: { color: "#ffffff" },
    });
    assert.ok(result.fontSize < 60);
    assert.equal(result.fits, true);

    const bottom = await inspect({
      width: 100,
      height: 40,
      text: "A\nA\nA\nA",
      textStyle: { fontSize: 60, lineHeight: "1", verticalAlign: "bottom", wrap: "none" },
      style: { color: "#ffffff" },
    });
    assert.equal(bottom.fits, true);

    const veryLong = await inspect({
      width: 100,
      height: 40,
      text: "W".repeat(500),
      textStyle: { fontSize: 72, wrap: "none" },
      style: { color: "#ffffff" },
    });
    assert.ok(veryLong.fontSize < 1);
    assert.equal(veryLong.fits, true);

    const rootRelativeSpacing = await inspect({
      width: 100,
      height: 40,
      text: "W".repeat(500),
      textStyle: { fontSize: 20, letterSpacing: "1rem", wrap: "none" },
      style: { color: "#ffffff" },
    });
    assert.equal(rootRelativeSpacing.fits, true);

    const legacy = await inspect({
      width: 100,
      height: 40,
      text: "Legacy font size must fit",
      textStyle: { wrap: "none" },
      style: { color: "#ffffff", "font-size": "60px" },
    });
    assert.ok(legacy.fontSize < 60);
    assert.equal(legacy.fits, true);

    const zeroSize = documentToHtml({
      width: 100,
      height: 40,
      layers: [
        {
          id: "zero",
          type: "text",
          x: 0,
          y: 0,
          width: 100,
          height: 40,
          text: "zero",
          textStyle: { fontSize: 0 },
        },
      ],
    });
    assert.ok(zeroSize.includes("calc(0px * var(--text-fit, 1))"));
  } finally {
    await page.close();
  }
});

test("each run keeps its own settings in its own span", () => {
  const html = documentToHtml({
    width: 100,
    height: 100,
    layers: [
      {
        id: "t",
        type: "text",
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        text: "ignored",
        textRuns: [
          {
            text: "Bold ",
            fontWeight: 700,
            color: "#ff0000",
            textDecoration: "underline",
            letterSpacing: 0,
          },
          {
            text: "plain",
            color: "#00ff00",
            textDecoration: "line-through",
            letterSpacing: 8,
          },
        ],
      },
    ],
  });
  assert.ok(
    html.includes(
      '<span style="font-weight:700;text-decoration:underline;color:#ff0000;letter-spacing:calc(0px * var(--text-fit, 1))">Bold </span>',
    ),
  );
  assert.ok(
    html.includes(
      '<span style="text-decoration:line-through;color:#00ff00;letter-spacing:calc(8px * var(--text-fit, 1))">plain</span>',
    ),
  );
});

test("fontFamiliesOf lists named families and skips generic ones", () => {
  assert.deepEqual(
    fontFamiliesOf({
      layers: [
        {
          type: "text",
          textStyle: { fontFamily: '"Church Sans", sans-serif' },
          textRuns: [{ text: "a", fontFamily: "Georgia" }],
        },
        { type: "text", textStyle: { fontFamily: "serif" } },
        { type: "rectangle" },
      ],
    }),
    ["Church Sans", "Georgia"],
  );
});

test("a bound value keeps the first run's colour", () => {
  const html = documentToHtml(
    {
      width: 100,
      height: 100,
      layers: [
        {
          id: "d",
          type: "text",
          binding: "Description",
          x: 0,
          y: 0,
          width: 100,
          height: 50,
          text: "{Description}",
          textRuns: [{ text: "{Description}", color: "#a8dadc" }],
        },
      ],
    },
    { values: { Description: "Role" } },
  );
  assert.ok(html.includes('<span style="color:#a8dadc">Role</span>'));
});

test("a bound text layer never shows its placeholder: an empty value renders as nothing", async () => {
  const { missingRequiredFields } = await import("../src/html.mjs");
  const doc = {
    width: 200,
    height: 80,
    fields: [{ key: "Description", label: "Description", kind: "multiline" }],
    layers: [
      {
        id: "d",
        type: "text",
        binding: "Description",
        x: 0,
        y: 0,
        width: 200,
        height: 80,
        text: "{Description}",
      },
    ],
  };
  const html = documentToHtml(doc, { values: {} });
  assert.doesNotMatch(html, /\{Description\}/);
  assert.deepEqual(missingRequiredFields(doc, {}), []);
});

test("missingRequiredFields lists required fields that are empty or absent", async () => {
  const { missingRequiredFields } = await import("../src/html.mjs");
  const doc = {
    fields: [
      { key: "Title", label: "Title", kind: "text", required: true },
      { key: "Role", label: "Role", kind: "text", required: true },
      { key: "Note", label: "Note", kind: "text" },
    ],
    layers: [],
  };
  assert.deepEqual(missingRequiredFields(doc, { Title: "   ", Role: "Kanttori" }), ["Title"]);
  assert.deepEqual(missingRequiredFields(doc, {}), ["Title", "Role"]);
});

test("a remote image source is dropped; only data URLs are drawn", async () => {
  const { documentToHtml } = await import("../src/html.mjs");
  const doc = {
    width: 100,
    height: 100,
    layers: [
      { id: "remote", type: "image", x: 0, y: 0, width: 50, height: 50, src: "https://example.test/a.png" },
    ],
  };
  assert.doesNotMatch(documentToHtml(doc), /example\.test/);
});

test("an empty text path stays in SVG and malformed font size is numeric", () => {
  const html = documentToHtml({
    width: 100,
    height: 50,
    layers: [
      { id: "empty", type: "path", x: 0, y: 0, width: 100, height: 50 },
      {
        id: "title",
        type: "text",
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        text: "Hidden on empty path",
        textRuns: [{ text: "Hidden on empty path", fontSize: "Infinity" }],
        textStyle: { fontSize: '24" onload="alert(1)" x="' },
        style: { "text-path-layer-id": "empty" },
      },
    ],
  });
  assert.match(html, /<svg class="layer" data-id="title"/);
  assert.match(html, /<path id="title-text-path" d=""/);
  assert.match(html, /font-size="24"/);
  assert.doesNotMatch(html, /onload=/);
  assert.doesNotMatch(html, /font-size="Infinity"/);
});

test("CSS that names a URL or an at-rule is dropped", () => {
  const css = styleDeclarations({
    background: "url(https://example.test/x.png)",
    color: "#fff",
    "--x": "@import",
  });
  assert.deepEqual(css, ["color:#fff"]);
});

test("oversizedImage reports an embedded image over the decoded limit", async () => {
  const { oversizedImage } = await import("../src/html.mjs");
  const base64 = "A".repeat(4000); // decodes to 3000 bytes
  const doc = { layers: [{ id: "p", type: "image", src: `data:image/png;base64,${base64}` }] };
  assert.equal(oversizedImage(doc, 3000), null);
  assert.match(oversizedImage(doc, 2999), /image layer p is 3000 bytes; the limit is 2999/);
});
