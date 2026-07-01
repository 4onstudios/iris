import type { ContextStore } from "../../agent/utils/contextStore";
import { accumulateContextFromToolResults } from "./contextAccumulator";
import {
  appendToolResultsToConversation,
  buildConversationHistoryFromMessages,
  shouldTreatAsNewQuestion,
} from "./conversationHelpers";
import type { AnyRecord, ChatToolResult } from "./core";

type InitializeConversationSetupArgs = {
  initialMessage: string;
  newMessages: AnyRecord[];
  incomingToolResults?: ChatToolResult[];
  contextStore: ContextStore | null;
};

export const initializeConversationSetup = ({
  initialMessage,
  newMessages,
  incomingToolResults,
  contextStore,
}: InitializeConversationSetupArgs): {
  conversationMessages: AnyRecord[];
  previousWasWaitingForInput: boolean;
  isNewQuestion: boolean;
} => {
  const {
    conversationMessages,
    previousWasWaitingForInput: previousWaitingState,
  } = buildConversationHistoryFromMessages(newMessages);

  const isNewQuestion = shouldTreatAsNewQuestion(initialMessage);
  let previousWasWaitingForInput = previousWaitingState;

  if (isNewQuestion) {
    previousWasWaitingForInput = false;
  }

  const normalizedInitialMessage =
    typeof initialMessage === "string" ? initialMessage.trim() : "";

  if (normalizedInitialMessage.length > 0) {
    conversationMessages.push({
      role: "user",
      content: initialMessage,
    });
  }

  if (Array.isArray(incomingToolResults) && incomingToolResults.length > 0) {
    accumulateContextFromToolResults(contextStore, incomingToolResults);
    appendToolResultsToConversation(conversationMessages, incomingToolResults);
  }

  return {
    conversationMessages,
    previousWasWaitingForInput,
    isNewQuestion,
  };
};
