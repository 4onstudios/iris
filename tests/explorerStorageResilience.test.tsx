/**
 * @jest-environment jsdom
 *
 * Regression test for the QuotaExceededError crash: Explorer expands the
 * ancestor folders of the currently selected file whenever a FILE_SELECT
 * event fires (e.g. when App restores a previously open nested tab), and
 * that path calls `localStorage.setItem("expandedFolders", ...)` from
 * `expandAncestorsForFilePath`. If localStorage.setItem throws, that error
 * must not propagate out of the state updater and crash the component tree.
 */
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockLoadDirectoryHandle = jest.fn();
const mockUpdateWorkspace = jest.fn();
const mockEventBusSubscribe = jest.fn((..._args: unknown[]) => jest.fn());
const mockEventBusEmit = jest.fn();
const mockGetRecentWorkspaces = jest.fn(async () => []);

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
  isTauri: () => false,
  tauriPath: {
    homeDir: jest.fn(async () => "/Users/test"),
  },
  fileSystem: {
    readDir: jest.fn(),
    readFile: jest.fn(),
  },
  dialog: {
    open: jest.fn(),
  },
}));

jest.mock("../src/library/desktopWorkspace", () => ({
  consumeEmptyWorkspaceLaunch: () => false,
  hasEmptyWorkspaceLaunch: () => false,
  getDesktopWorkspacePath: () => null,
  setDesktopWorkspacePath: jest.fn(),
  clearDesktopWorkspacePath: jest.fn(),
  openDesktopWorkspaceWindow: jest.fn(),
  openEmptyDesktopWorkspaceWindow: jest.fn(),
}));

jest.mock("@tauri-apps/api/event", () => ({
  listen: jest.fn(() => Promise.resolve(jest.fn())),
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
  tauriImport: jest.fn(),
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
    FILE_SELECT: "FILE_SELECT",
    OPEN_FILE_BY_PATH: "OPEN_FILE_BY_PATH",
    OPEN_WORKSPACE_DIALOG: "OPEN_WORKSPACE_DIALOG",
    NEW_FILE: "NEW_FILE",
    NEW_FOLDER: "NEW_FOLDER",
    CLOSE_WORKSPACE: "CLOSE_WORKSPACE",
    REFRESH_WORKSPACE: "REFRESH_WORKSPACE",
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
    default: () => React.createElement("div", { "data-testid": "mock-explorer-tree" }),
  };
});

import FileExplorer from "../src/components/fileExplorer/Explorer";
const { FileContext } = require("../src/routes/App") as {
  FileContext: React.Context<any>;
};
const { Events } = require("../src/library/eventBus") as {
  Events: { FILE_SELECT: string };
};

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("Explorer resilience to localStorage quota errors", () => {
  let container: HTMLDivElement;
  let setItemSpy: jest.SpyInstance;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);

    jest.clearAllMocks();
    mockGetRecentWorkspaces.mockResolvedValue([]);
    (window as any).workspaceStructure = null;
    (window as any).directoryHandle = null;

    // A directory handle whose tree has a nested file, so restoring a
    // selection for that file requires expanding an ancestor folder.
    const persistedHandle = {
      name: "project",
      kind: "directory",
      queryPermission: jest.fn(async () => "granted"),
      values: async function* values() {
        yield {
          kind: "directory",
          name: "src",
          values: async function* () {
            yield { kind: "file", name: "index.ts" };
          },
        };
      },
    } as unknown as FileSystemDirectoryHandle;
    mockLoadDirectoryHandle.mockResolvedValue(persistedHandle);

    setItemSpy = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.restoreAllMocks();
  });

  it("still expands and renders when a restored FILE_SELECT triggers localStorage.setItem to throw", async () => {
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
    await act(async () => {
      refreshButton?.click();
    });
    await flushPromises();

    // Sanity check: the nested workspace tree loaded successfully.
    expect((window as any).workspaceStructure?.children?.[0]?.name).toBe("src");

    // The subscription effect re-runs (and re-registers) whenever fileStructure
    // changes, so use the most recent registration rather than the first.
    const fileSelectRegistrations = mockEventBusSubscribe.mock.calls.filter(
      ([eventName]) => eventName === Events.FILE_SELECT,
    );
    expect(fileSelectRegistrations.length).toBeGreaterThan(0);
    const handleFileSelect = fileSelectRegistrations[fileSelectRegistrations.length - 1][1] as (
      path: string,
    ) => void;

    await act(async () => {
      handleFileSelect("src/index.ts");
    });

    // The ancestor-expansion effect ran (and threw internally) but was caught.
    expect(setItemSpy).toHaveBeenCalledWith(
      "expandedFolders",
      expect.stringContaining("src"),
    );
    expect(container.querySelector('[data-testid="mock-explorer-tree"]')).not.toBeNull();
  });
});
