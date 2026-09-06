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

// A ChatBot stub that exposes mount identity and holds internal state, so the
// test can prove the same instance (and its draft) survives the fullscreen
// round trip rather than being unmounted and remounted.
let mockChatBotMountCount = 0;
jest.mock("../src/containers/ChatBot", () => ({
  __esModule: true,
  default: (props: Record<string, any>) => {
    const React = require("react");
    const [draft, setDraft] = React.useState("");
    const instanceId = React.useRef(null);
    if (instanceId.current === null) {
      mockChatBotMountCount += 1;
      instanceId.current = mockChatBotMountCount;
    }
    return React.createElement(
      "div",
      { className: "chatbot-stub", "data-instance": String(instanceId.current) },
      React.createElement("span", { className: "chatbot-draft" }, draft),
      React.createElement("button", {
        className: "chatbot-set-draft",
        onClick: () => setDraft("unsent draft"),
      }),
      props.onToggleFullscreen
        ? React.createElement("button", {
            className: "chatbot-fullscreen-button",
            onClick: props.onToggleFullscreen,
          })
        : null,
    );
  },
}));

jest.mock("../src/components/TabBar", () => ({
  __esModule: true,
  default: () => null,
}));

// Render a real element so the test can observe the wrapper presentation
// (fullscreen class / inline styles) that App drives.
jest.mock("../src/components/ResizablePanel", () => ({
  __esModule: true,
  default: ({ children, className, style }: Record<string, any>) =>
    mockReact.createElement(
      "div",
      { className: `resizable-panel ${className || ""}`.trim(), style },
      children,
    ),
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

let mockSidebarMountCount = 0;
jest.mock("../src/containers/SideBar", () => ({
  __esModule: true,
  default: () => {
    const React = require("react");
    // Stands in for SideBar's local transient state (typed commit message,
    // source filter, selected path, active tab) that a remount would discard.
    const [commitMessage, setCommitMessage] = React.useState("");
    const instanceId = React.useRef(null);
    if (instanceId.current === null) {
      mockSidebarMountCount += 1;
      instanceId.current = mockSidebarMountCount;
    }
    return React.createElement(
      "div",
      { className: "sidebar-stub", "data-instance": String(instanceId.current) },
      React.createElement(
        "span",
        { className: "sidebar-commit-message" },
        commitMessage,
      ),
      React.createElement("button", {
        className: "sidebar-set-commit-message",
        onClick: () => setCommitMessage("wip: unsent commit message"),
      }),
    );
  },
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

const clickFullscreenToggle = async (container: HTMLElement) => {
  const button = container.querySelector(
    ".chatbot-fullscreen-button",
  ) as HTMLButtonElement | null;
  if (!button) {
    throw new Error("Fullscreen toggle should be rendered");
  }
  await act(async () => {
    button.click();
  });
};

describe("App chat fullscreen transition", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    mockChatBotMountCount = 0;
    mockSidebarMountCount = 0;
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

  const renderApp = async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: { isAuthenticated: false, loginWithRedirect: jest.fn() },
        }),
        container,
      );
    });
  };

  it("hides the sidebar and editor in fullscreen and restores them on exit", async () => {
    await renderApp();

    const editorColumn = container.querySelector(
      ".editor-column",
    ) as HTMLElement | null;
    expect(editorColumn).toBeTruthy();

    const sidebarPanel = () =>
      container.querySelector(".sidebar-stub")?.closest(".resizable-panel") as
        | HTMLElement
        | null;

    // Normal layout: activity bar, sidebar and editor are all visible.
    const activityBar = () =>
      container.querySelector("#sidebar-activity-bar-host") as HTMLElement | null;
    expect(activityBar()).toBeTruthy();
    expect(activityBar()?.style.display).not.toBe("none");
    expect(container.querySelector(".sidebar-stub")).toBeTruthy();
    expect(sidebarPanel()?.style.display).not.toBe("none");
    expect(editorColumn?.style.display).not.toBe("none");

    await clickFullscreenToggle(container);

    // Fullscreen: the sidebar and its activity bar stay mounted (so their state
    // survives) but are hidden, as is the editor column, leaving the chat as
    // the only visible surface.
    expect(activityBar()).toBeTruthy();
    expect(activityBar()?.style.display).toBe("none");
    expect(container.querySelector(".sidebar-stub")).toBeTruthy();
    expect(sidebarPanel()?.style.display).toBe("none");
    expect(
      (container.querySelector(".editor-column") as HTMLElement).style.display,
    ).toBe("none");
    expect(
      container.querySelector(".resizable-panel.chatbot-fullscreen-panel"),
    ).toBeTruthy();

    await clickFullscreenToggle(container);

    // Exiting restores the normal layout.
    expect(activityBar()).toBeTruthy();
    expect(activityBar()?.style.display).not.toBe("none");
    expect(container.querySelector(".sidebar-stub")).toBeTruthy();
    expect(sidebarPanel()?.style.display).not.toBe("none");
    expect(
      (container.querySelector(".editor-column") as HTMLElement).style.display,
    ).not.toBe("none");
    expect(
      container.querySelector(".resizable-panel.chatbot-fullscreen-panel"),
    ).toBeNull();
  });

  it("keeps the same Sidebar instance and its state across the round trip", async () => {
    await renderApp();

    const instanceBefore = container
      .querySelector(".sidebar-stub")
      ?.getAttribute("data-instance");
    expect(instanceBefore).toBe("1");

    // Stand-in for a typed-but-uncommitted commit message, which SideBar keeps
    // in local state and would lose on a remount.
    await act(async () => {
      (
        container.querySelector(
          ".sidebar-set-commit-message",
        ) as HTMLButtonElement
      ).click();
    });
    expect(
      container.querySelector(".sidebar-commit-message")?.textContent,
    ).toBe("wip: unsent commit message");

    await clickFullscreenToggle(container);
    await clickFullscreenToggle(container);

    expect(
      container.querySelector(".sidebar-stub")?.getAttribute("data-instance"),
    ).toBe(instanceBefore);
    expect(
      container.querySelector(".sidebar-commit-message")?.textContent,
    ).toBe("wip: unsent commit message");

    // The stub increments on every mount, so this proves Sidebar was never
    // unmounted and remounted during the transition.
    expect(mockSidebarMountCount).toBe(1);
  });

  it("keeps the same ChatBot instance and its state across the round trip", async () => {
    await renderApp();

    const instanceBefore = container
      .querySelector(".chatbot-stub")
      ?.getAttribute("data-instance");
    expect(instanceBefore).toBe("1");

    // Put some state into the chat that would be lost on a remount.
    await act(async () => {
      (
        container.querySelector(".chatbot-set-draft") as HTMLButtonElement
      ).click();
    });
    expect(container.querySelector(".chatbot-draft")?.textContent).toBe(
      "unsent draft",
    );

    await clickFullscreenToggle(container);
    expect(
      container.querySelector(".chatbot-stub")?.getAttribute("data-instance"),
    ).toBe(instanceBefore);
    expect(container.querySelector(".chatbot-draft")?.textContent).toBe(
      "unsent draft",
    );

    await clickFullscreenToggle(container);
    expect(
      container.querySelector(".chatbot-stub")?.getAttribute("data-instance"),
    ).toBe(instanceBefore);
    expect(container.querySelector(".chatbot-draft")?.textContent).toBe(
      "unsent draft",
    );

    // The stub increments on every mount, so this proves ChatBot was never
    // unmounted and remounted during the transition.
    expect(mockChatBotMountCount).toBe(1);
  });
});
