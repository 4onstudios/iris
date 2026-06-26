import {
  appendToolConversationTurns,
  extractTextFromResult,
  serializeConversationContent,
  type IrisAcpSessionState,
} from "../src/agent/acpHelpers";

describe("ACP conversation history helpers", () => {
  it("serializes tool turns and streamed text into the session trail", () => {
    const session: IrisAcpSessionState = {
      cwd: "/workspace",
      mcpServers: [],
      conversation: [],
      abortController: null,
    };

    appendToolConversationTurns(session, {
      text: "final streamed answer",
      toolCalls: [
        {
          toolCallId: "tool-1",
          toolName: "readFile",
          args: { filePath: "src/index.ts" },
        },
      ],
      toolResults: [
        {
          toolCallId: "tool-1",
          result: { ok: true, value: 42 },
        },
      ],
    });

    expect(session.conversation).toEqual([
      {
        role: "assistant",
        content: "",
        toolCalls: [
          {
            toolCallId: "tool-1",
            toolName: "readFile",
            args: { filePath: "src/index.ts" },
          },
        ],
      },
      {
        role: "tool",
        content: JSON.stringify({ ok: true, value: 42 }),
      },
    ]);

    expect(serializeConversationContent({ a: 1 })).toBe(JSON.stringify({ a: 1 }));
    expect(extractTextFromResult({ text: " hello " })).toBe("hello");
  });
});