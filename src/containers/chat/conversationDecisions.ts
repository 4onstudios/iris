import type { AnyRecord } from "./core";
import {
  ACTION_REQUEST_PATTERN,
  CHOICE_PROMPT_PATTERN,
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
