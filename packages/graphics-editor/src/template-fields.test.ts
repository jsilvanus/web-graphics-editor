import { describe, expect, it } from "vitest";
import {
  bindPlaceholders,
  deriveFields,
  fieldsOf,
  normaliseFields,
  placeholderKey,
  unboundFieldKeys,
  validateFields,
} from "./template-fields";
import type { GraphicsDocument, Layer } from "./types";
import { baseDocument } from "./test-fixtures";

const text = (id: string, content: string, extra: Partial<Layer> = {}): Layer => ({
  id,
  type: "text",
  x: 0,
  y: 0,
  width: 100,
  height: 40,
  text: content,
  ...extra,
});

describe("placeholderKey", () => {
  it("reads a whole-box {Key} placeholder", () => {
    expect(placeholderKey("{Title}")).toBe("Title");
    expect(placeholderKey("  {Description}  ")).toBe("Description");
  });

  it("ignores text that is not exactly one placeholder", () => {
    expect(placeholderKey("Hello {Title}")).toBeUndefined();
    expect(placeholderKey("{}")).toBeUndefined();
    expect(placeholderKey("{Bad.Key}")).toBeUndefined();
    expect(placeholderKey(undefined)).toBeUndefined();
  });
});

describe("bindPlaceholders", () => {
  it("binds text layers with a placeholder and leaves other layers alone", () => {
    const layers: Layer[] = [
      text("a", "{Title}"),
      text("b", "Fixed text"),
      text("c", "{Description}", { binding: "Other" }),
      { ...text("d", "{Ignored}"), type: "rectangle" },
    ];
    const bound = bindPlaceholders(layers);
    expect(bound[0]!.binding).toBe("Title");
    expect(bound[1]!.binding).toBeUndefined();
    expect(bound[2]!.binding).toBe("Other");
    expect(bound[3]!.binding).toBeUndefined();
  });

  it("does not change the input layers", () => {
    const layers = [text("a", "{Title}")];
    bindPlaceholders(layers);
    expect(layers[0]!.binding).toBeUndefined();
  });
});

describe("deriveFields and fieldsOf", () => {
  it("derives one text field per distinct binding, in layer order", () => {
    const layers = [
      text("a", "", { binding: "Title" }),
      text("b", "", { binding: "Title" }),
      text("c", "", { binding: "Description" }),
    ];
    expect(deriveFields(layers)).toEqual([
      { key: "Title", label: "Title", kind: "text" },
      { key: "Description", label: "Description", kind: "text" },
    ]);
  });

  it("uses the stored fields when the document has them", () => {
    const doc: GraphicsDocument = {
      ...baseDocument(),
      layers: [text("a", "", { binding: "Title" })],
      fields: [{ key: "Title", label: "Name", kind: "person" }],
    };
    expect(fieldsOf(doc)).toEqual([{ key: "Title", label: "Name", kind: "person" }]);
  });

  it("reports bindings that no stored field declares", () => {
    const doc: GraphicsDocument = {
      ...baseDocument(),
      layers: [text("a", "", { binding: "Title" }), text("b", "", { binding: "Hymn" })],
      fields: [{ key: "Title", label: "Title", kind: "text" }],
    };
    expect(unboundFieldKeys(doc)).toEqual(["Hymn"]);
  });
});

describe("validateFields", () => {
  it("accepts a valid list", () => {
    expect(validateFields([{ key: "Title", kind: "person", required: true }])).toEqual([]);
  });

  it("rejects a bad key, a duplicate key and an unknown kind", () => {
    const issues = validateFields([
      { key: "1Title" },
      { key: "Title" },
      { key: "Title" },
      { key: "Hymn", kind: "song" },
    ]);
    const paths = issues.map(issue => issue.path);
    expect(paths).toContain("fields[0].key");
    expect(paths).toContain("fields[2].key");
    expect(paths).toContain("fields[3].kind");
  });

  it("rejects a list longer than 32 items and a non-array", () => {
    expect(validateFields(Array.from({ length: 33 }, (_, i) => ({ key: `F${i}` })))[0]!.path).toBe("fields");
    expect(validateFields("Title")[0]!.path).toBe("fields");
  });
});

describe("normaliseFields", () => {
  it("defaults the label to the key and the kind to text", () => {
    expect(normaliseFields([{ key: "Title" }])).toEqual([{ key: "Title", label: "Title", kind: "text" }]);
  });

  it("returns undefined for a non-array", () => {
    expect(normaliseFields(undefined)).toBeUndefined();
  });
});
