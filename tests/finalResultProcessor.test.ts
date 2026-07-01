import {
  extractPendingConfirmationsFromExecutedTools,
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
});
