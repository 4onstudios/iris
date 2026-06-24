export type AnyRecord = Record<string, any>;

export type ChatToolResult = {
  tool?: string;
  name?: string;
  args?: AnyRecord;
  status?: string;
  result?: AnyRecord | null;
};

export const normalizeToolName = (value: unknown): string => {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : "unknown";
};

export const toToolStatus = (value: unknown): string => {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim().toLowerCase();
  }
  return "pending";
};

export const upsertToolProgress = (
  existing: ChatToolResult[],
  incoming: ChatToolResult,
): ChatToolResult[] => {
  const name = normalizeToolName(incoming.name || incoming.tool);
  const argsSignature = JSON.stringify(incoming.args || {});
  const incomingToolCallId =
    typeof incoming.result?.toolCallId === "string"
      ? incoming.result.toolCallId
      : typeof incoming.args?.toolCallId === "string"
        ? incoming.args.toolCallId
        : null;

  const existingIndex = existing.findIndex((item) => {
    const itemName = normalizeToolName(item.name || item.tool);
    if (itemName !== name) {
      return false;
    }

    const itemToolCallId =
      typeof item.result?.toolCallId === "string"
        ? item.result.toolCallId
        : typeof item.args?.toolCallId === "string"
          ? item.args.toolCallId
          : null;

    if (incomingToolCallId && itemToolCallId) {
      return incomingToolCallId === itemToolCallId;
    }

    return JSON.stringify(item.args || {}) === argsSignature;
  });

  const merged: ChatToolResult = {
    ...(existingIndex >= 0 ? existing[existingIndex] : {}),
    ...incoming,
    name,
    tool: name,
  };

  if (existingIndex >= 0) {
    const next = [...existing];
    next[existingIndex] = merged;
    return next;
  }

  return [...existing, merged];
};
