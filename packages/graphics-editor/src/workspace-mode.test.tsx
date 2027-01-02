import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  GraphicsEditor,
  deriveInitialWorkspaceMode,
  hasDocument3DContent,
  workspaceModeFlags,
  workspaceModeFromFlags,
  type GraphicsDocument,
  type WorkspaceMode,
} from "./index";
import { GraphicsEditorToolbar, type GraphicsEditorToolbarProps } from "./components/GraphicsEditorToolbar";

const BASE_DOC: GraphicsDocument = {
  width: 1920,
  height: 1080,
  background: "#111827",
  layers: [
    {
      id: "title-1",
      type: "text",
      x: 100,
      y: 100,
      width: 600,
      height: 120,
      text: "Hello",
    },
  ],
};

function toolbarProps(overrides: Partial<GraphicsEditorToolbarProps> = {}): GraphicsEditorToolbarProps {
  return {
    grid: false,
    safe: false,
    canUndo: true,
    canRedo: false,
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onAdd: vi.fn(),
    onAdd3DView: vi.fn(),
    workspaceMode: "2d",
    onWorkspaceModeChange: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    onToggleGrid: vi.fn(),
    onToggleSafe: vi.fn(),
    onTool: vi.fn(),
    activeTool: "select",
    onGroup: vi.fn(),
    onUngroup: vi.fn(),
    onForward: vi.fn(),
    onBackward: vi.fn(),
    onFront: vi.fn(),
    onBack: vi.fn(),
    canGroup: false,
    canUngroup: false,
    onAlign: vi.fn(),
    onDistribute: vi.fn(),
    onBoolean: vi.fn(),
    onJoinPaths: vi.fn(),
    onFlattenPath: vi.fn(),
    canFlatten: false,
    onConvertToPath: vi.fn(),
    onConvertToShape: vi.fn(),
    onCopyStyle: vi.fn(),
    onPasteStyle: vi.fn(),
    canPasteStyle: false,
    canAlign: false,
    canJoinPaths: false,
    canDistribute: false,
    onSaveWegra: vi.fn(),
    onOpenWegra: vi.fn(),
    onNewDocument: vi.fn(),
    onExportJson: vi.fn(),
    onImportJson: vi.fn(),
    ...overrides,
  };
}

describe("Workspace modes and context-driven toolbar", () => {
  it("maps the 4 workspace modes cleanly to 2x2 capability flags", () => {
    const cases: Array<[WorkspaceMode, boolean, boolean]> = [
      ["2d", false, false],
      ["timeline", false, true],
      ["3d", true, false],
      ["3d-timeline", true, true],
    ];
    for (const [mode, is3D, hasTimeline] of cases) {
      expect(workspaceModeFlags(mode)).toEqual({
        dimension: is3D ? "3d" : "2d",
        is3D,
        hasTimeline,
      });
      expect(workspaceModeFromFlags(is3D, hasTimeline)).toBe(mode);
    }
  });

  it("detects 3D and animated content when deriving initial workspace mode", () => {
    expect(hasDocument3DContent(BASE_DOC)).toBe(false);
    expect(deriveInitialWorkspaceMode(BASE_DOC, { mode: "design", detectDocumentContent: true })).toBe("2d");

    const docWith3D: GraphicsDocument = {
      ...BASE_DOC,
      views3d: [{ id: "v1", worldId: "w1", cameraId: "c1", x: 0, y: 0, width: 400, height: 300 }],
    };
    expect(hasDocument3DContent(docWith3D)).toBe(true);
    expect(deriveInitialWorkspaceMode(docWith3D, { mode: "design", detectDocumentContent: true })).toBe("3d");

    const docWithAnimAnd3D: GraphicsDocument = {
      ...docWith3D,
      layers: [
        {
          ...BASE_DOC.layers[0],
          animations: { in: { preset: "fade", duration: 0.6 } },
        },
      ],
    };
    expect(
      deriveInitialWorkspaceMode(docWithAnimAnd3D, { mode: "design", detectDocumentContent: true }),
    ).toBe("3d-timeline");
  });

  it("hides 3D and timeline controls in 2d mode, and reveals them independently by mode", () => {
    const html2d = renderToStaticMarkup(
      <GraphicsEditor document={BASE_DOC} mode="design" workspaceMode="2d" onChange={vi.fn()} />,
    );
    expect(html2d).toContain('data-workspace-mode="2d"');
    expect(html2d).not.toContain("＋ 3D View");
    expect(html2d).not.toContain('class="ge-playback"');
    expect(html2d).not.toContain('class="ge-timeline"');

    const htmlTimeline = renderToStaticMarkup(
      <GraphicsEditor document={BASE_DOC} mode="motion" workspaceMode="timeline" onChange={vi.fn()} />,
    );
    expect(htmlTimeline).toContain('data-workspace-mode="timeline"');
    expect(htmlTimeline).not.toContain("＋ 3D View");
    expect(htmlTimeline).toContain('class="ge-playback"');
    expect(htmlTimeline).toContain('class="ge-timeline"');

    const html3d = renderToStaticMarkup(
      <GraphicsEditor document={BASE_DOC} mode="design" workspaceMode="3d" onChange={vi.fn()} />,
    );
    expect(html3d).toContain('data-workspace-mode="3d"');
    expect(html3d).toContain("＋ 3D View");
    expect(html3d).not.toContain('class="ge-playback"');
    expect(html3d).not.toContain('class="ge-timeline"');

    const html3dTimeline = renderToStaticMarkup(
      <GraphicsEditor document={BASE_DOC} mode="motion" workspaceMode="3d-timeline" onChange={vi.fn()} />,
    );
    expect(html3dTimeline).toContain('data-workspace-mode="3d-timeline"');
    expect(html3dTimeline).toContain("＋ 3D View");
    expect(html3dTimeline).toContain('class="ge-playback"');
    expect(html3dTimeline).toContain('class="ge-timeline"');
  });

  it("renders slim single-row toolbar with Tools menu and keeps selection tools out of a second toolbar row", () => {
    const noSelectionHtml = renderToStaticMarkup(
      <GraphicsEditorToolbar {...toolbarProps({ selectionCount: 0, canAlign: false })} />,
    );
    expect(noSelectionHtml).toContain('role="toolbar"');
    expect(noSelectionHtml).toContain('aria-label="Workspace mode"');
    expect(noSelectionHtml).toContain('aria-label="Tools menu"');
    expect(noSelectionHtml).toContain("Right-click for tools");
    expect(noSelectionHtml).not.toContain("ge-context-bar");
    expect(noSelectionHtml).not.toContain("Align to Canvas");

    const textSelectionHtml = renderToStaticMarkup(
      <GraphicsEditorToolbar
        {...toolbarProps({ selectionCount: 1, canAlign: true, selectedLayerType: "text" })}
      />,
    );
    expect(textSelectionHtml).not.toContain("ge-context-bar");
    expect(textSelectionHtml).toContain("Align to Canvas");
    expect(textSelectionHtml).not.toContain("Path &amp; Vector");

    const pathSelectionHtml = renderToStaticMarkup(
      <GraphicsEditorToolbar
        {...toolbarProps({ selectionCount: 1, canAlign: true, selectedLayerType: "path" })}
      />,
    );
    expect(pathSelectionHtml).toContain("Path &amp; Vector");

    const view3DSelectionHtml = renderToStaticMarkup(
      <GraphicsEditorToolbar
        {...toolbarProps({
          workspaceMode: "3d",
          selectionCount: 1,
          canAlign: true,
          selectedLayerType: "3d-view",
          onEditSelected3DWorld: vi.fn(),
        })}
      />,
    );
    expect(view3DSelectionHtml).toContain("Edit 3D World");

    const no3DAllowedHtml = renderToStaticMarkup(
      <GraphicsEditorToolbar {...toolbarProps({ allow3DModes: false, workspaceMode: "2d" })} />,
    );
    expect(no3DAllowedHtml).not.toContain('data-mode="3d"');
    expect(no3DAllowedHtml).not.toContain('data-mode="3d-timeline"');
  });
});
