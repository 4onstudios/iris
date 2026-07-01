import { initializeConversationSetup } from "../src/containers/chat/conversationSetup";

describe("initializeConversationSetup", () => {
  it("resets waiting-for-input when the new prompt is a new question", () => {
    const result = initializeConversationSetup({
      initialMessage: "Please refactor the auth flow to use the new API client",
      newMessages: [
        {
          isUserSubmitted: false,
          message: "Which file should I edit?",
          waitingForUserInput: true,
        },
        {
          isUserSubmitted: true,
          message: "continue",
        },
      ],
      incomingToolResults: [],
      contextStore: null,
    });

    expect(result.isNewQuestion).toBe(true);
    expect(result.previousWasWaitingForInput).toBe(false);
    expect(result.conversationMessages.at(-1)).toEqual({
      role: "user",
      content: "Please refactor the auth flow to use the new API client",
    });
  });

  it("appends incoming tool results as a continuation message", () => {
    const result = initializeConversationSetup({
      initialMessage: "continue",
      newMessages: [],
      incomingToolResults: [
        {
          tool: "readFile",
          name: "readFile",
          status: "completed",
          result: {
            content: "export const value = 1;",
          },
        },
      ],
      contextStore: null,
    });

    expect(result.conversationMessages).toHaveLength(2);
    expect(result.conversationMessages[1]).toMatchObject({
      role: "user",
      continuationType: "tool_results",
    });
  });
});
