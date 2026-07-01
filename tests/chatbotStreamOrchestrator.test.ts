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
});
