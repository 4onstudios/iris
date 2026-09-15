import {
  findFolderByPath,
  reconcileFolderChildren,
  updateFolderChildren,
} from "../src/components/fileExplorer/workspaceRefresh";
import { type ExplorerNode } from "../src/components/fileExplorer/types";

describe("file explorer workspace refresh", () => {
  const loadedFolder: ExplorerNode = {
    name: "src",
    path: "/workspace/src",
    type: "folder",
    children: [
      {
        name: "components",
        path: "/workspace/src/components",
        type: "folder",
        children: [
          {
            name: "App.tsx",
            path: "/workspace/src/components/App.tsx",
            type: "file",
          },
        ],
        _needsLoad: false,
      },
    ],
    _needsLoad: false,
  };

  it("finds a known folder independently of a React state updater", () => {
    const tree: ExplorerNode = {
      name: "workspace",
      path: "/workspace",
      type: "folder",
      children: [loadedFolder],
    };

    expect(findFolderByPath(tree, "/workspace/src/components")).toBe(
      loadedFolder.children?.[0],
    );
    expect(findFolderByPath(tree, "/workspace/missing")).toBeNull();
  });

  it("retains loaded descendant state while accepting refreshed entries", () => {
    const refreshedChildren: ExplorerNode[] = [
      {
        name: "src",
        path: "/workspace/src",
        type: "folder",
        children: [],
        _needsLoad: true,
      },
      {
        name: "README.md",
        path: "/workspace/README.md",
        type: "file",
      },
    ];

    const reconciled = reconcileFolderChildren([loadedFolder], refreshedChildren);

    expect(reconciled[0]).toEqual({
      ...refreshedChildren[0],
      children: loadedFolder.children,
      _needsLoad: false,
    });
    expect(reconciled[1]).toBe(refreshedChildren[1]);
  });

  it("uses authoritative refresh state for folders that were not loaded", () => {
    const lazyFolder: ExplorerNode = {
      name: "src",
      path: "/workspace/src",
      type: "folder",
      children: [],
      _needsLoad: true,
    };
    const refreshedFolder: ExplorerNode = {
      name: "src",
      path: "/workspace/src",
      type: "folder",
      children: [],
      _needsLoad: false,
    };

    const reconciled = reconcileFolderChildren([lazyFolder], [refreshedFolder]);

    expect(reconciled[0]).toBe(refreshedFolder);
    expect(reconciled[0]._needsLoad).toBe(false);
  });

  it("updates only the requested branch and preserves loaded descendants", () => {
    const tree: ExplorerNode = {
      name: "workspace",
      path: "/workspace",
      type: "folder",
      children: [loadedFolder],
    };
    const refreshedChildren: ExplorerNode[] = [
      {
        name: "src",
        path: "/workspace/src",
        type: "folder",
        children: [],
        _needsLoad: true,
      },
      {
        name: "new-file.ts",
        path: "/workspace/new-file.ts",
        type: "file",
      },
    ];

    const updated = updateFolderChildren(tree, "/workspace", refreshedChildren);

    expect(updated.children?.[0].children).toBe(loadedFolder.children);
    expect(updated.children?.[0]._needsLoad).toBe(false);
    expect(updated.children?.[1].path).toBe("/workspace/new-file.ts");
    expect(updateFolderChildren(tree, "/missing", refreshedChildren)).toBe(tree);
  });

  it("marks a newly created folder as loaded during its parent refresh", () => {
    const tree: ExplorerNode = {
      name: "workspace",
      path: "/workspace",
      type: "folder",
      children: [],
    };
    const newFolder: ExplorerNode = {
      name: "new-folder",
      path: "/workspace/new-folder",
      type: "folder",
      children: [],
      _needsLoad: true,
    };

    const updated = updateFolderChildren(
      tree,
      "/workspace",
      [newFolder],
      "/workspace/new-folder",
    );

    expect(updated.children?.[0]).toEqual({
      ...newFolder,
      children: [],
      _needsLoad: false,
    });
  });

  it("preserves lazy state when the folder already existed", () => {
    const existingFolder: ExplorerNode = {
      name: "existing",
      path: "/workspace/existing",
      type: "folder",
      children: [],
      _needsLoad: true,
    };
    const tree: ExplorerNode = {
      name: "workspace",
      path: "/workspace",
      type: "folder",
      children: [existingFolder],
    };

    const updated = updateFolderChildren(tree, "/workspace", [
      { ...existingFolder, _needsLoad: true },
    ]);

    expect(updated.children?.[0]._needsLoad).toBe(true);
  });
});
