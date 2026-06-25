import type { AnyRecord, ChatToolResult } from "./core";
import {
  TOOL_RESULTS_CONTINUATION_PREFIX,
  UNKNOWN_TOOL_FALLBACK_LABEL,
} from "./core";

export const extractToolResultsFromConversation = (
  conversationMessages: AnyRecord[],
): ChatToolResult[] => {
  const toolResultsToReturn: ChatToolResult[] = [];

  for (let i = conversationMessages.length - 1; i >= 0; i--) {
    const msg = conversationMessages[i];
    if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
      msg.toolCalls.forEach((tc: AnyRecord) => {
        if (tc && tc.result) {
          const toolName = tc.name || tc.function?.name;
          const toolArgs = tc.args || tc.arguments || tc.function?.arguments;

          if (toolName) {
            toolResultsToReturn.push({
              tool: toolName,
              name: toolName,
              args: typeof toolArgs === "string" ? JSON.parse(toolArgs) : toolArgs,
              result: tc.result,
            });
          }
        }
      });
      break;
    }
  }

  return toolResultsToReturn;
};

export const appendToolResultsToConversation = (
  conversationMessages: AnyRecord[],
  toolResults: ChatToolResult[],
): void => {
  if (!Array.isArray(toolResults) || toolResults.length === 0) {
    return;
  }

  const serializedToolResults = toolResults
    .map((tr) => {
      const toolName = tr.tool || tr.name || UNKNOWN_TOOL_FALLBACK_LABEL;
      return `Tool: ${toolName}\nResult: ${JSON.stringify(tr.result ?? {}, null, 2)}`;
    })
    .join("\n\n");

  conversationMessages.push({
    role: "user",
    content: `${TOOL_RESULTS_CONTINUATION_PREFIX}\n\n${serializedToolResults}`,
    continuationType: "tool_results",
  });
};

export const shouldTreatAsNewQuestion = (initialMessage: string): boolean => {
  return (
    initialMessage.length > 30 ||
    /\b(add|create|refactor|update|change|fix|build|implement|make|write|generate|show|explain|how|what|why)\b/i.test(
      initialMessage,
    )
  );
};

export const buildConversationHistoryFromMessages = (
  messages: AnyRecord[],
): {
  conversationMessages: AnyRecord[];
  previousWasWaitingForInput: boolean;
} => {
  const conversationMessages: AnyRecord[] = [];
  let previousWasWaitingForInput = false;

  const existingMessages = messages.slice(0, -2);
  for (const msg of existingMessages) {
    if (msg.isUserSubmitted) {
      conversationMessages.push({
        role: "user",
        content: msg.message,
      });
    } else if (!msg.isLoading && msg.message) {
      conversationMessages.push({
        role: "assistant",
        content: msg.message,
        toolCalls: msg.toolCalls || [],
      });

      if (msg.waitingForUserInput === true) {
        previousWasWaitingForInput = true;
      }
    }
  }

  return {
    conversationMessages,
    previousWasWaitingForInput,
  };
};

export const isHuggingFaceModelId = (candidateModelId: string): boolean => {
  const normalized = (candidateModelId || "").toLowerCase();
  if (!normalized) return false;
  if (normalized.startsWith("huggingface/")) return true;
  return normalized.endsWith(":fireworks-ai");
};

export const isOpenRouterModelId = (candidateModelId: string): boolean => {
  const normalized = (candidateModelId || "").toLowerCase();
  if (!normalized) return false;
  if (normalized.startsWith("openrouter/")) return true;
  if (!normalized.includes("/")) return false;
  if (isHuggingFaceModelId(normalized)) return false;
  if (normalized.startsWith("google/")) return false;
  if (normalized.startsWith("ollama/")) return false;
  if (normalized.startsWith("local/")) return false;
  return true;
};
