import {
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

});
