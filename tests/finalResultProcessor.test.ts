import {
  extractPendingConfirmationsFromExecutedTools,
  getSuccessfulWorkspaceMutations,
  normalizeAgentResponsePayload,
  normalizeAndDedupeToolResults,
} from "../src/containers/chat/finalResultProcessor";

describe("finalResultProcessor", () => {
  it("normalizes and dedupes tool results", () => {
    expect(
      normalizeAndDedupeToolResults([
        {
          name: "runTerminalCommand",
          args: { command: "git status -sb" },
          status: "completed",
          result: { success: true },
        },
        {
          tool: "runTerminalCommand",
          args: { command: "git status -sb" },
          status: "completed",
          result: { success: true },
        },
      ]),
    ).toEqual([
      {
        tool: "runTerminalCommand",
        name: "runTerminalCommand",
        args: { command: "git status -sb" },
        status: "completed",
        result: { success: true },
      },
    ]);
  });

  it("extracts pending confirmations from executed tool results", () => {
    expect(
      extractPendingConfirmationsFromExecutedTools([
        {
          name: "runTerminalCommand",
          args: { command: "git status -sb" },
          result: {
            value: {
              status: "pending_confirmation",
              confirmationId: "conf-1",
              command: "git status -sb",
              action: "run",
              target: "terminal",
            },
          },
        },
      ]),
    ).toEqual([
      {
        confirmationId: "conf-1",
        command: "git status -sb",
        action: "run",
        target: "terminal",
        toolName: "runTerminalCommand",
        toolArgs: { command: "git status -sb" },
      },
    ]);
  });

  it("returns successful workspace mutations for explorer refresh", () => {
    expect(
      getSuccessfulWorkspaceMutations([
        {
          name: "writeFile",
          args: { filePath: "src/new.ts" },
          result: { success: true },
        },
        {
          name: "editFile",
          args: { filePath: "src/updated.ts" },
          result: { success: true },
        },
        {
          name: "deleteFile",
          args: { filePath: "src/deleted.ts" },
          result: { success: true },
        },
        {
          name: "renameFile",
          args: { oldPath: "src/old.ts", newPath: "src/new-name.ts" },
          result: { success: true },
        },
      ]),
    ).toEqual([
      { tool: "writeFile", path: "src/new.ts" },
      { tool: "editFile", path: "src/updated.ts" },
      { tool: "deleteFile", path: "src/deleted.ts" },
      { tool: "renameFile", path: null },
    ]);
  });

  it("treats streamed result.value payloads as successful mutations", () => {
    expect(
      getSuccessfulWorkspaceMutations([
        {
          name: "writeFile",
          args: {},
          result: {
            value: {
              success: true,
              filePath: "src/streamed.ts",
            },
          },
        },
        {
          name: "deleteFile",
          args: {},
          result: {
            value: {
              success: true,
              path: "src/streamed-delete.ts",
            },
          },
        },
      ]),
    ).toEqual([
      { tool: "writeFile", path: "src/streamed.ts" },
      { tool: "deleteFile", path: "src/streamed-delete.ts" },
    ]);
  });

  it("treats Mastra workspace file tools as successful mutations", () => {
    expect(
      getSuccessfulWorkspaceMutations([
        {
          name: "mastra_workspace_write_file",
          args: { path: "src/workspace-created.ts" },
          result: { success: true },
        },
        {
          name: "mastra_workspace_delete",
          args: { path: "src/workspace-deleted.ts" },
          result: { success: true },
        },
      ]),
    ).toEqual([
      { tool: "mastra_workspace_write_file", path: "src/workspace-created.ts" },
      { tool: "mastra_workspace_delete", path: "src/workspace-deleted.ts" },
    ]);
  });

  it("ignores streamed result.value failures", () => {
    expect(
      getSuccessfulWorkspaceMutations([
        {
          name: "editFile",
          args: { filePath: "src/should-not-emit.ts" },
          result: {
            value: {
              success: false,
            },
          },
        },
      ]),
    ).toEqual([]);
  });

  it("ignores pending, confirmation, and failed mutation statuses", () => {
    expect(
      getSuccessfulWorkspaceMutations([
        { name: "editFile", status: "pending", args: { filePath: "a.ts" }, result: { success: true } },
        {
          name: "editFile",
          status: "pending_confirmation",
          args: { filePath: "b.ts" },
          result: { success: true },
        },
        { name: "deleteFile", status: "failed", args: { filePath: "c.ts" }, result: { success: true } },
        { name: "writeFile", status: "completed", args: { filePath: "d.ts" }, result: { success: true } },
      ]),
    ).toEqual([{ tool: "writeFile", path: "d.ts" }]);
  });

  it("ignores nonterminal and cancelled mutation statuses", () => {
    expect(
      getSuccessfulWorkspaceMutations([
        { name: "editFile", status: "queued", args: { filePath: "a.ts" }, result: { success: true } },
        { name: "editFile", status: "running", args: { filePath: "b.ts" }, result: { success: true } },
        {
          name: "deleteFile",
          status: "cancelled",
          args: { filePath: "c.ts" },
          result: { success: true },
        },
        {
          name: "writeFile",
          status: "canceled",
          args: { filePath: "d.ts" },
          result: { success: true },
        },
        {
          name: "editFile",
          status: "aborted",
          args: { filePath: "e.ts" },
          result: { success: true },
        },
      ]),
    ).toEqual([]);
  });

  it("ignores failed and non-mutating tool results", () => {
    expect(
      getSuccessfulWorkspaceMutations([
        {
          name: "writeFile",
          args: { filePath: "src/failed.ts" },
          result: { success: false },
        },
        {
          name: "deleteFile",
          args: { filePath: "src/error.ts" },
          result: { error: "permission denied" },
        },
        {
          name: "readFile",
          args: { filePath: "src/read.ts" },
          result: { success: true },
        },
      ]),
    ).toEqual([]);
  });

  it("normalizes agent response payload fields", () => {
    expect(
      normalizeAgentResponsePayload(
        {
          response: "done",
          thoughtSteps: [" first ", "", 123],
          suspendedTools: [{ name: "askUser" }],
          toolCalls: [{ name: "readFile" }],
          executedToolResults: [{ name: "readFile", result: { success: true } }],
          autoFixAttempted: 1,
          autoFixFailureCount: "2",
          reflectionAttemptCount: 3,
          gitSafety: { enabled: true },
          maxStepsReached: 1,
          stepsUsed: 4,
        },
        25,
      ),
    ).toEqual({
      aiResponse: "done",
      normalizedThoughtSteps: ["first"],
      suspendedTools: [{ name: "askUser" }],
      toolCalls: [{ name: "readFile" }],
      executedToolResults: [{ name: "readFile", result: { success: true } }],
      autoFixAttempted: true,
      autoFixFailureCount: 0,
      reflectionAttemptCount: 3,
      gitSafety: { enabled: true },
      maxStepsReached: true,
      stepsUsed: 4,
      maxStepsLimit: 25,
    });
  });

  it("normalizes bold status chains in final thought steps", () => {
    expect(
      normalizeAgentResponsePayload(
        {
          response: "done",
          thoughtSteps: ["**Inspecting tests****Analyzing mocks****Planning the fix**"],
        },
        25,
      ).normalizedThoughtSteps,
    ).toEqual(["Inspecting tests", "Analyzing mocks", "Planning the fix"]);
  });

  it.each([
    ["closed", "Before <tool_call>readFile({})</tool_call> after", "Before  after"],
    ["unclosed", "Answer<tool_call>readFile({})", "Answer"],
    [
      "consecutive",
      "Answer<tool_call>first()<tool_call>second()</tool_call> complete",
      "Answer complete",
    ],
  ])("strips %s raw tool-call XML from final responses", (_case, response, expected) => {
    expect(normalizeAgentResponsePayload({ response }, 25).aiResponse).toBe(expected);
  });

  it("strips provider tool transcripts from custom-agent final responses", () => {
    const response = [
      "Checking the project.",
      "to=todoManager  payload json",
      "",
      '{"action":"create","name":"Investigate"}',
      "to=searchFiles  payload json",
      '{"path":".","pattern":"**/*.ts"}',
      "Investigation complete.",
    ].join("\n");

    expect(normalizeAgentResponsePayload({ response }, 25).aiResponse).toBe(
      "Checking the project.\nInvestigation complete.",
    );
  });

  it("strips agent status chains from final answer text", () => {
    const response =
      "contextual range reading****Inspecting tests****Analyzing mocks****Planning the fix**\nDone.";

    expect(normalizeAgentResponsePayload({ response }, 25).aiResponse).toBe("Done.");
  });
});
