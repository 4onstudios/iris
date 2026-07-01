import type { AnyRecord, ChatToolResult } from "./core";
import {
  ACTION_CLARIFICATION_RESPONSE,
  ACTION_REQUEST_PATTERN,
  CHOICE_PROMPT_PATTERN,
  INFO_FALLBACK_RESPONSE,
} from "./core";

export const shouldTreatUserRequestAsAction = (initialMessage: string): boolean => {
  return ACTION_REQUEST_PATTERN.test(initialMessage);
};

type ClarificationOverrideParams = {
  previousWasWaitingForInput: boolean;
  userWantsToAct: boolean;
  previousHadToolResults: boolean;
  toolCalls: AnyRecord[];
  aiResponse: string;
};

export const shouldOverrideEmptyToolResponseToClarification = ({
  previousWasWaitingForInput,
  userWantsToAct,
  previousHadToolResults,
  toolCalls,
  aiResponse,
}: ClarificationOverrideParams): boolean => {
  return (
    !previousWasWaitingForInput &&
    userWantsToAct &&
    previousHadToolResults &&
    Array.isArray(toolCalls) &&
    toolCalls.length > 0 &&
    (!aiResponse || aiResponse.trim().length < 10)
  );
};

type AskingForChoiceParams = {
  needsUserClarification: boolean;
  userWantsToAct: boolean;
  aiResponse: string;
};

export const isAssistantAskingForChoice = ({
  needsUserClarification,
  userWantsToAct,
  aiResponse,
}: AskingForChoiceParams): boolean => {
  if (needsUserClarification) {
    return true;
  }

  if (!userWantsToAct || !aiResponse) {
    return false;
  }

  return (
    CHOICE_PROMPT_PATTERN.test(aiResponse) ||
    /please (choose|select|specify|clarify|tell me)/i.test(aiResponse) ||
    /would you like (me )?to/i.test(aiResponse) ||
    /do you want/i.test(aiResponse) ||
    /can you (clarify|specify|tell me)/i.test(aiResponse) ||
    /\?\s*$/m.test(aiResponse)
  );
};

type EmptyPostToolRetryParams = {
  hasAnyAiText: boolean;
  previousHadToolResults: boolean;
  emptyPostToolResponseRetries: number;
};

export const shouldRetryEmptyPostToolResponse = ({
  hasAnyAiText,
  previousHadToolResults,
  emptyPostToolResponseRetries,
}: EmptyPostToolRetryParams): boolean => {
  return !hasAnyAiText && previousHadToolResults && emptyPostToolResponseRetries < 1;
};

export const getMaxIterationsAfterToolResults = (userWantsToAct: boolean): number => {
  return userWantsToAct ? 1 : 2;
};

type ForceStopAfterToolResultsParams = {
  previousHadToolResults: boolean;
  toolResultIterations: number;
  userWantsToAct: boolean;
};

export const getToolResultLoopState = ({
  previousHadToolResults,
  toolResultIterations,
  userWantsToAct,
}: ForceStopAfterToolResultsParams): {
  nextToolResultIterations: number;
  shouldForceStop: boolean;
} => {
  if (!previousHadToolResults) {
    return {
      nextToolResultIterations: 0,
      shouldForceStop: false,
    };
  }

  const nextToolResultIterations = toolResultIterations + 1;
  return {
    nextToolResultIterations,
    shouldForceStop:
      nextToolResultIterations >= getMaxIterationsAfterToolResults(userWantsToAct),
  };
};

type ForcedLoopStopResponseParams = {
  aiResponse: string;
  userWantsToAct: boolean;
  conversationMessages: AnyRecord[];
  extractToolResults: (conversationMessages: AnyRecord[]) => ChatToolResult[];
};

export const buildForcedLoopStopResponse = ({
  aiResponse,
  userWantsToAct,
  conversationMessages,
  extractToolResults,
}: ForcedLoopStopResponseParams): {
  finalResponse: string;
  shouldWaitForInput: boolean;
  toolResults: ChatToolResult[];
} => {
  const shouldWaitForInput = userWantsToAct;
  let finalResponse = aiResponse;

  if (!finalResponse || finalResponse.trim().length < 10) {
    if (!userWantsToAct) {
      const toolResults = extractToolResults(conversationMessages);
      if (toolResults.length > 0 && toolResults[0].result?.files) {
        const files = toolResults[0].result.files;
        const fileList = files.map((f: AnyRecord) => `- ${f.path}`).join("\n");
        finalResponse = `I found ${files.length} index file${
          files.length > 1 ? "s" : ""
        } in the repository:\n\n${fileList}\n\nThese are typically entry points for different modules or packages in the codebase.`;
      } else {
        finalResponse = INFO_FALLBACK_RESPONSE;
      }
    } else {
      finalResponse = ACTION_CLARIFICATION_RESPONSE;
    }
  }

  return {
    finalResponse,
    shouldWaitForInput,
    toolResults: shouldWaitForInput ? extractToolResults(conversationMessages) : [],
  };
};
