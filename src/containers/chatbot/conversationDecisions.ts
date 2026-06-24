import type { AnyRecord, ChatToolResult } from "./toolProgress";

export const shouldTreatUserRequestAsAction = (initialMessage: string): boolean => {
  return /\b(work on|edit|fix|update|change|refactor|add to|modify|debug|improve|implement in|create in|build)\b/i.test(
    initialMessage,
  );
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
    /which (one|file|option|index)/i.test(aiResponse) ||
    /please (choose|select|specify|clarify|tell me)/i.test(aiResponse) ||
    /would you like (me )?to/i.test(aiResponse) ||
    /do you want/i.test(aiResponse) ||
    /can you (clarify|specify|tell me)/i.test(aiResponse) ||
    /\?\s*$/m.test(aiResponse)
  );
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
        finalResponse =
          "Based on the search results above, those are the files found. Let me know if you need more information!";
      }
    } else {
      finalResponse = "Please clarify what you'd like me to do.";
    }
  }

  return {
    finalResponse,
    shouldWaitForInput,
    toolResults: shouldWaitForInput ? extractToolResults(conversationMessages) : [],
  };
};
