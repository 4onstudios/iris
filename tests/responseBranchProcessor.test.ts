import {
  buildMaxStepsBranchResult,
  buildSuspensionBranchResult,
} from "../src/containers/chat/responseBranchProcessor";

describe("responseBranchProcessor", () => {
  it("builds keep-undo suspension branch results with deferred resume state", () => {
    const conversationHistory: Record<string, unknown>[] = [];

    const result = buildSuspensionBranchResult({
      aiResponse: "",
      suspendedTools: [
        {
          name: "keep_edits",
          suspendPayload: {
            question: "Keep or undo these edits?",
          },
        },
      ],
      conversationHistory,
      allExecutedToolResults: [{ name: "applyDiff", result: { success: true } }],
      requestId: "assistant-1",
      isKeepUndoSuspension: true,
      shouldWaitForNavigation: true,
    });

    expect(result).toMatchObject({
      success: true,
      response: "Keep or undo these edits?",
      waitingForUserInput: false,
      isMaxStepsPrompt: false,
      deferredKeepUndoResume: true,
      pendingKeepUndoResumeState: {
        active: true,
        requestId: "assistant-1",
        shouldWaitForNavigation: true,
      },
    });
    expect(conversationHistory).toEqual([]);
  });

  it("builds explicit user-input suspension branch results", () => {
    const conversationHistory: Record<string, unknown>[] = [];

    const result = buildSuspensionBranchResult({
      aiResponse: "Need your choice",
      suspendedTools: [{ name: "askUser", suspendPayload: {} }],
      conversationHistory,
      allExecutedToolResults: [],
      requestId: "assistant-2",
      isKeepUndoSuspension: false,
      shouldWaitForNavigation: false,
    });

    expect(result).toMatchObject({
      success: true,
      response: "Need your choice",
      waitingForUserInput: true,
      isMaxStepsPrompt: true,
      suspendedTools: [{ name: "askUser", suspendPayload: {} }],
    });
    expect(conversationHistory).toEqual([
      {
        role: "assistant",
        content: "Need your choice",
        toolCalls: [],
      },
    ]);
  });

  it("builds max-steps follow-up branch results", () => {
    const result = buildMaxStepsBranchResult({
      aiResponse: "Partial progress",
      conversationHistory: [],
      allExecutedToolResults: [],
    });

    expect(result.success).toBe(true);
    expect(result.waitingForUserInput).toBe(true);
    expect(result.isMaxStepsPrompt).toBe(true);
    expect(result.response).toContain("Partial progress");
    expect(result.response).toContain("reply `yes`");
  });
});
