import {
  ACTION_CLARIFICATION_RESPONSE,
  INFO_FALLBACK_RESPONSE,
} from "../src/containers/chat/core";
import {
  buildForcedLoopStopResponse,
  getMaxIterationsAfterToolResults,
  getToolResultLoopState,
  isAssistantAskingForChoice,
  shouldOverrideEmptyToolResponseToClarification,
  shouldRetryEmptyPostToolResponse,
} from "../src/containers/chat/conversationDecisions";

describe("conversationDecisions", () => {
  it("retries exactly one empty post-tool response", () => {
    expect(
      shouldRetryEmptyPostToolResponse({
        hasAnyAiText: false,
        previousHadToolResults: true,
        emptyPostToolResponseRetries: 0,
      }),
    ).toBe(true);

    expect(
      shouldRetryEmptyPostToolResponse({
        hasAnyAiText: false,
        previousHadToolResults: true,
        emptyPostToolResponseRetries: 1,
      }),
    ).toBe(false);
  });

  it("uses stricter tool-result loop limit for action requests", () => {
    expect(getMaxIterationsAfterToolResults(true)).toBe(1);
    expect(getMaxIterationsAfterToolResults(false)).toBe(2);

    expect(
      getToolResultLoopState({
        previousHadToolResults: true,
        toolResultIterations: 0,
        userWantsToAct: true,
      }),
    ).toEqual({
      nextToolResultIterations: 1,
      shouldForceStop: true,
    });

    expect(
      getToolResultLoopState({
        previousHadToolResults: true,
        toolResultIterations: 0,
        userWantsToAct: false,
      }),
    ).toEqual({
      nextToolResultIterations: 1,
      shouldForceStop: false,
    });
  });

  it("detects clarification-needed tool responses", () => {
    expect(
      shouldOverrideEmptyToolResponseToClarification({
        previousWasWaitingForInput: false,
        userWantsToAct: true,
        previousHadToolResults: true,
        toolCalls: [{ name: "readFile" }],
        aiResponse: "",
      }),
    ).toBe(true);
  });

  it("detects assistant prompts that need a user choice", () => {
    expect(
      isAssistantAskingForChoice({
        needsUserClarification: false,
        userWantsToAct: true,
        aiResponse: "Which file should I edit?",
      }),
    ).toBe(true);
  });

  it("builds forced loop stop responses for info and action requests", () => {
    const infoResult = buildForcedLoopStopResponse({
      aiResponse: "",
      userWantsToAct: false,
      conversationMessages: [],
      extractToolResults: () => [],
    });
    expect(infoResult.finalResponse).toBe(INFO_FALLBACK_RESPONSE);
    expect(infoResult.shouldWaitForInput).toBe(false);

    const actionResult = buildForcedLoopStopResponse({
      aiResponse: "",
      userWantsToAct: true,
      conversationMessages: [],
      extractToolResults: () => [{ name: "readFile", result: { success: true } }],
    });
    expect(actionResult.finalResponse).toBe(ACTION_CLARIFICATION_RESPONSE);
    expect(actionResult.shouldWaitForInput).toBe(true);
    expect(actionResult.toolResults).toHaveLength(1);
  });
});
