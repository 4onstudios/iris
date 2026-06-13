/**
 * @jest-environment jsdom
 */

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

jest.mock("../src/components/DiffViewer", () => ({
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

jest.mock("../src/library/diffSession", () => ({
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
    CLOSE_DIFF_TAB: "CLOSE_DIFF_TAB",
    CLEAR_ALL_DIFFS: "CLEAR_ALL_DIFFS",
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

jest.mock("../src/library/diffUndoGuards", () => ({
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
  APP_ZOOM_STORAGE_KEYS: { ui: "app-ui-zoom", editor: "app-editor-zoom" },
  APP_UI_ZOOM_CONFIG: { commandStep: 1, defaultValue: 0 },
  editorZoomLevelToScale: () => 1,
  getStoredEditorZoomLevel: () => 14,
  getStoredUiZoom: () => 0,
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

describe("App welcome state", () => {
  let container: HTMLDivElement;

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
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    (window as any).workspaceStructure = null;
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = undefined;
    (window as any).directoryHandle = undefined;
    jest.clearAllMocks();
  });

  it("renders welcome page when a project is open but no files are open", async () => {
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

    expect(container.textContent).toContain("Welcome to AIRIS");
    expect(container.textContent).toContain(
      "No file is currently open. Open one to start editing.",
    );
    expect(container.textContent).toContain("Quick Open");
  });
});
