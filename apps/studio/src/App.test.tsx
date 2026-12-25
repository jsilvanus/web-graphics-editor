import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HomeScreen } from "./App";
import { DESIGN_CATEGORIES, type DesignRecord } from "./types";

describe("HomeScreen", () => {
  const template: DesignRecord = {
    id: "template-1",
    name: "Social starter",
    category: "Social Media",
    description: "",
    document: {},
    isShared: true,
    updatedAt: "2026-12-25T00:00:00.000Z",
  };

  it("renders create cards for all six output categories and template links", () => {
    const markup = renderToStaticMarkup(
      <HomeScreen projects={[]} templates={[template]} onCreate={vi.fn()} onUseTemplate={vi.fn()} />,
    );

    for (const category of DESIGN_CATEGORIES) {
      expect(markup).toContain(category.replace("&", "&amp;"));
    }
    expect(markup).toContain("Recent projects");
    expect(markup).toContain("Template gallery");
    expect(markup).toContain(template.name);
  });

  it("renders recent projects with editor route destinations", () => {
    const project = { ...template, id: "project-7", name: "Advent post" };
    const markup = renderToStaticMarkup(
      <HomeScreen projects={[project]} templates={[]} onCreate={vi.fn()} onUseTemplate={vi.fn()} />,
    );

    expect(markup).toContain('href="/editor/project-7"');
    expect(markup).toContain("Advent post");
  });
});
