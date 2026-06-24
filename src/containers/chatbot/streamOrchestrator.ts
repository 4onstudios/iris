import type { Dispatch, SetStateAction } from "react";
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

  const STREAM_RENDER_INTERVAL_MS = 80;
  const STREAM_RENDER_MAX_LATENCY_MS = 200;

  const renderStreamMessage = () => {
    streamRenderTimer = null;
    streamRenderRaf = null;
    firstQueuedAt = 0;
    setMessages((prev) =>
      applyStreamStateToMessageList(prev as AnyRecord[], streamState) as T[],
    );
  };

  const scheduleStreamRender = () => {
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
    if (streamRenderTimer !== null) {
      window.clearTimeout(streamRenderTimer);
      streamRenderTimer = null;
    }
    if (streamRenderRaf !== null) {
      cancelAnimationFrame(streamRenderRaf);
      streamRenderRaf = null;
    }
    renderStreamMessage();
  };

  const streamDeltaChunk = async (chunk: string, isThought: boolean) => {
    streamState = applyStreamEventToState(streamState, {
      type: isThought ? "thought_delta" : "text_delta",
      text: chunk,
    });

    scheduleStreamRender();
  };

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
    },
  })) as AnyRecord;

  if (Array.isArray(responseData?.executedToolResults)) {
    responseData.executedToolResults = responseData.executedToolResults.map(
      (tool: AnyRecord) => ({
        ...tool,
        status: toToolStatus(tool?.status || COMPLETED_TOOL_STATUS),
      }),
    );
  }

  flushStreamRender();
  return responseData;
};
