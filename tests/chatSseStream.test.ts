import { consumeAgentChatSse, type SseResponseLike } from "../src/containers/utils/chatSseStream";
import { TextDecoder as NodeTextDecoder } from "util";

const encode = (text: string) => Uint8Array.from(Buffer.from(text, "utf8"));

const createMockSseResponse = (chunks: string[]): SseResponseLike => {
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
      }),
    },
  };
};

describe("consumeAgentChatSse", () => {
  beforeAll(() => {
    if (typeof (globalThis as any).TextDecoder === "undefined") {
      (globalThis as any).TextDecoder = NodeTextDecoder;
    }
  });

  it("ignores heartbeat comments and waits for the actual done event", async () => {
    const onToolResult = jest.fn();
    const response = createMockSseResponse([
      ": heartbeat\n\n",
      ": heartbeat\n\n",
      "event: done\ndata: {\"success\":true,\"response\":\"Command finished\"}\n\n",
    ]);
    expect(await consumeAgentChatSse(response, { onToolResult })).toMatchObject({
      success: true, response: "Command finished",
    });
    expect(onToolResult).not.toHaveBeenCalled();
  });

  it("emits thought/text deltas incrementally before done", async () => {
    const sequence: string[] = [];
    let thought = "";
    let answer = "";

    const response = createMockSseResponse([
      'event: thought_delta\ndata: {"text":"Plan"}\n\n',
      'event: text_delta\ndata: {"text":"Hello"}\n\n',
      'event: text_delta\ndata: {"text":" world"}\n\n',
      'event: done\ndata: {"success":true,"response":"Hello world"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {
      onThoughtDelta: async (delta) => {
        thought += delta;
        sequence.push(`thought:${thought}`);
      },
      onTextDelta: async (delta) => {
        answer += delta;
        sequence.push(`text:${answer}`);
      },
    });

    expect(sequence).toEqual([
      "thought:Plan",
      "text:Hello",
      "text:Hello world",
    ]);
    expect(finalPayload).toMatchObject({
      success: true,
      response: "Hello world",
    });
  });

  it("handles fragmented chunk boundaries", async () => {
    let thought = "";
    let answer = "";

    const response = createMockSseResponse([
      'event: thought_delta\ndata: {"text":"Plan',
      ' A"}\n\nevent: text_delta\ndata: {"text":"Hi',
      '"}\n\nevent: done\ndata: {"success":true,"response":"Hi"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {
      onThoughtDelta: async (delta) => {
        thought += delta;
      },
      onTextDelta: async (delta) => {
        answer += delta;
      },
    });

    expect(thought).toBe("Plan A");
    expect(answer).toBe("Hi");
    expect(finalPayload).toMatchObject({ success: true, response: "Hi" });
  });

  it("parses CRLF-delimited SSE frames and done payload", async () => {
    let thought = "";
    let answer = "";

    const response = createMockSseResponse([
      'event: thought_delta\r\ndata: {"text":"Plan"}\r\n\r\n',
      'event: text_delta\r\ndata: {"text":"Hello"}\r\n\r\n',
      'event: done\r\ndata: {"success":true,"response":"Hello"}\r\n\r\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {
      onThoughtDelta: async (delta) => {
        thought += delta;
      },
      onTextDelta: async (delta) => {
        answer += delta;
      },
    });

    expect(thought).toBe("Plan");
    expect(answer).toBe("Hello");
    expect(finalPayload).toMatchObject({ success: true, response: "Hello" });
  });

  it("parses mixed newline delimiters across chunk boundaries", async () => {
    let answer = "";

    const response = createMockSseResponse([
      'event: text_delta\r\ndata: {"text":"Hel',
      'lo"}\r\n\r\nevent: done\ndata: {"success":true,"response":"Hello"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {
      onTextDelta: async (delta) => {
        answer += delta;
      },
    });

    expect(answer).toBe("Hello");
    expect(finalPayload).toMatchObject({ success: true, response: "Hello" });
  });

  it("routes tool call/result events while streaming", async () => {
    const seen: string[] = [];

    const response = createMockSseResponse([
      'event: tool_call\ndata: {"name":"read_file","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
      'event: tool_result\ndata: {"name":"read_file","args":{"filePath":"src/a.ts"},"status":"completed","result":{"success":true}}\n\n',
      'event: done\ndata: {"success":true,"response":"ok"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {
      onToolCall: async (payload) => {
        seen.push(`call:${payload.name}:${payload.status}`);
      },
      onToolResult: async (payload) => {
        seen.push(`result:${payload.name}:${payload.status}`);
      },
    });

    expect(seen).toEqual([
      "call:read_file:pending",
      "result:read_file:completed",
    ]);
    expect(finalPayload).toMatchObject({ success: true, response: "ok" });
  });

  it("supports early stop when a tool result needs confirmation", async () => {
    const seen: string[] = [];

    const response = createMockSseResponse([
      'event: text_delta\ndata: {"text":"Working"}\n\n',
      'event: tool_result\ndata: {"name":"runTerminalCommand","status":"pending_confirmation","result":{"command":"git status -sb"}}\n\n',
      'event: done\ndata: {"success":true,"response":"ignored"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {
      onTextDelta: async (delta) => {
        seen.push(`text:${delta}`);
      },
      onToolResult: async (payload) => {
        seen.push(`result:${payload.status}`);
        return {
          stopStreaming: true,
          payload: {
            success: true,
            requiresConfirmation: true,
            pendingConfirmations: [{ command: "git status -sb" }],
          },
        };
      },
    });

    expect(seen).toEqual(["text:Working", "result:pending_confirmation"]);
    expect(finalPayload).toMatchObject({
      success: true,
      requiresConfirmation: true,
      pendingConfirmations: [{ command: "git status -sb" }],
    });
  });

  it("throws when stream stalls beyond timeout", async () => {
    const response: SseResponseLike = {
      body: {
        getReader: () => ({
          read: async () => {
            await new Promise((resolve) => setTimeout(resolve, 120));
            return { done: false, value: undefined };
          },
        }),
      },
    };

    await expect(
      consumeAgentChatSse(response, {}, { readTimeoutMs: 20 }),
    ).rejects.toThrow(/timed out/i);
  });

  it("returns partial streamed payload on timeout after deltas", async () => {
    let readCount = 0;
    const response: SseResponseLike = {
      body: {
        getReader: () => ({
          read: async () => {
            readCount += 1;

            if (readCount === 1) {
              return {
                done: false,
                value: encode('event: thought_delta\ndata: {"text":"Plan"}\n\n'),
              };
            }

            if (readCount === 2) {
              return {
                done: false,
                value: encode('event: text_delta\ndata: {"text":"Partial answer"}\n\n'),
              };
            }

            await new Promise((resolve) => setTimeout(resolve, 120));
            return { done: false, value: undefined };
          },
        }),
      },
    };

    const finalPayload = await consumeAgentChatSse(
      response,
      {},
      { readTimeoutMs: 20 },
    );

    expect(finalPayload).toMatchObject({
      success: true,
      response: "Partial answer",
      streamTimeout: true,
    });
    expect(finalPayload.thoughtSteps).toEqual(["Plan"]);
  });

  it("preserves streamed tool lifecycle on timeout fallback", async () => {
    let readCount = 0;
    const response: SseResponseLike = {
      body: {
        getReader: () => ({
          read: async () => {
            readCount += 1;

            if (readCount === 1) {
              // Server emits tool_call WITHOUT a toolCallId (matches real SSE).
              return {
                done: false,
                value: encode(
                  'event: tool_call\ndata: {"name":"read_file","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
                ),
              };
            }

            if (readCount === 2) {
              return {
                done: false,
                value: encode(
                  'event: tool_result\ndata: {"name":"read_file","toolCallId":"call-1","args":{"filePath":"src/a.ts"},"status":"completed","result":{"success":true}}\n\n',
                ),
              };
            }

            await new Promise((resolve) => setTimeout(resolve, 120));
            return { done: false, value: undefined };
          },
        }),
      },
    };

    const finalPayload = await consumeAgentChatSse(response, {}, { readTimeoutMs: 20 });

    expect(finalPayload).toMatchObject({
      success: true,
      streamTimeout: true,
      toolCalls: [],
    });
    expect(finalPayload.executedToolResults).toEqual([
      {
        name: "read_file",
        args: { filePath: "src/a.ts" },
        status: "completed",
        result: { success: true },
        toolCallId: "call-1",
      },
    ]);
  });

  it("returns streamed payload when stream closes without done event", async () => {
    const response = createMockSseResponse([
      'event: thought_delta\ndata: {"text":"Plan"}\n\n',
      'event: text_delta\ndata: {"text":"Hello"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {});

    expect(finalPayload).toMatchObject({
      success: true,
      response: "Hello",
      streamEndedWithoutDone: true,
    });
    expect(finalPayload.thoughtSteps).toEqual(["Plan"]);
  });

  it("preserves streamed tool lifecycle when stream closes without done", async () => {
    const response = createMockSseResponse([
      'event: tool_call\ndata: {"name":"grep_search","toolCallId":"call-2","args":{"query":"foo"},"status":"pending"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {});

    expect(finalPayload).toMatchObject({
      success: true,
      streamEndedWithoutDone: true,
      streamRecovery: "partial-recovered",
    });
    expect(finalPayload.toolCalls).toEqual([
      {
        name: "grep_search",
        args: { query: "foo" },
        status: "pending",
        toolCallId: "call-2",
      },
    ]);
    expect(finalPayload.executedToolResults).toEqual([]);
  });

  it("preserves distinct pending calls with identical name+args when toolCallId is missing", async () => {
    const response = createMockSseResponse([
      'event: tool_call\ndata: {"name":"read_file","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
      'event: tool_call\ndata: {"name":"read_file","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {});

    expect(finalPayload.toolCalls).toHaveLength(2);
    expect(finalPayload.toolCalls[0]).toMatchObject({
      name: "read_file",
      args: { filePath: "src/a.ts" },
      status: "pending",
    });
    expect(finalPayload.toolCalls[1]).toMatchObject({
      name: "read_file",
      args: { filePath: "src/a.ts" },
      status: "pending",
    });
  });

  it("removes the pending call with the exact toolCallId when signatures are identical", async () => {
    const response = createMockSseResponse([
      'event: tool_call\ndata: {"name":"read_file","toolCallId":"call-1","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
      'event: tool_call\ndata: {"name":"read_file","toolCallId":"call-2","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
      'event: tool_result\ndata: {"name":"read_file","toolCallId":"call-2","args":{"filePath":"src/a.ts"},"status":"completed","result":{"success":true}}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {});

    expect(finalPayload.toolCalls).toEqual([
      {
        name: "read_file",
        args: { filePath: "src/a.ts" },
        status: "pending",
        toolCallId: "call-1",
      },
    ]);
    expect(finalPayload.executedToolResults).toEqual([
      {
        name: "read_file",
        args: { filePath: "src/a.ts" },
        status: "completed",
        result: { success: true },
        toolCallId: "call-2",
      },
    ]);
  });

  it("upgrades signature-only pending call when later tool_call includes toolCallId", async () => {
    const response = createMockSseResponse([
      'event: tool_call\ndata: {"name":"read_file","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
      'event: tool_call\ndata: {"name":"read_file","toolCallId":"call-9","args":{"filePath":"src/a.ts"},"status":"pending"}\n\n',
      'event: tool_result\ndata: {"name":"read_file","toolCallId":"call-9","args":{"filePath":"src/a.ts"},"status":"completed","result":{"success":true}}\n\n',
    ]);

    const finalPayload = await consumeAgentChatSse(response, {});

    expect(finalPayload.toolCalls).toEqual([]);
    expect(finalPayload.executedToolResults).toEqual([
      {
        name: "read_file",
        args: { filePath: "src/a.ts" },
        status: "completed",
        result: { success: true },
        toolCallId: "call-9",
      },
    ]);
  });

  it("returns failure when stream closes without done and without deltas", async () => {
    const response = createMockSseResponse([]);

    const finalPayload = await consumeAgentChatSse(response, {});

    expect(finalPayload).toMatchObject({
      success: false,
      error: "Stream ended before final payload",
      streamEndedWithoutDone: true,
    });
    expect(finalPayload.streamRecovery).toBeUndefined();
  });

  it("stops infinite stream when max total duration is exceeded", async () => {
    let readCount = 0;
    const response: SseResponseLike = {
      body: {
        getReader: () => ({
          read: async () => {
            readCount += 1;

            if (readCount === 1) {
              return {
                done: false,
                value: encode('event: text_delta\ndata: {"text":"Working"}\n\n'),
              };
            }

            await new Promise((resolve) => setTimeout(resolve, 10));
            return {
              done: false,
              value: encode(': heartbeat\n\n'),
            };
          },
        }),
      },
    };

    const finalPayload = await consumeAgentChatSse(response, {}, {
      readTimeoutMs: 1000,
      maxTotalDurationMs: 30,
    });

    expect(finalPayload).toMatchObject({
      success: true,
      response: "Working",
      streamTimeout: true,
    });
  });
});
