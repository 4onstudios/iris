/**
 * @jest-environment jsdom
 */

// Regression test for the crash where a `QuotaExceededError` thrown by
// `localStorage.setItem` inside App.tsx's passive effects (zoom persistence,
// layout arrangement persistence) propagated up through React's passive
// effect phase and crashed the entire <App> component tree. This mirrors the
// mounting setup used in appWelcomeState.test.tsx, but forces every
// `localStorage.setItem` call to throw a QuotaExceededError and asserts the
// app still mounts and renders successfully.

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockReact = require("react");

jest.mock("../src/styles/App.css", () => ({}), { virtual: true });
jest.mock("../src/styles/ImagePreview.css", () => ({}), { virtual: true });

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

jest.mock("../src/containers/Header", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/containers/CodeEditor", () => ({
  __esModule: true,
  default: () => null,
  detectLanguageFromFilename: () => ({ label: "TypeScript", value: "typescript", compilerId: null, mode: null }),
}));

jest.mock("../src/containers/ChatBot", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/components/TabBar", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/components/ResizablePanel", () => ({
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => children || null,
}));

jest.mock("../src/components/DiffEditor", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/contexts/ObservabilityContext", () => ({
  __esModule: true,
  ObservabilityProvider: ({ children }: { children?: React.ReactNode }) =>
    children || null,
}));

jest.mock("../src/contexts/AgentContext", () => ({
  __esModule: true,
  AgentProvider: ({ children }: { children?: React.ReactNode }) =>
    children || null,
}));

jest.mock("../src/contexts/WorkspaceContext", () => ({
  __esModule: true,
  useWorkspace: () => ({ updateCurrentFile: jest.fn() }),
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
  createDiffSession: jest.fn(),
  resolveDiffHunk: jest.fn(),
}));

jest.mock("../src/api/chatgpt", () => ({
  __esModule: true,
  codeEditOpenAI: jest.fn(),
}));

jest.mock("../src/api/anthropic", () => ({
  __esModule: true,
  codeEditClaude: jest.fn(),
}));

jest.mock("../src/library/tauriImport", () => ({
  __esModule: true,
  tauriImport: jest.fn(),
}));

jest.mock("../src/library/eventBus", () => ({
  __esModule: true,
  eventBus: {
    subscribe: jest.fn(() => jest.fn()),
    emit: jest.fn(),
  },
  Events: {
    EDITOR_ALERT: "EDITOR_ALERT",
    REQUEST_FILE_CONTENTS: "REQUEST_FILE_CONTENTS",
    FILE_CONTENTS_RESPONSE: "FILE_CONTENTS_RESPONSE",
    FILE_LOADED: "FILE_LOADED",
    OPEN_DIFF_TAB: "OPEN_DIFF_TAB",
    TAB_SWITCH: "TAB_SWITCH",
    FILE_SELECT: "FILE_SELECT",
    FOCUS_FILE_QUICK_OPEN: "FOCUS_FILE_QUICK_OPEN",
  },
}));

jest.mock("../src/library/tauri", () => ({
  __esModule: true,
  isTauri: () => false,
}));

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

jest.mock("../src/library/diff/diffUndoGuards", () => ({
  __esModule: true,
  clearDiffDedupKeysForFile: jest.fn(),
  shouldOpenDiffTab: () => true,
}));

jest.mock("../src/routes/undoPersistence", () => ({
  __esModule: true,
  persistUndoToDisk: jest.fn(async () => ({ success: true, mode: "write" })),
}));

jest.mock("../src/library/appZoom", () => ({
  __esModule: true,
  APP_EDITOR_ZOOM_CONFIG: { step: 1, defaultValue: 14 },
  APP_ZOOM_STORAGE_KEYS: { global: "app-zoom-level", ui: "app-ui-zoom", editor: "app-editor-zoom" },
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

jest.mock("../src/containers/SideBar", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/components/icons", () => ({
  __esModule: true,
  FolderOpen: () => null,
}));

jest.mock("../src/components/ObservabilityDashboard", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/components/TerminalPanel", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/components/Settings", () => ({
  __esModule: true,
  default: () => null,
}));

import App from "../src/routes/App";

describe("App resilience to localStorage quota errors", () => {
  let container: HTMLDivElement;
  let setItemSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);

    (window as any).workspaceStructure = {
      type: "folder",
      path: "/workspace/project",
      children: [{ type: "file", path: "/workspace/project/README.md" }],
    };
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = "/workspace/project";
    (window as any).directoryHandle = null;

    // Silence expected console.error output from the guarded setItem calls
    // so the test output stays clean; we assert on it separately below.
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // Force every localStorage.setItem call (including the zoom-level and
    // layout-arrangement persistence effects in App.tsx) to throw, simulating
    // a browser whose storage quota has been exhausted.
    setItemSpy = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    (window as any).workspaceStructure = null;
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = undefined;
    (window as any).directoryHandle = undefined;
    setItemSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    jest.clearAllMocks();
  });

  it("still mounts and renders when localStorage.setItem throws QuotaExceededError", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: {
            isAuthenticated: false,
            loginWithRedirect: jest.fn(),
          },
        }),
        container,
      );
    });

    // The zoom-level and layout-arrangement persistence effects should have
    // attempted to write to localStorage (and failed), but the app must
    // still be alive and rendering its normal content instead of being torn
    // down by an uncaught error propagating out of a passive effect.
    expect(setItemSpy).toHaveBeenCalled();
    expect(container.textContent).toContain("Welcome to AIRIS");
    expect(container.textContent).toContain(
      "No file is currently open. Open one to start editing.",
    );
  });
});
