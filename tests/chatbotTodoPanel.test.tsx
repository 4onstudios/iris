/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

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
  isLocalModelId: () => false,
}));

jest.mock("../src/library/mcpSettings", () => ({
  __esModule: true,
  getEnabledMcpServersFromStorage: () => [],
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

describe("ChatBot todo panel", () => {
  let container: HTMLDivElement;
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

    fetchMock = jest.fn();
    (global as any).fetch = fetchMock;
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.clearAllMocks();
  });

  it("renders todo panel from todoManager results and prefills composer on todo click", async () => {
    const now = Date.now();
    const sessionId = "session-todo-panel";
    const sessionMessages = [
      {
        id: "assistant-todos-1",
        message: "todo snapshot",
        isUserSubmitted: false,
        isComplete: true,
        toolResults: [
          {
            name: "todoManager",
            args: { action: "list", sessionId: "todo-session-1" },
            result: {
              sessionId: "todo-session-1",
              todos: [
                {
                  id: "todo-1",
                  title: "Write tests",
                  description: "Cover Todo panel behavior",
                  status: "pending",
                  updatedAt: now - 2000,
                },
                {
                  id: "todo-2",
                  title: "Ship fix",
                  status: "in-progress",
                  updatedAt: now - 1000,
                },
              ],
            },
          },
          {
            name: "todoManager",
            args: { action: "add", sessionId: "todo-session-1", title: "Review PR" },
            result: {
              sessionId: "todo-session-1",
              todo: {
                id: "todo-3",
                title: "Review PR",
                description: "Double check regressions",
                status: "pending",
                updatedAt: now,
              },
            },
          },
          {
            name: "todoManager",
            args: { action: "complete", sessionId: "todo-session-1", title: "Review PR" },
            result: {
              sessionId: "todo-session-1",
            },
          },
        ],
      },
    ];

    localStorage.setItem(
      CHAT_SESSION_INDEX_KEY,
      JSON.stringify({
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
      }),
    );
    localStorage.setItem(CHAT_SESSION_ACTIVE_KEY, sessionId);
    localStorage.setItem(
      `${CHAT_SESSION_ITEM_PREFIX}${sessionId}`,
      JSON.stringify({
        version: 1,
        id: sessionId,
        title: "Todo Session",
        createdAt: now,
        updatedAt: now,
        messages: sessionMessages,
      }),
    );

    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        return makeJsonResponse({ success: true, syncedAt: now });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({ success: true, response: "ok", toolCalls: [] });
      }

      return makeJsonResponse({ success: true });
    });

    await act(async () => {
      ReactDOM.render(
        <ChatBot auth={{ isAuthenticated: true }} isExpanded={true} />,
        container,
      );
    });
    await flush(6);

    const panel = container.querySelector('section[aria-label="Task todos"]') as HTMLElement;
    expect(panel).toBeTruthy();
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
      "Continue this task: Write tests\nContext: Cover Todo panel behavior\nGive me the next concrete implementation step and start applying it.",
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
});
