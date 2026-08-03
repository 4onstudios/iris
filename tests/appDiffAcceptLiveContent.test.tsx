/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockReact = require("react");

jest.mock("../src/styles/App.css", () => ({}), { virtual: true });
jest.mock("../src/styles/ImagePreview.css", () => ({}), { virtual: true });

const mockGitDiffEditorSpy = jest.fn();
const mockTabBarSpy = jest.fn();

jest.mock("../src/components/GitDiffEditor", () => ({
  __esModule: true,
  default: (props: unknown) => {
    mockGitDiffEditorSpy(props);
    return null;
  },
}));

jest.mock("../src/components/DiffEditor", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/auth/withAuth", () => ({
  __esModule: true,
  default:
    (Component: React.ComponentType<any>) =>
    (props: Record<string, unknown>) =>
      mockReact.createElement(Component, props),
}));

jest.mock("../src/library/utilities", () => ({
  withRouter:
    (Component: React.ComponentType<any>) =>
    (props: Record<string, unknown>) =>
      mockReact.createElement(Component, props),
  updateDirtyByPathForContent: (prev: Record<string, boolean>) => prev,
}));

jest.mock("../src/containers/Header", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/containers/CodeEditor", () => ({
  __esModule: true,
  default: () => null,
  detectLanguageFromFilename: () => ({ label: "TypeScript", value: "typescript", compilerId: null, mode: null }),
}));
jest.mock("../src/containers/ChatBot", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/TabBar", () => ({
  __esModule: true,
  default: (props: unknown) => {
    mockTabBarSpy(props);
    return null;
  },
}));
jest.mock("../src/components/ResizablePanel", () => ({
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => children || null,
}));
jest.mock("../src/contexts/ObservabilityContext", () => ({
  __esModule: true,
  ObservabilityProvider: ({ children }: { children?: React.ReactNode }) => children || null,
}));
jest.mock("../src/contexts/AgentContext", () => ({
  __esModule: true,
  AgentProvider: ({ children }: { children?: React.ReactNode }) => children || null,
}));
jest.mock("../src/contexts/WorkspaceContext", () => ({
  __esModule: true,
  useWorkspace: () => ({
    updateCurrentFile: jest.fn(),
    workspaceRoot: (globalThis as any).workspaceRoot ?? null,
    currentFile: null,
  }),
}));

jest.mock("../src/library/observabilityHooks", () => ({
  __esModule: true,
  useFileTracking: () => ({
    trackFileOpen: jest.fn(),
    trackFileClose: jest.fn(),
    trackCodeChange: jest.fn(),
  }),
}));

jest.mock("../src/library/fileSystemDB", () => ({
  __esModule: true,
  saveOpenTabs: jest.fn(),
  loadOpenTabs: () => ({ openTabs: [], activeTab: null }),
  loadAllFileHandles: jest.fn(async () => ({})),
  saveFileHandle: jest.fn(),
  loadDirectoryHandle: jest.fn(async () => null),
  clearOpenTabsState: jest.fn(),
}));

jest.mock("../src/library/fileOperations", () => ({
  __esModule: true,
  saveFileWithFeedback: jest.fn(async () => ({ success: true, path: "" })),
  isFileWritable: jest.fn(async () => true),
  deleteFileViaServer: jest.fn(async () => ({ success: true })),
  writeFileViaServer: jest.fn(async () => ({ success: true })),
}));

jest.mock("../src/library/constants", () => ({
  __esModule: true,
  DEFAULT_LANGUAGE: {
    label: "TypeScript",
    value: "typescript",
    compilerId: null,
    mode: null,
  },
}));

jest.mock("../src/library/diff/diffSession", () => ({
  __esModule: true,
  createDiffSession: jest.fn((filePath: string, originalContent: string, modifiedContent: string, options?: { version?: number }) => ({
    filePath,
    originalContent,
    modifiedContent,
    diffContent: `--- ${filePath}\n+++ ${filePath}`,
    linesAdded: 1,
    linesRemoved: 1,
    hunks: [],
    sessionVersion: options?.version || 1,
  })),
}));

jest.mock("../src/api/chatgpt", () => ({ __esModule: true, codeEditOpenAI: jest.fn() }));
jest.mock("../src/api/anthropic", () => ({ __esModule: true, codeEditClaude: jest.fn() }));
jest.mock("../src/library/tauriImport", () => ({ __esModule: true, tauriImport: jest.fn() }));

const eventSubscribers: Record<string, Set<(data?: unknown) => void>> = {};

jest.mock("../src/library/eventBus", () => ({
  __esModule: true,
  eventBus: {
    subscribe: jest.fn((event: string, callback: (data?: unknown) => void) => {
      if (!event) {
        return () => {};
      }
      if (!eventSubscribers[event]) {
        eventSubscribers[event] = new Set();
      }
      eventSubscribers[event].add(callback);
      return () => eventSubscribers[event]?.delete(callback);
    }),
    emit: jest.fn((event: string, data?: unknown) => {
      if (!event) {
        return;
      }
      eventSubscribers[event]?.forEach((cb) => cb(data));
    }),
  },
  Events: {
    EDITOR_ALERT: "EDITOR_ALERT",
    NAVIGATION_STATE: "NAVIGATION_STATE",
    REQUEST_FILE_CONTENTS: "REQUEST_FILE_CONTENTS",
    FILE_CONTENTS_RESPONSE: "FILE_CONTENTS_RESPONSE",
    FILE_LOADED: "FILE_LOADED",
    TAB_SWITCH: "TAB_SWITCH",
    FILE_SELECT: "FILE_SELECT",
    FOCUS_FILE_QUICK_OPEN: "FOCUS_FILE_QUICK_OPEN",
    OPEN_FILE_BY_PATH: "OPEN_FILE_BY_PATH",
    CHAT_FILE_RESOLVED: "CHAT_FILE_RESOLVED",
  },
}));

jest.mock("../src/library/tauri", () => ({ __esModule: true, isTauri: () => false }));

jest.mock("../src/library/fileTypes", () => ({
  __esModule: true,
  isBinaryPreviewFile: () => false,
  isImageFile: () => false,
  resolveFileViewerType: () => "code",
}));

jest.mock("../src/library/useKnowledgeGraph", () => ({
  __esModule: true,
  useKnowledgeGraph: () => ({ parseFile: jest.fn(async () => ({ success: true })) }),
}));

jest.mock("../src/containers/ChatMessage", () => ({
  __esModule: true,
  globalOpenedDiffs: new Set<string>(),
}));

jest.mock("../src/routes/undoPersistence", () => ({
  __esModule: true,
  persistUndoToDisk: jest.fn(async () => ({ success: true, mode: "write" })),
}));

// Wire diffEventBridge so App registers handlers that pipe into the eventBus
// subscriber map. This lets tests drive the full close-diff → navigation flow.
// Use mock-prefixed names so the jest.mock factory can capture them.
let mockBridgeOpenHandler: ((payload: unknown) => void) | null = null;
let mockBridgeCloseHandler: ((payload: unknown) => void) | null = null;

jest.mock("../src/library/diff/diffEventBridge", () => ({
  __esModule: true,
  setOpenDiffTabHandler: jest.fn((h: typeof mockBridgeOpenHandler) => { mockBridgeOpenHandler = h; }),
  setCloseDiffTabHandler: jest.fn((h: typeof mockBridgeCloseHandler) => { mockBridgeCloseHandler = h; }),
  setClearAllDiffsHandler: jest.fn(),
  openDiffTab: (payload: unknown) => { mockBridgeOpenHandler?.(payload); },
  closeDiffTab: (payload: unknown) => { mockBridgeCloseHandler?.(payload); },
  clearAllDiffs: jest.fn(),
}));

jest.mock("../src/library/appZoom", () => ({
  __esModule: true,
  APP_EDITOR_ZOOM_CONFIG: { step: 1, defaultValue: 14 },
  APP_ZOOM_STORAGE_KEYS: { ui: "app-ui-zoom", editor: "app-editor-zoom" },
  APP_UI_ZOOM_CONFIG: { commandStep: 1, defaultValue: 0 },
  editorZoomLevelToScale: () => 1,
  getStoredEditorZoomLevel: () => 14,
  getStoredUiZoom: () => 0,
  markZoomTransitionActive: jest.fn(),
  isZoomInShortcut: () => false,
  isZoomOutShortcut: () => false,
  isZoomResetShortcut: () => false,
  stepEditorZoomLevel: (value: number) => value,
  stepUiZoomLevel: (value: number) => value,
  uiZoomLevelToScale: () => 1,
}));

jest.mock("../src/library/iconSizes", () => ({
  __esModule: true,
  ICON_SIZE: { illustration: 48 },
}));

jest.mock("../src/containers/SideBar", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/icons", () => ({ __esModule: true, FolderOpen: () => null }));
jest.mock("../src/components/ObservabilityDashboard", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/TerminalPanel", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/Settings", () => ({ __esModule: true, default: () => null }));


import App from "../src/routes/App";

describe("App diff accept flow", () => {
  let container: HTMLDivElement;

  const WORKSPACE_ROOT = "/tmp/iris";
  const FILE_PATH = `${WORKSPACE_ROOT}/README.md`;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mockGitDiffEditorSpy.mockClear();
    mockTabBarSpy.mockClear();

    (window as any).workspaceStructure = {
      type: "folder",
      path: WORKSPACE_ROOT,
      children: [{ type: "file", path: FILE_PATH }],
    };
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = WORKSPACE_ROOT;
    (window as any).directoryHandle = null;
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();

    Object.values(eventSubscribers).forEach((set) => set.clear());

    (window as any).workspaceStructure = null;
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = undefined;
    (window as any).directoryHandle = undefined;

    jest.clearAllMocks();
  });

  it("emits OPEN_FILE_BY_PATH when closing a diff for a file never opened as a regular tab", async () => {
    const NEVER_OPENED = `${WORKSPACE_ROOT}/src/unopened.ts`;

    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: { isAuthenticated: false, loginWithRedirect: jest.fn() },
        }),
        container,
      );
    });

    // Open a diff for a file that was never opened as a regular tab.
    // Use the bridge directly since App registers its handler there.
    const { openDiffTab } = jest.requireMock("../src/library/diff/diffEventBridge") as {
      openDiffTab: jest.Mock;
    };

    await act(async () => {
      openDiffTab({
        filePath: NEVER_OPENED,
        originalContent: "const a = 1;\n",
        modifiedContent: "const a = 2;\n",
        diffContent: "@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n",
      });
    });

    // The diff tab should now be active.
    expect(mockTabBarSpy).toHaveBeenCalled();
    let tabBarProps = mockTabBarSpy.mock.calls[mockTabBarSpy.mock.calls.length - 1][0] as {
      openTabs: Array<{ path: string }>;
      activeTab: string | null;
    };
    expect(tabBarProps.openTabs.some((tab) => tab.path === `diff://${NEVER_OPENED}`)).toBe(true);

    // Clear the OPEN_FILE_BY_PATH subscriber set so we can detect fresh emits.
    if (eventSubscribers["OPEN_FILE_BY_PATH"]) {
      eventSubscribers["OPEN_FILE_BY_PATH"].clear();
    }

    // Spy on OPEN_FILE_BY_PATH.
    const openFileSpy = jest.fn();
    if (!eventSubscribers["OPEN_FILE_BY_PATH"]) {
      eventSubscribers["OPEN_FILE_BY_PATH"] = new Set();
    }
    eventSubscribers["OPEN_FILE_BY_PATH"].add(openFileSpy);

    // Close the diff (accept) — the source file was never a regular tab,
    // so the handler should emit OPEN_FILE_BY_PATH for it.
    const { closeDiffTab } = jest.requireMock("../src/library/diff/diffEventBridge") as {
      closeDiffTab: jest.Mock;
    };

    await act(async () => {
      closeDiffTab({
        filePath: NEVER_OPENED,
        accept: true,
        newContent: "const a = 2;\n",
        onComplete: () => {},
      });
    });

    // Verify OPEN_FILE_BY_PATH was emitted for the file.
    expect(openFileSpy).toHaveBeenCalledWith(
      expect.objectContaining({ path: NEVER_OPENED }),
    );
  });
});
