/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockLoadDirectoryHandle = jest.fn();
const mockUpdateWorkspace = jest.fn();
const mockEventBusSubscribe = jest.fn(() => jest.fn());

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
  },
  dialog: {
    open: jest.fn(),
  },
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

jest.mock("../src/library/eventBus", () => ({
  eventBus: {
    subscribe: (...args: unknown[]) => mockEventBusSubscribe(...args),
    emit: jest.fn(),
  },
  Events: {
    FILE_SELECT: "FILE_SELECT",
    OPEN_FILE_BY_PATH: "OPEN_FILE_BY_PATH",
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

import FileExplorer from "../src/components/FileExplorer";
const { FileContext } = require("../src/routes/App");

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("FileExplorer refresh bootstrap", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);

    jest.clearAllMocks();
    localStorage.clear();

    mockLoadDirectoryHandle.mockResolvedValue(null);
    (window as any).workspaceStructure = null;
    (window as any).directoryHandle = null;
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.useRealTimers();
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
});
