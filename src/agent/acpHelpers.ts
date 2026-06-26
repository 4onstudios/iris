type IrisSessionState = {
  cwd: string;
  mcpServers: Array<unknown>;
  conversation: Array<{
    role: "user" | "assistant" | "system" | "tool";
    content: string;
    toolCalls?: Array<Record<string, unknown>>;
  }>;
  abortController: AbortController | null;
};

export type { IrisSessionState as IrisAcpSessionState };

export const normalizePromptText = (prompt: unknown): string => {
  if (!Array.isArray(prompt)) {
    return typeof prompt === "string" ? prompt : "";
  }

  const parts: string[] = [];
  for (const item of prompt) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (record.type === "text" && typeof record.text === "string") {
      parts.push(record.text);
      continue;
    }

    if (typeof record.content === "string") {
      parts.push(record.content);
    }
  }

  return parts.join("\n").trim();
};

export const getToolCallId = (toolCall: Record<string, unknown>, index: number): string => {
  if (typeof toolCall.toolCallId === "string" && toolCall.toolCallId.trim()) {
    return toolCall.toolCallId;
  }

  if (typeof toolCall.id === "string" && toolCall.id.trim()) {
    return toolCall.id;
  }

  return `tool-${index + 1}`;
};

export const getToolTitle = (toolCall: Record<string, unknown>): string => {
  if (typeof toolCall.title === "string" && toolCall.title.trim()) {
    return toolCall.title;
  }

  if (typeof toolCall.toolName === "string" && toolCall.toolName.trim()) {
    return toolCall.toolName;
  }

  return "Tool call";
};

export const getToolKind = (toolCall: Record<string, unknown>): string => {
  if (typeof toolCall.kind === "string" && toolCall.kind.trim()) {
    return toolCall.kind;
  }

  return "execute";
};

export const getToolArgs = (toolCall: Record<string, unknown>): Record<string, unknown> => {
  const rawArgs = toolCall.args ?? toolCall.rawInput ?? toolCall.input;
  if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, unknown>;
  }

  return {};
};

export const getChunkString = (chunk: Record<string, unknown>, key: string): string => {
  return typeof chunk[key] === "string" ? (chunk[key] as string) : "";
};

export const serializeConversationContent = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }

  if (value === null || value === undefined) {
    return "";
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

export const appendToolConversationTurns = (
  session: IrisSessionState,
  result: Record<string, unknown>,
  approvalStatus?: { approved: boolean; toolCallId: string; title: string; kind: string; rawInput: Record<string, unknown>; outcome?: unknown },
): void => {
  const toolCalls = Array.isArray(result.toolCalls)
    ? (result.toolCalls as Array<Record<string, unknown>>)
    : [];

  if (toolCalls.length > 0) {
    session.conversation.push({
      role: "assistant",
      content: "",
      toolCalls,
    });
  }

  const toolResults = Array.isArray(result.toolResults)
    ? (result.toolResults as Array<Record<string, unknown>>)
    : [];

  for (const toolResult of toolResults) {
    const payload =
      toolResult.result ??
      toolResult.output ??
      toolResult.value ??
      toolResult.rawOutput ??
      toolResult;

    session.conversation.push({
      role: "tool",
      content: serializeConversationContent(payload),
    });
  }

  if (approvalStatus) {
    session.conversation.push({
      role: "tool",
      content: serializeConversationContent({
        toolCallId: approvalStatus.toolCallId,
        title: approvalStatus.title,
        kind: approvalStatus.kind,
        approved: approvalStatus.approved,
        rawInput: approvalStatus.rawInput,
        outcome: approvalStatus.outcome,
      }),
    });
  }
};

export const extractTextFromResult = (result: Record<string, unknown>): string => {
  const directText = result.text;
  if (typeof directText === "string" && directText.trim()) {
    return directText.trim();
  }

  const steps = Array.isArray(result.steps) ? result.steps : [];
  const texts: string[] = [];

  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const content = (step as Record<string, unknown>).content;
    if (!Array.isArray(content)) continue;

    for (const item of content) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (record.type === "text-delta" && typeof record.text === "string") {
        texts.push(record.text);
      }
      if (record.type === "agent_message_chunk" && typeof record.text === "string") {
        texts.push(record.text);
      }
      if (record.type === "text" && typeof record.text === "string") {
        texts.push(record.text);
      }
    }
  }

  return texts.join("").trim();
};