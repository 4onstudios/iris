/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";

const mockReact = require("react");
const mockInitializeExtensionRuntime = jest.fn();
const mockGetExtensionRuntime = jest.fn();

jest.mock("@monaco-editor/react", () => ({
  ...jest.requireActual("@monaco-editor/react"),
  useMonaco: () => ({}),
}));

jest.mock("../src/extensions/irisRuntime", () => ({
  initializeIrisExtensionRuntime: (...args: unknown[]) => mockInitializeExtensionRuntime(...args),
  mountIrisExtensionRuntime: jest.fn(),
  getIrisExtensionRuntime: () => mockGetExtensionRuntime(),
  onIrisExtensionRuntime: jest.fn(() => jest.fn()),
}));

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
  default: ({ isExpanded }: { isExpanded?: boolean }) =>
    isExpanded
      ? mockReact.createElement("div", { "data-testid": "chatbot-visible" })
      : null,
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

jest.mock("../src/containers/SideBar", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/components/icons", () => ({
  __esModule: true,
  FolderOpen: () => null,
}));

jest.mock("../src/terminal/TerminalPanel", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/components/Settings", () => ({
  __esModule: true,
  default: () => null,
}));

import App from "../src/routes/App";
import { eventBus, Events } from "../src/library/eventBus";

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
    mockGetExtensionRuntime.mockReset();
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

  it("reinitializes extensions after workspace cleanup even when clearing tabs rerenders App", async () => {
    (window as any).workspaceRoot = "/projects/project";
    (window as any).workspaceStructure = { type: "folder", path: "/projects/project", children: [] };
    let finishDisposing: (() => void) | undefined;
    const disposing = new Promise<void>((resolve) => { finishDisposing = resolve; });
    const dispose = jest.fn(() => disposing);
    mockGetExtensionRuntime.mockReturnValue({
      dispose,
      terminalPort: { onDidShow: () => ({ dispose: jest.fn() }) },
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: { isAuthenticated: false, loginWithRedirect: jest.fn() },
        }),
        container,
      );
    });
    const initializations = mockInitializeExtensionRuntime.mock.calls.length;
    expect(initializations).toBeGreaterThan(0);
    const previousSwitchTab = mockInitializeExtensionRuntime.mock.calls[initializations - 1][1];

    act(() => {
      (window as any).workspaceRoot = "/projects/next";
      (window as any).workspaceStructure = { type: "folder", path: "/projects/next", children: [] };
      window.dispatchEvent(new CustomEvent("workspaceChanged", { detail: { path: "/projects/next" } }));
    });
    expect(mockInitializeExtensionRuntime).toHaveBeenCalledTimes(initializations);

    await act(async () => {
      finishDisposing?.();
      await disposing;
    });
    expect(dispose).toHaveBeenCalled();
    expect(mockInitializeExtensionRuntime).toHaveBeenCalledTimes(initializations + 1);
    expect(mockInitializeExtensionRuntime.mock.calls[initializations][1]).not.toBe(previousSwitchTab);
  });

  it("reveals the chat panel when the empty state's primary action is clicked", async () => {
    // An empty folder hides the chat panel by default (see the
    // "Default chat behavior per workspace" effect in App.tsx), so this
    // scenario lets us observe the panel being revealed by the button.
    (window as any).workspaceStructure = {
      type: "folder",
      path: "/workspace/empty",
      children: [],
    };
    (window as any).workspaceRoot = "/workspace/empty";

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

    expect(container.textContent).toContain("Empty folder opened");
    expect(
      container.querySelector("[data-testid=\"chatbot-visible\"]"),
    ).toBeNull();

    const openChatButton = container.querySelector(
      ".workspace-empty-action-primary",
    ) as HTMLButtonElement;
    expect(openChatButton).not.toBeNull();
    expect(openChatButton.textContent).toBe("Open chat");

    await act(async () => {
      Simulate.click(openChatButton);
    });

    expect(
      container.querySelector("[data-testid=\"chatbot-visible\"]"),
    ).not.toBeNull();
  });

  it("emits the quick open event when the empty state's secondary action is clicked", async () => {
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

    const openFileButton = Array.from(
      container.querySelectorAll(".workspace-empty-action"),
    ).find(
      (button) => !button.classList.contains("workspace-empty-action-primary"),
    ) as HTMLButtonElement;
    expect(openFileButton).not.toBeUndefined();
    expect(openFileButton.textContent).toBe("Open a file");

    expect(eventBus.emit).not.toHaveBeenCalledWith(Events.FOCUS_FILE_QUICK_OPEN);

    await act(async () => {
      Simulate.click(openFileButton);
    });

    expect(eventBus.emit).toHaveBeenCalledWith(Events.FOCUS_FILE_QUICK_OPEN);
  });
});
