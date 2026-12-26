import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GraphicsDocument, Layer } from "./types";
import {
  canDeleteLayer,
  canEditTemplateLayer,
  canStyleLayer,
  canTransformLayer,
  guardTemplateLayerCommand,
  isLayerTemplateLocked,
} from "./template-lock";
import { TemplateLockBanner } from "./components/studio/TemplateLockBanner";

const locked: Layer = {
  id: "logo",
  type: "image",
  x: 0,
  y: 0,
  width: 100,
  height: 40,
  locked: true,
};
const unlocked: Layer = {
  id: "photo",
  type: "image",
  x: 20,
  y: 20,
  width: 300,
  height: 200,
};
const bound: Layer = {
  id: "title",
  type: "text",
  x: 20,
  y: 220,
  width: 300,
  height: 80,
  binding: "Title",
};

describe("template lock guards", () => {
  it("rejects transform, style and delete for locked layers in template-fill mode", () => {
    expect(isLayerTemplateLocked(locked, "template-fill")).toBe(true);
    expect(canTransformLayer(locked, "template-fill")).toBe(false);
    expect(canStyleLayer("template-fill", locked)).toBe(false);
    expect(canDeleteLayer(locked, "template-fill")).toBe(false);
  });

  it.each([unlocked, bound])("allows edits to an unlocked or bound layer", layer => {
    expect(canEditTemplateLayer(layer, "template-fill", "transform")).toBe(true);
    expect(canEditTemplateLayer(layer, "template-fill", "style")).toBe(true);
    expect(canEditTemplateLayer(layer, "template-fill", "delete")).toBe(true);
  });

  it("does not restrict locked layers outside template-fill mode", () => {
    expect(canTransformLayer(locked, "design")).toBe(true);
    expect(canDeleteLayer(locked, "motion")).toBe(true);
  });

  it("does not run a guarded command for a locked or missing layer", () => {
    const document: GraphicsDocument = { width: 800, height: 600, layers: [locked, unlocked] };
    const command = vi.fn(() => "changed");
    expect(guardTemplateLayerCommand(document, "logo", "template-fill", "style", command, "unchanged")).toBe(
      "unchanged",
    );
    expect(command).not.toHaveBeenCalled();
    expect(
      guardTemplateLayerCommand(document, "photo", "template-fill", "transform", command, "unchanged"),
    ).toBe("changed");
    expect(command).toHaveBeenCalledOnce();
  });

  it("renders guidance only in template-fill mode and identifies a locked selection", () => {
    expect(renderToStaticMarkup(createElement(TemplateLockBanner, { mode: "design" }))).toBe("");
    const html = renderToStaticMarkup(
      createElement(TemplateLockBanner, {
        mode: "template-fill",
        selectedLayer: locked,
        lockedLayerCount: 2,
      }),
    );
    expect(html).toContain("This layer is locked");
    expect(html).toContain("2 protected layers");
  });
});
