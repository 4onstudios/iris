import type { AnyRecord, ChatToolResult } from "./core";

type AssistantPatch = Partial<AnyRecord>;

export const patchAssistantMessage = <T extends AnyRecord>(
  messages: T[],
  patch: AssistantPatch,
  assistantMessageId?: string | null,
): T[] => {
  if (!Array.isArray(messages)) {
    return messages;
  }

  if (assistantMessageId) {
    return messages.map((msg) =>
      msg.id === assistantMessageId
        ? {
            ...msg,
            ...patch,
            isUserSubmitted: false,
          }
        : msg,
    ) as T[];
  }

  const updated = [...messages];
  for (let index = updated.length - 1; index >= 0; index -= 1) {
    if (updated[index]?.isUserSubmitted) {
      continue;
    }

    updated[index] = {
      ...updated[index],
      ...patch,
      isUserSubmitted: false,
    };
    return updated;
  }

  return [...updated, { ...patch, isUserSubmitted: false } as unknown as T];
};

export const mergeToolResultsIntoLastAssistantMessage = <T extends AnyRecord>(
  messages: T[],
  executedToolResults: ChatToolResult[],
  normalizeAndDedupeToolResults: (toolResults: unknown) => ChatToolResult[],
  assistantMessageId?: string | null,
): T[] => {
  const updated = [...messages];
  const lastIndex = updated.length - 1;
  const addressedIndex = assistantMessageId
    ? updated.findIndex((message) => message.id === assistantMessageId)
    : -1;
  const assistantIndex = addressedIndex >= 0 ? addressedIndex : lastIndex;

  if (assistantIndex >= 0 && !updated[assistantIndex].isUserSubmitted) {
    const newToolResults = normalizeAndDedupeToolResults([
      ...((updated[assistantIndex].toolResults as ChatToolResult[] | undefined) || []),
      ...executedToolResults,
    ]);
    updated[assistantIndex] = {
      ...updated[assistantIndex],
      toolResults: newToolResults,
    };
  }
  return updated;
};
