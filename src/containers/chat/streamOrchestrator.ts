import type { Dispatch, SetStateAction } from "react";
import { isTauri } from "../../library/tauri";
import { consumeAgentChatSse } from "../utils/chatSseStream";
import type { SseResponseLike } from "../utils/chatSseStream";
import {
  createInitialStreamReducerState,
  applyStreamEventToState,
  applyStreamStateToMessageList,
} from "./streamReducer";
import { COMPLETED_TOOL_STATUS, type AnyRecord } from "./core";
import { toToolStatus } from "./toolProgress";

type StreamRenderableMessage = {
  isUserSubmitted?: boolean;
};

type OrchestrateAgentSseStreamParams<T extends StreamRenderableMessage> = {
  agentResponse: Response;
  setMessages: Dispatch<SetStateAction<T[]>>;
};

const hasRecoverableStreamData = (responseData: AnyRecord | null, streamState: AnyRecord): boolean => {
  const responseText =
    typeof responseData?.response === "string"
      ? responseData.response
      : typeof streamState?.answerText === "string"
        ? streamState.answerText
        : "";
  const hasResponseText = responseText.trim().length > 0;

  const hasThoughtSteps = Array.isArray(responseData?.thoughtSteps)
    ? responseData.thoughtSteps.some(
        (step: unknown) => typeof step === "string" && step.trim().length > 0,
      )
    : false;
  const hasStreamThought =
    typeof streamState?.thoughtText === "string" && streamState.thoughtText.trim().length > 0;

  const hasToolCalls = Array.isArray(responseData?.toolCalls) && responseData.toolCalls.length > 0;
  const hasExecutedToolResults =
    Array.isArray(responseData?.executedToolResults) && responseData.executedToolResults.length > 0;
  const hasSuspendedTools =
    Array.isArray(responseData?.suspendedTools) && responseData.suspendedTools.length > 0;
  const hasStreamToolResults =
    Array.isArray(streamState?.streamedToolResults) && streamState.streamedToolResults.length > 0;

  return (
    hasResponseText ||
    hasThoughtSteps ||
    hasStreamThought ||
    hasToolCalls ||
    hasExecutedToolResults ||
    hasSuspendedTools ||
    hasStreamToolResults
  );
};

const resolvePendingConfirmationStatus = (payload: AnyRecord): string => {
  const directStatus =
    typeof payload?.status === "string" ? payload.status.toLowerCase() : "";
  if (directStatus) {
    return directStatus;
  }

  const resultPayload =
    payload?.result && typeof payload.result === "object"
      ? payload.result
      : null;
  const nestedValue =
    resultPayload?.value && typeof resultPayload.value === "object"
      ? resultPayload.value
      : resultPayload;

  return typeof nestedValue?.status === "string"
    ? nestedValue.status.toLowerCase()
    : "";
};

const buildPendingConfirmationFromToolResult = (payload: AnyRecord): AnyRecord | null => {
  const resultPayload =
    payload?.result && typeof payload.result === "object"
      ? payload.result
      : {};
  const nestedValue =
    resultPayload?.value && typeof resultPayload.value === "object"
      ? resultPayload.value
      : resultPayload;

  const command =
    typeof nestedValue?.command === "string" ? nestedValue.command : undefined;
  if (!command || command.trim().length === 0) {
    return null;
  }

  return {
    confirmationId:
      typeof nestedValue?.confirmationId === "string"
        ? nestedValue.confirmationId
        : undefined,
    command,
    action:
      typeof nestedValue?.action === "string" ? nestedValue.action : undefined,
    target:
      typeof nestedValue?.target === "string" ? nestedValue.target : undefined,
    toolName:
      typeof payload?.name === "string" && payload.name.length > 0
        ? payload.name
        : "executeCommand",
    toolArgs:
      payload?.args && typeof payload.args === "object" ? payload.args : {},
  };
};

export const orchestrateAgentSseStream = async <
  T extends StreamRenderableMessage,
>({
  agentResponse,
  setMessages,
}: OrchestrateAgentSseStreamParams<T>): Promise<AnyRecord> => {
  let streamState = createInitialStreamReducerState();
  let streamRenderTimer: number | null = null;
  let streamRenderRaf: number | null = null;
  let firstQueuedAt = 0;
  let streamFinalized = false;

  const STREAM_RENDER_INTERVAL_MS = 80;
  const STREAM_RENDER_MAX_LATENCY_MS = 200;

  const clearScheduledStreamRender = () => {
    if (streamRenderTimer !== null) {
      window.clearTimeout(streamRenderTimer);
      streamRenderTimer = null;
    }
    if (streamRenderRaf !== null) {
      cancelAnimationFrame(streamRenderRaf);
      streamRenderRaf = null;
    }
  };

  const renderStreamMessage = () => {
    clearScheduledStreamRender();
    firstQueuedAt = 0;
    if (streamFinalized) {
      return;
    }
    setMessages((prev) =>
      applyStreamStateToMessageList(prev as AnyRecord[], streamState) as T[],
    );
  };

  const scheduleStreamRender = () => {
    if (streamFinalized) {
      return;
    }
    if (streamRenderTimer !== null) {
      if (firstQueuedAt > 0 && Date.now() - firstQueuedAt >= STREAM_RENDER_MAX_LATENCY_MS) {
        window.clearTimeout(streamRenderTimer);
        streamRenderTimer = null;
        if (streamRenderRaf !== null) {
          cancelAnimationFrame(streamRenderRaf);
          streamRenderRaf = null;
        }
        streamRenderRaf = requestAnimationFrame(renderStreamMessage);
      }
      return;
    }

    if (firstQueuedAt === 0) {
      firstQueuedAt = Date.now();
    }

    streamRenderTimer = window.setTimeout(() => {
      streamRenderTimer = null;
      streamRenderRaf = requestAnimationFrame(renderStreamMessage);
    }, STREAM_RENDER_INTERVAL_MS);
  };

  const flushStreamRender = () => {
    clearScheduledStreamRender();
    renderStreamMessage();
  };

  const streamDeltaChunk = async (chunk: string, isThought: boolean) => {
    streamState = applyStreamEventToState(streamState, {
      type: isThought ? "thought_delta" : "text_delta",
      text: chunk,
    });

    scheduleStreamRender();
  };

  const SSE_READ_TIMEOUT_DESKTOP_MS = 180_000;
  const SSE_READ_TIMEOUT_WEB_MS = 45_000;
  const SSE_MAX_TOTAL_DURATION_MS = 900_000;

  const responseData = (await consumeAgentChatSse(agentResponse as SseResponseLike, {
    onThoughtDelta: async (delta: string) => {
      await streamDeltaChunk(delta, true);
    },
    onTextDelta: async (delta: string) => {
      await streamDeltaChunk(delta, false);
    },
    onToolCall: async (payload: AnyRecord) => {
      streamState = applyStreamEventToState(streamState, {
        type: "tool_call",
        payload,
      });
      scheduleStreamRender();
    },
    onToolResult: async (payload: AnyRecord) => {
      streamState = applyStreamEventToState(streamState, {
        type: "tool_result",
        payload,
      });
      scheduleStreamRender();

      if (resolvePendingConfirmationStatus(payload) === "pending_confirmation") {
        flushStreamRender();
        const confirmation = buildPendingConfirmationFromToolResult(payload);
        if (!confirmation) {
          return undefined;
        }

        return {
          stopStreaming: true,
          payload: {
            success: true,
            requiresConfirmation: true,
            pendingConfirmations: [confirmation],
            response: streamState.answerText,
            toolCalls: [],
            executedToolResults: [],
            suspendedTools: [],
          },
        };
      }
    },
  }, {
    readTimeoutMs: isTauri() ? SSE_READ_TIMEOUT_DESKTOP_MS : SSE_READ_TIMEOUT_WEB_MS,
    maxTotalDurationMs: SSE_MAX_TOTAL_DURATION_MS,
  })) as AnyRecord;

  if (Array.isArray(responseData?.executedToolResults)) {
    responseData.executedToolResults = responseData.executedToolResults.map(
      (tool: AnyRecord) => ({
        ...tool,
        status: toToolStatus(tool?.status || COMPLETED_TOOL_STATUS),
      }),
    );
  }

  if (
    responseData?.streamRecovery !== "timeout-recovered" &&
    responseData?.streamRecovery !== "partial-recovered"
  ) {
    if (responseData?.streamTimeout === true) {
      responseData.streamRecovery = "timeout-recovered";
    } else if (
      responseData?.streamEndedWithoutDone === true &&
      hasRecoverableStreamData(responseData, streamState)
    ) {
      responseData.streamRecovery = "partial-recovered";
    }
  }

  flushStreamRender();
  streamFinalized = true;
  clearScheduledStreamRender();
  return responseData;
};
