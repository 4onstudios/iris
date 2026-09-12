type AnyRecord = Record<string, any>;

export type SseReader = {
  read: () => Promise<{ value?: Uint8Array; done: boolean }>;
  cancel?: () => Promise<void>;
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
  onToolResult?: (payload: AnyRecord) => SseHandlerDirective | void | Promise<SseHandlerDirective | void>;
  // eslint-disable-next-line no-unused-vars
  onToolSuspended?: (payload: AnyRecord) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onLifecycle?: (payload: AnyRecord) => void | Promise<void>;
};

type SseHandlerDirective = {
  stopStreaming?: boolean;
  payload?: AnyRecord;
};

type SseConsumeOptions = {
  readTimeoutMs?: number;
  maxTotalDurationMs?: number;
};

const DEFAULT_SSE_READ_TIMEOUT_MS = 45_000;
// Reasoning-heavy models can legitimately stream for several minutes.
// Keep a bounded watchdog, but avoid truncating valid long responses at 2m.
const DEFAULT_SSE_MAX_TOTAL_DURATION_MS = 900_000;

const getToolCallId = (payload: AnyRecord): string =>
  typeof payload?.toolCallId === "string" ? payload.toolCallId.trim() : "";

const getToolLifecycleKey = (payload: AnyRecord): string => {
  const toolCallId = getToolCallId(payload);
  if (toolCallId.length > 0) {
    return `id:${toolCallId}`;
  }

  const name =
    typeof payload?.name === "string"
      ? payload.name
      : typeof payload?.toolName === "string"
        ? payload.toolName
        : "tool";

  const args =
    payload?.args && typeof payload.args === "object"
      ? JSON.stringify(payload.args)
      : "";

  return `sig:${name}:${args}`;
};

// A pending tool_call is emitted by the server WITHOUT a toolCallId, while the
// matching tool_result includes one. To reconcile them we must be able to match
// on either the id-based key or the name+args signature key.
const getToolLifecycleMatchKeys = (payload: AnyRecord): string[] => {
  const keys: string[] = [];

  const toolCallId = getToolCallId(payload);
  if (toolCallId.length > 0) {
    keys.push(`id:${toolCallId}`);
  }

  const name =
    typeof payload?.name === "string"
      ? payload.name
      : typeof payload?.toolName === "string"
        ? payload.toolName
        : "tool";

  const args =
    payload?.args && typeof payload.args === "object"
      ? JSON.stringify(payload.args)
      : "";

  keys.push(`sig:${name}:${args}`);

  return keys;
};

const resolveToolResultStatus = (payload: AnyRecord): string => {
  const directStatus =
    typeof payload?.status === "string" ? payload.status.trim() : "";
  if (directStatus.length > 0) {
    return directStatus;
  }

  const resultPayload =
    payload?.result && typeof payload.result === "object" ? payload.result : null;
  const nestedValue =
    resultPayload?.value && typeof resultPayload.value === "object"
      ? resultPayload.value
      : resultPayload;

  const nestedStatus =
    typeof nestedValue?.status === "string" ? nestedValue.status.trim() : "";

  return nestedStatus.length > 0 ? nestedStatus : "completed";
};

const upsertToolLifecycleEntry = (
  entries: AnyRecord[],
  nextEntry: AnyRecord,
): void => {
  const entryKey = getToolLifecycleKey(nextEntry);

  // When a toolCallId is present, reconcile by id (update-in-place) so
  // re-emissions of the same pending call don't duplicate.
  if (entryKey.startsWith("id:")) {
    const existingIndex = entries.findIndex(
      (entry) => getToolLifecycleKey(entry) === entryKey,
    );

    if (existingIndex >= 0) {
      entries[existingIndex] = {
        ...entries[existingIndex],
        ...nextEntry,
      };
      return;
    }

    // If the same call was first observed without a toolCallId, upgrade that
    // signature-only entry in place instead of creating a duplicate id entry.
    const signatureKey = getToolLifecycleMatchKeys(nextEntry).find((key) =>
      key.startsWith("sig:"),
    );
    if (signatureKey) {
      const signatureIndex = entries.findIndex(
        (entry) => getToolCallId(entry).length === 0 && getToolLifecycleKey(entry) === signatureKey,
      );

      if (signatureIndex >= 0) {
        entries[signatureIndex] = {
          ...entries[signatureIndex],
          ...nextEntry,
        };
        return;
      }
    }

    entries.push(nextEntry);
    return;
  }

  // Without a toolCallId we cannot reliably tell two concurrent identical
  // calls apart, so append to preserve distinct lifecycle entries rather
  // than overwriting earlier ones.
  entries.push(nextEntry);
};

const removeToolLifecycleEntry = (entries: AnyRecord[], payload: AnyRecord): void => {
  const toolCallId = getToolCallId(payload);
  if (toolCallId.length > 0) {
    const existingIndex = entries.findIndex(
      (entry) => getToolCallId(entry) === toolCallId,
    );

    if (existingIndex >= 0) {
      entries.splice(existingIndex, 1);

      // Also remove any legacy signature-only twin that may exist from older
      // reconciliation behavior.
      const signatureKey = getToolLifecycleMatchKeys(payload).find((key) =>
        key.startsWith("sig:"),
      );
      if (signatureKey) {
        const signatureIndex = entries.findIndex(
          (entry) =>
            getToolCallId(entry).length === 0 && getToolLifecycleKey(entry) === signatureKey,
        );
        if (signatureIndex >= 0) {
          entries.splice(signatureIndex, 1);
        }
      }

      return;
    }
  }

  const matchKeys = new Set(getToolLifecycleMatchKeys(payload));
  const existingIndex = entries.findIndex((entry) => {
    if (getToolCallId(entry).length > 0) {
      return false;
    }

    return getToolLifecycleMatchKeys(entry).some((key) => matchKeys.has(key));
  });

  if (existingIndex >= 0) {
    entries.splice(existingIndex, 1);
  }
};

const readWithTimeout = async (
  reader: SseReader,
  timeoutMs: number,
): Promise<{ value?: Uint8Array; done: boolean }> => {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return reader.read();
  }

  return new Promise((resolve, reject) => {
    const timeoutHandle = setTimeout(() => {
      reject(new Error(`Stream read timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    reader
      .read()
      .then((result) => {
        clearTimeout(timeoutHandle);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timeoutHandle);
        reject(error);
      });
  });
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

const normalizeSseNewlines = (value: string): string =>
  value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

export const consumeAgentChatSse = async (
  response: SseResponseLike,
  handlers: SseHandlers = {},
  options: SseConsumeOptions = {},
): Promise<AnyRecord> => {
  if (!response.body) {
    return { success: false, error: "Missing stream body" };
  }

  const reader = response.body.getReader();
  const readTimeoutMs =
    typeof options.readTimeoutMs === "number"
      ? options.readTimeoutMs
      : DEFAULT_SSE_READ_TIMEOUT_MS;
  const maxTotalDurationMs =
    typeof options.maxTotalDurationMs === "number"
      ? options.maxTotalDurationMs
      : DEFAULT_SSE_MAX_TOTAL_DURATION_MS;
  if (typeof TextDecoder === "undefined") {
    throw new Error("TextDecoder is not available in this environment");
  }
  const decoder = new TextDecoder();
  let buffer = "";
  let finalPayload: AnyRecord | null = null;
  const suspendedTools: AnyRecord[] = [];
  const streamedToolCalls: AnyRecord[] = [];
  const streamedExecutedToolResults: AnyRecord[] = [];
  let latestLifecyclePayload: AnyRecord | null = null;
  const streamStartedAt = Date.now();
  let streamedThought = "";
  let streamedText = "";

  const getLatestLifecycleString = (
    key: "runId" | "lifecycleState" | "stopReason",
  ): string | undefined => {
    if (!latestLifecyclePayload || typeof latestLifecyclePayload !== "object") {
      return undefined;
    }

    const value = (latestLifecyclePayload as AnyRecord)[key];
    return typeof value === "string" && value.trim().length > 0
      ? value
      : undefined;
  };

  const consumeRawEvent = async (
    rawEvent: string,
  ): Promise<SseHandlerDirective | undefined> => {
    const parsed = parseSseEvent(rawEvent);
    if (!parsed) return undefined;

    const { event, payload } = parsed;

    if (event === "thought_delta") {
      const delta = typeof payload?.text === "string" ? payload.text : "";
      if (delta && handlers.onThoughtDelta) {
        await handlers.onThoughtDelta(delta);
      }
      if (delta) {
        streamedThought += delta;
      }
      return undefined;
    }

    if (event === "text_delta") {
      const delta = typeof payload?.text === "string" ? payload.text : "";
      if (delta && handlers.onTextDelta) {
        await handlers.onTextDelta(delta);
      }
      if (delta) {
        streamedText += delta;
      }
      return undefined;
    }

    if (event === "done") {
      finalPayload = {
        ...payload,
        thoughtSteps:
          Array.isArray(payload?.thoughtSteps) && payload.thoughtSteps.length > 0
            ? payload.thoughtSteps
            : streamedThought.trim().length > 0
              ? [streamedThought]
              : payload?.thoughtSteps || [],
        toolCalls:
          Array.isArray(payload?.toolCalls) && payload.toolCalls.length > 0
            ? payload.toolCalls
            : streamedToolCalls,
        executedToolResults:
          Array.isArray(payload?.executedToolResults) && payload.executedToolResults.length > 0
            ? payload.executedToolResults
            : streamedExecutedToolResults.length > 0
              ? streamedExecutedToolResults
              : payload?.toolResults || [],
        runId:
          typeof payload?.runId === "string" && payload.runId.trim().length > 0
            ? payload.runId
            : getLatestLifecycleString("runId"),
        lifecycleState:
          typeof payload?.lifecycleState === "string" && payload.lifecycleState.trim().length > 0
            ? payload.lifecycleState
            : getLatestLifecycleString("lifecycleState"),
        stopReason:
          typeof payload?.stopReason === "string" && payload.stopReason.trim().length > 0
            ? payload.stopReason
            : getLatestLifecycleString("stopReason"),
        suspendedTools:
          Array.isArray(payload?.suspendedTools) && payload.suspendedTools.length > 0
            ? payload.suspendedTools
            : suspendedTools,
      };
      return undefined;
    }

    if (event === "lifecycle") {
      latestLifecyclePayload =
        payload && typeof payload === "object" ? { ...payload } : null;
      if (handlers.onLifecycle) {
        await handlers.onLifecycle(payload || {});
      }
      return undefined;
    }

    if (event === "tool_call") {
      upsertToolLifecycleEntry(streamedToolCalls, {
        name:
          typeof payload?.name === "string"
            ? payload.name
            : typeof payload?.toolName === "string"
              ? payload.toolName
              : "tool",
        args: payload?.args && typeof payload.args === "object" ? payload.args : {},
        status:
          typeof payload?.status === "string" && payload.status.trim().length > 0
            ? payload.status.trim()
            : "pending",
        toolCallId:
          typeof payload?.toolCallId === "string" && payload.toolCallId.trim().length > 0
            ? payload.toolCallId.trim()
            : undefined,
      });

      if (handlers.onToolCall) {
        await handlers.onToolCall(payload || {});
      }
      return undefined;
    }

    if (event === "tool_result") {
      upsertToolLifecycleEntry(streamedExecutedToolResults, {
        name:
          typeof payload?.name === "string"
            ? payload.name
            : typeof payload?.toolName === "string"
              ? payload.toolName
              : "tool",
        args: payload?.args && typeof payload.args === "object" ? payload.args : {},
        status: resolveToolResultStatus(payload || {}),
        result:
          payload?.result && typeof payload.result === "object"
            ? payload.result
            : payload?.result !== undefined
              ? { value: payload.result }
              : {},
        toolCallId:
          typeof payload?.toolCallId === "string" && payload.toolCallId.trim().length > 0
            ? payload.toolCallId.trim()
            : undefined,
      });
      removeToolLifecycleEntry(streamedToolCalls, payload || {});

      if (handlers.onToolResult) {
        return (await handlers.onToolResult(payload || {})) || undefined;
      }
      return undefined;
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
      return undefined;
    }

    if (event === "error") {
      throw new Error(payload?.error || "Streaming failed");
    }
  };

  try {
    while (true) {
      if (
        Number.isFinite(maxTotalDurationMs) &&
        maxTotalDurationMs > 0 &&
        Date.now() - streamStartedAt > maxTotalDurationMs
      ) {
        throw new Error(`Stream exceeded max total duration of ${maxTotalDurationMs}ms`);
      }

      const { value, done } = await readWithTimeout(reader, readTimeoutMs);

      if (done) {
        if (buffer.trim().length > 0) {
          // Process all trailing events (e.g. CRLF-delimited frames) before ending.
          const trailingEvents = normalizeSseNewlines(buffer)
            .split("\n\n")
            .map((event) => event.trim())
            .filter((event) => event.length > 0);

          for (const rawEvent of trailingEvents) {
            const directive = await consumeRawEvent(rawEvent);
            if (directive?.stopStreaming) {
              finalPayload = directive.payload || { success: true };
              break;
            }
          }
        }
        break;
      }

      if (!value) {
        continue;
      }

      buffer += decoder.decode(value, { stream: true });
      buffer = normalizeSseNewlines(buffer);
      const events = buffer.split("\n\n");
      buffer = events.pop() || "";

      for (const rawEvent of events) {
        const directive = await consumeRawEvent(rawEvent);
        if (directive?.stopStreaming) {
          finalPayload = directive.payload || { success: true };
          if (typeof reader.cancel === "function") {
            try {
              await reader.cancel();
            } catch {
              // Ignore cancellation errors while preserving the early-stop payload.
            }
          }
          return finalPayload;
        }
      }
    }
  } catch (error) {
    if (typeof reader.cancel === "function") {
      try {
        await reader.cancel();
      } catch {
        // Ignore cancellation errors while surfacing the original failure.
      }
    }

    const message = error instanceof Error ? error.message : String(error);
    const isTimeout = /timed out|exceeded max total duration/i.test(message);
    const hasPartialStreamData =
      streamedText.trim().length > 0 ||
      streamedThought.trim().length > 0 ||
      streamedToolCalls.length > 0 ||
      streamedExecutedToolResults.length > 0 ||
      suspendedTools.length > 0;

    // Terminator/fallback: if we already streamed content but didn't receive a
    // final done frame, return partial data as a completed payload so the UI
    // can stop showing active Thinking/Processing indicators.
    if (isTimeout && hasPartialStreamData) {
      return {
        success: true,
        runId: getLatestLifecycleString("runId"),
        lifecycleState: getLatestLifecycleString("lifecycleState"),
        stopReason: getLatestLifecycleString("stopReason"),
        response: streamedText,
        thoughtSteps: streamedThought.trim().length > 0 ? [streamedThought] : [],
        toolCalls: streamedToolCalls,
        executedToolResults: streamedExecutedToolResults,
        suspendedTools,
        streamTimeout: true,
        streamRecovery: "timeout-recovered",
      };
    }

    throw error;
  }

  const hasRecoverableStreamData =
    streamedText.trim().length > 0 ||
    streamedThought.trim().length > 0 ||
    streamedToolCalls.length > 0 ||
    streamedExecutedToolResults.length > 0 ||
    suspendedTools.length > 0;

  return (
    finalPayload || {
      success: hasRecoverableStreamData,
      runId: getLatestLifecycleString("runId"),
      lifecycleState: getLatestLifecycleString("lifecycleState"),
      stopReason: getLatestLifecycleString("stopReason"),
      response: streamedText,
      thoughtSteps: streamedThought.trim().length > 0 ? [streamedThought] : [],
      toolCalls: streamedToolCalls,
      executedToolResults: streamedExecutedToolResults,
      suspendedTools,
      streamEndedWithoutDone: true,
      ...(hasRecoverableStreamData
        ? { streamRecovery: "partial-recovered" }
        : {}),
      ...(hasRecoverableStreamData
        ? {}
        : { error: "Stream ended before final payload" }),
    }
  );
};
