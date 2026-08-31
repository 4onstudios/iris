import {
  normalizeToolName,
  toToolStatus,
  upsertToolProgress,
} from "./toolProgress";
import {
  COMPLETED_TOOL_STATUS,
  PENDING_TOOL_STATUS,
  type AnyRecord,
  type ChatToolResult,
} from "./core";
import type { ContentPart, ThoughtContentPart, ToolCallContentPart } from "./chatMessagePayload";
import {
  filterRawToolCallTranscriptDelta,
  filterRawToolCallXmlDelta,
} from "./toolCallText";

export type StreamReducerState = {
  answerText: string;
  thoughtText: string;
  thoughtSteps?: string[];
  streamedToolResults: ChatToolResult[];
  toolCallXmlBuffer?: string;
  insideToolCallXml?: boolean;
  toolCallTranscriptBuffer?: string;
  insideAgentStatusText?: boolean;
  agentStatusStarCount?: number;
};

export const normalizeAgentThoughtText = (rawThoughtText: string): string[] =>
  rawThoughtText
    .replace(/\r\n/g, "\n")
    .replace(/\*{4,}/g, "\n")
    .split(/\n+/)
    .flatMap((line) => line.match(/[^.!?]+(?:[.!?]+|$)/g) || [line])
    .map((part) => part.trim().replace(/^\*\*|\*\*$/g, "").trim())
    .filter((part) => part.length > 0);

export const splitStreamingThoughtText = (rawThoughtText: string): string[] => {
  if (typeof rawThoughtText !== "string" || rawThoughtText.trim().length === 0) {
    return [];
  }

  return normalizeAgentThoughtText(rawThoughtText);
};

export const createInitialStreamReducerState = (): StreamReducerState => ({
  answerText: "",
  thoughtText: "",
  thoughtSteps: [],
  streamedToolResults: [],
  toolCallXmlBuffer: "",
  insideToolCallXml: false,
  toolCallTranscriptBuffer: "",
  insideAgentStatusText: false,
  agentStatusStarCount: 0,
});

const filterAgentStatusText = (
  answerText: string,
  incomingText: string,
  insideStatus: boolean,
  pendingStars: number,
): { answerText: string; insideStatus: boolean; pendingStars: number } => {
  if (!insideStatus) {
    const candidate = `${answerText}${incomingText}`;
    const markerIndex = candidate.indexOf("****");
    if (markerIndex < 0) {
      return { answerText: candidate, insideStatus: false, pendingStars: 0 };
    }

    const lineStart = candidate.lastIndexOf("\n", markerIndex - 1) + 1;
    answerText = candidate.slice(0, lineStart);
    incomingText = candidate.slice(markerIndex + 4);
    insideStatus = true;
  }

  let starCount = pendingStars;
  for (let index = 0; index < incomingText.length; index += 1) {
    const character = incomingText[index];
    if (character === "*") {
      starCount += 1;
      continue;
    }

    if (starCount === 2) {
      return {
        answerText: `${answerText}${character}${incomingText.slice(index + 1)}`,
        insideStatus: false,
        pendingStars: 0,
      };
    }
    starCount = 0;
  }

  if (starCount === 2) {
    return { answerText, insideStatus: false, pendingStars: 0 };
  }
  return { answerText, insideStatus: true, pendingStars: starCount };
};

// Memoizes the thought split per reducer state object so repeated renders of
// the same state (e.g. schedule + flush) never re-split the full text.
const memoizedThoughtSteps = new WeakMap<StreamReducerState, string[]>();

// Same ChatToolResult object → same ToolCallContentPart object (stable reference across text tokens).
const toolResultToContentPart = new WeakMap<ChatToolResult, ToolCallContentPart>();

const toCachedToolCallPart = (tr: ChatToolResult): ToolCallContentPart => {
  const existing = toolResultToContentPart.get(tr);
  if (existing) return existing;
  const part: ToolCallContentPart = {
    kind: "tool_call",
    tool: normalizeToolName(tr.tool ?? tr.name),
    name: tr.name,
    args: (tr.args ?? {}) as Record<string, unknown>,
    status: toToolStatus(tr.status),
    result: (tr.result ?? null) as Record<string, unknown> | null,
  };
  toolResultToContentPart.set(tr, part);
  return part;
};

const getThoughtStepsForState = (state: StreamReducerState): string[] => {
  if (Array.isArray(state.thoughtSteps)) {
    return state.thoughtSteps;
  }

  const cached = memoizedThoughtSteps.get(state);
  if (cached !== undefined) {
    return cached;
  }

  const steps = splitStreamingThoughtText(state.thoughtText);
  memoizedThoughtSteps.set(state, steps);
  return steps;
};

// Some models (e.g. GLM, Qwen-style) leak tool invocations as raw XML in text deltas.
const TOOL_CALL_XML_RE = /<tool_call>[\s\S]*?(?:<\/tool_call>|$)/g;
const stripRawToolCallXml = (text: string): string => {
  const stripped = text.replace(TOOL_CALL_XML_RE, "");
  // Only trim leading whitespace when something was removed to avoid stripping intentional spaces.
  return stripped.length < text.length ? stripped.trimStart() : stripped;
};

export const applyStreamEventToState = (
  state: StreamReducerState,
  event:
    | { type: "thought_delta"; text: string }
    | { type: "text_delta"; text: string }
    | { type: "tool_call"; payload: AnyRecord }
    | { type: "tool_result"; payload: AnyRecord },
): StreamReducerState => {
  if (event.type === "thought_delta") {
    return {
      ...state,
      thoughtText: `${state.thoughtText}${event.text}`,
      // Splitting the accumulated thought text on every delta is O(n²) across
      // a stream. Defer the split to render time (applyStreamStateToMessageList),
      // which runs at most once per scheduled render tick.
      thoughtSteps: undefined,
    };
  }

  if (event.type === "text_delta") {
    const xmlFiltered = filterRawToolCallXmlDelta(event.text, {
      buffer: state.toolCallXmlBuffer ?? "",
      insideToolCall: state.insideToolCallXml ?? false,
    });
    const filtered = filterRawToolCallTranscriptDelta(xmlFiltered.text, {
      buffer: state.toolCallTranscriptBuffer ?? "",
    });
    const clean = xmlFiltered.strippedToolCall || filtered.strippedToolCall
      ? filtered.text.trimStart()
      : filtered.text;
    const statusFiltered = filterAgentStatusText(
      state.answerText,
      clean,
      state.insideAgentStatusText ?? false,
      state.agentStatusStarCount ?? 0,
    );
    return {
      ...state,
      answerText: statusFiltered.answerText,
      toolCallXmlBuffer: xmlFiltered.buffer,
      insideToolCallXml: xmlFiltered.insideToolCall,
      toolCallTranscriptBuffer: filtered.buffer,
      insideAgentStatusText: statusFiltered.insideStatus,
      agentStatusStarCount: statusFiltered.pendingStars,
    };
  }

  if (event.type === "tool_call") {
    return {
      ...state,
      answerText: "",
      streamedToolResults: upsertToolProgress(state.streamedToolResults, {
        tool: normalizeToolName(event.payload?.name),
        name: normalizeToolName(event.payload?.name),
        args: (event.payload?.args as AnyRecord) || {},
        status: toToolStatus(event.payload?.status || PENDING_TOOL_STATUS),
        result: {
          success: undefined,
          toolCallId:
            typeof event.payload?.toolCallId === "string"
              ? event.payload.toolCallId
              : undefined,
        },
      }),
    };
  }

  const resultPayload =
    event.payload?.result && typeof event.payload.result === "object"
      ? event.payload.result
      : event.payload?.result !== undefined
        ? { value: event.payload.result }
        : {};

  const nestedStatus =
    typeof (resultPayload as AnyRecord)?.status === "string"
      ? (resultPayload as AnyRecord).status
      : typeof (resultPayload as AnyRecord)?.value?.status === "string"
        ? (resultPayload as AnyRecord).value.status
        : undefined;

  return {
    ...state,
    streamedToolResults: upsertToolProgress(state.streamedToolResults, {
      tool: normalizeToolName(event.payload?.name),
      name: normalizeToolName(event.payload?.name),
      args: (event.payload?.args as AnyRecord) || {},
      status: toToolStatus(event.payload?.status || nestedStatus || COMPLETED_TOOL_STATUS),
      result: {
        ...resultPayload,
        toolCallId:
          typeof event.payload?.toolCallId === "string"
            ? event.payload.toolCallId
            : undefined,
      },
    }),
  };
};

export const applyStreamStateToMessageList = (
  prev: AnyRecord[],
  state: StreamReducerState,
  assistantMessageId?: string,
): AnyRecord[] => {
  const lastIndex = prev.length - 1;
  const assistantIndex = assistantMessageId
    ? prev[lastIndex]?.id === assistantMessageId
      ? lastIndex
      : prev.findIndex((message) => message.id === assistantMessageId)
    : lastIndex;
  if (assistantIndex < 0 || prev[assistantIndex].isUserSubmitted) {
    return prev;
  }

  // Never resurrect a finalized message: once completion patches have run,
  // any late/stray stream render must not flip the message back to streaming.
  if (prev[assistantIndex].isComplete === true) {
    return prev;
  }

  const nextThoughtSteps = getThoughtStepsForState(state);
  const previous = prev[assistantIndex];

  const thoughtStepsUnchanged =
    (previous.thoughtSteps || []).length === nextThoughtSteps.length &&
    (previous.thoughtSteps || []).every((step: string, index: number) => step === nextThoughtSteps[index]);

  if (
    previous.message === state.answerText &&
    thoughtStepsUnchanged &&
    previous.toolResults === state.streamedToolResults &&
    previous.isLoading === true &&
    previous.isStreaming === true &&
    previous.isComplete === false
  ) {
    return prev;
  }

  const updated = [...prev];

  // Build content parts with stable references where possible.
  // toCachedToolCallPart uses a WeakMap so the same ChatToolResult object always
  // yields the same ToolCallContentPart object — AgentTimeline's React.memo can
  // then bail out during text-only streaming updates.
  const prevContent: ContentPart[] = Array.isArray(previous.content) ? previous.content : [];
  const prevThoughtPart = prevContent.find((c): c is ThoughtContentPart => c.kind === "thought");
  const thoughtPart: ThoughtContentPart | undefined =
    nextThoughtSteps.length === 0
      ? undefined
      : prevThoughtPart &&
          prevThoughtPart.steps.length === nextThoughtSteps.length &&
          prevThoughtPart.steps.every((s, i) => s === nextThoughtSteps[i])
        ? prevThoughtPart
        : { kind: "thought", steps: nextThoughtSteps };

  const nextContent: ContentPart[] = [
    ...(thoughtPart ? [thoughtPart] : []),
    ...state.streamedToolResults.map(toCachedToolCallPart),
    ...(state.answerText ? [{ kind: "text" as const, content: state.answerText }] : []),
  ];

  updated[assistantIndex] = {
    ...previous,
    content: nextContent,
    message: state.answerText,
    thoughtSteps: nextThoughtSteps,
    toolResults: state.streamedToolResults,
    isComplete: false,
    isLoading: true,
    isStreaming: true,
  };

  return updated;
};
