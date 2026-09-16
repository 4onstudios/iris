/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockLoadDirectoryHandle = jest.fn();
const mockUpdateWorkspace = jest.fn();
const mockEventBusSubscribe = jest.fn((..._args: unknown[]) => jest.fn());
const mockEventBusEmit = jest.fn();
const mockIsTauri = jest.fn(() => false);
const mockDialogOpen = jest.fn();
const mockOpenDesktopWorkspaceWindow = jest.fn();
const mockOpenEmptyDesktopWorkspaceWindow = jest.fn();
const mockConsumeEmptyWorkspaceLaunch = jest.fn(() => false);
const mockHasEmptyWorkspaceLaunch = jest.fn(() => false);
const mockTauriListen = jest.fn((_eventName: unknown, _handler: unknown) =>
  Promise.resolve(jest.fn()),
);
const mockGetDesktopWorkspacePath = jest.fn(() => null as string | null);
const mockTauriReadDir = jest.fn();
const mockTauriReadFile = jest.fn();
const mockTauriImport = jest.fn();
const mockGetRecentWorkspaces = jest.fn(async () => []);
const mockInvoke = jest.fn();
const mockExplorerTreeRender = jest.fn();

jest.mock("../src/styles/FileExplorer.css", () => ({}), { virtual: true });

jest.mock("../src/routes/App", () => {
  const React = require("react");
  return {
    FileContext: React.createContext({
      openFile: () => undefined,
      closeAllTabs: () => undefined,
    }),
  };
});

jest.mock("../src/library/fileSystemDB", () => ({
  saveDirectoryHandle: jest.fn(),
  loadDirectoryHandle: (...args: unknown[]) => mockLoadDirectoryHandle(...args),
  clearPersistedData: jest.fn(),
  saveFileHandle: jest.fn(),
}));

jest.mock("../src/contexts/WorkspaceContext", () => ({
  useWorkspace: () => ({ updateWorkspace: mockUpdateWorkspace }),
}));

jest.mock("../src/library/tauri", () => ({
  isTauri: () => mockIsTauri(),
  tauriPath: {
    homeDir: jest.fn(async () => "/Users/test"),
  },
  fileSystem: {
    readDir: (path: string) => mockTauriReadDir(path),
    readFile: (path: string) => mockTauriReadFile(path),
  },
  dialog: {
    open: (options: unknown) => mockDialogOpen(options),
  },
}));

jest.mock("../src/library/desktopWorkspace", () => ({
  consumeEmptyWorkspaceLaunch: () => mockConsumeEmptyWorkspaceLaunch(),
  hasEmptyWorkspaceLaunch: () => mockHasEmptyWorkspaceLaunch(),
  getDesktopWorkspacePath: () => mockGetDesktopWorkspacePath(),
  setDesktopWorkspacePath: jest.fn(),
  clearDesktopWorkspacePath: jest.fn(),
  openDesktopWorkspaceWindow: (workspacePath: string) =>
    mockOpenDesktopWorkspaceWindow(workspacePath),
  openEmptyDesktopWorkspaceWindow: () => mockOpenEmptyDesktopWorkspaceWindow(),
}));

jest.mock("@tauri-apps/api/event", () => ({
  listen: (eventName: unknown, handler: unknown) =>
    mockTauriListen(eventName, handler),
}));

jest.mock("../src/library/iconSizes", () => ({
  ICON_SIZE: {
    compact: 14,
    control: 16,
  },
}));

jest.mock("../src/library/fileTypes", () => ({
  getFileConfig: () => ({
    language: "plaintext",
    color: "#999",
    icon: () => null,
  }),
  isBinaryPreviewFile: () => false,
  isImageFile: () => false,
  resolveFileViewerType: () => "code",
}));

jest.mock("../src/library/fileOpenErrors", () => ({
  getFileOpenErrorMessage: () => "open error",
  getWorkspaceBoundaryErrorMessage: () => "boundary",
  getWorkspaceSelectionErrorMessage: () => "selection",
}));

jest.mock("../src/library/tauriImport", () => ({
  tauriImport: (...args: unknown[]) => mockTauriImport(...args),
}));

jest.mock("../src/library/workspaceRecents", () => ({
  getRecentWorkspaces: () => mockGetRecentWorkspaces(),
}));

jest.mock("../src/library/eventBus", () => ({
  eventBus: {
    subscribe: (eventName: unknown, handler: unknown) =>
      mockEventBusSubscribe(eventName, handler),
    emit: (...args: unknown[]) => mockEventBusEmit(...args),
  },
  Events: {
    FILE_SAVE: "FILE_SAVE",
    FILE_SELECT: "FILE_SELECT",
    OPEN_FILE_BY_PATH: "OPEN_FILE_BY_PATH",
    OPEN_WORKSPACE_DIALOG: "OPEN_WORKSPACE_DIALOG",
    NEW_FILE: "NEW_FILE",
    NEW_FOLDER: "NEW_FOLDER",
    CLOSE_WORKSPACE: "CLOSE_WORKSPACE",
    REFRESH_WORKSPACE: "REFRESH_WORKSPACE",
    WORKSPACE_FILES_CHANGED: "WORKSPACE_FILES_CHANGED",
    OPEN_WORKSPACE_PATH: "OPEN_WORKSPACE_PATH",
    OPEN_SEARCH_PANEL: "OPEN_SEARCH_PANEL",
    NAVIGATE_BACK: "NAVIGATE_BACK",
    NAVIGATE_FORWARD: "NAVIGATE_FORWARD",
  },
}));

jest.mock("../src/library/workspaceAccess", () => ({
  isPathWithinHomeDirectory: () => true,
  isPathWithinRoot: () => true,
}));

jest.mock("../src/components/icons", () => ({
  Folder: () => null,
  FolderOpen: () => null,
  ChevronRight: () => null,
  Refresh: () => null,
}));

jest.mock("../src/components/fileExplorer/ExplorerTree", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: (props: any) => {
      mockExplorerTreeRender(props);
      const rootChildren = Array.isArray(props?.rootNode?.children)
        ? props.rootNode.children.map((child: { name?: string }) => child?.name || "")
        : [];

      return React.createElement(
        "div",
        {
          "data-testid": "mock-explorer-tree",
          "data-expanded": JSON.stringify(Array.from(props?.expandedFolders || [])),
          "data-selected": props?.selectedFile || "",
        },
        rootChildren.join(" "),
      );
    },
  };
});

import FileExplorer from "../src/components/fileExplorer/Explorer";
import NativeMenuEventBridge from "../src/components/NativeMenuEventBridge";
const { FileContext } = require("../src/routes/App") as {
  FileContext: React.Context<any>;
};

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("FileExplorer refresh bootstrap", () => {
  let container: HTMLDivElement;
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);

    jest.clearAllMocks();
    mockIsTauri.mockReturnValue(false);
    mockDialogOpen.mockReset();
    mockOpenDesktopWorkspaceWindow.mockReset();
    mockOpenEmptyDesktopWorkspaceWindow.mockReset();
    mockConsumeEmptyWorkspaceLaunch.mockReset();
    mockHasEmptyWorkspaceLaunch.mockReset();
    mockEventBusEmit.mockReset();
    mockGetRecentWorkspaces.mockReset();
    mockGetRecentWorkspaces.mockResolvedValue([]);
    mockTauriImport.mockReset();
    mockTauriImport.mockResolvedValue({
      invoke: mockInvoke,
    });
    mockConsumeEmptyWorkspaceLaunch.mockReturnValue(false);
    mockTauriListen.mockReset();
    mockTauriListen.mockImplementation(() => Promise.resolve(jest.fn()));
    mockGetDesktopWorkspacePath.mockReset();
    mockGetDesktopWorkspacePath.mockReturnValue(null);
    mockTauriReadDir.mockReset();
    mockTauriReadDir.mockResolvedValue([]);
    mockTauriReadFile.mockReset();
    mockTauriImport.mockReset();
    mockInvoke.mockReset();
    mockInvoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "list_workspace_tree") {
        const cwd = typeof args?.cwd === "string" ? args.cwd : "/workspace";
        return Promise.resolve([
          {
            name: "hello.ts",
            path: `${cwd}/hello.ts`,
            isDirectory: false,
            isFile: true,
            hasChildren: false,
          },
        ]);
      }

      if (command === "list_workspace_dir") {
        const pathArg = typeof args?.path === "string" ? args.path : "/workspace";
        return Promise.resolve([
          {
            name: "hello.ts",
            path: `${pathArg}/hello.ts`,
            isDirectory: false,
            isFile: true,
            hasChildren: false,
          },
        ]);
      }

      if (command === "get_git_status") {
        return Promise.resolve({ files: [] });
      }

      return Promise.resolve(undefined);
    });

    mockTauriImport.mockImplementation((moduleName: unknown) => {
      if (moduleName === "@tauri-apps/api/tauri") {
        return Promise.resolve({ invoke: mockInvoke });
      }
      if (moduleName === "@tauri-apps/api/os") {
        return Promise.resolve({ platform: async () => "macos" });
      }
      return Promise.resolve({});
    });
    localStorage.clear();

    mockLoadDirectoryHandle.mockResolvedValue(null);
    (window as any).workspaceStructure = null;
    (window as any).directoryHandle = null;
    alertSpy = jest.spyOn(window, "alert").mockImplementation(() => undefined);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.useRealTimers();
    alertSpy.mockRestore();
  });

  it("loads folder from persisted handle when refresh is clicked with no loaded tree", async () => {
    const persistedHandle = {
      name: "project",
      kind: "directory",
      queryPermission: jest.fn(async () => "granted"),
      values: async function* values() {
        yield { kind: "file", name: "hello.ts" };
      },
    } as unknown as FileSystemDirectoryHandle;

    mockLoadDirectoryHandle.mockResolvedValue(persistedHandle);

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile: jest.fn(),
              closeAllTabs: jest.fn(),
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const refreshButton = container.querySelector(".refresh-btn") as HTMLButtonElement | null;
    expect(refreshButton).toBeTruthy();

    await act(async () => {
      refreshButton?.click();
    });
    await flushPromises();

    expect(mockLoadDirectoryHandle).toHaveBeenCalledTimes(1);
    expect(persistedHandle.queryPermission).toHaveBeenCalledWith({ mode: "readwrite" });
    expect(mockUpdateWorkspace).toHaveBeenCalledWith("/workspace/project", "project");
    expect(container.textContent).toContain("hello.ts");
  });

  it("preserves the current tree when a branch refresh fails", async () => {
    mockIsTauri.mockReturnValue(true);
    mockDialogOpen.mockResolvedValue("/workspace");
    const workspaceChangedHandlerRef: {
      current?: (payload?: unknown) => void;
    } = {};
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      if (eventName === "WORKSPACE_FILES_CHANGED") {
        workspaceChangedHandlerRef.current = handler as (payload?: unknown) => void;
      }
      return jest.fn();
    });
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile: jest.fn(),
              closeAllTabs: jest.fn(),
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();
    expect(container.textContent).toContain("hello.ts");

    mockInvoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "list_workspace_dir") {
        return Promise.reject(new Error("temporary read failure"));
      }
      if (command === "list_workspace_tree") {
        const cwd = typeof args?.cwd === "string" ? args.cwd : "/workspace";
        return Promise.resolve([
          {
            name: "hello.ts",
            path: `${cwd}/hello.ts`,
            isDirectory: false,
            isFile: true,
            hasChildren: false,
          },
        ]);
      }
      if (command === "get_git_status") {
        return Promise.resolve({ files: [] });
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      workspaceChangedHandlerRef.current?.({
        path: "/workspace/new-file.ts",
        tool: "createFile",
      });
      jest.advanceTimersByTime(300);
    });
    await flushPromises();

    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_dir", {
      path: "/workspace",
    });
    expect(
      mockInvoke.mock.calls.filter(([command]) => command === "list_workspace_tree"),
    ).toHaveLength(1);
    expect(container.textContent).toContain("hello.ts");
    consoleErrorSpy.mockRestore();
  });

  it("refreshes the affected branch when a saved-file signal is emitted", async () => {
    mockIsTauri.mockReturnValue(true);
    mockDialogOpen.mockResolvedValue("/workspace");
    const fileSaveHandlers: Array<(payload?: unknown) => void> = [];
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      if (eventName === "FILE_SAVE") {
        fileSaveHandlers.push(handler as (payload?: unknown) => void);
      }
      return jest.fn();
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile: jest.fn(),
              closeAllTabs: jest.fn(),
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();

    mockInvoke.mockClear();
    await act(async () => {
      for (const handler of fileSaveHandlers) {
        handler({ path: "/workspace/hello.ts" });
      }
      jest.advanceTimersByTime(300);
    });
    await flushPromises();

    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_dir", {
      path: "/workspace",
    });
  });

  it("removes a deleted nested file when a recursive workspace signal arrives", async () => {
    mockIsTauri.mockReturnValue(true);
    mockDialogOpen.mockResolvedValue("/workspace");
    const workspaceHandlers: Array<(payload?: unknown) => void> = [];
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      if (eventName === "WORKSPACE_FILES_CHANGED") {
        workspaceHandlers.push(handler as (payload?: unknown) => void);
      }
      return jest.fn();
    });

    let doomedFileExists = true;
    mockInvoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      const entriesFor = (dir: string) => {
        if (dir === "/workspace") {
          return [
            {
              name: "src",
              path: "/workspace/src",
              isDirectory: true,
              isFile: false,
              hasChildren: true,
              children: [
                {
                  name: "doomed.ts",
                  path: "/workspace/src/doomed.ts",
                  isDirectory: false,
                  isFile: true,
                  hasChildren: false,
                },
              ],
            },
          ];
        }

        if (dir === "/workspace/src") {
          return doomedFileExists
            ? [
                {
                  name: "doomed.ts",
                  path: "/workspace/src/doomed.ts",
                  isDirectory: false,
                  isFile: true,
                  hasChildren: false,
                },
              ]
            : [];
        }

        return [];
      };

      if (command === "list_workspace_tree") {
        return Promise.resolve(
          entriesFor(typeof args?.cwd === "string" ? args.cwd : "/workspace"),
        );
      }
      if (command === "list_workspace_dir") {
        return Promise.resolve(
          entriesFor(typeof args?.path === "string" ? args.path : "/workspace"),
        );
      }
      if (command === "get_git_status") {
        return Promise.resolve({ files: [] });
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: { openFile: jest.fn(), closeAllTabs: jest.fn() },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();

    const findNode = (node: any, path: string): any => {
      if (!node) return null;
      if (node.path === path) return node;
      for (const child of node.children || []) {
        const match = findNode(child, path);
        if (match) return match;
      }
      return null;
    };

    const treeBefore = mockExplorerTreeRender.mock.calls.at(-1)?.[0]?.rootNode;
    expect(findNode(treeBefore, "/workspace/src/doomed.ts")).toBeTruthy();

    // The file is removed outside the app (e.g. `rm` in the terminal), so the
    // signal can only name the working directory.
    doomedFileExists = false;
    await act(async () => {
      for (const handler of workspaceHandlers) {
        handler({ path: "/workspace", tool: "terminalCommand", recursive: true });
      }
      jest.advanceTimersByTime(300);
    });
    await flushPromises();

    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_dir", {
      path: "/workspace/src",
    });

    const treeAfter = mockExplorerTreeRender.mock.calls.at(-1)?.[0]?.rootNode;
    expect(findNode(treeAfter, "/workspace/src")).toBeTruthy();
    expect(findNode(treeAfter, "/workspace/src/doomed.ts")).toBeNull();
  });

  it("refreshes only the source and destination branches when moving a node", async () => {
    mockIsTauri.mockReturnValue(true);
    mockDialogOpen.mockResolvedValue("/workspace");
    let moved = false;
    const renameMock = jest.fn(async () => {
      moved = true;
    });
    mockTauriImport.mockImplementation((moduleName: unknown) => {
      if (moduleName === "@tauri-apps/plugin-fs") {
        return Promise.resolve({ rename: renameMock });
      }
      if (moduleName === "@tauri-apps/api/tauri") {
        return Promise.resolve({ invoke: mockInvoke });
      }
      if (moduleName === "@tauri-apps/api/os") {
        return Promise.resolve({ platform: async () => "macos" });
      }
      return Promise.resolve({});
    });

    mockInvoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      const entriesFor = (dir: string) => {
        if (dir === "/workspace") {
          return [
            ...(moved
              ? []
              : [{
                  name: "hello.ts",
                  path: "/workspace/hello.ts",
                  isDirectory: false,
                  isFile: true,
                  hasChildren: false,
                }]),
            {
              name: "src",
              path: "/workspace/src",
              isDirectory: true,
              isFile: false,
              hasChildren: false,
              children: [],
            },
          ];
        }
        if (dir === "/workspace/src" && moved) {
          return [{
            name: "hello.ts",
            path: "/workspace/src/hello.ts",
            isDirectory: false,
            isFile: true,
            hasChildren: false,
          }];
        }
        return [];
      };

      if (command === "list_workspace_tree") {
        return Promise.resolve(
          entriesFor(typeof args?.cwd === "string" ? args.cwd : "/workspace"),
        );
      }
      if (command === "list_workspace_dir") {
        return Promise.resolve(
          entriesFor(typeof args?.path === "string" ? args.path : "/workspace"),
        );
      }
      if (command === "get_git_status") {
        return Promise.resolve({ files: [] });
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: { openFile: jest.fn(), closeAllTabs: jest.fn() },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();

    mockInvoke.mockClear();
    const onMoveItem = mockExplorerTreeRender.mock.calls.at(-1)?.[0]?.onMoveItem;
    await act(async () => {
      await onMoveItem?.("/workspace/hello.ts", "/workspace/src");
    });
    await flushPromises();

    expect(renameMock).toHaveBeenCalledWith(
      "/workspace/hello.ts",
      "/workspace/src/hello.ts",
    );
    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_dir", {
      path: "/workspace",
    });
    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_dir", {
      path: "/workspace/src",
    });
    expect(
      mockInvoke.mock.calls.filter(([command]) => command === "list_workspace_tree"),
    ).toHaveLength(0);

    const findNode = (
      node: { path?: string; children?: unknown[] } | null | undefined,
      path: string,
    ): unknown => {
      if (!node) return null;
      if (node.path === path) return node;
      for (const child of node.children || []) {
        const found = findNode(
          child as { path?: string; children?: unknown[] },
          path,
        );
        if (found) return found;
      }
      return null;
    };
    const treeAfterMove = mockExplorerTreeRender.mock.calls.at(-1)?.[0]?.rootNode;
    expect(findNode(treeAfterMove, "/workspace/hello.ts")).toBeNull();
    expect(findNode(treeAfterMove, "/workspace/src/hello.ts")).toBeTruthy();
  });

  it("discards a queued pathless refresh when the workspace changes", async () => {
    mockIsTauri.mockReturnValue(true);
    const eventHandlers = new Map<string, (payload?: unknown) => void>();
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      eventHandlers.set(
        String(eventName),
        handler as (payload?: unknown) => void,
      );
      return jest.fn();
    });
    mockDialogOpen.mockResolvedValue("/workspace/one");
    mockInvoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "list_workspace_tree") {
        const cwd = String(args?.cwd);
        return Promise.resolve([{
          name: cwd.endsWith("/two") ? "two.ts" : "one.ts",
          path: `${cwd}/${cwd.endsWith("/two") ? "two.ts" : "one.ts"}`,
          isDirectory: false,
          isFile: true,
          hasChildren: false,
        }]);
      }
      if (command === "get_git_status") {
        return Promise.resolve({ files: [] });
      }
      return Promise.resolve([]);
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          { value: { openFile: jest.fn(), closeAllTabs: jest.fn() } },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    await act(async () => {
      (container.querySelector(".open-folder-btn") as HTMLButtonElement)?.click();
    });
    await flushPromises();

    act(() => {
      eventHandlers.get("WORKSPACE_FILES_CHANGED")?.({});
    });
    await act(async () => {
      eventHandlers.get("OPEN_WORKSPACE_PATH")?.({ path: "/workspace/two" });
    });
    await flushPromises();

    act(() => {
      jest.advanceTimersByTime(300);
    });
    await flushPromises();

    const tree = mockExplorerTreeRender.mock.calls.at(-1)?.[0]?.rootNode;
    expect(tree.path).toBe("/workspace/two");
    expect(tree.children?.map((child: { name: string }) => child.name)).toEqual([
      "two.ts",
    ]);
    expect(
      mockInvoke.mock.calls.filter(
        ([command, args]) =>
          command === "list_workspace_tree" &&
          (args as { cwd?: string } | undefined)?.cwd === "/workspace/one",
      ),
    ).toHaveLength(1);
  });

  it("keeps loaded descendants when a nested branch read fails", async () => {
    mockIsTauri.mockReturnValue(true);
    mockDialogOpen.mockResolvedValue("/workspace");
    const workspaceHandlers: Array<(payload?: unknown) => void> = [];
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      if (eventName === "WORKSPACE_FILES_CHANGED") {
        workspaceHandlers.push(handler as (payload?: unknown) => void);
      }
      return jest.fn();
    });
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    let failReads = false;
    const nestedEntries = (dir: string) => {
      if (dir === "/workspace") {
        return [
          {
            name: "src",
            path: "/workspace/src",
            isDirectory: true,
            isFile: false,
            hasChildren: true,
            children: [
              {
                name: "keep.ts",
                path: "/workspace/src/keep.ts",
                isDirectory: false,
                isFile: true,
                hasChildren: false,
              },
            ],
          },
        ];
      }
      if (dir === "/workspace/src") {
        return [
          {
            name: "keep.ts",
            path: "/workspace/src/keep.ts",
            isDirectory: false,
            isFile: true,
            hasChildren: false,
          },
        ];
      }
      return [];
    };

    mockInvoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "list_workspace_tree") {
        return Promise.resolve(
          nestedEntries(typeof args?.cwd === "string" ? args.cwd : "/workspace"),
        );
      }
      if (command === "list_workspace_dir") {
        if (failReads) {
          // Matches the backend contract: an unreadable directory rejects
          // rather than resolving to an empty listing.
          return Promise.reject(new Error("permission denied"));
        }
        return Promise.resolve(
          nestedEntries(typeof args?.path === "string" ? args.path : "/workspace"),
        );
      }
      if (command === "get_git_status") {
        return Promise.resolve({ files: [] });
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          { value: { openFile: jest.fn(), closeAllTabs: jest.fn() } },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();

    const findNode = (node: any, path: string): any => {
      if (!node) return null;
      if (node.path === path) return node;
      for (const child of node.children || []) {
        const match = findNode(child, path);
        if (match) return match;
      }
      return null;
    };

    expect(
      findNode(
        mockExplorerTreeRender.mock.calls.at(-1)?.[0]?.rootNode,
        "/workspace/src/keep.ts",
      ),
    ).toBeTruthy();

    expect(workspaceHandlers.length).toBeGreaterThan(0);

    failReads = true;
    const treeCallsBefore = mockInvoke.mock.calls.filter(
      ([command]) => command === "list_workspace_tree",
    ).length;
    const dirCallsBefore = mockInvoke.mock.calls.filter(
      ([command]) => command === "list_workspace_dir",
    ).length;

    await act(async () => {
      for (const handler of workspaceHandlers) {
        handler({ path: "/workspace", tool: "terminalCommand", recursive: true });
      }
      jest.advanceTimersByTime(300);
    });
    await flushPromises();

    // The refresh must have actually attempted a (failing) branch read.
    expect(
      mockInvoke.mock.calls.filter(([command]) => command === "list_workspace_dir")
        .length,
    ).toBeGreaterThan(dirCallsBefore);

    // A failed read must not trigger the destructive bounded-depth rebuild.
    expect(
      mockInvoke.mock.calls.filter(([command]) => command === "list_workspace_tree")
        .length,
    ).toBe(treeCallsBefore);

    // The read failed, so the tree must be left exactly as it was rather than
    // erasing children or falling back to a bounded-depth rebuild.
    const treeAfter = mockExplorerTreeRender.mock.calls.at(-1)?.[0]?.rootNode;
    expect(findNode(treeAfter, "/workspace/src/keep.ts")).toBeTruthy();
    consoleErrorSpy.mockRestore();
  });

  it("registers and cleans up native menu listeners while Explorer is unmounted", async () => {
    mockIsTauri.mockReturnValue(true);

    await act(async () => {
      ReactDOM.render(
        React.createElement(NativeMenuEventBridge),
        container,
      );
    });
    await flushPromises();

    expect(mockTauriListen).toHaveBeenCalledWith(
      "airis-menu-open-folder",
      expect.any(Function),
    );
    const cleanup = await mockTauriListen.mock.results[0].value;
    expect(cleanup).not.toHaveBeenCalled();

    act(() => {
      ReactDOM.unmountComponentAtNode(container);
    });
    await flushPromises();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("dispatches every native menu command to its mapped app event", async () => {
    mockIsTauri.mockReturnValue(true);

    await act(async () => {
      ReactDOM.render(React.createElement(NativeMenuEventBridge), container);
    });
    await flushPromises();

    const expectedMappings = [
      ["airis-menu-open-folder", "OPEN_WORKSPACE_DIALOG"],
      ["airis-menu-new-file", "NEW_FILE"],
      ["airis-menu-new-folder", "NEW_FOLDER"],
      ["airis-menu-close-workspace", "CLOSE_WORKSPACE"],
      ["airis-menu-refresh-workspace", "REFRESH_WORKSPACE"],
      ["airis-menu-search", "OPEN_SEARCH_PANEL"],
      ["airis-menu-navigate-back", "NAVIGATE_BACK"],
      ["airis-menu-navigate-forward", "NAVIGATE_FORWARD"],
    ] as const;

    for (const [eventName, appEvent] of expectedMappings) {
      const registration = mockTauriListen.mock.calls.find(
        ([registeredEvent]) => registeredEvent === eventName,
      );
      expect(registration).toBeDefined();
      const handler = registration?.[1] as () => void;
      handler();
      expect(mockEventBusEmit).toHaveBeenLastCalledWith(appEvent);
    }
  });

  it("cleans up registered listeners when another registration fails", async () => {
    mockIsTauri.mockReturnValue(true);
    mockTauriListen
      .mockImplementationOnce(() => Promise.reject(new Error("registration failed")));

    await act(async () => {
      ReactDOM.render(
        React.createElement(NativeMenuEventBridge),
        container,
      );
    });
    await flushPromises();

    const successfulCleanup = await mockTauriListen.mock.results[1].value;
    act(() => {
      ReactDOM.unmountComponentAtNode(container);
    });
    await flushPromises();

    expect(successfulCleanup).toHaveBeenCalledTimes(1);
  });

  it("loads folder in current window when no workspace is open", async () => {
    mockIsTauri.mockReturnValue(true);
    mockDialogOpen.mockResolvedValue("/Users/test/project");
    mockOpenDesktopWorkspaceWindow.mockResolvedValue(true);
    const closeAllTabs = jest.fn();

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile: jest.fn(),
              closeAllTabs,
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    expect(openFolderButton).toBeTruthy();

    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();

    expect(mockDialogOpen).toHaveBeenCalledWith({
      directory: true,
      multiple: false,
      title: "Select Folder",
      defaultPath: undefined,
      canCreateDirectories: false,
      fileAccessMode: "scoped",
      recursive: true,
    });
    expect(mockOpenDesktopWorkspaceWindow).not.toHaveBeenCalled();
    expect(closeAllTabs).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_tree", {
      cwd: "/Users/test/project",
      maxDepth: 2,
    });
    expect(mockUpdateWorkspace).toHaveBeenCalledWith(
      "/Users/test/project",
      "project",
    );
  });

  it("opens a new desktop window when a workspace is already open", async () => {
    mockIsTauri.mockReturnValue(true);
    mockGetDesktopWorkspacePath.mockReturnValue("/Users/test/existing-workspace");
    mockDialogOpen.mockResolvedValue("/Users/test/project");
    mockOpenDesktopWorkspaceWindow.mockResolvedValue(true);
    const closeAllTabs = jest.fn();

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile: jest.fn(),
              closeAllTabs,
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    expect(openFolderButton).toBeTruthy();

    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();

    expect(mockDialogOpen).toHaveBeenCalledWith({
      directory: true,
      multiple: false,
      title: "Select Folder",
      defaultPath: "/Users/test/existing-workspace",
      canCreateDirectories: false,
      fileAccessMode: "scoped",
      recursive: true,
    });
    expect(mockOpenDesktopWorkspaceWindow).toHaveBeenCalledWith(
      "/Users/test/project",
    );
    expect(closeAllTabs).not.toHaveBeenCalled();
  });

  it("opens outside-workspace files when OPEN_FILE_BY_PATH allows it", async () => {
    mockIsTauri.mockReturnValue(true);

    const openFile = jest.fn();
    const subscribedHandlerRef: { current?: (payload?: unknown) => void } = {};
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      if (eventName === "OPEN_FILE_BY_PATH") {
        subscribedHandlerRef.current = handler as (payload?: unknown) => void;
      }
      return jest.fn();
    });

    mockTauriReadFile.mockResolvedValue("declare const test: string;");

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile,
              closeAllTabs: jest.fn(),
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    await act(async () => {
      subscribedHandlerRef.current?.({
        path: "/outside/lib.es2015.core.d.ts",
        allowOutsideWorkspace: true,
      });
    });
    await flushPromises();

    expect(openFile).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/outside/lib.es2015.core.d.ts",
        name: "lib.es2015.core.d.ts",
      }),
      expect.objectContaining({ allowOutsideWorkspace: true }),
    );
    expect(alertSpy).not.toHaveBeenCalledWith("boundary");
  });

  it("resolves workspace-relative OPEN_FILE_BY_PATH payloads", async () => {
    mockIsTauri.mockReturnValue(true);
    mockGetDesktopWorkspacePath.mockReturnValue("/Users/test/project");

    const openFile = jest.fn();
    const subscribedHandlerRef: { current?: (payload?: unknown) => void } = {};
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      if (eventName === "OPEN_FILE_BY_PATH") {
        subscribedHandlerRef.current = handler as (payload?: unknown) => void;
      }
      return jest.fn();
    });

    mockTauriReadFile.mockResolvedValue("assert True\n");

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile,
              closeAllTabs: jest.fn(),
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });
    await flushPromises();

    await act(async () => {
      subscribedHandlerRef.current?.({
        path: "web/api/tests/test_site.py",
      });
    });
    await flushPromises();

    expect(openFile).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/Users/test/project/web/api/tests/test_site.py",
        name: "test_site.py",
      }),
      expect.any(Object),
    );
  });

  it("expands ancestor folders when FILE_SELECT is emitted", async () => {
    mockIsTauri.mockReturnValue(true);
    mockDialogOpen.mockResolvedValue("/Users/test/project");

    const fileSelectHandlerRef: { current?: (payload?: unknown) => void } = {};
    mockEventBusSubscribe.mockImplementation((eventName: unknown, handler: unknown) => {
      if (eventName === "FILE_SELECT") {
        fileSelectHandlerRef.current = handler as (payload?: unknown) => void;
      }
      return jest.fn();
    });

    mockInvoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "list_workspace_tree") {
        const cwd = typeof args?.cwd === "string" ? args.cwd : "/Users/test/project";
        return Promise.resolve([
          {
            name: "src",
            path: `${cwd}/src`,
            isDirectory: true,
            isFile: false,
            hasChildren: true,
            children: [
              {
                name: "components",
                path: `${cwd}/src/components`,
                isDirectory: true,
                isFile: false,
                hasChildren: true,
                children: [
                  {
                    name: "App.tsx",
                    path: `${cwd}/src/components/App.tsx`,
                    isDirectory: false,
                    isFile: true,
                    hasChildren: false,
                  },
                ],
              },
            ],
          },
        ]);
      }

      if (command === "get_git_status") {
        return Promise.resolve({ files: [] });
      }

      return Promise.resolve(undefined);
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(
          FileContext.Provider,
          {
            value: {
              openFile: jest.fn(),
              closeAllTabs: jest.fn(),
            },
          },
          React.createElement(FileExplorer),
        ),
        container,
      );
    });

    const openFolderButton = container.querySelector(
      ".open-folder-btn",
    ) as HTMLButtonElement | null;
    expect(openFolderButton).toBeTruthy();

    await act(async () => {
      openFolderButton?.click();
    });
    await flushPromises();

    await act(async () => {
      fileSelectHandlerRef.current?.("/Users/test/project/src/components/App.tsx");
    });
    await flushPromises();

    const latestTreeProps = mockExplorerTreeRender.mock.calls.at(-1)?.[0];
    expect(latestTreeProps).toBeTruthy();
    expect(latestTreeProps.selectedFile).toBe("/Users/test/project/src/components/App.tsx");
    expect(Array.from(latestTreeProps.expandedFolders)).toEqual(
      expect.arrayContaining([
        "/Users/test/project",
        "/Users/test/project/src",
        "/Users/test/project/src/components",
      ]),
    );
  });
});
