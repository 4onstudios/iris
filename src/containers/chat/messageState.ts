import type { AnyRecord, ChatToolResult } from "./core";

type AssistantPatch = Partial<AnyRecord>;

export const patchAssistantMessage = <T extends AnyRecord>(
  messages: T[],
  patch: AssistantPatch,
  continuationMessageId?: string | null,
): T[] => {
  if (!Array.isArray(messages)) {
    return messages;
  }

  if (continuationMessageId) {
    return messages.map((msg) =>
      msg.id === continuationMessageId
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
): T[] => {
  const updated = [...messages];
  const lastIdx = updated.length - 1;
  if (lastIdx >= 0 && !updated[lastIdx].isUserSubmitted) {
    const newToolResults = normalizeAndDedupeToolResults([
      ...((updated[lastIdx].toolResults as ChatToolResult[] | undefined) || []),
      ...executedToolResults,
    ]);
    updated[lastIdx] = {
      ...updated[lastIdx],
      toolResults: newToolResults,
    };
  }
  return updated;
};
