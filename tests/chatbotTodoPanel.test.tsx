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
  default: ({
    value,
    onValueChange,
    onSubmit,
  }: {
    value?: string;
    onValueChange?: (nextValue: string) => void;
    onSubmit: (message: string) => void;
  }) => (
    <div data-testid="composer">
      <textarea
        data-testid="composer-input"
        value={value || ""}
        onChange={(event) => onValueChange?.(event.target.value)}
      />
      <button data-testid="send" onClick={() => onSubmit(value || "")}>Send</button>
    </div>
  ),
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
import * as chatSessionStoreModule from "../src/library/chatSessionStore";

type FetchJson = {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  json: () => Promise<any>;
};

const makeJsonResponse = (data: unknown, ok = true, status = 200): FetchJson => ({
  ok,
  status,
  headers: {
    get: (name: string) =>
      name.toLowerCase() === "content-type" ? "application/json" : null,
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

describe("ChatBot todo panel", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: jest.Mock;
  let originalScrollIntoView: typeof Element.prototype.scrollIntoView;

  beforeAll(() => {
    originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = jest.fn();
  });

  afterAll(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  beforeEach(async () => {
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    fetchMock = jest.fn();
    (global as any).fetch = fetchMock;
  });

  afterEach(() => {
    root.unmount();
    container.remove();
    jest.clearAllMocks();
  });

  it("renders todo panel from Mastra task results and prefills composer on todo click", async () => {
    const now = Date.now();
    const sessionId = "session-todo-panel";
    (window as any).workspaceRoot = "/workspace/iris";
    const sessionMessages = [
      {
        id: "assistant-todos-1",
        message: "todo snapshot",
        isUserSubmitted: false,
        isComplete: true,
        toolResults: [
          {
            name: "task_check",
            args: {},
            result: {
              tasks: [
                {
                  id: "todo-1",
                  content: "Write tests",
                  activeForm: "Writing tests",
                  status: "pending",
                },
                {
                  id: "todo-2",
                  content: "Ship fix",
                  activeForm: "Shipping fix",
                  status: "in_progress",
                },
                {
                  id: "todo-3",
                  content: "Review PR",
                  activeForm: "Reviewing PR",
                  status: "completed",
                },
              ],
            },
          },
        ],
      },
    ];

    const sessions = [
      {
        id: sessionId,
        title: "Todo Session",
        createdAt: now,
        updatedAt: now,
        messageCount: sessionMessages.length,
      },
    ];

    jest
      .spyOn(chatSessionStoreModule, "createChatSessionStore")
      .mockReturnValue({
        bootstrap: async () => ({
          activeSessionId: sessionId,
          sessions,
          messages: sessionMessages,
          timelineState: undefined,
        }),
        createSession: async () => ({
          activeSessionId: sessionId,
          sessions,
          messages: [],
          timelineState: undefined,
        }),
        openSession: async () => ({
          activeSessionId: sessionId,
          sessions,
          messages: sessionMessages,
          timelineState: undefined,
        }),
        persistSession: async () => ({ sessions }),
        deleteSession: async () => ({
          activeSessionId: null,
          sessions: [],
          messages: [],
          timelineState: undefined,
        }),
        clearAllLocal: () => {},
      } as any);

    const sessionIndexPayload = JSON.stringify({
      version: 1,
      sessions: [
        {
          id: sessionId,
          title: "Todo Session",
          createdAt: now,
          updatedAt: now,
          messageCount: sessionMessages.length,
        },
      ],
    });
    const sessionItemPayload = JSON.stringify({
      version: 1,
      id: sessionId,
      title: "Todo Session",
      createdAt: now,
      updatedAt: now,
      messages: sessionMessages,
    });

    // Seed common key variants so bootstrap can find fixtures regardless of
    // workspace key normalization in test environment.
    const indexKeys = [
      CHAT_SESSION_INDEX_KEY,
      `${CHAT_SESSION_INDEX_KEY}:default`,
      `${CHAT_SESSION_INDEX_KEY}:workspace-iris`,
    ];
    const activeKeys = [
      CHAT_SESSION_ACTIVE_KEY,
      `${CHAT_SESSION_ACTIVE_KEY}:default`,
      `${CHAT_SESSION_ACTIVE_KEY}:workspace-iris`,
    ];
    const itemKeys = [
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}`,
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}:default`,
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}:workspace-iris`,
    ];

    indexKeys.forEach((key) => localStorage.setItem(key, sessionIndexPayload));
    activeKeys.forEach((key) => localStorage.setItem(key, sessionId));
    itemKeys.forEach((key) => localStorage.setItem(key, sessionItemPayload));

    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: sessionId,
            title: "Todo Session",
            createdAt: now,
            updatedAt: now,
            messages: sessionMessages,
          });
        }
        return makeJsonResponse({ success: true, syncedAt: now });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({ success: true, response: "ok", toolCalls: [] });
      }

      return makeJsonResponse({ success: true });
    });

    await act(async () => {
      root.render(
        <ChatBot auth={{ isAuthenticated: true }} isExpanded={true} />,
      );
    });
    await flush(6);

    const firstSessionOption = (await waitForSelector(
      container,
      ".chatbot-session-list-item",
      25,
    )) as HTMLElement | null;
    expect(firstSessionOption).toBeTruthy();
    await act(async () => {
      firstSessionOption?.click();
    });
    await flush(6);

    const panel = (await waitForSelector(
      container,
      'section[aria-label="Task todos"]',
      25,
    )) as HTMLElement | null;
    expect(panel).toBeTruthy();
    if (!panel) {
      throw new Error("Task todos panel should be rendered");
    }
    expect(panel.textContent).toContain("Todos (1/3)");
    expect(panel.textContent).toContain("1 in progress · 1 pending");

    const minimizeButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.getAttribute("aria-label") === "Minimize todo list",
    ) as HTMLButtonElement;

    expect(minimizeButton).toBeTruthy();
    expect(minimizeButton.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      minimizeButton.click();
    });

    await flush(1);

    const expandButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.getAttribute("aria-label") === "Expand todo list",
    ) as HTMLButtonElement;

    expect(expandButton).toBeTruthy();
    expect(expandButton.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("#chatbot-todo-list-panel")).toBeNull();

    await act(async () => {
      expandButton.click();
    });

    await flush(1);

    const restoredMinimizeButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.getAttribute("aria-label") === "Minimize todo list",
    ) as HTMLButtonElement;

    expect(restoredMinimizeButton).toBeTruthy();
    expect(restoredMinimizeButton.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("#chatbot-todo-list-panel")).toBeTruthy();

    const completedStatus = container.querySelector('[aria-label="Todo status completed"]') as HTMLElement;
    const inProgressStatus = container.querySelector('[aria-label="Todo status in-progress"]') as HTMLElement;
    const pendingStatus = container.querySelector('[aria-label="Todo status pending"]') as HTMLElement;

    expect(completedStatus).toBeTruthy();
    expect(completedStatus.className).toContain("completed");
    expect(inProgressStatus).toBeTruthy();
    expect(inProgressStatus.className).toContain("in-progress");
    expect(pendingStatus).toBeTruthy();
    expect(pendingStatus.className).toContain("pending");

    const todoButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.getAttribute("aria-label") === "Use todo in composer: Write tests",
    ) as HTMLButtonElement;

    expect(todoButton).toBeTruthy();

    const refreshedTodoButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.getAttribute("aria-label") === "Use todo in composer: Write tests",
    ) as HTMLButtonElement;

    expect(refreshedTodoButton).toBeTruthy();

    await act(async () => {
      refreshedTodoButton.click();
    });

    const composerInput = container.querySelector('[data-testid="composer-input"]') as HTMLTextAreaElement;
    expect(composerInput.value).toBe(
      "Continue this task: Write tests\nContext: Writing tests\nGive me the next concrete implementation step and start applying it.",
    );

    const closeButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.getAttribute("aria-label") === "Close todo list",
    ) as HTMLButtonElement;

    expect(closeButton).toBeTruthy();

    await act(async () => {
      closeButton.click();
    });

    await flush(1);

    expect(container.querySelector('section[aria-label="Task todos"]')).toBeNull();
  });

  it("renders todo panel from legacy todoManager results in persisted history", async () => {
    const now = Date.now();
    const sessionId = "session-legacy-todo-manager";
    (window as any).workspaceRoot = "/workspace/iris";
    const sessionMessages = [
      {
        id: "assistant-legacy-todos-1",
        message: "legacy todo snapshot",
        isUserSubmitted: false,
        isComplete: true,
        toolResults: [
          {
            name: "todoManager",
            args: { sessionId: "legacy-session" },
            result: {
              sessionId: "legacy-session",
              todos: [
                {
                  id: "legacy-1",
                  title: "Backfill todo parser",
                  description: "Preserve historic session compatibility",
                  status: "in_progress",
                },
                {
                  id: "legacy-2",
                  title: "Verify old transcripts",
                  status: "pending",
                },
              ],
            },
          },
        ],
      },
    ];

    const sessions = [
      {
        id: sessionId,
        title: "Legacy Todo Session",
        createdAt: now,
        updatedAt: now,
        messageCount: sessionMessages.length,
      },
    ];

    jest
      .spyOn(chatSessionStoreModule, "createChatSessionStore")
      .mockReturnValue({
        bootstrap: async () => ({
          activeSessionId: sessionId,
          sessions,
          messages: sessionMessages,
          timelineState: undefined,
        }),
        createSession: async () => ({
          activeSessionId: sessionId,
          sessions,
          messages: [],
          timelineState: undefined,
        }),
        openSession: async () => ({
          activeSessionId: sessionId,
          sessions,
          messages: sessionMessages,
          timelineState: undefined,
        }),
        persistSession: async () => ({ sessions }),
        deleteSession: async () => ({
          activeSessionId: null,
          sessions: [],
          messages: [],
          timelineState: undefined,
        }),
        clearAllLocal: () => {},
      } as any);

    const sessionIndexPayload = JSON.stringify({
      version: 1,
      sessions: [
        {
          id: sessionId,
          title: "Legacy Todo Session",
          createdAt: now,
          updatedAt: now,
          messageCount: sessionMessages.length,
        },
      ],
    });
    const sessionItemPayload = JSON.stringify({
      version: 1,
      id: sessionId,
      title: "Legacy Todo Session",
      createdAt: now,
      updatedAt: now,
      messages: sessionMessages,
    });

    const indexKeys = [
      CHAT_SESSION_INDEX_KEY,
      `${CHAT_SESSION_INDEX_KEY}:default`,
      `${CHAT_SESSION_INDEX_KEY}:workspace-iris`,
    ];
    const activeKeys = [
      CHAT_SESSION_ACTIVE_KEY,
      `${CHAT_SESSION_ACTIVE_KEY}:default`,
      `${CHAT_SESSION_ACTIVE_KEY}:workspace-iris`,
    ];
    const itemKeys = [
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}`,
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}:default`,
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}:workspace-iris`,
    ];

    indexKeys.forEach((key) => localStorage.setItem(key, sessionIndexPayload));
    activeKeys.forEach((key) => localStorage.setItem(key, sessionId));
    itemKeys.forEach((key) => localStorage.setItem(key, sessionItemPayload));

    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: sessionId,
            title: "Legacy Todo Session",
            createdAt: now,
            updatedAt: now,
            messages: sessionMessages,
          });
        }
        return makeJsonResponse({ success: true, syncedAt: now });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({ success: true, response: "ok", toolCalls: [] });
      }

      return makeJsonResponse({ success: true });
    });

    await act(async () => {
      root.render(
        <ChatBot auth={{ isAuthenticated: true }} isExpanded={true} />,
      );
    });
    await flush(6);

    const firstSessionOption = (await waitForSelector(
      container,
      ".chatbot-session-list-item",
      25,
    )) as HTMLElement | null;
    expect(firstSessionOption).toBeTruthy();
    await act(async () => {
      firstSessionOption?.click();
    });
    await flush(6);

    const panel = (await waitForSelector(
      container,
      'section[aria-label="Task todos"]',
      25,
    )) as HTMLElement | null;
    expect(panel).toBeTruthy();
    if (!panel) {
      throw new Error("Task todos panel should be rendered");
    }

    expect(panel.textContent).toContain("Todos (0/2)");
    expect(panel.textContent).toContain("1 in progress · 1 pending");

    const legacyTodoButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.getAttribute("aria-label") === "Use todo in composer: Backfill todo parser",
    ) as HTMLButtonElement;

    expect(legacyTodoButton).toBeTruthy();

    await act(async () => {
      legacyTodoButton.click();
    });

    const composerInput = container.querySelector('[data-testid="composer-input"]') as HTMLTextAreaElement;
    expect(composerInput.value).toBe(
      "Continue this task: Backfill todo parser\nContext: Preserve historic session compatibility\nGive me the next concrete implementation step and start applying it.",
    );
  });
});
