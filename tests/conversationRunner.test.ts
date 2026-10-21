jest.mock("../src/library/tauri", () => ({
  isTauri: jest.fn(() => false),
}));

jest.mock("../src/library/agentApi", () => ({
  agentHeaders: jest.fn(() => ({})),
  initDesktopConnection: jest.fn(),
  resolveApiUrl: jest.fn(() => "http://localhost/api/agent/chat"),
}));

jest.mock("../src/library/mcpSettings", () => ({
  getEnabledMcpServersFromStorage: jest.fn(() => []),
  getStoredMcpServersForApi: jest.fn(() => undefined),
}));

jest.mock("../src/terminal/autoApproveSettings", () => ({
  getStoredTerminalAutoApproveRules: jest.fn(() => []),
  saveTerminalAutoApproveRule: jest.fn(),
}));

jest.mock("../src/components/ModelSelector", () => ({
  getModelContextWindow: jest.fn(() => "10K"),
}));

const mockKnowledgeGraphNodes = new Map<string, any>();

jest.mock("../src/library/knowledgeGraph", () => ({
  knowledgeGraph: {
    nodes: mockKnowledgeGraphNodes,
  },
}));

jest.mock("../src/containers/chat/streamOrchestrator", () => ({
  orchestrateAgentSseStream: jest.fn(),
}));

import { runConversationLoop } from "../src/containers/chat/conversationRunner";
import { knowledgeGraph } from "../src/library/knowledgeGraph";
import { eventBus, Events } from "../src/library/eventBus";
import { CompletionTracker } from "../src/agent/utils/contextStore";
import { getModelContextWindow } from "../src/components/ModelSelector";

describe("runConversationLoop", () => {
  const abortSignal = new AbortController().signal;

  const createCompletionTracker = (overrides?: Partial<any>) => ({
    incrementIteration: jest.fn(() => ({ current: 1, max: 10, remaining: 9 })),
    shouldForceCompletion: jest.fn(() => ({ shouldForce: false })),
    generateReport: jest.fn(() => "report"),
    recordAction: jest.fn(),
    completeTask: jest.fn(),
    recordError: jest.fn(),
    ...overrides,
  });

  const createParams = (overrides?: Partial<any>) => {
    let messages = [
      {
        id: "assistant-1",
        isUserSubmitted: false,
        message: "",
        thoughtSteps: [] as string[],
        isLoading: true,
        isStreaming: false,
      },
    ];

    const setMessages = (updater: (prev: typeof messages) => typeof messages) => {
      messages = updater(messages);
    };

    return {
      params: {
        initialMessage: "Help me inspect this repo",
        chatSessionId: "chat-session-1",
        modelId: "gpt-test",
        filesInContext: [],
        workspaceRoot: "/workspace/iris",
        workspaceStructure: null,
        abortSignal,
        setMessages,
        conversationMessages: [
          {
            role: "user",
            content: "Help me inspect this repo",
          },
        ],
        previousWasWaitingForInput: false,
        terminalContext: undefined,
        currentFilePath: undefined,
        buildQuestionKnowledgeContext: jest.fn(() => []),
        enabledSkillIds: [],
        contextStore: null,
        completionTracker: createCompletionTracker(),
        onSendMessage: jest.fn(),
        newMessages: messages,
        assistantMessageId: "assistant-1",
        pendingKeepUndoResumeRef: { current: null },
        terminalRef: undefined,
        onOpenTerminal: undefined,
        approvalMode: "Default Approvals" as const,
        executeCommandConfirmation: jest.fn(),
        filterUnseenConfirmations: jest.fn((confirmations) => confirmations),
        markConfirmationPending: jest.fn(() => ["pending-key"]),
        markResolvedFromKeys: jest.fn(),
        clearPendingFromKeys: jest.fn(),
        ...overrides,
      },
      getMessages: () => messages,
    };
  };

  beforeEach(() => {
    jest.restoreAllMocks();
    global.fetch = jest.fn();
    (getModelContextWindow as jest.Mock).mockReturnValue("10K");
    mockKnowledgeGraphNodes.clear();
    (knowledgeGraph as any).nodes = mockKnowledgeGraphNodes;
  });

  it("short-circuits when the completion tracker forces termination", async () => {
    const { params } = createParams();
    params.completionTracker = createCompletionTracker({
      shouldForceCompletion: jest.fn(() => ({
        shouldForce: true,
        reason: "loop_limit",
        message: "Too many iterations",
      })),
    });

    const result = await runConversationLoop(params as any);

    expect(global.fetch).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      success: true,
      forcedCompletion: true,
      completionReason: "loop_limit",
    });
    expect(String(result.response)).toContain("Too many iterations");
  });

  it("does not send another request after reaching the iteration limit", async () => {
    const { params } = createParams();
    const tracker = new CompletionTracker(1);
    tracker.incrementIteration();
    params.completionTracker = createCompletionTracker({
      incrementIteration: jest.fn(() => tracker.incrementIteration()),
      shouldForceCompletion: jest.fn(() => tracker.shouldForceCompletion()),
      generateReport: jest.fn(() => tracker.generateReport()),
    });

    const result = await runConversationLoop(params as any);

    expect(global.fetch).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      success: true,
      forcedCompletion: true,
      completionReason: "max_iterations_reached",
    });
  });

  it("auto-executes pending confirmations in bypass mode", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: jest.fn(() => "application/json"),
      },
      json: jest.fn().mockResolvedValue({
        success: true,
        requiresConfirmation: true,
        pendingConfirmations: [
          {
            toolName: "runTerminalCommand",
            toolArgs: { command: "pwd" },
          },
        ],
      }),
    });

    const { params } = createParams({});
    params.approvalMode = "Bypass Approvals" as any;
    params.executeCommandConfirmation = jest.fn().mockResolvedValue({
      result: {
        success: true,
        output: "/workspace/iris",
      },
    });

    const result = await runConversationLoop(params as any);

    expect(params.executeCommandConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        confirmation: {
          toolName: "runTerminalCommand",
          toolArgs: { command: "pwd" },
        },
      }),
    );
    expect(result).toMatchObject({
      success: true,
      response: expect.stringContaining("Bypass Approvals auto-approved 1 command"),
      toolResults: [
        expect.objectContaining({
          name: "runTerminalCommand",
          status: "completed",
        }),
      ],
    });
  });

  it("propagates cancellation while auto-executing pending confirmations", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: jest.fn(() => "application/json"),
      },
      json: jest.fn().mockResolvedValue({
        success: true,
        requiresConfirmation: true,
        pendingConfirmations: [
          {
            toolName: "runTerminalCommand",
            toolArgs: { command: "sleep 30" },
          },
        ],
      }),
    });

    const cancellation = new DOMException("Command execution cancelled", "AbortError");
    const { params } = createParams({});
    params.approvalMode = "Bypass Approvals" as any;
    params.executeCommandConfirmation = jest.fn().mockRejectedValue(cancellation);

    await expect(runConversationLoop(params as any)).rejects.toBe(cancellation);
    expect(params.markResolvedFromKeys).toHaveBeenCalledWith(["pending-key"]);
    expect(params.clearPendingFromKeys).toHaveBeenCalledWith(["pending-key"]);
  });

  it("returns the assistant response when no tool calls are requested", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: jest.fn(() => "application/json"),
      },
      json: jest.fn().mockResolvedValue({
        success: true,
        response: "Here is the final answer.",
        toolCalls: [],
        executedToolResults: [],
      }),
    });

    const { params, getMessages } = createParams();

    const result = await runConversationLoop(params as any);

    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(requestBody.chatSessionId).toBe("chat-session-1");

    expect(result).toMatchObject({
      success: true,
      response: "Here is the final answer.",
      waitingForUserInput: false,
      toolResults: [],
    });
    expect(getMessages()[0]).toMatchObject({
      message: "Here is the final answer.",
      isLoading: false,
      isStreaming: false,
    });
  });

  it("does not send an Iris model to the Codex ACP agent", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: jest.fn(() => "application/json") },
      json: jest.fn().mockResolvedValue({ success: true, response: "Done." }),
    });
    const { params } = createParams({
      agentId: "codex",
      modelId: "openrouter/openai/gpt-5.3-codex",
    });

    await runConversationLoop(params as any);

    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(requestBody.agentId).toBe("codex");
    expect(requestBody).not.toHaveProperty("modelId");
    expect(requestBody).not.toHaveProperty("contextWindow");
  });

  it("forwards the selected context window in the editor conversation request", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: jest.fn(() => "application/json") },
      json: jest.fn().mockResolvedValue({ success: true, response: "Done." }),
    });

    const { params } = createParams();
    await runConversationLoop(params as any);

    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(requestBody.contextWindow).toBe(10_000);
  });

  it("omits unknown context windows in the editor conversation request", async () => {
    (getModelContextWindow as jest.Mock).mockReturnValue("Unknown");
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: jest.fn(() => "application/json") },
      json: jest.fn().mockResolvedValue({ success: true, response: "Done." }),
    });

    const { params } = createParams();
    await runConversationLoop(params as any);

    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(requestBody).not.toHaveProperty("contextWindow");
  });

  it("trims older history before sending a context-window-sized request", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: jest.fn(() => "application/json") },
      json: jest.fn().mockResolvedValue({ success: true, response: "Continued." }),
    });
    const { params } = createParams({
      conversationMessages: Array.from({ length: 12 }, (_, index) => ({
        role: index === 11 ? "user" : "assistant",
        content: "x".repeat(4_000),
      })),
    });

    await runConversationLoop(params as any);

    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(requestBody.conversationHistory.length).toBeGreaterThanOrEqual(4);
    expect(requestBody.conversationHistory.length).toBeLessThan(12);
    expect(requestBody.conversationHistory.at(-1).content).toHaveLength(4_000);
  });

  it("drops conversation history when file context alone exceeds target budget", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: jest.fn(() => "application/json") },
      json: jest.fn().mockResolvedValue({ success: true, response: "Continued." }),
    });

    const { params } = createParams({
      modelId: "openrouter/openai/gpt-5.3-codex",
      conversationMessages: Array.from({ length: 8 }, (_, index) => ({
        role: index === 7 ? "user" : "assistant",
        content: "m".repeat(2_000),
      })),
      filesInContext: [
        {
          name: "dominant.ts",
          path: "",
          content: "x".repeat(80_000),
          type: "text/typescript",
        },
      ],
    });

    await runConversationLoop(params as any);

    const [, requestInit] = (global.fetch as jest.Mock).mock.calls[0];
    const requestBody = JSON.parse(String(requestInit?.body || "{}"));
    expect(requestBody.conversationHistory).toEqual([]);
  });

  it("renders a terminal backend response without retrying pending tool calls", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: jest.fn(() => "application/json"),
      },
      json: jest.fn().mockResolvedValue({
        success: true,
        response: "Attempting to continue",
        toolCalls: [
          {
            name: "readFile",
            args: { filePath: "README.md" },
          },
        ],
        executedToolResults: [],
      }),
      });

    const { params } = createParams();

    const result = await runConversationLoop(params as any);

    expect(result).toMatchObject({
      success: true,
      response: "Attempting to continue",
    });
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(1);
  });

  it("preserves UNC paths in workspace mutation events", async () => {
    const uncPath = "\\\\server\\share\\project\\src\\updated.ts";
    const emitSpy = jest.spyOn(eventBus, "emit");

    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: jest.fn(() => "application/json"),
      },
      json: jest.fn().mockResolvedValue({
        success: true,
        response: "Updated the file.",
        toolCalls: [],
        executedToolResults: [
          {
            name: "writeFile",
            args: { filePath: uncPath },
            status: "completed",
            result: { value: { success: true } },
          },
        ],
      }),
    });

    const { params } = createParams({ workspaceRoot: "C:\\project" });
    await runConversationLoop(params as any);

    expect(emitSpy).toHaveBeenCalledWith(Events.WORKSPACE_FILES_CHANGED, {
      tool: "writeFile",
      path: uncPath,
    });
  });

  it("compresses oversized file context into knowledge graph summaries before sending", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: jest.fn(() => "application/json"),
      },
      json: jest.fn().mockResolvedValue({
        success: true,
        response: "Compressed context sent.",
        toolCalls: [],
        executedToolResults: [],
      }),
    });

    const filePath = "/workspace/iris/src/huge.ts";
    mockKnowledgeGraphNodes.set(filePath, {
      id: filePath,
      type: "file",
      tokenCount: 10000,
      metadata: {
        name: "huge.ts",
        language: "typescript",
      },
    });
    mockKnowledgeGraphNodes.set(`${filePath}:function:buildHugeThing`, {
      id: `${filePath}:function:buildHugeThing`,
      type: "function",
      metadata: {
        filePath,
        name: "buildHugeThing",
      },
    });
    mockKnowledgeGraphNodes.set(`${filePath}:import:react`, {
      id: `${filePath}:import:react`,
      type: "import",
      metadata: {
        filePath,
        name: "react",
      },
    });

    const { params } = createParams({
      modelId: "openrouter/openai/gpt-5.3-codex",
      filesInContext: [
        {
          name: "huge.ts",
          path: filePath,
          content: "x".repeat(40000),
          type: "text/typescript",
        },
      ],
    });

    const result = await runConversationLoop(params as any);

    expect(result).toMatchObject({
      success: true,
      response: "Compressed context sent.",
    });

    const [, requestInit] = (global.fetch as jest.Mock).mock.calls[0];
    const requestBody = JSON.parse(String(requestInit?.body || "{}"));

    expect(requestBody.filesInContext).toEqual([
      expect.objectContaining({
        path: filePath,
        content: null,
        compressedByKnowledgeGraph: true,
        skippedReason: "compressed_by_knowledge_graph",
      }),
    ]);
    expect(requestBody.contextSummary).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: `knowledge_graph_file:${filePath}`,
          preview: expect.stringContaining("components=buildHugeThing"),
        }),
      ]),
    );
  });

  it("compresses the current file as a last resort when it dominates context payload", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: jest.fn(() => "application/json"),
      },
      json: jest.fn().mockResolvedValue({
        success: true,
        response: "Compressed context sent.",
        toolCalls: [],
        executedToolResults: [],
      }),
    });

    const filePath = "/workspace/iris/src/current-dominant.ts";
    const { params } = createParams({
      modelId: "openrouter/openai/gpt-5.3-codex",
      currentFilePath: filePath,
      filesInContext: [
        {
          name: "current-dominant.ts",
          path: filePath,
          content: "x".repeat(50000),
          type: "text/typescript",
          imageDataUrl: "data:image/png;base64," + "a".repeat(1200),
          previewUrl: "blob://preview-current-dominant",
        },
      ],
    });

    const result = await runConversationLoop(params as any);

    expect(result).toMatchObject({
      success: true,
      response: "Compressed context sent.",
    });

    const [, requestInit] = (global.fetch as jest.Mock).mock.calls[0];
    const requestBody = JSON.parse(String(requestInit?.body || "{}"));

    expect(requestBody.filesInContext).toEqual([
      expect.objectContaining({
        path: filePath,
        content: null,
        compressedToPreserveContextBudget: true,
        skippedReason: "compressed_to_preserve_context_budget",
      }),
    ]);
    expect(requestBody.filesInContext[0]).not.toHaveProperty("imageDataUrl");
    expect(requestBody.filesInContext[0]).not.toHaveProperty("previewUrl");
    expect(requestBody.contextSummary).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: `context_file:${filePath}`,
          preview: expect.stringContaining("payload=compressed to preserve context budget"),
        }),
      ]),
    );
  });

  it("auto-continues once when stream recovery is reported", async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: {
          get: jest.fn(() => "application/json"),
        },
        json: jest.fn().mockResolvedValue({
          success: true,
          response: "Partial answer from interrupted stream.",
          toolCalls: [],
          executedToolResults: [],
          streamRecovery: "partial-recovered",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: {
          get: jest.fn(() => "application/json"),
        },
        json: jest.fn().mockResolvedValue({
          success: true,
          response: "Final completed answer after continuation.",
          toolCalls: [],
          executedToolResults: [],
        }),
      });

    const { params } = createParams();
    const result = await runConversationLoop(params as any);

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      success: true,
      response: "Final completed answer after continuation.",
      waitingForUserInput: false,
    });

    const secondCall = (global.fetch as jest.Mock).mock.calls[1];
    const secondBody = JSON.parse(String(secondCall?.[1]?.body || "{}"));
    expect(secondBody.conversationHistory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: "user",
          content: expect.stringContaining("previous response stream was interrupted"),
        }),
      ]),
    );
  });

  it("renders a backend response without requesting a synthesis continuation", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: {
          get: jest.fn(() => "application/json"),
        },
        json: jest.fn().mockResolvedValue({
          success: true,
          response: "Exploration budget reached after tool execution.",
          toolCalls: [],
          executedToolResults: [
            {
              name: "readFile",
              args: { filePath: "README.md" },
              result: { success: true, output: "README content" },
              status: "completed",
            },
          ],
        }),
      });

    const { params } = createParams();
    const result = await runConversationLoop(params as any);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      success: true,
      response: "Exploration budget reached after tool execution.",
      waitingForUserInput: false,
    });
  });

  it("renders an empty backend response without a retry", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: jest.fn(() => "application/json") },
        json: jest.fn().mockResolvedValue({
          success: true,
          response: "",
          toolCalls: [],
          executedToolResults: [],
        }),
      });

    const { params } = createParams();
    const result = await runConversationLoop(params as any);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      success: true,
      response: "",
    });
  });

  it("does not send a max tool-call limit across recovery requests", async () => {
    localStorage.setItem("settings.agentMaxSteps", "3");
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: jest.fn(() => "application/json") },
        json: jest.fn().mockResolvedValue({
          success: true,
          response: "",
          toolCalls: [],
          executedToolResults: [
            { name: "readFile", result: { success: true } },
            { name: "grepSearch", result: { success: true } },
          ],
          streamRecovery: "partial-recovered",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: jest.fn(() => "application/json") },
        json: jest.fn().mockResolvedValue({
          success: true,
          response: "",
          toolCalls: [],
          executedToolResults: [
            { name: "readFile", result: { success: true } },
          ],
        }),
      })
      ;

    try {
      const { params } = createParams();
      const result = await runConversationLoop(params as any);

      expect(global.fetch).toHaveBeenCalledTimes(2);
      const requestBodies = (global.fetch as jest.Mock).mock.calls.map((call) =>
        JSON.parse(String(call?.[1]?.body || "{}")),
      );
      expect(requestBodies.every((body) => !("maxSteps" in body))).toBe(true);
      expect(result).toMatchObject({
        success: true,
        response: "",
      });
    } finally {
      localStorage.removeItem("settings.agentMaxSteps");
    }
  });

  it("uses the supplied assistant ID for a keep/undo suspension", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: jest.fn(() => "application/json") },
      json: jest.fn().mockResolvedValue({
        success: true,
        response: "",
        suspendedTools: [{ name: "keepChanges", suspendPayload: { question: "Keep changes?" } }],
        toolCalls: [],
        executedToolResults: [],
      }),
    });
    const { params } = createParams({
      assistantMessageId: "continuation-assistant",
      newMessages: [
        { id: "continuation-assistant", isUserSubmitted: false, message: "" },
        { id: "newer-assistant", isUserSubmitted: false, message: "" },
      ],
    });

    const result = await runConversationLoop(params as any);

    expect(result).toMatchObject({
      deferredKeepUndoResume: true,
      pendingKeepUndoResumeState: {
        requestId: "continuation-assistant",
      },
    });
  });
});
