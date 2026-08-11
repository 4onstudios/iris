import { appendToolResultsToConversation } from "../src/containers/chat/conversationHelpers";

describe("appendToolResultsToConversation", () => {
  it("includes readFile content as Output in continuation payload", () => {
    const conversationMessages: Array<Record<string, unknown>> = [];

    appendToolResultsToConversation(conversationMessages, [
      {
        tool: "readFile",
        name: "readFile",
        status: "completed",
        result: {
          filePath: "/repo/tasks/dramatiq_tasks.py",
          content: "def run_task():\n    return 'ok'\n",
        },
      },
    ]);

    expect(conversationMessages).toHaveLength(1);
    const continuation = conversationMessages[0] as Record<string, unknown>;

    expect(continuation.role).toBe("user");
    expect(continuation.continuationType).toBe("tool_results");

    const content = String(continuation.content || "");
    expect(content).toContain("Tool execution results:");
    expect(content).toContain("Tool: readFile");
    expect(content).toContain("Status: completed");
    expect(content).toContain("Output:");
    expect(content).toContain("def run_task():");
    expect(content).toContain("ResultJSON:");
  });

  it("keeps grep search payload available to the next step", () => {
    const conversationMessages: Array<Record<string, unknown>> = [];

    appendToolResultsToConversation(conversationMessages, [
      {
        tool: "grepSearch",
        name: "grepSearch",
        status: "completed",
        result: {
          query: "dramatiq",
          count: 2,
          matches: [
            { filePath: "tasks/dramatiq_tasks.py", line: 1, text: "import dramatiq" },
            { filePath: "tasks/dramatiq_tasks.py", line: 6, text: "@dramatiq.actor" },
          ],
        },
      },
    ]);

    expect(conversationMessages).toHaveLength(1);
    const content = String((conversationMessages[0] as Record<string, unknown>).content || "");

    expect(content).toContain("Tool: grepSearch");
    expect(content).toContain("Status: completed");
    expect(content).toContain("ResultJSON:");
    expect(content).toContain("tasks/dramatiq_tasks.py");
    expect(content).toContain("@dramatiq.actor");
  });

  it("bounds large continuation payloads while preserving recent results", () => {
    const conversationMessages: Array<Record<string, unknown>> = [];

    appendToolResultsToConversation(
      conversationMessages,
      Array.from({ length: 30 }, (_, index) => ({
        tool: "readFile",
        result: {
          filePath: `file-${index}.py`,
          content: `${index}:${"x".repeat(20_000)}`,
        },
      })),
    );

    const content = String((conversationMessages[0] as Record<string, unknown>).content || "");
    expect(content.length).toBeLessThan(250_000);
    expect(content).toContain("truncated for final-answer synthesis");
    expect(content).toContain("file-29.py");
  });
});
