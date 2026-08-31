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
  const assistantIndex = assistantMessageId
    ? messages.findIndex((message) => message.id === assistantMessageId)
    : messages.length - 1;

  if (assistantIndex >= 0 && !messages[assistantIndex].isUserSubmitted) {
    const updated = [...messages];
    const newToolResults = normalizeAndDedupeToolResults([
      ...((updated[assistantIndex].toolResults as ChatToolResult[] | undefined) || []),
      ...executedToolResults,
    ]);
    updated[assistantIndex] = {
      ...updated[assistantIndex],
      toolResults: newToolResults,
    };
    return updated;
  }
  return messages;
};
