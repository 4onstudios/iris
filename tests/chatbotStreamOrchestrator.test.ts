import { orchestrateAgentSseStream } from "../src/containers/chat/streamOrchestrator";
import { TextDecoder as NodeTextDecoder } from "util";

const encode = (text: string) => Uint8Array.from(Buffer.from(text, "utf8"));

const createMockSseResponse = (chunks: string[]): Response => {
  let index = 0;

  return {
    body: {
      getReader: () => ({
        read: async () => {
          if (index >= chunks.length) {
            return { done: true, value: undefined };
          }

          const value = encode(chunks[index]);
          index += 1;
          return { done: false, value };
        },
        cancel: async () => undefined,
      }),
    },
  } as unknown as Response;
};

describe("orchestrateAgentSseStream", () => {
  let originalFetch: typeof globalThis.fetch | undefined;

  beforeAll(() => {
    if (typeof (globalThis as any).TextDecoder === "undefined") {
      (globalThis as any).TextDecoder = NodeTextDecoder;
    }
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch as typeof globalThis.fetch;
  });

  it("surfaces pending confirmations as soon as a tool_result requests approval", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: text_delta\ndata: {"text":"Working...<tool_call>read"}\n\n',
      'event: text_delta\ndata: {"text":"File(...)<\\/tool_call> Ready."}\n\n',
      'event: tool_result\ndata: {"name":"runTerminalCommand","args":{"command":"git status -sb"},"status":"pending_confirmation","result":{"status":"pending_confirmation","confirmationId":"conf-live-1","command":"git status -sb","action":"run","target":"terminal"}}\n\n',
      'event: done\ndata: {"success":true,"response":"late payload should be ignored"}\n\n',
    ]);

    const payload = await orchestrateAgentSseStream({
      agentResponse: response,
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
    });

    expect(payload).toMatchObject({
      success: true,
      requiresConfirmation: true,
      pendingConfirmations: [
        expect.objectContaining({
          confirmationId: "conf-live-1",
          command: "git status -sb",
          toolName: "runTerminalCommand",
        }),
      ],
    });

    expect(payload.executedToolResults).toEqual([]);
    expect(payload.response).toBe("Working...Ready.");

    expect(messages[0].message).toBe("Working...Ready.");
  });

  it("ignores late scheduled callbacks after stream completion", async () => {
    const messages: Array<Record<string, unknown>> = [
      {
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: false,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
    ];

    const timerCallbacks = new Map<number, () => void>();
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextTimerId = 1;
    let nextRafId = 1;
    let capturedTimeoutCallback: unknown = null;

    const originalSetTimeout = window.setTimeout;
    const originalClearTimeout = window.clearTimeout;
    const originalRaf = window.requestAnimationFrame;
    const originalCancelRaf = window.cancelAnimationFrame;

    window.setTimeout = ((cb: TimerHandler) => {
      const id = nextTimerId++;
      const timeoutCallback = cb as () => void;
      capturedTimeoutCallback = timeoutCallback;
      timerCallbacks.set(id, timeoutCallback);
      return id;
    }) as typeof window.setTimeout;

    window.clearTimeout = ((id?: number) => {
      if (typeof id === "number") {
        timerCallbacks.delete(id);
      }
    }) as typeof window.clearTimeout;

    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;

    window.cancelAnimationFrame = ((id: number) => {
      rafCallbacks.delete(id);
    }) as typeof window.cancelAnimationFrame;

    try {
      const response = createMockSseResponse([
        'event: text_delta\ndata: {"text":"Hello"}\n\n',
        'event: done\ndata: {"success":true,"response":"Hello"}\n\n',
      ]);

      await orchestrateAgentSseStream({
        agentResponse: response,
        setMessages: (updater) => {
          const next = typeof updater === "function" ? updater(messages) : updater;
          messages.splice(0, messages.length, ...next);
        },
      });

      const messageAfterComplete = messages[0];
      expect(messageAfterComplete.message).toBe("Hello");
      const snapshotAfterComplete = JSON.stringify(messageAfterComplete);

      // Simulate a stale callback firing despite cancellation.
      if (typeof capturedTimeoutCallback === "function") {
        capturedTimeoutCallback();
      }
      for (const cb of rafCallbacks.values()) {
        cb(0);
      }

      const messageAfterLateCallbacks = messages[0];
      expect(JSON.stringify(messageAfterLateCallbacks)).toBe(snapshotAfterComplete);
    } finally {
      window.setTimeout = originalSetTimeout;
      window.clearTimeout = originalClearTimeout;
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCancelRaf;
    }
  });

  it("renders stream progress into the addressed assistant turn", async () => {
    const messages: Array<Record<string, unknown>> = [
      {
        id: "assistant-1",
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
      {
        id: "assistant-2",
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
    ];
    const response = createMockSseResponse([
      'event: text_delta\ndata: {"text":"First turn response"}\n\n',
      'event: done\ndata: {"success":true,"response":"First turn response"}\n\n',
    ]);

    await orchestrateAgentSseStream({
      agentResponse: response,
      assistantMessageId: "assistant-1",
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
    });

    expect(messages[0].message).toBe("First turn response");
    expect(messages[1].message).toBe("");
  });

  it("does not infer partial recovery when stream ends without recoverable data", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: done\ndata: {"success":false,"error":"Stream ended before final payload","streamEndedWithoutDone":true}\n\n',
    ]);

    const payload = await orchestrateAgentSseStream({
      agentResponse: response,
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
    });

    expect(payload).toMatchObject({
      success: false,
      error: "Stream ended before final payload",
      streamEndedWithoutDone: true,
    });
    expect(payload.streamRecovery).toBeUndefined();
  });

  it("infers partial recovery when stream ends without done but recoverable tool data exists", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: done\ndata: {"success":true,"streamEndedWithoutDone":true,"toolCalls":[{"name":"grep_search","args":{"query":"foo"},"status":"pending"}],"executedToolResults":[]}\n\n',
    ]);

    const payload = await orchestrateAgentSseStream({
      agentResponse: response,
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
    });

    expect(payload).toMatchObject({
      success: true,
      streamEndedWithoutDone: true,
      streamRecovery: "partial-recovered",
    });
  });

  it("hydrates lifecycle and tool state from run replay when stream is partially recovered", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: lifecycle\ndata: {"runId":"run-replay-1","lifecycleState":"running","stopReason":"none"}\n\n',
      'event: text_delta\ndata: {"text":"Working..."}\n\n',
    ]);

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          run: {
            runId: "run-replay-1",
            lifecycleState: "waiting_confirmation",
            stopReason: "awaiting_approval",
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          events: [
            {
              sequence: 3,
              eventType: "tool_call",
              payload: {
                toolName: "runTerminalCommand",
                args: { command: "git status -sb" },
                toolCallId: "tool-1",
              },
            },
            {
              sequence: 4,
              eventType: "tool_result",
              payload: {
                toolName: "runTerminalCommand",
                toolCallId: "tool-1",
                status: "pending_confirmation",
              },
            },
          ],
        }),
      });

    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const payload = await orchestrateAgentSseStream({
      agentResponse: response,
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
    });

    expect(payload.runId).toBe("run-replay-1");
    expect(payload.replayRecovered).toBe(true);
    expect(payload.lifecycleState).toBe("waiting_confirmation");
    expect(payload.stopReason).toBe("awaiting_approval");
    expect(payload.toolCalls).toHaveLength(1);
    expect(payload.executedToolResults).toHaveLength(1);
    expect(payload.replayAfterSequence).toBe(4);
    expect(payload.replayCursorSource).toBe("default");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain("afterSequence=0");
  });

  it("uses replay cursor hint for afterSequence when stream payload lacks one", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: lifecycle\ndata: {"runId":"run-replay-2","lifecycleState":"running","stopReason":"none"}\n\n',
      'event: text_delta\ndata: {"text":"Continuing..."}\n\n',
    ]);

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          run: {
            runId: "run-replay-2",
            lifecycleState: "running",
            stopReason: "none",
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, events: [] }),
      });

    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const payload = await orchestrateAgentSseStream({
      agentResponse: response,
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
      runIdHint: "run-replay-2",
      replayAfterSequenceHint: 42,
    });

    expect(payload.runId).toBe("run-replay-2");
    expect(payload.replayRecovered).toBe(true);
    expect(payload.replayCursorSource).toBe("hint");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain("afterSequence=42");
  });

  it("uses runIdHint to recover replay when the stream payload has no runId", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: done\ndata: {"success":true,"streamEndedWithoutDone":true,"streamRecovery":"partial-recovered"}\n\n',
    ]);

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          run: {
            runId: "run-replay-hint-only",
            lifecycleState: "running",
            stopReason: "none",
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, events: [] }),
      });

    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const payload = await orchestrateAgentSseStream({
      agentResponse: response,
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
      runIdHint: "run-replay-hint-only",
      replayAfterSequenceHint: 9,
    });

    expect(payload.runId).toBe("run-replay-hint-only");
    expect(payload.replayRecovered).toBe(true);
    expect(payload.replayCursorSource).toBe("hint");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain("run-replay-hint-only");
    expect(fetchMock.mock.calls[1][0]).toContain("afterSequence=9");
  });

  it("reports payload cursor source when replayAfterSequence comes from stream payload", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: done\ndata: {"success":true,"runId":"run-replay-3","streamEndedWithoutDone":true,"streamRecovery":"partial-recovered","replayAfterSequence":7}\n\n',
    ]);

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          run: {
            runId: "run-replay-3",
            lifecycleState: "running",
            stopReason: "none",
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, events: [] }),
      });

    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const payload = await orchestrateAgentSseStream({
      agentResponse: response,
      setMessages: (updater) => {
        const next = typeof updater === "function" ? updater(messages) : updater;
        messages.splice(0, messages.length, ...next);
      },
      runIdHint: "run-replay-3",
      replayAfterSequenceHint: 42,
    });

    expect(payload.runId).toBe("run-replay-3");
    expect(payload.replayRecovered).toBe(true);
    expect(payload.replayCursorSource).toBe("payload");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain("afterSequence=7");
  });
});
