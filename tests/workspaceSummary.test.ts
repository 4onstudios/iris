import {
  collectWorkspaceFilePaths,
  countWorkspaceFiles,
  getWorkspaceSummaryFromRoot,
  shouldShowEmptyWorkspaceState,
} from "../src/library/workspaceSummary";

describe("workspaceSummary", () => {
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

    expect(summary).toEqual({ hasRoot: true, fileCount: 0 });
  });

  it("shows empty workspace state when root exists, no files, and no active tab/file", () => {
    const show = shouldShowEmptyWorkspaceState({
      summary: { hasRoot: true, fileCount: 0 },
      currentFile: null,
      activeTab: null,
    });

    expect(show).toBe(true);
  });

  it("does not show empty workspace state when a file is active", () => {
    const show = shouldShowEmptyWorkspaceState({
      summary: { hasRoot: true, fileCount: 0 },
      currentFile: { path: "README.md" },
      activeTab: "README.md",
    });

    expect(show).toBe(false);
  });

  it("does not show empty workspace state when workspace has files", () => {
    const show = shouldShowEmptyWorkspaceState({
      summary: { hasRoot: true, fileCount: 2 },
      currentFile: null,
      activeTab: null,
    });

    expect(show).toBe(false);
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
});
