import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HomeScreen } from "./App";
import { EditorScreen } from "./EditorScreen";
import {
  CommentsDrawer,
  ConflictBanner,
  PresenceBar,
  SaveTemplateModal,
  VersionHistoryDrawer,
} from "./CollaborationPanels";
import {
  DESIGN_CATEGORIES,
  type CollaboratorPresence,
  type DesignComment,
  type DesignRecord,
  type DesignVersion,
  type FolderRecord,
} from "./types";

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

  it("renders folder management pills, create form, move selector, and shared project badges", () => {
    const folders: FolderRecord[] = [
      {
        id: "folder-1",
        name: "Easter 2026",
        parentId: null,
        createdAt: "2026-12-25T00:00:00.000Z",
        updatedAt: "2026-12-25T00:00:00.000Z",
      },
    ];
    const ownedProject: DesignRecord = {
      ...template,
      id: "project-owned",
      name: "Easter Poster",
      folderId: "folder-1",
      isSharedWithMe: false,
      accessRole: "owner",
    };
    const sharedProject: DesignRecord = {
      ...template,
      id: "project-shared",
      name: "Youth Camp Slide",
      isSharedWithMe: true,
      accessRole: "editor",
    };

    const markup = renderToStaticMarkup(
      <HomeScreen
        folders={folders}
        projects={[ownedProject, sharedProject]}
        templates={[template]}
        onCreate={vi.fn()}
        onCreateFolder={vi.fn()}
        onDeleteFolder={vi.fn()}
        onMoveProject={vi.fn()}
        onUseTemplate={vi.fn()}
      />,
    );

    expect(markup).toContain("Easter 2026");
    expect(markup).toContain("Shared with me (1)");
    expect(markup).toContain("Shared · editor");
    expect(markup).toContain('aria-label="Move Easter Poster to folder"');
    expect(markup).toContain("+ Folder");
  });
});

describe("Collaboration UI components", () => {
  it("renders presence avatars, conflict banner, version history, comments, and shared template modal", () => {
    const collaborators: CollaboratorPresence[] = [
      {
        userId: "alice",
        name: "Alice Pastor",
        role: "owner",
        color: "#175b4c",
        lastSeen: "2026-12-26T10:00:00.000Z",
      },
      {
        userId: "bob",
        name: "Bob Cantor",
        role: "editor",
        color: "#2e6f95",
        lastSeen: "2026-12-26T10:00:00.000Z",
      },
    ];
    const presenceMarkup = renderToStaticMarkup(
      <PresenceBar collaborators={collaborators} currentUserId="alice" />,
    );
    expect(presenceMarkup).toContain("AP");
    expect(presenceMarkup).toContain("BC");
    expect(presenceMarkup).toContain("Alice Pastor (you) — owner");

    const conflictMarkup = renderToStaticMarkup(
      <ConflictBanner
        busy={false}
        latestRevision={4}
        updatedBy="Bob Cantor"
        onLoadLatest={vi.fn()}
        onOverwriteMine={vi.fn()}
        onSnapshotAndLoadLatest={vi.fn()}
      />,
    );
    expect(conflictMarkup).toContain("Sync conflict detected");
    expect(conflictMarkup).toContain("Bob Cantor");
    expect(conflictMarkup).toContain("Overwrite with mine");

    const versions: DesignVersion[] = [
      {
        id: "ver-2",
        designId: "p-1",
        versionNumber: 2,
        label: "Approved by vicar",
        document: {},
        createdBy: "alice",
        createdByName: "Alice Pastor",
        createdAt: "2026-12-26T10:00:00.000Z",
      },
    ];
    const historyMarkup = renderToStaticMarkup(
      <VersionHistoryDrawer
        canEdit={true}
        clientId="c1"
        loading={false}
        projectId="p-1"
        versions={versions}
        onClose={vi.fn()}
        onRefresh={vi.fn()}
        onRestored={vi.fn()}
      />,
    );
    expect(historyMarkup).toContain("Version history");
    expect(historyMarkup).toContain("Approved by vicar");
    expect(historyMarkup).toContain("Restore");

    const comments: DesignComment[] = [
      {
        id: "c-1",
        designId: "p-1",
        parentId: null,
        authorId: "bob",
        authorName: "Bob Cantor",
        body: "Check hymn number on slide 1",
        pageId: "page-1",
        layerId: "title-1",
        resolved: false,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: "2026-12-26T10:00:00.000Z",
        updatedAt: "2026-12-26T10:00:00.000Z",
      },
    ];
    const commentsMarkup = renderToStaticMarkup(
      <CommentsDrawer
        comments={comments}
        isOwner={true}
        loading={false}
        projectId="p-1"
        onClose={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    expect(commentsMarkup).toContain("Review comments");
    expect(commentsMarkup).toContain("Check hymn number on slide 1");
    expect(commentsMarkup).toContain("Page: page-1");
    expect(commentsMarkup).toContain("Layer: title-1");

    const templateModalMarkup = renderToStaticMarkup(
      <SaveTemplateModal
        document={{ width: 1920, height: 1080, background: "#fff", layers: [] }}
        project={{
          id: "p-1",
          name: "Sunday Slides",
          category: "Church Projector Slides",
          description: "",
          document: {},
          updatedAt: "2026-12-26T10:00:00.000Z",
        }}
        onClose={vi.fn()}
      />,
    );
    expect(templateModalMarkup).toContain("Save as template");
    expect(templateModalMarkup).toContain("Share with all parish users");
  });

  it("renders Motion mode toggle in Studio EditorScreen rail", () => {
    const markup = renderToStaticMarkup(
      <EditorScreen
        projectId="proj-1"
        config={{
          renderServiceUrl: "http://localhost:3420",
        }}
      />,
    );
    expect(markup).toContain("Design");
    expect(markup).toContain("Motion");
  });
});
