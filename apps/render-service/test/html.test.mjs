import { test } from "node:test";
import assert from "node:assert/strict";
import { documentToHtml, escapeHtml, fontFamiliesOf, styleDeclarations } from "../src/html.mjs";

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
  assert.ok(html.includes("font-size:72px"));
  assert.ok(html.includes("line-height:1.2"));
  assert.ok(html.includes("color:#fff"));
  assert.ok(html.includes("display:flex"));
  assert.ok(html.includes("overflow:hidden"));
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
          { text: "Bold ", fontWeight: 700, color: "#ff0000", textDecoration: "underline" },
          { text: "plain", color: "#00ff00", textDecoration: "line-through" },
        ],
      },
    ],
  });
  assert.ok(
    html.includes('<span style="font-weight:700;text-decoration:underline;color:#ff0000">Bold </span>'),
  );
  assert.ok(html.includes('<span style="text-decoration:line-through;color:#00ff00">plain</span>'));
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
