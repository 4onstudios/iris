import {
  normalizeToolLifecycle,
  type ExecutedToolResult,
  type PendingToolCall,
} from "../api/core/agent/utils/toolLifecycle";

describe("normalizeToolLifecycle", () => {
  it("keeps only terminal executed result for the same tool call", () => {
    const pending: PendingToolCall[] = [];
    const executed: ExecutedToolResult[] = [
      {
        name: "runTerminalCommand",
        args: { command: "npm test" },
        toolCallId: "tool-1",
        result: { status: "in_progress", output: "running" },
      },
      {
        name: "runTerminalCommand",
        args: { command: "npm test" },
        toolCallId: "tool-1",
        result: { status: "completed", output: "ok" },
      },
    ];

    const normalized = normalizeToolLifecycle(pending, executed);

    expect(normalized.executedToolResults).toHaveLength(1);
    expect(normalized.executedToolResults[0].result).toEqual({
      status: "completed",
      output: "ok",
    });
  });

  it("drops pending tool calls that already have an executed result", () => {
    const pending: PendingToolCall[] = [
      {
        name: "readFile",
        args: { filePath: "src/index.ts" },
        toolCallId: "tool-2",
      },
    ];
    const executed: ExecutedToolResult[] = [
      {
        name: "readFile",
        args: { filePath: "src/index.ts" },
        toolCallId: "tool-2",
        result: { status: "completed", content: "hello" },
      },
    ];

    const normalized = normalizeToolLifecycle(pending, executed);

    expect(normalized.pendingToolCalls).toHaveLength(0);
    expect(normalized.executedToolResults).toHaveLength(1);
  });

  it("keeps a pending call until a terminal result arrives", () => {
    const normalized = normalizeToolLifecycle(
      [
        {
          name: "readFile",
          args: { filePath: "src/index.ts" },
          toolCallId: "tool-3",
        },
      ],
      [
        {
          name: "readFile",
          args: { filePath: "src/index.ts" },
          toolCallId: "tool-3",
          result: { status: "in_progress", output: "still running" },
        },
      ],
    );

    expect(normalized.pendingToolCalls).toHaveLength(1);
    expect(normalized.executedToolResults).toHaveLength(1);
    expect(normalized.pendingToolCalls[0]).toEqual({
      name: "readFile",
      args: { filePath: "src/index.ts" },
      toolCallId: "tool-3",
    });
  });

  it("matches a completed result that is missing the pending call ID", () => {
    const normalized = normalizeToolLifecycle(
      [
        {
          name: "updateWorkingMemory",
          args: { content: "Verified the fix." },
          toolCallId: "call_19",
        },
      ],
      [
        {
          name: "updateWorkingMemory",
          args: { content: "Verified the fix." },
          result: { status: "completed" },
        },
      ],
    );

    expect(normalized.pendingToolCalls).toEqual([]);
    expect(normalized.executedToolResults).toHaveLength(1);
  });

  it("dedupes pending calls by signature when toolCallId is missing", () => {
    const pending: PendingToolCall[] = [
      {
        name: "grepSearch",
        args: { pattern: "foo", path: "src" },
      },
      {
        name: "grepSearch",
        args: { path: "src", pattern: "foo" },
      },
    ];

    const normalized = normalizeToolLifecycle(pending, []);

    expect(normalized.pendingToolCalls).toHaveLength(1);
    expect(normalized.pendingToolCalls[0]).toEqual({
      name: "grepSearch",
      args: { pattern: "foo", path: "src" },
    });
  });
});
