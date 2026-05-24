import {
  collectWorkspaceFilePaths,
  countWorkspaceFiles,
  getWorkspaceSummaryFromRoot,
  shouldShowEmptyWorkspaceState,
} from "../src/library/workspaceSummary";

describe("workspaceSummary", () => {
  it("returns hasRoot false for undefined root", () => {
    expect(getWorkspaceSummaryFromRoot(undefined)).toEqual({
      hasRoot: false,
      fileCount: 0,
      isDefinitelyEmpty: false,
    });
  });

  it("returns hasRoot false for null root", () => {
    expect(getWorkspaceSummaryFromRoot(null)).toEqual({
      hasRoot: false,
      fileCount: 0,
      isDefinitelyEmpty: false,
    });
  });

  it("counts files recursively in workspace tree", () => {
    const root = {
      type: "folder",
      children: [
        { type: "file" },
        {
          type: "folder",
          children: [{ type: "file" }, { type: "file" }],
        },
      ],
    };

    expect(countWorkspaceFiles(root)).toBe(3);
  });

  it("returns zero files for empty folder root", () => {
    const summary = getWorkspaceSummaryFromRoot({
      type: "folder",
      children: [],
    });

    expect(summary).toEqual({
      hasRoot: true,
      fileCount: 0,
      isDefinitelyEmpty: true,
    });
  });

  it("shows empty workspace state when root exists, no files, and no active tab/file", () => {
    const show = shouldShowEmptyWorkspaceState({
      summary: { hasRoot: true, fileCount: 0, isDefinitelyEmpty: true },
      currentFile: null,
      activeTab: null,
    });

    expect(show).toBe(true);
  });

  it("does not show empty workspace state when a file is active", () => {
    const show = shouldShowEmptyWorkspaceState({
      summary: { hasRoot: true, fileCount: 0, isDefinitelyEmpty: true },
      currentFile: { path: "README.md" },
      activeTab: "README.md",
    });

    expect(show).toBe(false);
  });

  it("shows welcome state when workspace has files but no tab is open", () => {
    const show = shouldShowEmptyWorkspaceState({
      summary: { hasRoot: true, fileCount: 2, isDefinitelyEmpty: false },
      currentFile: null,
      activeTab: null,
    });

    expect(show).toBe(true);
  });

  it("collects file paths from nested workspace tree", () => {
    const paths = collectWorkspaceFilePaths({
      type: "folder",
      children: [
        { type: "file", path: "/repo/README.md" },
        {
          type: "folder",
          children: [{ type: "file", path: "/repo/src/index.ts" }],
        },
      ],
    });

    expect(paths).toEqual(new Set(["/repo/README.md", "/repo/src/index.ts"]));
  });

  it("returns empty set when root has no files", () => {
    expect(collectWorkspaceFilePaths({ type: "folder", children: [] }).size).toBe(0);
  });

  it("does not mark workspace as definitely empty when only lazy/unknown folder nodes exist", () => {
    const summary = getWorkspaceSummaryFromRoot({
      type: "folder",
      children: [{ type: "folder", children: [] }],
    });

    expect(summary.fileCount).toBe(0);
    expect(summary.isDefinitelyEmpty).toBe(false);

    const show = shouldShowEmptyWorkspaceState({
      summary,
      currentFile: null,
      activeTab: null,
    });

    expect(show).toBe(true);
  });

  it("shows welcome state for folder-only partially scanned trees when no tab is open", () => {
    const summary = getWorkspaceSummaryFromRoot({
      type: "folder",
      children: [
        { type: "folder", children: [] },
        { type: "folder", children: [] },
      ],
    });

    expect(summary.fileCount).toBe(0);
    expect(summary.isDefinitelyEmpty).toBe(false);

    expect(
      shouldShowEmptyWorkspaceState({
        summary,
        currentFile: null,
        activeTab: null,
      }),
    ).toBe(true);
  });
});
