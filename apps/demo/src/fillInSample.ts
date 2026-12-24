import type { GraphicsDocument } from "@jsilvanus/graphics-editor";

/** A small fill-in template: a title and a description, bound by key, on a coloured band. */
export const fillInSample: GraphicsDocument = {
  width: 960,
  height: 240,
  background: "#1d3557",
  fields: [
    { key: "Title", label: "Title", kind: "text", required: true, placeholder: "Name or heading" },
    { key: "Description", label: "Description", kind: "text", placeholder: "Role or line below the title" },
  ],
  layers: [
    {
      id: "band",
      type: "rectangle",
      x: 0,
      y: 200,
      width: 960,
      height: 40,
      style: { "background-color": "#e63946" },
    },
    {
      id: "title",
      type: "text",
      binding: "Title",
      x: 40,
      y: 40,
      width: 880,
      height: 100,
      text: "{Title}",
      textStyle: { fontSize: 64, textAlign: "left", fontWeight: 700 },
      textRuns: [{ text: "{Title}", color: "#f1faee", fontWeight: 700 }],
    },
    {
      id: "description",
      type: "text",
      binding: "Description",
      x: 40,
      y: 140,
      width: 880,
      height: 50,
      text: "{Description}",
      textStyle: { fontSize: 32 },
      textRuns: [{ text: "{Description}", color: "#a8dadc" }],
    },
  ],
};
