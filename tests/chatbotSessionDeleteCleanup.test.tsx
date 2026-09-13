/**
 * @jest-environment jsdom
 */

import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

jest.mock("../src/styles/ChatBot.css", () => ({}), { virtual: true });
jest.mock("../src/styles/ModelSelector.css", () => ({}), { virtual: true });

jest.mock("../src/auth/withAuth", () => ({
  __esModule: true,
  default:
    (Component: any) =>
    (props: any) =>
      require("react").createElement(Component, props),
}));

jest.mock("../src/contexts/WorkspaceContext", () => ({
  __esModule: true,
  useWorkspace: () => ({
    workspaceRoot: "/workspace/iris",
    currentFile: null,
  }),
}));

jest.mock("../src/hooks/useSkillsPreferences", () => ({
  __esModule: true,
  useSkillsPreferences: () => ({
    skills: [],
    loading: false,
  }),
}));

jest.mock("../src/components/WelcomeBackdrop", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../src/containers/TextField", () => ({
  __esModule: true,
  default: () => <div data-testid="composer" />,
}));

jest.mock("../src/containers/ChatMessage", () => ({
  __esModule: true,
  default: ({ children }: { children?: any }) => (
    <div data-testid="chat-message">{typeof children === "string" ? children : ""}</div>
  ),
}));

jest.mock("../src/components/ModelSelector", () => ({
  __esModule: true,
  default: () => <div data-testid="model-selector">Model</div>,
  getModelContextWindow: () => "400K",
}));

jest.mock("../src/components/Settings", () => ({
  __esModule: true,
  syncApiKeysToBackend: jest.fn(async () => ({ success: true })),
}));

jest.mock("../src/components/icons", () => ({
  __esModule: true,
  Send: () => null,
  AiAgent: () => null,
  Close: () => null,
  Folder: () => null,
  PlusCircle: () => null,
  TrashBin: () => null,
  Refresh: () => null,
  ChevronRight: () => null,
  CheckMark: () => <span data-testid="checkmark" />,
}));

jest.mock("../src/library/iconSizes", () => ({
  __esModule: true,
  ICON_SIZE: {
    compact: 16,
    control: 16,
  },
}));

jest.mock("../src/library/tauri", () => ({
  __esModule: true,
  isTauri: jest.fn(() => false),
  dialog: {
    open: jest.fn(async () => null),
    confirm: jest.fn(async () => true),
  },
}));

jest.mock("../src/library/tauriTools", () => ({
  __esModule: true,
  tauriTools: [],
  TAURI_LOCAL_TOOLS: [],
}));

jest.mock("../src/library/tauriImport", () => ({
  __esModule: true,
  tauriImport: jest.fn(),
}));

jest.mock("../src/library/desktopWorkspace", () => ({
  __esModule: true,
  getDesktopWorkspacePath: () => null,
}));

jest.mock("../src/library/workspaceIdentity", () => ({
  __esModule: true,
  getWorkspaceRoot: () => "/workspace/iris",
  getWorkspaceTree: () => null,
  getWorkspaceDisplayName: () => "iris",
}));

jest.mock("../src/library/airisConfig", () => ({
  __esModule: true,
  resolveChatSessionStorageScope: jest.fn(async () => "global"),
  loadWorkspaceAirisConfig: jest.fn(async () => null),
  saveWorkspaceAirisConfig: jest.fn(async () => null),
}));

jest.mock("../src/library/agentApi", () => ({
  __esModule: true,
  resolveApiUrl: (path: string) => path,
  agentHeaders: () => ({}),
  initDesktopConnection: jest.fn(async () => ({ success: true })),
}));

jest.mock("../src/library/eventBus", () => ({
  __esModule: true,
  eventBus: {
    subscribe: jest.fn(() => jest.fn()),
    emit: jest.fn(),
  },
  Events: {
    CLEAR_ALL_DIFFS: "CLEAR_ALL_DIFFS",
    CHANGES_ACCEPTED: "CHANGES_ACCEPTED",
    CHANGES_REJECTED: "CHANGES_REJECTED",
    OPEN_FILE_BY_PATH: "OPEN_FILE_BY_PATH",
    EDITOR_SCROLL_TO_LINE: "EDITOR_SCROLL_TO_LINE",
  },
}));

jest.mock("../src/library/localRuntime", () => ({
  __esModule: true,
  checkLocalRuntimeConnectionCached: jest.fn(async () => ({ ok: true })),
  getLocalRuntimeConfigFromStorage: () => ({ baseUrl: "", apiKey: "" }),
  getStoredApiKeys: () => ({}),
  isLocalModelId: () => false,
}));

jest.mock("../src/library/mcpSettings", () => ({
  __esModule: true,
  getEnabledMcpServersFromStorage: () => [],
  getStoredMcpServersForApi: () => undefined,
}));

jest.mock("../src/library/diff/closeDiffTabUndo", () => ({
  __esModule: true,
  applyUndoCloseDiffCompletion: jest.fn(),
  createUndoCloseDiffPayload: jest.fn(),
}));

jest.mock("../src/containers/utils/pasteMarkdown", () => ({
  __esModule: true,
  convertClipboardPasteToMarkdown: jest.fn(),
}));

jest.mock("../src/containers/utils/chatSseStream", () => ({
  __esModule: true,
  consumeAgentChatSse: jest.fn(),
}));

jest.mock("../src/addons/extensions", () => ({
  __esModule: true,
  isExtensionTabPath: () => false,
}));

import ChatBot from "../src/containers/ChatBot";
import {
  CHAT_SESSION_ACTIVE_KEY,
  CHAT_SESSION_INDEX_KEY,
  CHAT_SESSION_ITEM_PREFIX,
} from "../src/library/chatSessionStore";

const makeJsonResponse = (data: unknown, ok = true, status = 200) => ({
  ok,
  status,
  headers: {
    get: (name: string) => (name.toLowerCase() === "content-type" ? "application/json" : null),
  },
  json: async () => data,
});

const flush = async (times = 4) => {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const waitForSelector = async (
  rootElement: ParentNode,
  selector: string,
  attempts = 20,
): Promise<Element | null> => {
  for (let i = 0; i < attempts; i++) {
    const found = rootElement.querySelector(selector);
    if (found) {
      return found;
    }
    await flush(1);
  }

  return null;
};

describe("ChatBot session delete cleanup", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    localStorage.clear();
    (window as any).workspaceRoot = "/workspace/iris";
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    fetchMock = jest.fn(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({ id: "session-1", title: "Session 1", createdAt: Date.now(), updatedAt: Date.now(), messages: [] });
        }
        return makeJsonResponse({ success: true });
      }

      return makeJsonResponse({ success: true });
    });
    (global as any).fetch = fetchMock;
  });

  afterEach(() => {
    root.unmount();
    container.remove();
    jest.clearAllMocks();
  });

  it("removes per-session context keys when a session is deleted", async () => {
    const now = Date.now();
    const sessionId = "session-1";

    localStorage.setItem(
      CHAT_SESSION_INDEX_KEY,
      JSON.stringify({
        version: 1,
        sessions: [
          {
            id: sessionId,
            title: "Session 1",
            createdAt: now,
            updatedAt: now,
            messageCount: 1,
          },
        ],
      }),
    );
    localStorage.setItem(CHAT_SESSION_ACTIVE_KEY, sessionId);
    localStorage.setItem(
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}`,
      JSON.stringify({
        version: 1,
        id: sessionId,
        title: "Session 1",
        createdAt: now,
        updatedAt: now,
        messages: [],
      }),
    );
    localStorage.setItem(`iris_chat_session_context_files_v1:${sessionId}`, JSON.stringify([{ path: "a.ts" }]));
    localStorage.setItem(`iris_chat_session_context_store_v1:${sessionId}`, JSON.stringify({ files: ["a.ts"] }));

    await act(async () => {
      root.render(<ChatBot auth={{ isAuthenticated: true }} isExpanded={true} />);
    });
    await flush(6);

    await waitForSelector(container, ".chatbot-session-list-item", 30);

    const deleteButton = Array.from(container.querySelectorAll("button")).find((button) => {
      const label = button.getAttribute("aria-label") || "";
      return label === "Delete Session 1" || label === "Delete selected chat session";
    }) as HTMLButtonElement | undefined;

    expect(deleteButton).toBeTruthy();

    await act(async () => {
      deleteButton?.click();
    });
    await flush(6);

    expect(localStorage.getItem(`iris_chat_session_context_files_v1:${sessionId}`)).toBeNull();
    expect(localStorage.getItem(`iris_chat_session_context_store_v1:${sessionId}`)).toBeNull();
  });
});
