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
    onSubmit,
    disabled,
  }: {
    onSubmit: (value: string) => void;
    disabled?: boolean;
  }) => (
    <button
      data-testid="send"
      disabled={disabled}
      onClick={() => onSubmit("test prompt")}
    >
      Send
    </button>
  ),
}));

jest.mock("../src/components/CommandConfirmation", () => ({
  __esModule: true,
  CommandConfirmationMessage: ({
    command,
    onApprove,
    onAlwaysAllow,
    onSkip,
  }: {
    command: string;
    onApprove: () => void;
    onAlwaysAllow?: () => void;
    onSkip: () => void;
  }) => (
    <div data-testid="confirmation-message">
      <div data-testid="confirmation-command">{command}</div>
      <button data-testid="confirm-allow" onClick={() => void onApprove()}>
        Allow
      </button>
      {typeof onAlwaysAllow === "function" ? (
        <button data-testid="confirm-always-allow" onClick={() => void onAlwaysAllow()}>
          Always Allow
        </button>
      ) : null}
      <button data-testid="confirm-skip" onClick={() => void onSkip()}>
        Skip
      </button>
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
import { isTauri } from "../src/library/tauri";
import { consumeAgentChatSse } from "../src/containers/utils/chatSseStream";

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

const flush = async (times = 3) => {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

describe("ChatBot approval modes", () => {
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

    await act(async () => {
      ReactDOM.render(
        <ChatBot auth={{ isAuthenticated: true }} isExpanded={true} />,
        container,
      );
    });
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    (isTauri as jest.Mock).mockReturnValue(false);
    jest.clearAllMocks();
  });

  it("shows dropdown options for approval mode", async () => {
    const approvalsButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Default Approvals"),
    ) as HTMLButtonElement;

    expect(approvalsButton).toBeTruthy();

    await act(async () => {
      approvalsButton.click();
    });

    expect(container.textContent).toContain("Default Approvals");
    expect(container.textContent).toContain("Bypass Approvals");
    expect(container.textContent).toContain("Autopilot (Preview)");
    expect(container.textContent).not.toContain("Always Allow This Command");
  });

  it("keeps confirmation prompt flow in Default Approvals mode", async () => {
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-default-approvals",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({
          success: true,
          requiresConfirmation: true,
          pendingConfirmations: [
            {
              confirmationId: "conf-default-1",
              command: "echo hello",
              action: "run",
              target: "terminal",
              toolName: "runTerminalCommand",
              toolArgs: { command: "echo hello" },
            },
          ],
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush();

    expect(container.querySelector('[data-testid="confirmation-message"]')?.textContent).toContain("echo hello");
    expect((container.querySelector('[data-testid="send"]') as HTMLButtonElement).disabled).toBe(true);

    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls).toContain("/api/agent/chat");
  });

  it("auto-approves confirmations in Bypass Approvals mode", async () => {
    const approvalsButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Default Approvals"),
    ) as HTMLButtonElement;

    await act(async () => {
      approvalsButton.click();
    });

    const bypassOption = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Bypass Approvals"),
    ) as HTMLButtonElement;

    await act(async () => {
      bypassOption.click();
    });

    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-bypass-approvals",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({
          success: true,
          requiresConfirmation: true,
          pendingConfirmations: [
            {
              confirmationId: "conf-bypass-1",
              command: "echo bypass",
              action: "run",
              target: "terminal",
              toolName: "runTerminalCommand",
              toolArgs: { command: "echo bypass" },
            },
          ],
        });
      }

      if (requestUrl === "/api/agent/command-confirmation") {
        return makeJsonResponse({
          success: true,
          result: {
            output: "bypassed",
            exitCode: 0,
          },
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    expect(container.textContent).toContain("Bypass Approvals auto-approved 1 command");

    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls).toContain("/api/agent/chat");
    expect(calledUrls).toContain("/api/agent/command-confirmation");
  });

  it("keeps explicit confirmation flow in Tauri mode", async () => {
    const executeInTerminal = jest.fn(async () => ({ success: true }));
    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
      },
    };

    ReactDOM.unmountComponentAtNode(container);
    await act(async () => {
      ReactDOM.render(
        <ChatBot
          auth={{ isAuthenticated: true }}
          isExpanded={true}
          terminalRef={terminalRef}
        />,
        container,
      );
    });

    (isTauri as jest.Mock).mockReturnValue(true);

    const approvalsButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Default Approvals"),
    ) as HTMLButtonElement;

    await act(async () => {
      approvalsButton.click();
    });

    expect(container.textContent).not.toContain("Bypass Approvals");
    expect(container.textContent).not.toContain("Autopilot (Preview)");

    fetchMock.mockImplementation(async (url: string) => {
      const requestUrl = String(url);

      if (requestUrl.includes("/api/agent/keys")) {
        return makeJsonResponse({
          success: true,
          keys: {
            OPENROUTER_API_KEY: true,
          },
        });
      }

      if (requestUrl.includes("/api/agent/chat")) {
        return makeJsonResponse({
          success: true,
          requiresConfirmation: true,
          pendingConfirmations: [
            {
              confirmationId: "conf-bypass-tauri-1",
              command: "echo tauri bypass",
              action: "run",
              target: "terminal",
              toolName: "runTerminalCommand",
              toolArgs: { command: "echo tauri bypass" },
            },
          ],
        });
      }

      if (requestUrl.includes("/api/agent/keys")) {
        return makeJsonResponse({ success: true, keys: {} });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    expect(container.querySelector('[data-testid="confirmation-message"]')?.textContent).toContain(
      "echo tauri bypass",
    );
    expect(executeInTerminal).not.toHaveBeenCalled();

    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls).toContain("/api/agent/chat");
    expect(calledUrls).not.toContain("/api/agent/command-confirmation");
  });

  it("captures polled terminal output for tauri approval continuation", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);

    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 17,
    }));
    const waitForCommandOutput = jest.fn(async () => ({
      success: true,
      output: "build ok\nall tests passed",
      completed: true,
      exitCode: 0,
    }));

    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
      },
    };

    ReactDOM.unmountComponentAtNode(container);
    await act(async () => {
      ReactDOM.render(
        <ChatBot
          auth={{ isAuthenticated: true }}
          isExpanded={true}
          terminalRef={terminalRef}
        />,
        container,
      );
    });

    let chatRequestCount = 0;
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        return makeJsonResponse({
          id: "session-tauri-poll",
          title: "New Chat",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
        });
      }

      if (requestUrl === "/api/agent/chat") {
        chatRequestCount += 1;

        if (chatRequestCount === 1) {
          return makeJsonResponse({
            success: true,
            requiresConfirmation: true,
            pendingConfirmations: [
              {
                confirmationId: "conf-tauri-poll-1",
                command: "npm test",
                action: "run",
                target: "terminal",
                toolName: "runTerminalCommand",
                toolArgs: { command: "npm test" },
              },
            ],
          });
        }

        return makeJsonResponse({
          success: true,
          response: "Follow-up complete",
          toolCalls: [],
          executedToolResults: [],
        });
      }

      if (requestUrl.includes("/api/agent/keys")) {
        return makeJsonResponse({
          success: true,
          keys: {
            OPENROUTER_API_KEY: true,
          },
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    const allowButton = container.querySelector('[data-testid="confirm-allow"]') as HTMLButtonElement;
    expect(allowButton).toBeTruthy();

    await act(async () => {
      allowButton.click();
    });
    await flush(8);

    // Command output should be passed back to the model context, not rendered in chat text.
    expect(container.textContent).not.toContain("build ok");
    expect(container.textContent).not.toContain("all tests passed");

    expect(executeInTerminal).toHaveBeenCalledWith(
      "npm test",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(waitForCommandOutput).toHaveBeenCalledWith(
      expect.objectContaining({ sinceChunkId: 17 }),
    );

    const chatCalls = fetchMock.mock.calls.filter((call) => String(call[0]) === "/api/agent/chat");
    expect(chatCalls).toHaveLength(2);

    const continuationBody = JSON.parse(String(chatCalls[1][1]?.body || "{}"));
    expect(String(continuationBody.message)).toContain("Tool execution results:");
    expect(String(continuationBody.message)).toContain("build ok");
    expect(String(continuationBody.message)).toContain("all tests passed");
  });

  it("falls back to getOutput when waitForCommandOutput returns no output in Tauri mode", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);

    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 42,
    }));
    const waitForCommandOutput = jest.fn(async () => ({
      success: true,
      output: "",
      chunkCount: 0,
      timedOut: false,
      completed: true,
      exitCode: 0,
    }));
    const getOutput = jest.fn(() => ({
      output: "fallback terminal buffer\nsecond line",
      chunkCount: 2,
    }));

    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        getOutput,
        getTerminalContext: () => ({
          lastCommand: "git status",
          lastCommandOutput: "fallback terminal buffer\nsecond line",
          selectedText: "",
        }),
      },
    };

    ReactDOM.unmountComponentAtNode(container);
    await act(async () => {
      ReactDOM.render(
        <ChatBot
          auth={{ isAuthenticated: true }}
          isExpanded={true}
          terminalRef={terminalRef}
        />,
        container,
      );
    });

    let chatRequestCount = 0;
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        return makeJsonResponse({
          id: "session-tauri-fallback",
          title: "New Chat",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
        });
      }

      if (requestUrl === "/api/agent/chat") {
        chatRequestCount += 1;

        if (chatRequestCount === 1) {
          return makeJsonResponse({
            success: true,
            requiresConfirmation: true,
            pendingConfirmations: [
              {
                confirmationId: "conf-tauri-fallback-1",
                command: "git status",
                action: "run",
                target: "terminal",
                toolName: "runTerminalCommand",
                toolArgs: { command: "git status" },
              },
            ],
          });
        }

        return makeJsonResponse({
          success: true,
          response: "Follow-up complete",
          toolCalls: [],
          executedToolResults: [],
        });
      }

      if (requestUrl.includes("/api/agent/keys")) {
        return makeJsonResponse({
          success: true,
          keys: {
            OPENROUTER_API_KEY: true,
          },
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    const allowButton = container.querySelector('[data-testid="confirm-allow"]') as HTMLButtonElement;
    expect(allowButton).toBeTruthy();

    await act(async () => {
      allowButton.click();
    });
    await flush(8);

    // Fallback terminal output should be included in continuation context only.
    expect(container.textContent).not.toContain("fallback terminal buffer");
    expect(container.textContent).not.toContain("second line");

    expect(getOutput).toHaveBeenCalledWith({ sinceChunkId: 42 });

    const chatCalls = fetchMock.mock.calls.filter((call) => String(call[0]) === "/api/agent/chat");
    expect(chatCalls).toHaveLength(2);

    const continuationBody = JSON.parse(String(chatCalls[1][1]?.body || "{}"));
    expect(String(continuationBody.message)).toContain("fallback terminal buffer");
    expect(String(continuationBody.message)).toContain("second line");

    // Terminal context should be attached to the continuation request.
    expect(String(continuationBody.terminalContext?.content)).toContain(
      "Last terminal command (already executed): git status",
    );
    expect(String(continuationBody.terminalContext?.content)).toContain(
      "fallback terminal buffer",
    );
  });

  it("shows confirmation prompt when streamed response returns pending_confirmation in executed tools", async () => {
    (consumeAgentChatSse as jest.Mock).mockResolvedValueOnce({
      success: true,
      response: "Please approve to continue",
      executedToolResults: [
        {
          name: "executeCommand",
          args: { action: "run", target: "git status" },
          status: "pending_confirmation",
          result: {
            status: "pending_confirmation",
            confirmationId: "conf-stream-1",
            command: "git status",
            action: "run",
            target: "git status",
          },
        },
      ],
      toolCalls: [],
      suspendedTools: [],
    });

    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-stream-confirmation",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/chat") {
        return {
          ok: true,
          status: 200,
          headers: {
            get: (name: string) =>
              name.toLowerCase() === "content-type" ? "text/event-stream" : null,
          },
          body: {
            getReader: () => ({
              read: async () => ({ done: true, value: undefined }),
            }),
          },
          json: async () => ({}),
        };
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    expect(container.querySelector('[data-testid="confirmation-message"]')?.textContent).toContain(
      "git status",
    );
  });

  it("persists an exact auto-approve rule when Always Allow is clicked", async () => {
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-always-allow",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/command-confirmation") {
        return makeJsonResponse({
          success: true,
          result: {
            success: true,
            output: "allowed",
            exitCode: 0,
          },
        });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({
          success: true,
          requiresConfirmation: true,
          pendingConfirmations: [
            {
              confirmationId: "conf-always-allow-1",
              command: "git status -sb",
              action: "run",
              target: "terminal",
              toolName: "runTerminalCommand",
              toolArgs: { command: "git status -sb" },
            },
          ],
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    const alwaysAllowButton = container.querySelector(
      '[data-testid="confirm-always-allow"]',
    ) as HTMLButtonElement;
    expect(alwaysAllowButton).toBeTruthy();

    await act(async () => {
      alwaysAllowButton.click();
    });
    await flush(5);

    const rawRules = window.localStorage.getItem("settings.terminalAutoApproveRulesJson");
    expect(rawRules).toContain('"git status"');

    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls).toContain("/api/agent/command-confirmation");
  });

  it("shows Always Allow This Command in the approval dropdown when a confirmation is active", async () => {
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-dropdown-always-allow",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({
          success: true,
          requiresConfirmation: true,
          pendingConfirmations: [
            {
              confirmationId: "conf-dropdown-allow-1",
              command: "git status -sb",
              action: "run",
              target: "terminal",
              toolName: "runTerminalCommand",
              toolArgs: { command: "git status -sb" },
            },
          ],
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    const approvalsButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Default Approvals"),
    ) as HTMLButtonElement;

    await act(async () => {
      approvalsButton.click();
    });

    expect(container.textContent).toContain("Always Allow This Command");
    expect(container.textContent).toContain("git status -sb");
  });

  it("executes Always Allow from the approval dropdown", async () => {
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-dropdown-always-allow-run",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/command-confirmation") {
        return makeJsonResponse({
          success: true,
          result: {
            success: true,
            output: "allowed via dropdown",
            exitCode: 0,
          },
        });
      }

      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({
          success: true,
          requiresConfirmation: true,
          pendingConfirmations: [
            {
              confirmationId: "conf-dropdown-allow-run-1",
              command: "git status -sb",
              action: "run",
              target: "terminal",
              toolName: "runTerminalCommand",
              toolArgs: { command: "git status -sb" },
            },
          ],
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    const approvalsButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Default Approvals"),
    ) as HTMLButtonElement;

    await act(async () => {
      approvalsButton.click();
    });

    const dropdownAlwaysAllowButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Always Allow This Command"),
    ) as HTMLButtonElement;

    expect(dropdownAlwaysAllowButton).toBeTruthy();

    await act(async () => {
      dropdownAlwaysAllowButton.click();
    });
    await flush(5);

    const rawRules = window.localStorage.getItem("settings.terminalAutoApproveRulesJson");
    expect(rawRules).toContain('"git status"');

    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls).toContain("/api/agent/command-confirmation");
  });

  it("resumes after approval with structured tool results continuation", async () => {
    let chatRequestCount = 0;
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-test",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/command-confirmation") {
        return makeJsonResponse({
          success: true,
          result: {
            success: true,
            output: "approved",
            exitCode: 0,
          },
        });
      }

      if (requestUrl === "/api/agent/chat") {
        chatRequestCount += 1;

        if (chatRequestCount === 1) {
          return makeJsonResponse({
            success: true,
            requiresConfirmation: true,
            pendingConfirmations: [
              {
                confirmationId: "conf-resume-1",
                command: "echo approved",
                action: "run",
                target: "terminal",
                toolName: "runTerminalCommand",
                toolArgs: { command: "echo approved" },
              },
            ],
          });
        }

        return makeJsonResponse({
          success: true,
          response: "Continuation complete",
          toolCalls: [],
          executedToolResults: [],
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    const allowButton = container.querySelector('[data-testid="confirm-allow"]') as HTMLButtonElement;
    expect(allowButton).toBeTruthy();

    await act(async () => {
      allowButton.click();
    });
    await flush(8);

    const chatCalls = fetchMock.mock.calls.filter((call) => String(call[0]) === "/api/agent/chat");
    expect(chatCalls).toHaveLength(2);

    const continuationBody = JSON.parse(String(chatCalls[1][1]?.body || "{}"));
    expect(String(continuationBody.message)).toContain("Tool execution results:");
    expect(String(continuationBody.message)).toContain("runTerminalCommand");
    expect(Array.isArray(continuationBody.conversationHistory)).toBe(true);
    const lastHistoryEntry = continuationBody.conversationHistory[
      continuationBody.conversationHistory.length - 1
    ];
    expect(lastHistoryEntry.role).toBe("user");
    expect(String(lastHistoryEntry.content)).toContain("Tool execution results:");
    expect(String(lastHistoryEntry.content)).toContain("runTerminalCommand");
    expect(String(lastHistoryEntry.content)).toContain("approved");
  });

  it("blocks newer chat turns while a confirmation is pending", async () => {
    let chatRequestCount = 0;
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-test-stale-closure",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/command-confirmation") {
        return makeJsonResponse({
          success: true,
          result: {
            success: true,
            output: "approved older prompt",
            exitCode: 0,
          },
        });
      }

      if (requestUrl === "/api/agent/chat") {
        chatRequestCount += 1;

        if (chatRequestCount === 1) {
          return makeJsonResponse({
            success: true,
            requiresConfirmation: true,
            pendingConfirmations: [
              {
                confirmationId: "conf-old-1",
                command: "echo from old turn",
                action: "run",
                target: "terminal",
                toolName: "runTerminalCommand",
                toolArgs: { command: "echo from old turn" },
              },
            ],
          });
        }

        if (chatRequestCount === 2) {
          return makeJsonResponse({
            success: true,
            response: "Second response",
            toolCalls: [],
            executedToolResults: [],
          });
        }

        return makeJsonResponse({
          success: true,
          response: "Continuation after old confirmation",
          toolCalls: [],
          executedToolResults: [],
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    // First turn -> renders command confirmation card.
    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    expect(container.querySelector('[data-testid="confirmation-message"]')?.textContent).toContain(
      "echo from old turn",
    );

    // A newer turn must be blocked while the old confirmation is pending.
    await act(async () => {
      sendButton.click();
    });
    await flush(6);

    expect(chatRequestCount).toBe(1);
    expect(container.textContent).not.toContain("Second response");

    // Approve the pending confirmation, then the original turn can continue.
    const allowButton = container.querySelector('[data-testid="confirm-allow"]') as HTMLButtonElement;
    expect(allowButton).toBeTruthy();

    await act(async () => {
      allowButton.click();
    });
    await flush(8);

    expect(container.textContent).toContain("Second response");
    expect(container.textContent).not.toContain("Continuation after old confirmation");
  });

  it("continues agent turn with skip result when confirmation is skipped", async () => {
    let chatRequestCount = 0;
    fetchMock.mockImplementation(async (url: string, init?: Record<string, unknown>) => {
      const requestUrl = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (requestUrl.includes("/api/agent/chat-sessions")) {
        if (method === "GET") {
          return makeJsonResponse({
            id: "session-test-skip",
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          });
        }

        return makeJsonResponse({ success: true });
      }

      if (requestUrl === "/api/agent/chat") {
        chatRequestCount += 1;

        if (chatRequestCount === 1) {
          return makeJsonResponse({
            success: true,
            requiresConfirmation: true,
            pendingConfirmations: [
              {
                confirmationId: "conf-skip-1",
                command: "echo skip me",
                action: "run",
                target: "terminal",
                toolName: "runTerminalCommand",
                toolArgs: { command: "echo skip me" },
              },
            ],
          });
        }

        return makeJsonResponse({
          success: true,
          response: "Continuation after skip",
          toolCalls: [],
          executedToolResults: [],
        });
      }

      return makeJsonResponse({ success: true });
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush(5);

    const skipButton = container.querySelector('[data-testid="confirm-skip"]') as HTMLButtonElement;
    expect(skipButton).toBeTruthy();

    await act(async () => {
      skipButton.click();
    });
    await flush(8);

    const chatCalls = fetchMock.mock.calls.filter((call) => String(call[0]) === "/api/agent/chat");
    expect(chatCalls).toHaveLength(2);

    const continuationBody = JSON.parse(String(chatCalls[1][1]?.body || "{}"));
    expect(String(continuationBody.message)).toContain("Tool execution results:");
    expect(String(continuationBody.message)).toContain("skipped by user");

    expect(container.textContent).toContain("Command execution skipped");
    expect(container.textContent).toContain("Continuation after skip");
  });
});
