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
  beforeAll(() => {
    if (typeof (globalThis as any).TextDecoder === "undefined") {
      (globalThis as any).TextDecoder = NodeTextDecoder;
    }
  });

  it("surfaces pending confirmations as soon as a tool_result requests approval", async () => {
    const messages: Array<Record<string, unknown>> = [
      { isUserSubmitted: false, message: "", toolResults: [] },
    ];

    const response = createMockSseResponse([
      'event: text_delta\ndata: {"text":"Working..."}\n\n',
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

    expect(String(messages[0].message)).toContain("Working...");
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
});
