type AnyRecord = Record<string, any>;

export type SseReader = {
  read: () => Promise<{ value?: Uint8Array; done: boolean }>;
};

export type SseResponseLike = {
  body?: { getReader: () => SseReader } | null;
};

type SseHandlers = {
  // eslint-disable-next-line no-unused-vars
  onThoughtDelta?: (text: string) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onTextDelta?: (text: string) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onToolCall?: (payload: AnyRecord) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onToolResult?: (payload: AnyRecord) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onToolSuspended?: (payload: AnyRecord) => void | Promise<void>;
};

const parseSseEvent = (rawEvent: string): { event: string; payload: AnyRecord } | null => {
  if (!rawEvent || rawEvent.trim().length === 0) {
    return null;
  }

  let eventName = "message";
  const dataLines: string[] = [];

  rawEvent.split("\n").forEach((line) => {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
      return;
    }

    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  });

  const dataText = dataLines.join("\n");
  let payload: AnyRecord = {};

  if (dataText) {
    try {
      payload = JSON.parse(dataText);
    } catch {
      payload = {};
    }
  }

  return { event: eventName, payload };
};

export const consumeAgentChatSse = async (
  response: SseResponseLike,
  handlers: SseHandlers = {},
): Promise<AnyRecord> => {
  if (!response.body) {
    return { success: false, error: "Missing stream body" };
  }

  const reader = response.body.getReader();
  if (typeof TextDecoder === "undefined") {
    throw new Error("TextDecoder is not available in this environment");
  }
  const decoder = new TextDecoder();
  let buffer = "";
  let finalPayload: AnyRecord | null = null;
  const suspendedTools: AnyRecord[] = [];

  const consumeRawEvent = async (rawEvent: string) => {
    const parsed = parseSseEvent(rawEvent);
    if (!parsed) return;

    const { event, payload } = parsed;

    if (event === "thought_delta") {
      const delta = typeof payload?.text === "string" ? payload.text : "";
      if (delta && handlers.onThoughtDelta) {
        await handlers.onThoughtDelta(delta);
      }
      return;
    }

    if (event === "text_delta") {
      const delta = typeof payload?.text === "string" ? payload.text : "";
      if (delta && handlers.onTextDelta) {
        await handlers.onTextDelta(delta);
      }
      return;
    }

    if (event === "done") {
      finalPayload = {
        ...payload,
        suspendedTools:
          Array.isArray(payload?.suspendedTools) && payload.suspendedTools.length > 0
            ? payload.suspendedTools
            : suspendedTools,
      };
      return;
    }

    if (event === "tool_call") {
      if (handlers.onToolCall) {
        await handlers.onToolCall(payload || {});
      }
      return;
    }

    if (event === "tool_result") {
      if (handlers.onToolResult) {
        await handlers.onToolResult(payload || {});
      }
      return;
    }

    if (event === "tool_suspended") {
      const toolSuspension = {
        name: payload?.name,
        toolCallId: payload?.toolCallId,
        suspendPayload:
          payload?.suspendPayload && typeof payload.suspendPayload === "object"
            ? payload.suspendPayload
            : undefined,
      };

      suspendedTools.push(toolSuspension);
      if (handlers.onToolSuspended) {
        await handlers.onToolSuspended(toolSuspension);
      }
      return;
    }

    if (event === "error") {
      throw new Error(payload?.error || "Streaming failed");
    }
  };

  while (true) {
    const { value, done } = await reader.read();

    if (done) {
      if (buffer.trim().length > 0) {
        await consumeRawEvent(buffer);
      }
      break;
    }

    if (!value) {
      continue;
    }

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const rawEvent of events) {
      await consumeRawEvent(rawEvent);
    }
  }

  return (
    finalPayload || {
      success: false,
      error: "Stream ended before final payload",
    }
  );
};
