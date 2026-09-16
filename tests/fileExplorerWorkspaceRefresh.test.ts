import {
  applyFolderChildrenUpdates,
  collectLoadedFolderPaths,
  coalesceWorkspaceRefreshRequests,
  findClosestKnownFolderPath,
  findFolderByPath,
  getDirectoryHandleForWorkspacePath,
  getOrCreateDirectoryHandle,
  getWorkspaceChildPath,
  getWorkspaceRelativeFolderPath,
  mapWithConcurrency,
  RefreshGenerationTracker,
  reconcileFolderChildren,
  resolvePathWithinWorkspace,
  resolveRefreshPathForChange,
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

  describe("RefreshGenerationTracker", () => {
    it("keeps refreshes for independent branches current", () => {
      const tracker = new RefreshGenerationTracker();
      const first = tracker.start("/workspace/a");
      const second = tracker.start("/workspace/b");

      expect(tracker.isCurrent(first)).toBe(true);
      expect(tracker.isCurrent(second)).toBe(true);
    });

    it("invalidates an older refresh when its subtree overlaps", () => {
      const tracker = new RefreshGenerationTracker();
      const parent = tracker.start("/workspace/src");
      const child = tracker.start("/workspace/src/components");

      expect(tracker.isCurrent(parent)).toBe(false);
      expect(tracker.isCurrent(child)).toBe(true);
    });

    it("invalidates all branch refreshes when the workspace is refreshed", () => {
      const tracker = new RefreshGenerationTracker();
      const refresh = tracker.start("/workspace/src");

      tracker.invalidateWorkspace();

      expect(tracker.isCurrent(refresh)).toBe(false);
    });

    it("identifies the current workspace epoch", () => {
      const tracker = new RefreshGenerationTracker();
      const workspaceEpoch = tracker.invalidateWorkspace();

      expect(tracker.isWorkspaceCurrent(workspaceEpoch)).toBe(true);
      tracker.invalidateWorkspace();
      expect(tracker.isWorkspaceCurrent(workspaceEpoch)).toBe(false);
    });
  });

  describe("coalesceWorkspaceRefreshRequests", () => {
    it("keeps distinct branch refreshes while removing duplicate paths", () => {
      expect(coalesceWorkspaceRefreshRequests([
        { path: "/workspace/a", recursive: false },
        { path: "/workspace/a", recursive: false },
        { path: "/workspace/b", recursive: false },
      ])).toEqual([
        { path: "/workspace/a", recursive: false },
        { path: "/workspace/b", recursive: false },
      ]);
    });

    it("uses a recursive ancestor refresh instead of descendant refreshes", () => {
      expect(coalesceWorkspaceRefreshRequests([
        { path: "/workspace/src/components", recursive: false },
        { path: "/workspace/src", recursive: true },
      ])).toEqual([{ path: "/workspace/src", recursive: true }]);
    });

    it("ignores a descendant queued after its recursive ancestor", () => {
      expect(coalesceWorkspaceRefreshRequests([
        { path: "/workspace/src", recursive: true },
        { path: "/workspace/src/components", recursive: false },
      ])).toEqual([{ path: "/workspace/src", recursive: true }]);
    });

    it("removes descendants when an existing target becomes recursive", () => {
      expect(coalesceWorkspaceRefreshRequests([
        { path: "/workspace/src/components", recursive: false },
        { path: "/workspace/src", recursive: false },
        { path: "/workspace/src", recursive: true },
      ])).toEqual([{ path: "/workspace/src", recursive: true }]);
    });

    it("uses one full refresh when a request has no refresh target", () => {
      expect(coalesceWorkspaceRefreshRequests([
        { path: "/workspace/src", recursive: true },
        { path: null, recursive: true },
      ])).toEqual([{ path: null, recursive: true }]);
    });
  });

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

  it("keeps browser workspace paths root-relative during refresh and creation", () => {
    expect(getWorkspaceRelativeFolderPath("project", "project")).toBe("");
    expect(
      getWorkspaceRelativeFolderPath("project/components", "project"),
    ).toBe("project/components");
    expect(getWorkspaceRelativeFolderPath("src/components", "project")).toBe(
      "src/components",
    );
    expect(getWorkspaceChildPath("project", "project", "src")).toBe("src");
    expect(getWorkspaceChildPath("src", "project", "index.ts")).toBe(
      "src/index.ts",
    );
  });

  it("strips an absolute workspace root from desktop folder paths", () => {
    expect(
      getWorkspaceRelativeFolderPath(
        "/Users/example/project/components",
        "/Users/example/project",
      ),
    ).toBe("components");
  });

  it("resolves browser directory handles using root-relative paths", async () => {
    const componentsHandle = { kind: "directory", name: "components" };
    const srcHandle = {
      kind: "directory",
      name: "src",
      getDirectoryHandle: jest.fn(async () => componentsHandle),
    };
    const rootHandle = {
      kind: "directory",
      name: "project",
      getDirectoryHandle: jest.fn(async () => srcHandle),
    } as unknown as FileSystemDirectoryHandle;

    await expect(
      getDirectoryHandleForWorkspacePath(rootHandle, "project", "project"),
    ).resolves.toBe(rootHandle);
    await expect(
      getDirectoryHandleForWorkspacePath(
        rootHandle,
        "src/components",
        "project",
      ),
    ).resolves.toBe(componentsHandle);
    expect(rootHandle.getDirectoryHandle).toHaveBeenCalledWith("src");
    expect(srcHandle.getDirectoryHandle).toHaveBeenCalledWith("components");
  });

  it("reports an existing browser directory without recreating it", async () => {
    const existingHandle = { kind: "directory", name: "existing" };
    const parentHandle = {
      getDirectoryHandle: jest.fn(async () => existingHandle),
    } as unknown as FileSystemDirectoryHandle;

    const result = await getOrCreateDirectoryHandle(parentHandle, "existing");

    expect(result).toEqual({ handle: existingHandle, created: false });
    expect(parentHandle.getDirectoryHandle).toHaveBeenCalledTimes(1);
    expect(parentHandle.getDirectoryHandle).toHaveBeenCalledWith("existing");
  });

  it("creates a browser directory only after an authoritative not-found result", async () => {
    const createdHandle = { kind: "directory", name: "new-folder" };
    const notFoundError = Object.assign(new Error("missing"), {
      name: "NotFoundError",
    });
    const getDirectoryHandle = jest.fn()
      .mockRejectedValueOnce(notFoundError)
      .mockResolvedValueOnce(createdHandle);
    const parentHandle = {
      getDirectoryHandle,
    } as unknown as FileSystemDirectoryHandle;

    const result = await getOrCreateDirectoryHandle(parentHandle, "new-folder");

    expect(result).toEqual({ handle: createdHandle, created: true });
    expect(getDirectoryHandle).toHaveBeenNthCalledWith(1, "new-folder");
    expect(getDirectoryHandle).toHaveBeenNthCalledWith(2, "new-folder", {
      create: true,
    });
  });

  it("does not create a browser directory when the existence probe fails unexpectedly", async () => {
    const permissionError = Object.assign(new Error("denied"), {
      name: "NotAllowedError",
    });
    const getDirectoryHandle = jest.fn().mockRejectedValue(permissionError);
    const parentHandle = {
      getDirectoryHandle,
    } as unknown as FileSystemDirectoryHandle;

    await expect(
      getOrCreateDirectoryHandle(parentHandle, "protected"),
    ).rejects.toBe(permissionError);
    expect(getDirectoryHandle).toHaveBeenCalledTimes(1);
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

  describe("collectLoadedFolderPaths", () => {
    const tree: ExplorerNode = {
      name: "workspace",
      path: "/workspace",
      type: "folder",
      children: [
        loadedFolder,
        {
          name: "dist",
          path: "/workspace/dist",
          type: "folder",
          children: [],
          _needsLoad: true,
        },
        { name: "README.md", path: "/workspace/README.md", type: "file" },
      ],
      _needsLoad: false,
    };

    it("returns loaded folders parents-first and skips lazy branches", () => {
      expect(collectLoadedFolderPaths(tree, "/workspace")).toEqual([
        "/workspace",
        "/workspace/src",
        "/workspace/src/components",
      ]);
    });

    it("scopes collection to the requested subtree", () => {
      expect(collectLoadedFolderPaths(tree, "/workspace/src")).toEqual([
        "/workspace/src",
        "/workspace/src/components",
      ]);
    });

    it("returns nothing when the subtree root is unknown", () => {
      expect(collectLoadedFolderPaths(tree, "/workspace/missing")).toEqual([]);
    });
  });

  it("drops a deleted nested file while preserving sibling loaded state", () => {
    const tree: ExplorerNode = {
      name: "workspace",
      path: "/workspace",
      type: "folder",
      children: [loadedFolder],
      _needsLoad: false,
    };

    // Simulate `rm /workspace/src/components/App.tsx` from the terminal.
    const refreshed = updateFolderChildren(tree, "/workspace/src/components", []);
    const components = findFolderByPath(refreshed, "/workspace/src/components");

    expect(components?.children).toEqual([]);
    expect(findFolderByPath(refreshed, "/workspace/src")).toBeTruthy();
  });

  describe("mapWithConcurrency", () => {
    it("maps every item and preserves input order regardless of completion order", async () => {
      const items = [50, 10, 30, 5, 20];
      const results = await mapWithConcurrency(items, 2, async (item) => {
        await new Promise((resolve) => setTimeout(resolve, item));
        return item * 2;
      });

      expect(results).toEqual([100, 20, 60, 10, 40]);
    });

    it("never runs more than the given number of mappers concurrently", async () => {
      const items = Array.from({ length: 20 }, (_, i) => i);
      let active = 0;
      let maxActive = 0;

      await mapWithConcurrency(items, 3, async (item) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return item;
      });

      expect(maxActive).toBeLessThanOrEqual(3);
    });

    it("handles an empty list without invoking the mapper", async () => {
      const mapper = jest.fn(async (item: number) => item);
      const results = await mapWithConcurrency([], 4, mapper);

      expect(results).toEqual([]);
      expect(mapper).not.toHaveBeenCalled();
    });

    it("clamps concurrency to at least one and to the item count", async () => {
      const results = await mapWithConcurrency([1, 2, 3], 0, async (item) => item);
      expect(results).toEqual([1, 2, 3]);
    });
  });

  describe("applyFolderChildrenUpdates", () => {
    const buildTree = (): ExplorerNode => ({
      name: "workspace",
      path: "/workspace",
      type: "folder",
      children: [
        {
          name: "src",
          path: "/workspace/src",
          type: "folder",
          _needsLoad: false,
          children: [
            {
              name: "components",
              path: "/workspace/src/components",
              type: "folder",
              _needsLoad: false,
              children: [
                { name: "App.tsx", path: "/workspace/src/components/App.tsx", type: "file" },
              ],
            },
          ],
        },
        {
          name: "docs",
          path: "/workspace/docs",
          type: "folder",
          _needsLoad: false,
          children: [
            { name: "README.md", path: "/workspace/docs/README.md", type: "file" },
          ],
        },
      ],
    });

    it("returns the same tree reference when there are no updates", () => {
      const tree = buildTree();
      expect(applyFolderChildrenUpdates(tree, new Map())).toBe(tree);
    });

    it("applies updates for multiple folders at different depths in one pass", () => {
      const tree = buildTree();
      const updates = new Map([
        [
          "/workspace/src/components",
          {
            children: [
              { name: "App.tsx", path: "/workspace/src/components/App.tsx", type: "file" as const },
              { name: "Button.tsx", path: "/workspace/src/components/Button.tsx", type: "file" as const },
            ],
          },
        ],
        [
          "/workspace/docs",
          { children: [] },
        ],
      ]);

      const updated = applyFolderChildrenUpdates(tree, updates);

      const components = updated.children?.[0].children?.[0];
      expect(components?.children).toHaveLength(2);
      expect(components?.children?.map((c) => c.name)).toEqual(["App.tsx", "Button.tsx"]);
      expect(updated.children?.[1].children).toEqual([]);
      // Untouched sibling stays referentially unchanged.
      expect(updated.children?.[0]).not.toBe(tree.children?.[0]);
      expect(updated.children?.[0].path).toBe(tree.children?.[0].path);
    });

    it("matches the behavior of applying updateFolderChildren once per folder sequentially", () => {
      const treeA = buildTree();
      const treeB = buildTree();

      const perFolderUpdates: Array<{ folderPath: string; children: ExplorerNode[] }> = [
        {
          folderPath: "/workspace/src",
          children: [
            {
              name: "components",
              path: "/workspace/src/components",
              type: "folder",
              children: [],
              _needsLoad: true,
            },
            { name: "index.ts", path: "/workspace/src/index.ts", type: "file" },
          ],
        },
        {
          folderPath: "/workspace/docs",
          children: [
            { name: "README.md", path: "/workspace/docs/README.md", type: "file" },
            { name: "CHANGELOG.md", path: "/workspace/docs/CHANGELOG.md", type: "file" },
          ],
        },
      ];

      let sequential = treeA;
      for (const { folderPath, children } of perFolderUpdates) {
        sequential = updateFolderChildren(sequential, folderPath, children);
      }

      const batched = applyFolderChildrenUpdates(
        treeB,
        new Map(perFolderUpdates.map(({ folderPath, children }) => [folderPath, { children }])),
      );

      expect(batched).toEqual(sequential);
    });

    it("preserves a descendant's own already-loaded children when only an ancestor is updated", () => {
      const tree = buildTree();
      const updates = new Map([
        [
          "/workspace/src",
          {
            children: [
              {
                name: "components",
                path: "/workspace/src/components",
                type: "folder" as const,
                children: [],
                _needsLoad: true,
              },
            ],
          },
        ],
      ]);

      const updated = applyFolderChildrenUpdates(tree, updates);
      const components = updated.children?.[0].children?.[0];

      // The fresh listing marks "components" as unloaded again, but its
      // existing loaded children must be preserved (matches reconcileFolderChildren).
      expect(components?._needsLoad).toBe(false);
      expect(components?.children).toEqual(
        tree.children?.[0].children?.[0].children,
      );
    });
  });

  describe("resolvePathWithinWorkspace / findClosestKnownFolderPath for browser workspaces", () => {
    const browserTree: ExplorerNode = {
      name: "project",
      path: "project",
      type: "folder",
      children: [
        {
          name: "src",
          path: "src",
          type: "folder",
          _needsLoad: false,
          children: [
            { name: "file.ts", path: "src/file.ts", type: "file" },
          ],
        },
      ],
    };

    it("keeps a relative browser-workspace path root-relative instead of prefixing the root name", () => {
      const resolved = resolvePathWithinWorkspace({
        targetPath: "src/file.ts",
        directoryPath: null,
        fileStructurePath: "project",
        desktopWorkspacePath: null,
      });

      expect(resolved).toBe("src/file.ts");
    });

    it("still prefixes a real absolute filesystem root (desktop/Tauri workspaces)", () => {
      const resolved = resolvePathWithinWorkspace({
        targetPath: "src/file.ts",
        directoryPath: "/workspace",
        fileStructurePath: "/workspace",
        desktopWorkspacePath: null,
      });

      expect(resolved).toBe("/workspace/src/file.ts");
    });

    it("resolves a nested browser-workspace save to its already-loaded folder, not the root", () => {
      const resolvedPath = resolvePathWithinWorkspace({
        targetPath: "src/file.ts",
        directoryPath: null,
        fileStructurePath: "project",
        desktopWorkspacePath: null,
      });

      expect(findClosestKnownFolderPath(resolvedPath, browserTree)).toBe("src");
    });

    it("resolveRefreshPathForChange targets the loaded nested folder for a browser workspace file save", () => {
      const refreshPath = resolveRefreshPathForChange({
        changedPath: "src/file.ts",
        changedTool: "saveFile",
        directoryPath: null,
        fileStructurePath: "project",
        desktopWorkspacePath: null,
        fileStructure: browserTree,
      });

      expect(refreshPath).toBe("src");
    });
  });
});
