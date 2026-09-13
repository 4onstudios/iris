/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.setTimeout(30000);

const mockQueryByQuestion = jest.fn();
const mockEventEmit = jest.fn();
const stableWorkspaceState = {
  workspaceRoot: "/workspace/iris",
  currentFile: { path: "/workspace/src/a.ts" },
};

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
  useWorkspace: () => stableWorkspaceState,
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
  default: ({ onSubmit }: { onSubmit: (value: string) => void }) => (
    <button
      data-testid="send"
      onClick={() => onSubmit((globalThis as any).__CHATBOT_TEST_PROMPT__ || "test prompt")}
    >
      Send
    </button>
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
    emit: (...args: any[]) => mockEventEmit(...args),
  },
  Events: {
    CLEAR_ALL_DIFFS: "CLEAR_ALL_DIFFS",
    CHANGES_ACCEPTED: "CHANGES_ACCEPTED",
    CHANGES_REJECTED: "CHANGES_REJECTED",
    OPEN_FILE_BY_PATH: "OPEN_FILE_BY_PATH",
    EDITOR_SCROLL_TO_LINE: "EDITOR_SCROLL_TO_LINE",
    CONTEXT_QUERY: "kg:context:query",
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

jest.mock("../src/library/knowledgeGraph", () => ({
  __esModule: true,
  knowledgeGraph: {
    queryByQuestion: (...args: any[]) => mockQueryByQuestion(...args),
    nodes: new Map<string, any>(),
  },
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

describe("ChatBot knowledge graph context injection", () => {
  let container: HTMLDivElement;
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    localStorage.clear();
    (globalThis as any).__CHATBOT_TEST_PROMPT__ = "Explain getUserData usage";

    container = document.createElement("div");
    document.body.appendChild(container);

    fetchMock = jest.fn(async (url: string) => {
      const requestUrl = String(url);
      if (requestUrl === "/api/agent/chat") {
        return makeJsonResponse({
          success: true,
          response: "ok",
          toolCalls: [],
          executedToolResults: [],
        });
      }

      return makeJsonResponse({ success: true });
    });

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
    jest.clearAllMocks();
    delete (globalThis as any).__CHATBOT_TEST_PROMPT__;
  });

  it("injects knowledge graph contextSummary entries when retrieval is high confidence", async () => {
    mockQueryByQuestion.mockReturnValueOnce({
      nodes: [
        { id: "n1", content: "function getUserData() {}", metadata: {} },
        { id: "n2", content: "function loadUser() {}", metadata: {} },
      ],
      tokenCount: 120,
      contextText: "function getUserData() {} in a.ts",
      retrieval: {
        matchedTerms: ["getuserdata", "usage", "define"],
        anchorNodeIds: ["/workspace/src/a.ts:function:getUserData"],
      },
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush();

    const chatCall = fetchMock.mock.calls.find((call) => String(call[0]) === "/api/agent/chat");
    expect(chatCall).toBeTruthy();

    const requestBody = JSON.parse(String(chatCall?.[1]?.body || "{}"));
    const contextSummary = requestBody.contextSummary as Array<{ id: string; preview: string }>;

    expect(Array.isArray(contextSummary)).toBe(true);
    expect(contextSummary.some((entry) => entry.id === "knowledge_graph_question")).toBe(true);
    expect(contextSummary.some((entry) => entry.id === "knowledge_graph_context")).toBe(true);

    const queryEventCall = mockEventEmit.mock.calls.find(
      (call) => call?.[1]?.type === "question",
    );
    expect(queryEventCall).toBeTruthy();
  });

  it("captures stable knowledge graph contextSummary preview output", async () => {
    mockQueryByQuestion.mockReturnValueOnce({
      nodes: [
        { id: "n1", content: "function getUserData() {}", metadata: {} },
        { id: "n2", content: "function loadUser() {}", metadata: {} },
      ],
      tokenCount: 120,
      contextText: "function getUserData() {} in a.ts",
      retrieval: {
        matchedTerms: ["getuserdata", "usage", "define"],
        anchorNodeIds: ["/workspace/src/a.ts:function:getUserData"],
      },
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush();

    const chatCall = fetchMock.mock.calls.find((call) => String(call[0]) === "/api/agent/chat");
    expect(chatCall).toBeTruthy();

    const requestBody = JSON.parse(String(chatCall?.[1]?.body || "{}"));
    const contextSummary = requestBody.contextSummary as Array<{ id: string; preview: string }>;

    const kgEntries = (contextSummary || []).filter((entry) =>
      entry.id.startsWith("knowledge_graph_"),
    );

    expect(kgEntries).toMatchInlineSnapshot(`
[
  {
    "id": "knowledge_graph_question",
    "preview": "question=Explain getUserData usage | terms=getuserdata, usage, define | anchors=/workspace/src/a.ts:function:getUserData | nodes=2 | tokens=120 | score=8",
  },
  {
    "id": "knowledge_graph_context",
    "preview": "function getUserData() {} in a.ts",
  },
]
`);
  });

  it("does not inject knowledge graph contextSummary entries when retrieval is low confidence", async () => {
    mockQueryByQuestion.mockReturnValueOnce({
      nodes: [],
      tokenCount: 0,
      contextText: "",
      retrieval: {
        matchedTerms: [],
        anchorNodeIds: [],
      },
    });

    const sendButton = container.querySelector('[data-testid="send"]') as HTMLButtonElement;

    await act(async () => {
      sendButton.click();
    });
    await flush();

    const chatCall = fetchMock.mock.calls.find((call) => String(call[0]) === "/api/agent/chat");
    expect(chatCall).toBeTruthy();

    const requestBody = JSON.parse(String(chatCall?.[1]?.body || "{}"));
    const contextSummary = requestBody.contextSummary;

    if (Array.isArray(contextSummary)) {
      expect(contextSummary.some((entry: { id: string }) => entry.id === "knowledge_graph_question")).toBe(false);
      expect(contextSummary.some((entry: { id: string }) => entry.id === "knowledge_graph_context")).toBe(false);
    } else {
      expect(contextSummary === null || contextSummary === undefined).toBe(true);
    }

    const queryEventCall = mockEventEmit.mock.calls.find(
      (call) => call?.[1]?.type === "question",
    );
    expect(queryEventCall).toBeFalsy();
  });
});
