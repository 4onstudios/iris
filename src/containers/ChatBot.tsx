import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import {
  AuiProvider,
  ExternalThread,
  MessageByIndexProvider,
  ThreadPrimitive,
  type ExternalThreadMessage,
  useAui,
} from "@assistant-ui/react";

import withAuth from "../auth/withAuth";
import TextField from "./TextField";
import ChatMessage, {
  globalOpenedDiffs,
  type ChatTurn,
  type ChatTurnState,
  type ChatTimelineEvent,
} from "./ChatMessage";
import { CommandConfirmationMessage } from "../components/CommandConfirmation";

import ModelSelector, { getModelContextWindow } from "../components/ModelSelector";
import AgentSelector from "../components/AgentSelector";
import CliDotsSpinner from "../components/CliDotsSpinner";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { ContextStore } from "../agent/utils/contextStore";

import {
  Send,
  Close,
  Folder,
  PlusCircle,
  TrashBin,
  Refresh,
  ChevronRight,
  DiffCollapse,
  Maximize,
  Minimize,
} from "../components/icons";
import TodoPanel, {
  type TodoPanelItem,
  type TodoPanelStatus,
} from "../components/chat/TodoPanel";
import WelcomeBackdrop from "../components/WelcomeBackdrop";
import { ICON_SIZE } from "../library/iconSizes";

import "../styles/ChatBot.css";
import { isTauri, dialog } from "../library/tauri";
import { resolveApiUrl, agentHeaders } from "../library/agentApi";
import { eventBus, Events } from "../library/eventBus";
import { openDiffTab, clearAllDiffs } from "../library/diff";
import {
  createChatSessionStore,
  createHttpChatSessionRemoteAdapter,
  type ChatSessionSummary,
  type StoredChatMessage,
} from "../library/chatSessionStore";
import { resolveChatSessionStorageScope } from "../library/airisConfig";
import {
  type TimelineState,
} from "../library/chatEditingTimeline";
import {
  createChatEditingSession,
  type FileEntryLifecycleState,
  type ChatEditingComposerState,
} from "../library/chatEditingSession";
import {
  isFileMutationDiffPayload,
  type ChatEditingModifiedDocumentEntry,
} from "../library/chatEditingModifiedDocumentEntry";
import {
  registerChatTimelineEditorActions,
} from "../library/chatEditingEditorActions";
import {
  applyEditLifecycleTransition,
  createEditLifecycleModel,
  deriveEditLifecycleModel,
  type EditLifecycleModel,
  type EditLifecycleState,
} from "../library/chatEditLifecycle";
import { useSkillsPreferences } from "../hooks/useSkillsPreferences";
import { knowledgeGraph } from "../library/knowledgeGraph";
import {
  normalizeToolName,
  toToolStatus,
  toToolTimelinePresentation,
} from "./chat/toolProgress";
import type { AnyRecord } from "./chat/core";
import {
  getContextFileId,
  isExcludedContextEntry,
} from "./chat/contextFiles";
import {
  estimateContextEntryTokens,
  getContextEntryKind,
  getContextPreviewSource,
  stripContextPreviewFields,
} from "./chat/contextEntry";
import {
  applySessionResultToView,
  openChatSessionAction,
  createChatSessionAction,
  deleteChatSessionAction,
  clearActiveChatAction,
} from "./chat/sessionActions";
import {
  cancelDanglingConfirmationMessages,
  invalidateActiveConfirmationFlow,
  resetQueuedPrompts,
} from "./chat/commandConfirmationFlow";
import {
  type PendingKeepUndoResumeState,
  handleComposerKeepAllAction,
  handleComposerUndoAllAction,
  handleComposerUndoFileAction,
} from "./chat/editLifecycleActions";
import {
  handleChatFileResolvedPayload,
  handleChatHunkResolvedPayload,
} from "./chat/editEventHandlers";
import {
  waitForKeepUndoNavigationAndResume as waitForKeepUndoNavigationAndResumeAction,
} from "./chat/keepUndoResume";
import {
  STREAMING_SCROLL_UNLOCK_GRACE_PX,
  isAtBottomPosition,
  shouldKeepScrollLockDuringStreamingDrift,
} from "./chat/scrollLock";
import { useApprovalModeMenu } from "./chat/useApprovalModeMenu";
import { usePendingConfirmationRegistry } from "./chat/usePendingConfirmationRegistry";
import { useChatConversationController } from "./chat/useChatConversationController";
import {
  DEFAULT_ACP_AGENT_ID,
  agents as acpAgents,
} from "../agent/acpAgentConfig";
import { groupSessionsByRecency } from "./chat/sessionRecency";
import type { ChatMessagePayload } from "./chat/chatMessagePayload";
// Only enable verbose logging in development mode
const isDevelopment = process.env.NODE_ENV !== "production";

const getSessionContextFilesStorageKey = (sessionId: string) =>
  `iris_chat_session_context_files_v1:${sessionId}`;

const getSessionContextStoreStorageKey = (sessionId: string) =>
  `iris_chat_session_context_store_v1:${sessionId}`;

const SELECTED_ACP_AGENT_STORAGE_KEY = "iris_chat_selected_acp_agent_v1";

const inferImageMimeTypeFromFileName = (name?: string): string | null => {
  if (typeof name !== "string" || name.trim().length === 0) {
    return null;
  }

  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".ico")) return "image/x-icon";
  if (lower.endsWith(".avif")) return "image/avif";
  return null;
};

const clearSessionContextStorage = (sessionId: string | null) => {
  if (!sessionId || typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(getSessionContextFilesStorageKey(sessionId));
  window.localStorage.removeItem(getSessionContextStoreStorageKey(sessionId));
};

function formatRelativeTime(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  const minute = 60;
  const hour = minute * 60;
  const day = hour * 24;
  const week = day * 7;
  const month = day * 30;
  const year = day * 365;

  if (seconds < minute) {
    return "just now";
  }
  if (seconds < hour) {
    const value = Math.floor(seconds / minute);
    return `${value} min${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < day) {
    const value = Math.floor(seconds / hour);
    return `${value} hr${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < week) {
    const value = Math.floor(seconds / day);
    return `${value} day${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < month) {
    const value = Math.floor(seconds / week);
    return `${value} wk${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < year) {
    const value = Math.floor(seconds / month);
    return `${value} mo${value === 1 ? "" : "s"} ago`;
  }
  const value = Math.floor(seconds / year);
  return `${value} yr${value === 1 ? "" : "s"} ago`;
}

const getLocalDayBoundaryKey = (timestamp: number = Date.now()): string => {
  const value = new Date(timestamp);
  return `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
};

const getMsUntilNextLocalMidnight = (timestamp: number = Date.now()): number => {
  const now = new Date(timestamp);
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    80,
  );

  return Math.max(80, nextMidnight.getTime() - now.getTime());
};

const normalizeRestoredChatMessages = (entries: AnyRecord[]): AnyRecord[] =>
  entries.map((entry) => {
    if (
      entry?.type !== "command_confirmation" ||
      typeof entry.onApprove === "function" ||
      typeof entry.onSkip === "function"
    ) {
      return entry;
    }

    return {
      ...entry,
      type: undefined,
      command: undefined,
      onApprove: undefined,
      onSkip: undefined,
      onAlwaysAllow: undefined,
      message: "Command confirmation expired after reopening this chat.",
      isLoading: false,
      isStreaming: false,
      isComplete: true,
      waitingForUserInput: false,
    };
  });

type FileChange = ChatEditingModifiedDocumentEntry;

type RenderedChatMessageCacheEntry = {
  payloadRef: ChatMessagePayload;
  isLastMessage: boolean;
  element: React.ReactElement;
};

type TodoPanelState = {
  sessionId: string;
  items: TodoPanelItem[];
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  failed: number;
};

type AssistantThreadVirtualizedMessagesProps = {
  messagesVirtuosoRef: React.MutableRefObject<VirtuosoHandle | null>;
  virtuosoComponents: React.ComponentProps<typeof Virtuoso>["components"];
  assistantUiMessageIds: readonly string[];
  renderChatMessageByAssistantUiId: (assistantMessageId: string) => React.ReactNode;
  onAtBottomStateChange: (atBottom: boolean) => void;
  reserveTurnStartSpace: boolean;
};

const AssistantThreadVirtualizedMessages = ({
  messagesVirtuosoRef,
  virtuosoComponents,
  assistantUiMessageIds,
  renderChatMessageByAssistantUiId,
  onAtBottomStateChange,
  reserveTurnStartSpace,
}: AssistantThreadVirtualizedMessagesProps) => {
  const components = useMemo(
    () => ({
      ...virtuosoComponents,
      Footer: () =>
        reserveTurnStartSpace ? (
          <div className="chatbot-turn-start-scroll-space" aria-hidden="true" />
        ) : null,
    }),
    [reserveTurnStartSpace, virtuosoComponents],
  );

  return (
    <Virtuoso
      ref={messagesVirtuosoRef}
      style={{ height: "100%", width: "100%" }}
      totalCount={assistantUiMessageIds.length}
      components={components}
      defaultItemHeight={220}
      increaseViewportBy={{ top: 560, bottom: 860 }}
      computeItemKey={(index) => assistantUiMessageIds[index] || `msg-${index}`}
      itemContent={(index) => {
        const assistantMessageId = assistantUiMessageIds[index];
        if (!assistantMessageId) {
          return null;
        }
        return renderChatMessageByAssistantUiId(assistantMessageId);
      }}
      atBottomStateChange={onAtBottomStateChange}
    />
  );
};

const RENDERED_MESSAGE_CACHE_MAX_ENTRIES = 300;

const mapStatusToTurnState = (
  isLoading?: boolean,
  isStreaming?: boolean,
  isComplete?: boolean,
  explicitStatus?: string,
): ChatTurnState => {
  const normalized = typeof explicitStatus === "string" ? explicitStatus.toLowerCase() : "";
  if (normalized === "failed" || normalized === "error") {
    return "failed";
  }
  if (normalized === "aborted" || normalized === "cancelled") {
    return "aborted";
  }
  if (isComplete) {
    return "complete";
  }
  // Terminator guard: if a payload is still marked loading but streaming has
  // already stopped, don't keep the turn in active streaming visuals.
  if (isLoading && isStreaming !== false) {
    return "streaming";
  }
  return "pending";
};

const toTimelineEventStatus = (
  status: unknown,
  hasResult: boolean,
  isTurnStreaming: boolean,
): "pending" | "running" | "done" | "failed" => {
  const normalized = toToolStatus(status);
  if (normalized === "failed" || normalized === "error") {
    return "failed";
  }

  // Terminator guard: once a turn is no longer streaming, coerce non-terminal
  // tool statuses to done so the timeline cannot spin forever.
  if (!isTurnStreaming) {
    return "done";
  }

  if (
    normalized === "pending" ||
    normalized === "running" ||
    normalized === "in_progress" ||
    normalized === "queued"
  ) {
    return "running";
  }
  if (hasResult) {
    return "done";
  }
  return "pending";
};

export const toolDetailFromArgs = (
  name: string,
  args: AnyRecord | undefined,
): string | undefined => {
  const filePath =
    (typeof args?.filePath === "string" && args.filePath) ||
    (typeof args?.path === "string" && args.path) ||
    (typeof args?.dirPath === "string" && args.dirPath) ||
    "";

  if (
    name === "runTerminalCommand" ||
    name === "run_in_terminal" ||
    name === "executeCommand" ||
    name === "execute_command"
  ) {
    if (typeof args?.command === "string" && args.command.length > 0) {
      return args.command;
    }
    if (typeof args?.action === "string" && typeof args?.target === "string") {
      return `${args.action} ${args.target}`;
    }
    return undefined;
  }

  if (filePath) {
    const base = filePath.split("/").pop() || filePath;
    if (
      (name === "readFile" || name === "read_file" || name === "mastra_workspace_read_file") &&
      typeof args?.startLine === "number" &&
      typeof args?.endLine === "number"
    ) {
      return `${base}, lines ${args.startLine} to ${args.endLine}`;
    }
    return base;
  }

  if (typeof args?.query === "string") {
    return args.query;
  }

  return undefined;
};

const toolDiffStat = (
  kind: ChatTimelineEvent["kind"],
  rawResult: unknown,
): { diffAdded?: number; diffRemoved?: number } => {
  if (kind !== "edit" && kind !== "create" && kind !== "diff") {
    return {};
  }

  const resolvedResult = getToolResultValue(rawResult);
  const diffText = typeof resolvedResult.diff === "string" ? resolvedResult.diff : "";

  const added =
    typeof resolvedResult.linesAdded === "number"
      ? resolvedResult.linesAdded
      : diffText
        ? (diffText.match(/^\+(?!\+)/gm) || []).length
        : undefined;
  const removed =
    typeof resolvedResult.linesRemoved === "number"
      ? resolvedResult.linesRemoved
      : diffText
        ? (diffText.match(/^-(?!-)/gm) || []).length
        : undefined;

  if (typeof added !== "number" && typeof removed !== "number") {
    return {};
  }

  return { diffAdded: added ?? 0, diffRemoved: removed ?? 0 };
};

// Cache timeline events per toolResults array identity so AgentTimeline
// (already React.memo'd) stays stable during text-only streaming updates.
const timelineEventsCache = new WeakMap<object, ChatTimelineEvent[]>();
const EMPTY_TIMELINE_EVENTS: readonly ChatTimelineEvent[] = [];

const buildTurnFromMessage = (messagePayload: ChatMessagePayload): ChatTurn => {
  const role: ChatTurn["role"] = messagePayload.isUserSubmitted
    ? "user"
    : messagePayload.type === "command_confirmation"
      ? "system"
      : "assistant";

  const state = mapStatusToTurnState(
    messagePayload.isLoading,
    messagePayload.isStreaming,
    messagePayload.isComplete,
    messagePayload.status,
  );

  const timelineEvents: ChatTimelineEvent[] = (() => {
    const toolResults = messagePayload.toolResults;
    if (!toolResults || toolResults.length === 0) {
      return EMPTY_TIMELINE_EVENTS as ChatTimelineEvent[];
    }
    const cached = timelineEventsCache.get(toolResults);
    if (cached) return cached;
    const built = toolResults.map(
      (toolResult, index) => {
      const toolName = normalizeToolName(toolResult.name || toolResult.tool);
      const timelineMeta = toToolTimelinePresentation(toolName);
      const kind = timelineMeta.kind;
      return {
        id: `${messagePayload.id || "turn"}-tool-${index}-${toolName}`,
        kind,
        label: timelineMeta.label,
        detail: toolDetailFromArgs(toolName, toolResult.args),
        ...toolDiffStat(kind, toolResult.result),
        status: toTimelineEventStatus(
          toolResult.status,
          Boolean(toolResult.result),
          state === "streaming",
        ),
      };
    });
    timelineEventsCache.set(toolResults, built);
    return built;
  })();

  return {
    id:
      messagePayload.id ||
      `turn-${role}-${(messagePayload.toolResults || []).length}-${
        (messagePayload.message || "").slice(0, 32).replace(/\s+/g, "-") || "empty"
      }`,
    role,
    state,
    request:
      role === "user"
        ? {
            message: messagePayload.message,
            files: Array.isArray(messagePayload.contextAttachments)
              ? messagePayload.contextAttachments
              : undefined,
          }
        : undefined,
    response:
      role !== "user"
        ? {
            raw: messagePayload.message,
            stream: state === "streaming" ? messagePayload.message : undefined,
            final: state === "complete" ? messagePayload.message : undefined,
          }
        : undefined,
    timeline:
      timelineEvents.length > 0 || (messagePayload.thoughtSteps && messagePayload.thoughtSteps.length > 0)
        ? {
            events: timelineEvents,
            thinking: Array.isArray(messagePayload.thoughtSteps) ? messagePayload.thoughtSteps : [],
          }
        : undefined,
  };
};

const getAssistantUiMessageId = (messagePayload: ChatMessagePayload, index: number): string =>
  messagePayload.id || `msg-${index}`;

const getAssistantUiMessageSignature = (messagePayload: ChatMessagePayload): string => {
  const contentText = typeof messagePayload.message === "string" ? messagePayload.message : "";
  const thoughtText = Array.isArray(messagePayload.thoughtSteps)
    ? messagePayload.thoughtSteps.join("\n")
    : "";
  const contextAttachmentSignature = Array.isArray(messagePayload.contextAttachments)
    ? messagePayload.contextAttachments
        .map((entry) => {
          const kind = typeof entry.kind === "string" ? entry.kind : "";
          const id = typeof entry.id === "string" ? entry.id : "";
          const name = typeof entry.name === "string" ? entry.name : "";
          const path = typeof entry.path === "string" ? entry.path : "";
          return `${kind}:${id}:${name}:${path}`;
        })
        .join("|")
    : "";
  return [
    messagePayload.isUserSubmitted ? "user" : "assistant",
    contentText,
    thoughtText,
    contextAttachmentSignature,
    messagePayload.isLoading ? "1" : "0",
    messagePayload.isStreaming === false ? "0" : "1",
    messagePayload.isComplete ? "1" : "0",
    typeof messagePayload.status === "string" ? messagePayload.status : "",
  ].join("|");
};

const toAssistantUiThreadMessage = ({
  messagePayload,
  id,
  createdAt,
}: {
  messagePayload: ChatMessagePayload;
  id: string;
  createdAt: Date;
}): ExternalThreadMessage => {
  const contentText = typeof messagePayload.message === "string" ? messagePayload.message : "";
  const reasoningParts = Array.isArray(messagePayload.thoughtSteps)
    ? messagePayload.thoughtSteps
        .filter((step): step is string => typeof step === "string" && step.trim().length > 0)
        .map((step) => ({
          type: "reasoning" as const,
          text: step.trim(),
          parentId: `${id}-reasoning`,
        }))
    : [];

  if (messagePayload.isUserSubmitted) {
    return {
      id,
      role: "user" as const,
      content: [{ type: "text" as const, text: contentText }],
      attachments: [],
      createdAt,
      metadata: {
        custom: {},
      },
    };
  }

  const assistantStatus =
    messagePayload.isLoading && messagePayload.isStreaming !== false && !messagePayload.isComplete
      ? ({ type: "running" } as const)
      : ({ type: "complete", reason: "stop" } as const);

  return {
    id,
    role: "assistant" as const,
    content: [
      ...reasoningParts,
      ...(contentText ? [{ type: "text" as const, text: contentText }] : []),
    ],
    status: assistantStatus,
    createdAt,
    metadata: {
      unstable_state: null,
      unstable_annotations: [],
      unstable_data: [],
      steps: [],
      custom: {},
    },
  };
};


type SlashCommandDescriptor = {
  name: string;
  description: string;
  executeImmediately: boolean;
  kind: "builtin" | "shell";
  aliases: string[];
};

type ChatBotProps = {
  auth: AnyRecord;
  isExpanded: boolean;
  isFullscreen?: boolean;
  terminalRef?: any;
  onOpenTerminal?: () => void;
  onHide?: () => void;
  onToggleFullscreen?: () => void;
};

/**
 * Wait for a condition to be true with timeout
 * @param {Function} condition - Function that returns true when ready
 * @param {number} timeout - Maximum time to wait in ms
 * @param {number} interval - Polling interval in ms
 * @returns {Promise<boolean>} - Resolves to true if condition met, false if timeout
 */
// URL resolution and auth headers are provided by ../library/agentApi


const getToolResultValue = (rawResult: any): AnyRecord => {
  if (!rawResult || typeof rawResult !== "object") {
    return {};
  }

  if (rawResult.value && typeof rawResult.value === "object") {
    return rawResult.value;
  }

  return rawResult;
};

const normalizeTodoStatus = (value: unknown): TodoPanelStatus => {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (normalized === "completed") {
    return "completed";
  }
  if (normalized === "in-progress" || normalized === "in_progress" || normalized === "running") {
    return "in-progress";
  }
  if (normalized === "failed" || normalized === "error") {
    return "failed";
  }
  return "pending";
};

const MASTRA_TASK_TOOL_NAMES = new Set([
  "task_write",
  "task_update",
  "task_complete",
  "task_check",
]);

const LEGACY_TODO_MANAGER_TOOL_NAMES = new Set([
  "todomanager",
  "todo_manager",
]);

const extractTodoPanelState = (messages: ChatMessagePayload[]): TodoPanelState | null => {
  type SessionAccumulator = {
    sessionId: string;
    items: Map<string, TodoPanelItem>;
    lastTouched: number;
  };

  const sessions = new Map<string, SessionAccumulator>();
  let currentSessionHint: string | null = null;

  const getSession = (sessionId: string): SessionAccumulator => {
    const existing = sessions.get(sessionId);
    if (existing) {
      return existing;
    }
    const created: SessionAccumulator = {
      sessionId,
      items: new Map<string, TodoPanelItem>(),
      lastTouched: -1,
    };
    sessions.set(sessionId, created);
    return created;
  };

  const upsertLegacyTodo = (
    session: SessionAccumulator,
    todoValue: AnyRecord,
    fallbackUpdatedAt: number,
  ) => {
    const title = typeof todoValue?.title === "string" ? todoValue.title.trim() : "";
    if (!title) {
      return;
    }

    const id =
      typeof todoValue?.id === "string" && todoValue.id.trim().length > 0
        ? todoValue.id.trim()
        : title;
    const existing = session.items.get(id);

    session.items.set(id, {
      id,
      title,
      description:
        typeof todoValue?.description === "string"
          ? todoValue.description
          : existing?.description,
      priority:
        typeof todoValue?.priority === "string"
          ? todoValue.priority
          : existing?.priority,
      status: normalizeTodoStatus(todoValue?.status ?? existing?.status),
      updatedAt:
        typeof todoValue?.updatedAt === "number" && Number.isFinite(todoValue.updatedAt)
          ? todoValue.updatedAt
          : existing?.updatedAt ?? fallbackUpdatedAt,
    });
  };

  messages.forEach((messagePayload, messageIndex) => {
    const toolResults = Array.isArray(messagePayload.toolResults)
      ? messagePayload.toolResults
      : [];
    toolResults.forEach((toolResult, toolIndex) => {
      const toolName = normalizeToolName(toolResult?.name || toolResult?.tool);
      const normalizedToolName = toolName.toLowerCase();
      const result = getToolResultValue(toolResult?.result);
      const isMastraTaskResult =
        MASTRA_TASK_TOOL_NAMES.has(normalizedToolName) && Array.isArray(result?.tasks);
      const isLegacyTodoManager = LEGACY_TODO_MANAGER_TOOL_NAMES.has(normalizedToolName);

      if (!isMastraTaskResult && !isLegacyTodoManager) {
        return;
      }

      if (isMastraTaskResult) {
        const session = getSession("mastra_tasks");
        session.lastTouched = messageIndex * 1000 + toolIndex;
        session.items = new Map(
          result.tasks.flatMap((taskValue: AnyRecord, taskIndex: number) => {
            const title =
              typeof taskValue?.content === "string" ? taskValue.content.trim() : "";
            if (!title) {
              return [];
            }

            const id =
              typeof taskValue?.id === "string" && taskValue.id.trim().length > 0
                ? taskValue.id.trim()
                : title;
            return [[
              id,
              {
                id,
                title,
                description:
                  typeof taskValue?.activeForm === "string"
                    ? taskValue.activeForm
                    : undefined,
                status: normalizeTodoStatus(taskValue?.status),
                updatedAt: messageIndex * 1000 + toolIndex * 100 + taskIndex,
              } satisfies TodoPanelItem,
            ]];
          }),
        );
        return;
      }

      const args =
        toolResult?.args && typeof toolResult.args === "object" ? toolResult.args : {};

      const resultSessionId =
        typeof result?.sessionId === "string" && result.sessionId.trim().length > 0
          ? result.sessionId.trim()
          : "";
      const argsSessionId =
        typeof args?.sessionId === "string" && args.sessionId.trim().length > 0
          ? args.sessionId.trim()
          : "";
      const sessionId = resultSessionId || argsSessionId || currentSessionHint || "todo_default";
      if (resultSessionId) {
        currentSessionHint = resultSessionId;
      } else if (argsSessionId) {
        currentSessionHint = argsSessionId;
      }

      const session = getSession(sessionId);
      session.lastTouched = messageIndex * 1000 + toolIndex;

      const action =
        typeof args?.action === "string" && args.action.trim().length > 0
          ? args.action.trim().toLowerCase()
          : "";

      if (Array.isArray(result?.todos)) {
        const nextItems = new Map<string, TodoPanelItem>();
        result.todos.forEach((todoValue: AnyRecord, todoIndex: number) => {
          const title = typeof todoValue?.title === "string" ? todoValue.title.trim() : "";
          if (!title) {
            return;
          }

          const id =
            typeof todoValue?.id === "string" && todoValue.id.trim().length > 0
              ? todoValue.id.trim()
              : title;

          nextItems.set(id, {
            id,
            title,
            description:
              typeof todoValue?.description === "string"
                ? todoValue.description
                : undefined,
            priority:
              typeof todoValue?.priority === "string"
                ? todoValue.priority
                : undefined,
            status: normalizeTodoStatus(todoValue?.status),
            updatedAt:
              typeof todoValue?.updatedAt === "number" && Number.isFinite(todoValue.updatedAt)
                ? todoValue.updatedAt
                : messageIndex * 1000 + toolIndex * 100 + todoIndex,
          });
        });
        session.items = nextItems;
      }

      if (result?.todo && typeof result.todo === "object") {
        upsertLegacyTodo(session, result.todo, messageIndex * 1000 + toolIndex);
      }

      if (action === "remove") {
        const title = typeof args?.title === "string" ? args.title.trim() : "";
        if (title) {
          for (const [id, item] of session.items.entries()) {
            if (item.title === title || id === title) {
              session.items.delete(id);
            }
          }
        }
      }

      if (action === "complete") {
        const title = typeof args?.title === "string" ? args.title.trim() : "";
        if (title) {
          for (const [id, item] of session.items.entries()) {
            if (item.title === title || id === title) {
              session.items.set(id, {
                ...item,
                status: "completed",
                updatedAt: messageIndex * 1000 + toolIndex,
              });
            }
          }
        }
      }
    });
  });

  if (sessions.size === 0) {
    return null;
  }

  const sortedSessions = [...sessions.values()].sort((a, b) => b.lastTouched - a.lastTouched);
  const active = sortedSessions[0];
  if (!active || active.items.size === 0) {
    return null;
  }

  const statusRank: Record<TodoPanelStatus, number> = {
    "in-progress": 0,
    pending: 1,
    failed: 2,
    completed: 3,
  };

  const items = [...active.items.values()].sort((a, b) => {
    const rankDiff = statusRank[a.status] - statusRank[b.status];
    if (rankDiff !== 0) {
      return rankDiff;
    }
    return b.updatedAt - a.updatedAt;
  });

  const counts = items.reduce(
    (acc, item) => {
      if (item.status === "completed") {
        acc.completed += 1;
      } else if (item.status === "in-progress") {
        acc.inProgress += 1;
      } else if (item.status === "failed") {
        acc.failed += 1;
      } else {
        acc.pending += 1;
      }
      return acc;
    },
    { pending: 0, inProgress: 0, completed: 0, failed: 0 },
  );

  return {
    sessionId: active.sessionId,
    items,
    total: items.length,
    ...counts,
  };
};

const hashString = (str: string): string => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
};

// Parse a context-window label like "400K" or "1M" into an absolute token count.
const parseContextWindowTokens = (label: string): number => {
  const match = /([\d.]+)\s*([KMkm]?)/.exec((label ?? "").trim());
  if (!match) {
    return 0;
  }
  const value = parseFloat(match[1]);
  if (!Number.isFinite(value)) {
    return 0;
  }
  const unit = match[2].toUpperCase();
  const multiplier = unit === "M" ? 1_000_000 : unit === "K" ? 1_000 : 1;
  return Math.round(value * multiplier);
};

// Rough token estimate (~4 chars per token) for the current conversation.
const estimateConversationTokens = (msgs: ChatMessagePayload[]): number => {
  let chars = 0;
  for (const msg of msgs) {
    if (typeof msg.message === "string") {
      chars += msg.message.length;
    }
    if (Array.isArray(msg.thoughtSteps)) {
      for (const step of msg.thoughtSteps) {
        chars += typeof step === "string" ? step.length : 0;
      }
    }
    if (Array.isArray(msg.toolResults)) {
      for (const toolResult of msg.toolResults) {
        try {
          chars += JSON.stringify(toolResult ?? "").length;
        } catch {
          // Ignore values that cannot be serialized.
        }
      }
    }
  }
  return Math.ceil(chars / 4);
};

const ACTIVE_CONTEXT_MESSAGE_LIMIT = 12;
const ACTIVE_CONTEXT_MESSAGE_TOKEN_LIMIT = 1200;
const CONTEXT_FILE_COMPRESSION_TRIGGER_RATIO = 0.72;
const CONTEXT_FILE_COMPRESSION_TARGET_RATIO = 0.58;

const estimateActiveConversationTokens = (
  msgs: ChatMessagePayload[],
): number => {
  return msgs.slice(-ACTIVE_CONTEXT_MESSAGE_LIMIT).reduce((total, message) => {
    const messageTokens = estimateConversationTokens([message]);
    return total + Math.min(messageTokens, ACTIVE_CONTEXT_MESSAGE_TOKEN_LIMIT);
  }, 0);
};

const estimateEffectiveContextTokens = ({
  messages,
  files,
  contextWindowTokens,
}: {
  messages: ChatMessagePayload[];
  files: AnyRecord[];
  contextWindowTokens: number;
}): number => {
  let totalTokens = estimateActiveConversationTokens(messages);
  const fileTokens = files.map((file) => estimateContextEntryTokens(file));
  totalTokens += fileTokens.reduce((sum, tokens) => sum + tokens, 0);

  if (
    contextWindowTokens > 0 &&
    totalTokens / contextWindowTokens >= CONTEXT_FILE_COMPRESSION_TRIGGER_RATIO
  ) {
    const compressibleTokens = files.reduce((sum, file, index) => {
      const hasTextContent =
        typeof file?.content === "string" && file.content.length > 0;
      return sum + (hasTextContent ? fileTokens[index] : 0);
    }, 0);
    const targetTokens = Math.floor(
      contextWindowTokens * CONTEXT_FILE_COMPRESSION_TARGET_RATIO,
    );
    totalTokens = Math.max(
      targetTokens,
      totalTokens - Math.floor(compressibleTokens * 0.9),
    );
  }

  return totalTokens;
};

const buildQuestionKnowledgeGraphContext = ({
  question,
  anchorId,
  relatedFiles,
}: {
  question: string;
  anchorId?: string;
  relatedFiles: string[];
}): Array<{ id: string; preview: string }> => {
  const normalizedQuestion = (question || "").trim();
  if (!normalizedQuestion || normalizedQuestion.length < 8) {
    return [];
  }

  try {
    const kgContext = knowledgeGraph.queryByQuestion({
      question: normalizedQuestion,
      anchorId,
      relatedFiles,
      maxDepth: 2,
      maxTokens: 1500,
    });

    if (!kgContext.nodes || kgContext.nodes.length === 0) {
      return [];
    }

    const matchedTerms = kgContext.retrieval?.matchedTerms || [];
    const anchorNodeIds = kgContext.retrieval?.anchorNodeIds || [];
    const relevanceScore =
      anchorNodeIds.length * 3 +
      Math.min(matchedTerms.length, 8) +
      Math.min(kgContext.nodes.length, 5);

    const isHighConfidence =
      relevanceScore >= 7 &&
      (anchorNodeIds.length >= 1 || matchedTerms.length >= 3) &&
      kgContext.nodes.length >= 2;

    if (!isHighConfidence) {
      return [];
    }

    const anchorNames = anchorNodeIds
      .map((nodeId) => knowledgeGraph.nodes.get(nodeId)?.metadata?.name || nodeId)
      .slice(0, 5)
      .join(", ");

    const headerPreview = [
      `question=${normalizedQuestion.slice(0, 140)}`,
      `terms=${matchedTerms.slice(0, 8).join(", ") || "none"}`,
      `anchors=${anchorNames || "none"}`,
      `nodes=${kgContext.nodes.length}`,
      `tokens=${kgContext.tokenCount}`,
      `score=${relevanceScore}`,
    ].join(" | ");

    const excerpt = kgContext.contextText
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1000);

    return [
      {
        id: "knowledge_graph_question",
        preview: headerPreview,
      },
      {
        id: "knowledge_graph_context",
        preview: excerpt,
      },
    ];
  } catch (error) {
    console.warn("Failed to build question-aware KG context:", error);
    return [];
  }
};

const ChatBot = ({
  auth,
  isExpanded,
  isFullscreen = false,
  terminalRef,
  onOpenTerminal,
  onHide,
  onToggleFullscreen,
}: ChatBotProps) => {
  const { workspaceRoot, currentFile } = useWorkspace();

  // Keep a ref to currentFile so callbacks that only need the path/content
  // don't get recreated on every cursor movement (which changes the object
  // reference and cascades re-renders through the entire chat).
  const currentFileRef = useRef(currentFile);
  useEffect(() => {
    currentFileRef.current = currentFile;
  }, [currentFile]);
  const { skills: allSkills, loading: skillsLoading } = useSkillsPreferences();

  // Context store instance (persists across renders and accumulates knowledge)
  const contextStoreRef = useRef<ContextStore | null>(null);
  const chatSessionStoreRef = useRef<ReturnType<typeof createChatSessionStore> | null>(
    null,
  );
  const chatEditingSessionRef = useRef(createChatEditingSession());
  const appliedTimelineEditKeysRef = useRef(new Set<string>());
  const pendingKeepUndoResumeRef = useRef<PendingKeepUndoResumeState | null>(null);

  const [messages, setMessages] = useState<ChatMessagePayload[]>([]);
  const assistantThreadCacheRef = useRef<
    Map<string, { signature: string; message: ExternalThreadMessage }>
  >(new Map());
  const assistantThreadCreatedAtRef = useRef<Map<string, Date>>(new Map());
  const messagesRef = useRef<ChatMessagePayload[]>([]);
  messagesRef.current = messages;
  const [activeChatSessionId, setActiveChatSessionId] = useState<string | null>(
    null,
  );
  const [chatSessionSummaries, setChatSessionSummaries] = useState<
    ChatSessionSummary[]
  >([]);
  const [selectedChatSessionId, setSelectedChatSessionId] = useState<string | null>(
    null,
  );
  const [isChatSessionReady, setIsChatSessionReady] = useState(false);
  const [isSessionListView, setIsSessionListView] = useState(true);
  const [isSessionTransitioning, setIsSessionTransitioning] = useState(false);
  const sessionTransitionDepthRef = useRef(0);
  const beginSessionTransition = useCallback(() => {
    sessionTransitionDepthRef.current += 1;
    setIsSessionTransitioning(true);

    let ended = false;
    return () => {
      if (ended) {
        return;
      }
      ended = true;
      sessionTransitionDepthRef.current = Math.max(
        0,
        sessionTransitionDepthRef.current - 1,
      );
      if (sessionTransitionDepthRef.current === 0) {
        setIsSessionTransitioning(false);
      }
    };
  }, []);

  const loadSessionContextFiles = useCallback((sessionId: string | null): AnyRecord[] => {
    if (!sessionId || typeof window === "undefined") {
      return [];
    }

    try {
      const raw = window.localStorage.getItem(
        getSessionContextFilesStorageKey(sessionId),
      );
      if (!raw) {
        return [];
      }

      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }

      return parsed
        .filter((entry) => !isExcludedContextEntry(entry))
        .map((entry) => stripContextPreviewFields(entry));
    } catch {
      return [];
    }
  }, []);

  const [selectedModel, setSelectedModel] = useState("openrouter/openai/gpt-5.3-codex");
  const [selectedAgentId, setSelectedAgentId] = useState(() => {
    if (typeof window === "undefined") {
      return DEFAULT_ACP_AGENT_ID;
    }

    const stored = window.localStorage.getItem(SELECTED_ACP_AGENT_STORAGE_KEY);
    return acpAgents.some((agent) => agent.id === stored)
      ? stored || DEFAULT_ACP_AGENT_ID
      : DEFAULT_ACP_AGENT_ID;
  });
  const [filesInContext, setFilesInContext] = useState<AnyRecord[]>([]);
  const [terminalContextEnabled, setTerminalContextEnabled] = useState(true);
  const selectedModelContextWindow = getModelContextWindow(selectedModel);
  const selectedAgent = useMemo(
    () => acpAgents.find((agent) => agent.id === selectedAgentId) || acpAgents[0],
    [selectedAgentId],
  );
  const handleAgentChange = useCallback((agentId: string) => {
    const nextAgentId = acpAgents.some((agent) => agent.id === agentId)
      ? agentId
      : DEFAULT_ACP_AGENT_ID;
    setSelectedAgentId(nextAgentId);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SELECTED_ACP_AGENT_STORAGE_KEY, nextAgentId);
    }
  }, []);
  const contextUsageRatio = useMemo(() => {
    const totalTokens = parseContextWindowTokens(selectedModelContextWindow);
    if (!totalTokens) {
      return 0;
    }
    const usedTokens = estimateEffectiveContextTokens({
      messages,
      files: filesInContext,
      contextWindowTokens: totalTokens,
    });
    return Math.min(usedTokens / totalTokens, 1);
  }, [messages, filesInContext, selectedModelContextWindow]);
  const contextUsagePercent = Math.round(contextUsageRatio * 100);
  const isContextWarning = contextUsageRatio >= 0.7 && contextUsageRatio < 0.9;
  const isContextFull = contextUsageRatio >= 0.9;
  const [currentFileChanges, setCurrentFileChanges] = useState<FileChange[]>([]);
  const [fileEntryStates, setFileEntryStates] = useState<
    Record<string, FileEntryLifecycleState>
  >({});
  const [editLifecycleModel, setEditLifecycleModel] = useState<EditLifecycleModel>(
    createEditLifecycleModel(),
  );
  const [isComposerEditListExpanded, setIsComposerEditListExpanded] =
    useState(true);
  const [composerValue, setComposerValue] = useState("");
  const [slashCommands, setSlashCommands] = useState<SlashCommandDescriptor[] | null>(null);
  const [activeSlashSuggestionIndex, setActiveSlashSuggestionIndex] = useState(0);
  const renderedMessageCacheRef = useRef<Map<string, RenderedChatMessageCacheEntry>>(
    new Map(),
  );
  const filesInContextRef = useRef(filesInContext);
  const previousMessageCountRef = useRef(0);
  const shouldUseVirtualizedMessages = process.env.NODE_ENV !== "test";
  const messagesVirtuosoRef = useRef<VirtuosoHandle | null>(null);
  const messagesScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const footerRelayoutRafRef = useRef<number | null>(null);
  const scrollUnlockRafRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollReleaseRafRef = useRef<number | null>(null);
  const programmaticScrollTimeoutRef = useRef<number | null>(null);
  const suppressAutoScrollRef = useRef(false);
  const lastFooterHeightRef = useRef<number>(0);
  const scrollLockRef = useRef(true);
  const isGeneratingRef = useRef(false);
  const pendingScrollToLatestRef = useRef(false);
  const pendingScrollToLatestBehaviorRef = useRef<ScrollBehavior>("auto");
  const pendingScrollToLatestAlignRef = useRef<"start" | "end">("end");
  const pendingScrollToLatestLockRef = useRef(true);
  const pendingScrollToLatestWaitForAssistantRef = useRef(false);
  const pendingScrollToLatestTargetRef = useRef<"last" | "last-user">("last");
  const userScrollIntentRef = useRef<"none" | "up" | "down">("none");
  const userScrollIntentTimeoutRef = useRef<number | null>(null);
  const pendingTurnStartBottomFollowRef = useRef(false);
  const [reserveTurnStartSpace, setReserveTurnStartSpace] = useState(false);
  const [showScrollToLatestButton, setShowScrollToLatestButton] = useState(false);
  const requestScrollToLatest = useCallback((options?: {
    behavior?: ScrollBehavior;
    align?: "start" | "end";
    lock?: boolean;
    waitForAssistant?: boolean;
    target?: "last" | "last-user";
  }) => {
    const behavior = options?.behavior ?? "auto";
    const align = options?.align ?? "end";
    const lock = options?.lock ?? true;
    const waitForAssistant = options?.waitForAssistant ?? false;
    const target = options?.target ?? "last";

    pendingScrollToLatestBehaviorRef.current = behavior;
    pendingScrollToLatestAlignRef.current = align;
    pendingScrollToLatestLockRef.current = lock;
    pendingScrollToLatestWaitForAssistantRef.current = waitForAssistant;
    pendingScrollToLatestTargetRef.current = target;
    pendingScrollToLatestRef.current = true;
  }, []);
  const setScrollFollowLocked = useCallback((locked: boolean) => {
    scrollLockRef.current = locked;
    setShowScrollToLatestButton((prev) => {
      const next = !locked;
      return prev === next ? prev : next;
    });
  }, []);

  const revokeTrackedBlobUrl = useCallback((value: unknown) => {
    if (typeof value !== "string" || !value.startsWith("blob:")) {
      return;
    }

    URL.revokeObjectURL(value);

    if (typeof window !== "undefined" && window.blobUrls) {
      window.blobUrls.delete(value);
    }
  }, []);

  const revokeTrackedContextEntryUrls = useCallback(
    (entry: AnyRecord | null | undefined) => {
      revokeTrackedBlobUrl(entry?.path);
      revokeTrackedBlobUrl(entry?.previewUrl);
    },
    [revokeTrackedBlobUrl],
  );

  const stripPreviewOnlyFieldsFromContextFiles = useCallback(
    (entries: AnyRecord[]) => entries.map((entry) => stripContextPreviewFields(entry)),
    [],
  );

  const consumeContextEntries = useCallback(
    (entryIds: string[]) => {
      if (!Array.isArray(entryIds) || entryIds.length === 0) {
        return;
      }

      const idSet = new Set(entryIds);
      setFilesInContext((prev) => {
        const next: AnyRecord[] = [];
        for (const entry of prev) {
          if (idSet.has(getContextFileId(entry))) {
            revokeTrackedContextEntryUrls(entry);
            continue;
          }
          next.push(entry);
        }
        return next;
      });
    },
    [revokeTrackedContextEntryUrls],
  );

  const activeAlwaysAllowConfirmation = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index--) {
      const messagePayload = messages[index];
      if (
        messagePayload?.type === "command_confirmation" &&
        typeof messagePayload.command === "string" &&
        typeof messagePayload.onApprove === "function" &&
        typeof messagePayload.onSkip === "function" &&
        typeof messagePayload.onAlwaysAllow === "function"
      ) {
        return {
          command: messagePayload.command,
          onAlwaysAllow: messagePayload.onAlwaysAllow,
        };
      }
    }

    return null;
  }, [messages]);

  const {
    approvalMode,
    isApprovalMenuOpen,
    setIsApprovalMenuOpen,
    approvalMenuRef,
    approvalMenuButtonRef,
    approvalOptionRefs,
    approvalMenuIdsRef,
    visibleApprovalModes,
    handleApprovalModeChange,
    handleApprovalMenuAlwaysAllow,
    handleApprovalOptionKeyDown,
    handleApprovalAlwaysAllowKeyDown,
    approvalAlwaysAllowKey,
  } = useApprovalModeMenu({
    isTauriMode: isTauri(),
    activeAlwaysAllowConfirmation,
  });

  const {
    filterUnseen: filterUnseenConfirmations,
    markPending: markConfirmationPending,
    markResolved: markConfirmationResolved,
    markResolvedFromKeys,
    clearPendingFromKeys,
  } = usePendingConfirmationRegistry();

  const enabledSkillIds = useMemo(
    () =>
      !skillsLoading && allSkills.length > 0
        ? allSkills.filter((skill) => skill.enabled).map((skill) => skill.id)
        : undefined,
    [allSkills, skillsLoading],
  );

  const pendingCommandConfirmationRef = useRef(false);

  const {
    isGenerating,
    queuedPrompts,
    activeQueuedPromptIndex,
    setQueuedPrompts,
    setActiveQueuedPromptIndex,
    onSendMessage,
    onStopGeneration,
    handleQueuedPromptSelect,
    handleQueuedPromptRemove,
    confirmationFlowActiveRef,
    invalidatedConfirmationFlowTokensRef,
    confirmationFlowExecutingRef,
    notifyConfirmationFlowChanged,
    isConfirmationFlowActive,
  } = useChatConversationController({
    auth,
    chatSessionId: activeChatSessionId,
    selectedModel,
    selectedAgentId,
    workspaceRoot,
    filesInContext,
    terminalContextEnabled,
    setMessages,
    messagesRef,
    contextStoreRef,
    pendingKeepUndoResumeRef,
    scrollLockRef,
    currentFile,
    enabledSkillIds,
    terminalRef,
    onOpenTerminal,
    approvalMode,
    filterUnseenConfirmations,
    markConfirmationPending,
    markResolvedFromKeys,
    clearPendingFromKeys,
    pendingCommandConfirmationRef,
    buildQuestionKnowledgeContext: buildQuestionKnowledgeGraphContext,
    setComposerValue,
    consumeContextEntries,
  });
  isGeneratingRef.current = isGenerating;
  const showContextSpinner = isGenerating && filesInContext.length > 0;
  const assistantThreadMessages = useMemo(() => {
    const previousCache = assistantThreadCacheRef.current;
    const createdAtCache = assistantThreadCreatedAtRef.current;
    const nextCache = new Map<string, { signature: string; message: ExternalThreadMessage }>();
    const activeIds = new Set<string>();

    const mapped = messages.map((messagePayload, index) => {
      const id = getAssistantUiMessageId(messagePayload, index);
      const signature = getAssistantUiMessageSignature(messagePayload);
      activeIds.add(id);

      const cached = previousCache.get(id);
      if (cached && cached.signature === signature) {
        nextCache.set(id, cached);
        return cached.message;
      }

      const createdAt = createdAtCache.get(id) || new Date();
      createdAtCache.set(id, createdAt);

      const message = toAssistantUiThreadMessage({
        messagePayload,
        id,
        createdAt,
      });

      nextCache.set(id, { signature, message });
      return message;
    });

    for (const id of createdAtCache.keys()) {
      if (!activeIds.has(id)) {
        createdAtCache.delete(id);
      }
    }

    assistantThreadCacheRef.current = nextCache;
    return mapped;
  }, [messages]);
  // Track message count via ref so virtuosoComponents can read it without depending on it.
  const assistantThreadMessageCountRef = useRef(0);
  assistantThreadMessageCountRef.current = assistantThreadMessages.length;
  const assistantUiAui = useAui({
    thread: ExternalThread({
      messages: assistantThreadMessages,
      isRunning: isGenerating,
      isSendDisabled: isSessionTransitioning,
    }),
  });

  const hasActiveAssistantSession = useMemo(() => {
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage || lastMessage.isUserSubmitted === true) {
      return false;
    }

    return (
      lastMessage.isStreaming === true ||
      lastMessage.isLoading === true ||
      lastMessage.isComplete !== true
    );
  }, [messages]);

  const composerSessionActive = isGenerating || hasActiveAssistantSession;

  const activeRunningCommand = useMemo(() => {
    const lastMessage = messages[messages.length - 1];
    if (
      !lastMessage ||
      lastMessage.isUserSubmitted === true ||
      lastMessage.isComplete === true ||
      (lastMessage.isLoading !== true && lastMessage.isStreaming !== true) ||
      typeof lastMessage.command !== "string"
    ) {
      return null;
    }

    const command = lastMessage.command.trim();
    return command.length > 0 ? command : null;
  }, [messages]);

  const activeCommandConfirmation = useMemo(() => {
    let latestUserMessageIndex = -1;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.isUserSubmitted === true) {
        latestUserMessageIndex = index;
        break;
      }
    }

    for (let index = messages.length - 1; index > latestUserMessageIndex; index -= 1) {
      const messagePayload = messages[index];
      if (
        messagePayload?.type !== "command_confirmation" ||
        typeof messagePayload.command !== "string" ||
        typeof messagePayload.onApprove !== "function" ||
        typeof messagePayload.onSkip !== "function"
      ) {
        continue;
      }

      return {
        command: messagePayload.command,
        onApprove:
          typeof messagePayload.onApprove === "function"
            ? messagePayload.onApprove
            : async () => undefined,
        onSkip:
          typeof messagePayload.onSkip === "function"
            ? messagePayload.onSkip
            : () => undefined,
        onAlwaysAllow:
          typeof messagePayload.onAlwaysAllow === "function"
            ? messagePayload.onAlwaysAllow
            : undefined,
        description:
          typeof messagePayload.description === "string"
            ? messagePayload.description
            : undefined,
        pendingCount:
          typeof messagePayload.pendingCount === "number"
            ? messagePayload.pendingCount
            : undefined,
        mode:
          messagePayload.confirmationMode === "question"
            ? ("question" as const)
            : ("command" as const),
      } as const;
    }

    return null;
  }, [messages]);
  pendingCommandConfirmationRef.current = Boolean(activeCommandConfirmation);

  // isConfirmationFlowActive comes straight from useChatConversationController,
  // which is the single place that derives it from confirmationFlowVersion
  // (see isConfirmationFlowGuardActive in commandConfirmationFlow.ts).
  // Recomputing `Boolean(confirmationFlowActiveRef.current)` again here (or
  // in any other effect/memo) would risk silently going stale wherever that
  // duplicate's own dependency array doesn't include the version counter —
  // exactly the bug this consolidation exists to prevent.

  const sendMessageIfAllowed = useCallback(
    (value: string, isRegeneration?: boolean) => {
      if (
        sessionTransitionDepthRef.current > 0 ||
        activeCommandConfirmation ||
        activeRunningCommand ||
        isConfirmationFlowActive
      ) {
        return;
      }

      onSendMessage(value, isRegeneration);
    },
    [activeCommandConfirmation, activeRunningCommand, isConfirmationFlowActive, onSendMessage],
  );

  const handleForceEndSession = useCallback(() => {
    onStopGeneration();
    resetQueuedPrompts(setQueuedPrompts, setActiveQueuedPromptIndex);
    // Force-ending abandons any in-flight confirmation execution/continuation.
    // This invalidates the flow's token so its execution/continuation, if
    // still in flight, sees it no longer owns the guard and skips resuming
    // or overwriting this abort. The guard itself is only released right
    // away if nothing is actually executing; otherwise it stays in place
    // (see invalidateActiveConfirmationFlow) until onStopGeneration's abort
    // above causes that execution to settle, so a new turn can never
    // overlap with a still-running approved command.
    invalidateActiveConfirmationFlow(
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      notifyConfirmationFlowChanged,
    );
    cancelDanglingConfirmationMessages(
      setMessages,
      "⚠️ Cancelled: active session ended.",
      markConfirmationResolved,
    );

    setMessages((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i >= 0; i -= 1) {
        const message = next[i];
        if (message.isUserSubmitted === true) {
          continue;
        }

        if (
          message.isComplete === true &&
          message.isLoading !== true &&
          message.isStreaming !== true
        ) {
          return prev;
        }

        next[i] = {
          ...message,
          isLoading: false,
          isStreaming: false,
          isComplete: true,
          status:
            typeof message.status === "string" && message.status.trim().length > 0
              ? message.status.trim()
              : "aborted",
        };
        return next;
      }

      return prev;
    });
  }, [
    confirmationFlowActiveRef,
    confirmationFlowExecutingRef,
    invalidatedConfirmationFlowTokensRef,
    markConfirmationResolved,
    notifyConfirmationFlowChanged,
    onStopGeneration,
    setActiveQueuedPromptIndex,
    setMessages,
    setQueuedPrompts,
  ]);

  const applyComposerState = useCallback((state: ChatEditingComposerState) => {
    setCurrentFileChanges(state.changes);
    setFileEntryStates(state.fileEntryStates);
    setEditLifecycleModel(
      deriveEditLifecycleModel({
        hasPendingEdits: state.changes.length > 0,
        hasAcceptedAction: state.areChangesAccepted,
        hasDiscardedAction: false,
        pendingCount: state.changes.length,
      }),
    );
  }, []);

  const restoreTimelineState = useCallback(
    (timelineState?: TimelineState) => {
      chatEditingSessionRef.current.restoreTimelineState(timelineState);
    },
    [],
  );

  const recordTimelineToolEdits = useCallback(
    (requestId: string, changes: FileChange[]) => {
      if (!requestId || !Array.isArray(changes) || changes.length === 0) {
        return;
      }

      chatEditingSessionRef.current.recordToolEdits(requestId, changes);
    },
    [],
  );

  const syncComposerFromTimeline = useCallback(() => {
    applyComposerState(chatEditingSessionRef.current.syncComposerStateFromTimeline());
  }, [applyComposerState]);

  const restoreFromSnapshot = useCallback(
    (requestId: string, stopId?: string) => {
      const restored = chatEditingSessionRef.current.restoreFromSnapshot(
        requestId,
        stopId,
      );
      if (!restored) {
        return false;
      }
      syncComposerFromTimeline();
      return true;
    },
    [syncComposerFromTimeline],
  );

  useEffect(() => {
    let disposed = false;

    const remoteAdapter = createHttpChatSessionRemoteAdapter({
      resolveSessionUrl: (sessionId) =>
        resolveApiUrl(`/api/agent/chat-sessions/${encodeURIComponent(sessionId)}`),
      getHeaders: () => agentHeaders(),
    });

    const bootstrapSessions = async () => {
      try {
        const storageScope = await resolveChatSessionStorageScope(workspaceRoot);
        const store = createChatSessionStore({ remoteAdapter, storageScope });
        chatSessionStoreRef.current = store;

        const boot = await store.bootstrap();
        if (disposed) {
          return;
        }

        setActiveChatSessionId(boot.activeSessionId);
        setSelectedChatSessionId(boot.activeSessionId);
        setChatSessionSummaries(boot.sessions);
        setIsSessionListView(true);
        setFilesInContext(loadSessionContextFiles(boot.activeSessionId));
        if (Array.isArray(boot.messages) && boot.messages.length > 0) {
          requestScrollToLatest();
        }
        setMessages(
          normalizeRestoredChatMessages(boot.messages as AnyRecord[]) as ChatMessagePayload[],
        );
        restoreTimelineState(boot.timelineState);
      } catch (error) {
        console.error("Failed to bootstrap chat sessions:", error);
        restoreTimelineState(undefined);
      } finally {
        if (!disposed) {
          setIsChatSessionReady(true);
        }
      }
    };

    void bootstrapSessions();

    return () => {
      disposed = true;
    };
  }, [
    loadSessionContextFiles,
    requestScrollToLatest,
    restoreTimelineState,
    workspaceRoot,
  ]);

  useEffect(() => {
    return registerChatTimelineEditorActions({
      session: chatEditingSessionRef.current,
      applyComposerState,
    });
  }, [applyComposerState]);

  const getClientSlashCommandsEnabled = useCallback((): boolean => {
    try {
      const savedEnableSlashCommands = localStorage.getItem(
        "settings.enableSlashCommands",
      );
      if (savedEnableSlashCommands === null) {
        return true;
      }
      return Boolean(JSON.parse(savedEnableSlashCommands));
    } catch {
      return true;
    }
  }, []);

  useEffect(() => {
    if (slashCommands !== null) {
      return;
    }

    const clientEnabled = getClientSlashCommandsEnabled();
    if (!clientEnabled) {
      setSlashCommands([]);
      return;
    }

    let cancelled = false;

    const loadSlashCommands = async () => {
      try {
        const response = await fetch(
          resolveApiUrl("/api/agent/slash-commands?enableSlashCommands=true"),
          {
            headers: agentHeaders(),
          },
        );
        const payload = await response.json().catch(() => ({}));

        if (cancelled) {
          return;
        }

        if (response.ok && payload?.success === true && payload?.enabled === true) {
          setSlashCommands(Array.isArray(payload.commands) ? payload.commands : []);
          return;
        }

        setSlashCommands([]);
      } catch (error) {
        if (!cancelled) {
          console.warn("Failed to load slash command metadata", error);
          setSlashCommands([]);
        }
      }
    };

    void loadSlashCommands();

    return () => {
      cancelled = true;
    };
  }, [getClientSlashCommandsEnabled, slashCommands]);
  // Collect file changes from the latest assistant message for footer panel
  useEffect(() => {
    const lastMessage = messages[messages.length - 1];

    // Reset on new user message - check explicitly for user-submitted messages
    // User messages have isUserSubmitted: true, assistant messages have isUserSubmitted: false
    if (lastMessage && lastMessage.isUserSubmitted === true) {
      // Reset on new user message
      setCurrentFileChanges([]);
      setFileEntryStates({});
      setEditLifecycleModel(createEditLifecycleModel());
      setIsComposerEditListExpanded(true);
      return;
    }

    // Only process assistant messages with tool results
    if (
      lastMessage &&
      lastMessage.isUserSubmitted === false &&
      lastMessage?.toolResults
    ) {
      console.log("[DIFF-TRACE] assistant tool results received", {
        messageId: lastMessage.id,
        count: lastMessage.toolResults.length,
      });
      const fileChangesMap = new Map<string, FileChange>();
      lastMessage.toolResults.forEach(({ result, name, tool }: AnyRecord) => {
        const resolvedResult = getToolResultValue(result);
        if (!isFileMutationDiffPayload(resolvedResult)) {
          console.warn("[DIFF-TRACE] tool result rejected as diff payload", {
            tool: name || tool,
            keys: Object.keys(resolvedResult),
            hasSuccess: resolvedResult.success === true,
            filePath: typeof resolvedResult.filePath === "string",
            hasContents:
              typeof resolvedResult.oldContent === "string" &&
              typeof resolvedResult.newContent === "string",
            hasDiff: typeof resolvedResult.diff === "string" && resolvedResult.diff.length > 0,
          });
          return;
        }

        const filePath = resolvedResult.filePath;
        const diff = resolvedResult.diff;
        const oldContent = resolvedResult.oldContent;
        const newContent = resolvedResult.newContent;

        const existing = fileChangesMap.get(filePath);
        fileChangesMap.set(filePath, {
          filePath,
          diff,
          linesAdded: resolvedResult.linesAdded,
          linesRemoved: resolvedResult.linesRemoved,
          oldContent:
            existing?.oldContent !== undefined
              ? existing.oldContent
              : oldContent,
          newContent,
          fileExisted:
            existing?.fileExisted === false
              ? false
              : resolvedResult.fileExisted !== false,
        });
      });

      const changes = Array.from(fileChangesMap.values());
      if (changes.length > 0) {
        console.log("[DIFF-TRACE] mutation payload accepted", {
          files: changes.map((change) => change.filePath),
          count: changes.length,
        });
        setFileEntryStates((prev) => {
          const next = { ...prev };
          changes.forEach((change) => {
            next[change.filePath] = "modified";
          });
          return next;
        });

        const requestId =
          typeof lastMessage.id === "string" && lastMessage.id.length > 0
            ? lastMessage.id
            : `assistant-${messages.length - 1}`;
        const changeFingerprint = changes
          .map((change) => `${change.filePath}:${hashString(change.diff || "")}`)
          .sort()
          .join("|");
        const timelineEditKey = `${requestId}:${changeFingerprint}`;

        if (!appliedTimelineEditKeysRef.current.has(timelineEditKey)) {
          recordTimelineToolEdits(requestId, changes);
          appliedTimelineEditKeysRef.current.add(timelineEditKey);
        }

        changes.forEach((change) => {
          const diffKey = `${change.filePath}-${hashString(change.diff || "")}`;
          if (!globalOpenedDiffs.has(diffKey)) {
            console.log("[DIFF-TRACE] dispatching openDiffTab", {
              filePath: change.filePath,
              diffLength: change.diff.length,
              diffKey,
            });
            openDiffTab({
              filePath: change.filePath,
              diffContent: change.diff,
              linesAdded: change.linesAdded,
              linesRemoved: change.linesRemoved,
              originalContent: change.oldContent || "",
              modifiedContent: change.newContent || "",
              defaultContent:
                typeof currentFile?.content === "string" &&
                currentFile.path === change.filePath
                  ? currentFile.content
                  : undefined,
              fileExisted: change.fileExisted !== false,
              diffKey,
            });
          } else {
            console.warn("[DIFF-TRACE] openDiffTab skipped as duplicate", {
              filePath: change.filePath,
              diffKey,
            });
          }
        });

        setCurrentFileChanges(changes);
        setEditLifecycleModel((prev) =>
          applyEditLifecycleTransition(prev, {
            type: "pending-edits",
            pendingCount: changes.length,
          }),
        ); // CRITICAL: Reset when new changes arrive
        setIsComposerEditListExpanded(true);
      }
    }
  }, [messages, recordTimelineToolEdits]);

  // Save conversation history to localStorage whenever messages change (like VS Code)
  useEffect(() => {
    if (!isChatSessionReady || !activeChatSessionId || !chatSessionStoreRef.current) {
      return;
    }

    try {
      // Persist only stable message state; tool execution results are transient.
      const messagesToSave = messages
        .filter((m) => {
          if (m.isLoading) return false;
          if (m.isTemporary) return false;
          return true;
        })
        .map((m) => {
          const rest = { ...m } as AnyRecord;
          delete rest.toolResults;
          return rest;
        });

      void chatSessionStoreRef.current
        .persistSession(activeChatSessionId, messagesToSave as StoredChatMessage[], {
          timelineState: chatEditingSessionRef.current.getTimelineStateForPersistence(),
        })
        .then((result) => {
          setChatSessionSummaries(result.sessions);
        })
        .catch((error) => {
          console.error("Failed to persist chat session:", error);
        });
    } catch (error) {
      console.error("Failed to save conversation history:", error);
    }
  }, [messages, activeChatSessionId, isChatSessionReady]);

  // Initialize context store on mount
  useEffect(() => {
    if (!contextStoreRef.current) {
      contextStoreRef.current = new ContextStore();
      console.log("📦 ContextStore initialized");
    }
  }, []);

  // Restore per-session context store whenever the active session changes.
  useEffect(() => {
    if (!isChatSessionReady || !activeChatSessionId) {
      return;
    }

    contextStoreRef.current = new ContextStore();

    try {
      const savedContext = localStorage.getItem(
        getSessionContextStoreStorageKey(activeChatSessionId),
      );
      if (savedContext) {
        const parsed = JSON.parse(savedContext);
        contextStoreRef.current.import(parsed);
      }
    } catch (error) {
      console.error("Failed to restore session context store:", error);
    }
  }, [activeChatSessionId, isChatSessionReady]);

  // Save context store to per-session localStorage whenever messages change.
  useEffect(() => {
    if (!activeChatSessionId || !contextStoreRef.current) {
      return;
    }

    if (contextStoreRef.current.size() > 0) {
      try {
        const exported = contextStoreRef.current.export();
        localStorage.setItem(
          getSessionContextStoreStorageKey(activeChatSessionId),
          JSON.stringify(exported),
        );
      } catch (error) {
        console.error("Failed to save session context store:", error);
      }
    }
  }, [activeChatSessionId, messages]);

  // Persist per-session context files so each chat session keeps independent context.
  useEffect(() => {
    if (!isChatSessionReady || !activeChatSessionId) {
      return;
    }

    try {
      const filtered = stripPreviewOnlyFieldsFromContextFiles(
        filesInContext.filter((entry) => !isExcludedContextEntry(entry)),
      );
      localStorage.setItem(
        getSessionContextFilesStorageKey(activeChatSessionId),
        JSON.stringify(filtered),
      );
    } catch (error) {
      console.error("Failed to persist session context files:", error);
    }
  }, [activeChatSessionId, filesInContext, isChatSessionReady, stripPreviewOnlyFieldsFromContextFiles]);

  useEffect(() => {
    setFilesInContext((prev) => {
      const filtered = prev.filter((f) => !isExcludedContextEntry(f));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [filesInContext]);

  useEffect(() => {
    const previousEntries = new Map(
      filesInContextRef.current.map((entry) => [getContextFileId(entry), entry]),
    );
    const currentIds = new Set(filesInContext.map((entry) => getContextFileId(entry)));

    for (const [entryId, entry] of previousEntries.entries()) {
      if (!currentIds.has(entryId)) {
        revokeTrackedContextEntryUrls(entry);
      }
    }

    filesInContextRef.current = filesInContext;
  }, [filesInContext, revokeTrackedContextEntryUrls]);

  // Auto-add current file to context when the file path changes.
  // Cursor position updates are handled separately via a ref to avoid
  // re-rendering the entire chat on every cursor movement in the editor.
  useEffect(() => {
    if (isDevelopment) {
      console.log("🤖 ChatBot useEffect triggered");
      console.log("   - currentFile:", currentFile?.path);
    }

    if (currentFile && currentFile.path) {
      setFilesInContext((prev) => {
        const filtered = prev.filter((f) => !isExcludedContextEntry(f));
        return filtered.length === prev.length ? prev : filtered;
      });

      if (isExcludedContextEntry(currentFile)) {
        return;
      }

      const currentId = getContextFileId(currentFile);
      setFilesInContext((prev) => {
        const existingIndex = prev.findIndex(
          (f) => getContextFileId(f) === currentId,
        );

        let newFiles = [...prev];

        // Remove other auto-added files
        newFiles = newFiles.filter(
          (f) => !f.isAuto || getContextFileId(f) === currentId,
        );

        if (existingIndex !== -1) {
          // File already in context — update cursor info in-place.
          const newIndex = newFiles.findIndex(
            (f) => getContextFileId(f) === currentId,
          );
          if (newIndex !== -1) {
            newFiles[newIndex] = {
              ...newFiles[newIndex],
              cursorInfo: currentFile.cursorInfo,
            };
          }
          return newFiles;
        } else {
          // File does not exist - add it as auto
          if (isDevelopment) {
            console.log(
              "📌 Auto-adding current file to context (auto):",
              currentFile.path,
            );
          }
          return [{ ...currentFile, id: currentId, isAuto: true }, ...newFiles];
        }
      });
    }
    // Only re-run when the file path changes, not on every cursor move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFile?.path]);

  // Listen to settings changes and update internal state
  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const settingsEvent = event as CustomEvent<{ key?: string; value?: unknown }>;
      const key = settingsEvent?.detail?.key;

      // When slash-commands setting changes, reset the cached slash commands list
      // so it will be re-fetched with the new enableSlashCommands value next time
      // the user types "/" in the composer.
      if (key === "enableSlashCommands") {
        setSlashCommands(null);
      }

      // composerTabSize / composerInsertSpaces are read directly from localStorage
      // by TextField's getIndentationConfig() on every Tab keydown, so no state
      // update is needed here — they are already live.
    };
    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, []);

  const isAtBottom = (container: HTMLDivElement, threshold = 12): boolean => {
    return isAtBottomPosition(
      container.scrollTop,
      container.clientHeight,
      container.scrollHeight,
      threshold,
    );
  };

  const beginProgrammaticScroll = useCallback(() => {
    programmaticScrollRef.current = true;

    if (programmaticScrollTimeoutRef.current !== null) {
      window.clearTimeout(programmaticScrollTimeoutRef.current);
      programmaticScrollTimeoutRef.current = null;
    }

    if (programmaticScrollReleaseRafRef.current !== null) {
      cancelAnimationFrame(programmaticScrollReleaseRafRef.current);
    }

    // Keep this guard only for the current paint cycle so user-driven
    // wheel/trackpad input is not suppressed longer than necessary.
    programmaticScrollReleaseRafRef.current = requestAnimationFrame(() => {
      programmaticScrollRef.current = false;
      programmaticScrollReleaseRafRef.current = null;
    });
  }, []);

  const adjustMessagesViewportForFooterResize = useCallback((heightDelta: number) => {
    const container = messagesScrollContainerRef.current;
    // Only compensate when footer grows; shrinking can feel like an
    // unexpected upward jump while typing.
    if (!container || heightDelta <= 0 || Math.abs(heightDelta) < 1) {
      return;
    }

    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    if (maxTop <= 0) {
      return;
    }

    const nextTop = Math.max(0, Math.min(maxTop, container.scrollTop + heightDelta));
    if (Math.abs(nextTop - container.scrollTop) < 1) {
      return;
    }

    beginProgrammaticScroll();
    if (typeof container.scrollTo === "function") {
      container.scrollTo({
        top: nextTop,
        behavior: "auto",
      });
    } else {
      container.scrollTop = nextTop;
    }
  }, [beginProgrammaticScroll]);

  const scrollToBottom = useCallback((
    behavior: ScrollBehavior = "auto",
    align: "start" | "end" = "end",
    force = false,
    target: "last" | "last-user" = "last",
  ) => {
    if (!force && !scrollLockRef.current) {
      return;
    }
    if (suppressAutoScrollRef.current) {
      return;
    }

    // If a smooth scroll is already in flight, don't cancel it and restart;
    // that causes visible vibration. Allow auto (instant) requests to override
    // other auto requests, but let smooth animations complete naturally.
    if (scrollRafRef.current !== null && behavior === "smooth") {
      return;
    }

    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }

    const scheduleScroll = () => {
      const prefersReducedMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const effectiveBehavior: ScrollBehavior = prefersReducedMotion ? "auto" : behavior;
      const virtuosoBehavior: "auto" | "smooth" =
        effectiveBehavior === "smooth" ? "smooth" : "auto";

      const messages = messagesRef.current;
      const messageCount = messages.length;
      let targetIndex = messageCount - 1;
      if (target === "last-user") {
        for (let index = messageCount - 1; index >= 0; index -= 1) {
          if (messages[index]?.isUserSubmitted === true) {
            targetIndex = index;
            break;
          }
        }
      }
      if (messagesVirtuosoRef.current && (force || scrollLockRef.current) && messageCount > 0) {
        beginProgrammaticScroll();
        messagesVirtuosoRef.current.scrollToIndex({
          index: Math.max(0, targetIndex),
          align,
          behavior: virtuosoBehavior,
        });
      } else {
        const container = messagesScrollContainerRef.current;
        if (container && (force || scrollLockRef.current)) {
          beginProgrammaticScroll();
          const messageElements = container.querySelectorAll<HTMLElement>(
            ".assistant-ui-message-root",
          );
          const targetElement = messageElements[Math.max(0, targetIndex)];
          if (targetElement && align === "start") {
            targetElement.scrollIntoView({ block: "start", behavior: effectiveBehavior });
            scrollRafRef.current = null;
            return;
          }
          const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
          if (typeof container.scrollTo === "function") {
            container.scrollTo({
              top: align === "start" ? 0 : maxTop,
              behavior: effectiveBehavior,
            });
          } else {
            container.scrollTop = align === "start" ? 0 : maxTop;
          }
        }
      }
      scrollRafRef.current = null;
    };

    // Smooth scrolls need to wait for the next paint so row heights are
    // up-to-date and the final index is known; otherwise Virtuoso can target
    // stale geometry and stop short of the bottom.
    scrollRafRef.current =
      behavior === "smooth"
        ? requestAnimationFrame(() => requestAnimationFrame(scheduleScroll))
        : requestAnimationFrame(scheduleScroll);
  }, [beginProgrammaticScroll, messagesRef]);

  const handleScrollToLatest = useCallback(() => {
    userScrollIntentRef.current = "down";
    setReserveTurnStartSpace(false);
    setScrollFollowLocked(true);
    scrollToBottom("smooth");
  }, [scrollToBottom, setScrollFollowLocked]);

  const withPersistedAutoScroll = useCallback((
    fn: () => void,
    behavior: ScrollBehavior = "auto",
  ) => {
    const container = messagesScrollContainerRef.current;
    const wasAtBottom = !!container && isAtBottom(container);
    const wasScrollLocked = scrollLockRef.current;
    suppressAutoScrollRef.current = true;
    fn();
    suppressAutoScrollRef.current = false;

    // If the user is actively interacting with the footer (e.g. typing),
    // do not force-scroll the chat, as it causes jittery movement.
    const activeElement = document.activeElement as HTMLElement | null;
    const isFooterInteraction =
      !!activeElement && !!footerRef.current?.contains(activeElement);

    if ((wasAtBottom || wasScrollLocked) && !isFooterInteraction) {
      setScrollFollowLocked(true);
      scrollToBottom(behavior);
    }
  }, [scrollToBottom, setScrollFollowLocked]);

  const handleComposerValueChange = useCallback((nextValue: string) => {
    setComposerValue(nextValue);
  }, []);

  const handleComposerSubmit = useCallback((value: string) => {
    if (userScrollIntentTimeoutRef.current !== null) {
      window.clearTimeout(userScrollIntentTimeoutRef.current);
      userScrollIntentTimeoutRef.current = null;
    }
    userScrollIntentRef.current = "none";
    pendingTurnStartBottomFollowRef.current = true;
    setReserveTurnStartSpace(true);
    requestScrollToLatest({
      behavior: "smooth",
      align: "start",
      lock: false,
      target: "last-user",
    });
    void sendMessageIfAllowed(value);
  }, [requestScrollToLatest, sendMessageIfAllowed]);

  const handleMessagesScroll = useCallback((event?: React.UIEvent<HTMLDivElement>) => {
    if (programmaticScrollRef.current) {
      return;
    }
    if (suppressAutoScrollRef.current) {
      return;
    }

    const container = messagesScrollContainerRef.current;
    if (!container) {
      return;
    }

    const nativeEvent = event?.nativeEvent as Event | undefined;
    const isTrusted = typeof nativeEvent?.isTrusted === "boolean" ? nativeEvent.isTrusted : true;
    if (!isTrusted) {
      return;
    }

    const atBottom = isAtBottom(container);
    const previousScrollTop = container.dataset.previousScrollTop
      ? Number(container.dataset.previousScrollTop)
      : container.scrollTop;
    const scrollDelta = container.scrollTop - previousScrollTop;
    container.dataset.previousScrollTop = String(container.scrollTop);

    // Detect explicit user intent. Upward movement while generation is active
    // should immediately unlock so reading the last result isn't jittery.
    if (!programmaticScrollRef.current && isGeneratingRef.current && scrollDelta < -10) {
      userScrollIntentRef.current = "up";
      if (userScrollIntentTimeoutRef.current !== null) {
        window.clearTimeout(userScrollIntentTimeoutRef.current);
      }
      userScrollIntentTimeoutRef.current = window.setTimeout(() => {
        userScrollIntentRef.current = "none";
        userScrollIntentTimeoutRef.current = null;
      }, 3000);
      setScrollFollowLocked(false);
      return;
    }

    if (scrollDelta > 10) {
      userScrollIntentRef.current = "down";
    }

    if (shouldKeepScrollLockDuringStreamingDrift({
      atBottom,
      isGenerating: isGeneratingRef.current,
      wasScrollLocked: scrollLockRef.current,
      scrollTop: container.scrollTop,
      clientHeight: container.clientHeight,
      scrollHeight: container.scrollHeight,
      gracePx: STREAMING_SCROLL_UNLOCK_GRACE_PX,
    })) {
      return;
    }

    setScrollFollowLocked(atBottom);
  }, [setScrollFollowLocked]);

  // When generation starts, just relock — the [messages] effect handles
  // the actual scroll-to-bottom via withPersistedAutoScroll.
  useEffect(() => {
    if (isGenerating) {
      // Respect explicit user scroll-up intent; don't immediately re-engage
      // follow mode so reading the streaming result stays stable.
      if (userScrollIntentRef.current !== "up") {
        setScrollFollowLocked(true);
      }
    }
  }, [isGenerating, setScrollFollowLocked]);

  const resetChatEditingUi = useCallback(() => {
    setCurrentFileChanges([]);
    setFileEntryStates({});
    setEditLifecycleModel(createEditLifecycleModel());
    setIsComposerEditListExpanded(true);
    clearAllDiffs();
  }, []);

  const handleOpenChatSession = useCallback(async (sessionId: string) => {
    const store = chatSessionStoreRef.current;
    let endSessionTransition: () => void = () => undefined;
    try {
      await openChatSessionAction({
        store,
        sessionId,
        // Runs before the (possibly slow, remote-preferring) store call
        // starts, rather than after it resolves — otherwise an in-flight
        // run/confirmation flow for the session being left could still
        // settle and send its continuation into the old session for the
        // entire duration of that await.
        onBeforeSwitch: () => {
          endSessionTransition = beginSessionTransition();
          onStopGeneration();
          resetQueuedPrompts(setQueuedPrompts, setActiveQueuedPromptIndex);
          invalidateActiveConfirmationFlow(
            confirmationFlowActiveRef,
            invalidatedConfirmationFlowTokensRef,
            confirmationFlowExecutingRef,
            notifyConfirmationFlowChanged,
          );
          // invalidateActiveConfirmationFlow only invalidates the
          // token-based command-execution flow. Question confirmations
          // (created directly in useChatConversationController with
          // type: "command_confirmation" but no flow token at all) are
          // untouched by it — their onApprove/onSkip stay live in
          // `messages`, so if openSession is slow the user can still
          // approve/skip that stale card and send its continuation with
          // the session id that's being left. Must run synchronously here,
          // before the (possibly slow) store call starts, not only in the
          // catch block below.
          cancelDanglingConfirmationMessages(
            setMessages,
            "⚠️ Cancelled: switching chat sessions.",
            markConfirmationResolved,
          );
        },
        onApplyResult: (result) => {
          if (Array.isArray(result?.messages) && result.messages.length > 0) {
            requestScrollToLatest();
          }
          applySessionResultToView({
            result,
            setActiveChatSessionId,
            setSelectedChatSessionId,
            setChatSessionSummaries,
            setMessages: (value) =>
              setMessages(
                normalizeRestoredChatMessages(value) as ChatMessagePayload[],
              ),
            restoreTimelineState,
            resetChatEditingUi,
          });
          setFilesInContext(loadSessionContextFiles(result.activeSessionId));
        },
      });
    } catch (error) {
      console.error("Failed to open chat session:", error);
      // onBeforeSwitch already invalidated the flow and stopped generation
      // before this rejected, so any dangling confirmation/running-command
      // card left in the old session's message list would otherwise stay
      // stuck showing a now-abandoned state with no way to clear it.
      cancelDanglingConfirmationMessages(
        setMessages,
        "⚠️ Cancelled: switching chat sessions failed.",
        markConfirmationResolved,
      );
    } finally {
      endSessionTransition();
    }
  }, [
    beginSessionTransition,
    confirmationFlowActiveRef,
    confirmationFlowExecutingRef,
    invalidatedConfirmationFlowTokensRef,
    loadSessionContextFiles,
    markConfirmationResolved,
    notifyConfirmationFlowChanged,
    onStopGeneration,
    requestScrollToLatest,
    resetChatEditingUi,
    restoreTimelineState,
    setActiveQueuedPromptIndex,
    setQueuedPrompts,
  ]);

  const handleCreateChatSession = useCallback(async () => {
    const store = chatSessionStoreRef.current;
    let endSessionTransition: () => void = () => undefined;
    try {
      await createChatSessionAction({
        store,
        // See handleOpenChatSession's onBeforeSwitch for rationale.
        onBeforeSwitch: () => {
          endSessionTransition = beginSessionTransition();
          onStopGeneration();
          resetQueuedPrompts(setQueuedPrompts, setActiveQueuedPromptIndex);
          invalidateActiveConfirmationFlow(
            confirmationFlowActiveRef,
            invalidatedConfirmationFlowTokensRef,
            confirmationFlowExecutingRef,
            notifyConfirmationFlowChanged,
          );
          cancelDanglingConfirmationMessages(
            setMessages,
            "⚠️ Cancelled: creating a new chat session.",
            markConfirmationResolved,
          );
        },
        onApplyResult: (result) => {
          if (Array.isArray(result?.messages) && result.messages.length > 0) {
            requestScrollToLatest();
          }
          setActiveChatSessionId(result.activeSessionId);
          setSelectedChatSessionId(result.activeSessionId);
          setChatSessionSummaries(result.sessions);
          setMessages([]);
          setFilesInContext([]);
          restoreTimelineState(undefined);
          resetChatEditingUi();
        },
      });
    } catch (error) {
      console.error("Failed to create chat session:", error);
      cancelDanglingConfirmationMessages(
        setMessages,
        "⚠️ Cancelled: creating a new chat session failed.",
        markConfirmationResolved,
      );
    } finally {
      endSessionTransition();
    }
  }, [
    beginSessionTransition,
    confirmationFlowActiveRef,
    confirmationFlowExecutingRef,
    invalidatedConfirmationFlowTokensRef,
    markConfirmationResolved,
    notifyConfirmationFlowChanged,
    onStopGeneration,
    requestScrollToLatest,
    resetChatEditingUi,
    restoreTimelineState,
    setActiveQueuedPromptIndex,
    setQueuedPrompts,
  ]);

  const handleDeleteChatSessionById = useCallback(async (targetSessionId: string | null) => {
    const store = chatSessionStoreRef.current;
    let endSessionTransition: () => void = () => undefined;

    try {
      await deleteChatSessionAction({
        store,
        targetSessionId,
        chatSessionSummaries,
        confirmDelete: async (title) =>
          dialog.confirm(`Delete ${title}? This action cannot be undone.`, {
            title: "Confirm Delete Session",
          }),
        // Runs once deletion is confirmed but before the store call starts
        // (never on cancel) — see handleOpenChatSession's onBeforeSwitch for
        // why this must happen before, not after, the async operation. Only
        // applies when the session being deleted is the one currently
        // active/displayed: deleting some other, inactive session (e.g. via
        // its own delete button in the session list) must not abort the
        // active session's in-flight generation, confirmation flow, or
        // queued prompts, since none of that belongs to the session going
        // away.
        onBeforeSwitch: () => {
          if (targetSessionId !== activeChatSessionId) {
            return;
          }
          endSessionTransition = beginSessionTransition();
          onStopGeneration();
          resetQueuedPrompts(setQueuedPrompts, setActiveQueuedPromptIndex);
          invalidateActiveConfirmationFlow(
            confirmationFlowActiveRef,
            invalidatedConfirmationFlowTokensRef,
            confirmationFlowExecutingRef,
            notifyConfirmationFlowChanged,
          );
          cancelDanglingConfirmationMessages(
            setMessages,
            "⚠️ Cancelled: deleting the chat session.",
            markConfirmationResolved,
          );
        },
        onApplyResult: (result) => {
          if (Array.isArray(result?.messages) && result.messages.length > 0) {
            requestScrollToLatest();
          }
          applySessionResultToView({
            result,
            setActiveChatSessionId,
            setSelectedChatSessionId,
            setChatSessionSummaries,
            setMessages: (value) =>
              setMessages(
                normalizeRestoredChatMessages(value) as ChatMessagePayload[],
              ),
            restoreTimelineState,
            resetChatEditingUi,
          });
          setFilesInContext(loadSessionContextFiles(result.activeSessionId));
        },
      });

      clearSessionContextStorage(targetSessionId);
      if (targetSessionId) {
        setTimeout(() => {
          clearSessionContextStorage(targetSessionId);
        }, 0);
      }
    } catch (error) {
      console.error("Failed to delete chat session:", error);
      if (targetSessionId === activeChatSessionId) {
        cancelDanglingConfirmationMessages(
          setMessages,
          "⚠️ Cancelled: deleting the chat session failed.",
          markConfirmationResolved,
        );
      }
    } finally {
      endSessionTransition();
    }
  }, [
    activeChatSessionId,
    beginSessionTransition,
    chatSessionSummaries,
    confirmationFlowActiveRef,
    confirmationFlowExecutingRef,
    invalidatedConfirmationFlowTokensRef,
    loadSessionContextFiles,
    markConfirmationResolved,
    notifyConfirmationFlowChanged,
    onStopGeneration,
    requestScrollToLatest,
    resetChatEditingUi,
    restoreTimelineState,
    setActiveQueuedPromptIndex,
    setQueuedPrompts,
  ]);

  const handleDeleteChatSession = useCallback(async () => {
    const targetSessionId = selectedChatSessionId || activeChatSessionId;
    await handleDeleteChatSessionById(targetSessionId);
  }, [
    activeChatSessionId,
    handleDeleteChatSessionById,
    selectedChatSessionId,
  ]);

  const handleOpenChatSessionFromList = useCallback(
    async (sessionId: string) => {
      await handleOpenChatSession(sessionId);
      setIsSessionListView(false);
    },
    [handleOpenChatSession],
  );

  const handleCreateChatSessionFromList = useCallback(async () => {
    await handleCreateChatSession();
    setIsSessionListView(false);
  }, [handleCreateChatSession]);

  useEffect(() => {
    if (!pendingScrollToLatestRef.current) {
      return;
    }

    if (assistantThreadMessages.length === 0) {
      pendingScrollToLatestRef.current = false;
      return;
    }

    const lastRawMessage = messagesRef.current[messagesRef.current.length - 1] as
      | ChatMessagePayload
      | undefined;
    if (
      pendingScrollToLatestWaitForAssistantRef.current &&
      lastRawMessage &&
      lastRawMessage.isUserSubmitted === true
    ) {
      return;
    }

    if (!messagesVirtuosoRef.current && !messagesScrollContainerRef.current) {
      return;
    }

    setScrollFollowLocked(pendingScrollToLatestLockRef.current);
    scrollToBottom(
      pendingScrollToLatestBehaviorRef.current,
      pendingScrollToLatestAlignRef.current,
      !pendingScrollToLatestLockRef.current,
      pendingScrollToLatestTargetRef.current,
    );
    pendingScrollToLatestRef.current = false;
    pendingScrollToLatestBehaviorRef.current = "auto";
    pendingScrollToLatestAlignRef.current = "end";
    pendingScrollToLatestLockRef.current = true;
    pendingScrollToLatestWaitForAssistantRef.current = false;
    pendingScrollToLatestTargetRef.current = "last";
  }, [assistantThreadMessages.length, scrollToBottom, setScrollFollowLocked]);

  useEffect(() => {
    pendingTurnStartBottomFollowRef.current = false;
    setReserveTurnStartSpace(false);
  }, [activeChatSessionId]);

  const latestUserQueryForRegeneration = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const messagePayload = messages[index];
      if (messagePayload?.isUserSubmitted !== true) {
        for (let userIndex = index - 1; userIndex >= 0; userIndex -= 1) {
          const candidate = messages[userIndex];
          if (candidate?.isUserSubmitted !== true) {
            continue;
          }

          if (typeof candidate.message === "string" && candidate.message.trim().length > 0) {
            return candidate.message;
          }
        }

        break;
      }
    }

    return null;
  }, [messages]);

  const canRegenerateLatestResponse =
    !composerSessionActive &&
    !isSessionTransitioning &&
    typeof latestUserQueryForRegeneration === "string" &&
    latestUserQueryForRegeneration.trim().length > 0;

  const onRegenerateResponse = useCallback(() => {
    if (!canRegenerateLatestResponse || !latestUserQueryForRegeneration) {
      return;
    }

    sendMessageIfAllowed(latestUserQueryForRegeneration, true);
  }, [canRegenerateLatestResponse, latestUserQueryForRegeneration, sendMessageIfAllowed]);

  const onClearChat = useCallback(async () => {
    const endSessionTransition = beginSessionTransition();
    try {
      // Mirrors handleOpenChatSession's onBeforeSwitch: stop generation and
      // invalidate any active confirmation flow before clearing, not after —
      // otherwise the composer stays disabled forever if nothing else ever
      // releases the guard once its messages are gone.
      onStopGeneration();
      resetQueuedPrompts(setQueuedPrompts, setActiveQueuedPromptIndex);
      invalidateActiveConfirmationFlow(
        confirmationFlowActiveRef,
        invalidatedConfirmationFlowTokensRef,
        confirmationFlowExecutingRef,
        notifyConfirmationFlowChanged,
      );
      // invalidateActiveConfirmationFlow only covers the token-based
      // command-execution flow; question confirmations have no token and
      // would otherwise stay live (approvable) through the clear.
      cancelDanglingConfirmationMessages(
        setMessages,
        "⚠️ Cancelled: clearing the chat.",
        markConfirmationResolved,
      );

      await clearActiveChatAction({
        activeChatSessionId,
        store: chatSessionStoreRef.current,
        getTimelineStateForPersistence: () =>
          chatEditingSessionRef.current.getTimelineStateForPersistence(),
        setChatSessionSummaries,
        restoreTimelineState,
        setMessages: (value) => setMessages(value as ChatMessagePayload[]),
        setFileEntryStates,
        clearAllDiffs,
      });
      console.log("🗑️ Active conversation cleared");
      console.log("🗑️ All diff tabs cleared (VS Code style)");
    } catch (error) {
      console.error("Failed to clear active chat session:", error);
      cancelDanglingConfirmationMessages(
        setMessages,
        "⚠️ Cancelled: clearing the chat failed.",
        markConfirmationResolved,
      );
    } finally {
      endSessionTransition();
    }
  }, [
    activeChatSessionId,
    beginSessionTransition,
    confirmationFlowActiveRef,
    confirmationFlowExecutingRef,
    invalidatedConfirmationFlowTokensRef,
    markConfirmationResolved,
    notifyConfirmationFlowChanged,
    onStopGeneration,
    restoreTimelineState,
    setActiveQueuedPromptIndex,
    setQueuedPrompts,
  ]);

  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.CHAT_CLEAR, () => {
      // Workspace switch should start a fresh agent chat session,
      // not just wipe messages inside the currently selected session.
      void handleCreateChatSession();
    });

    return () => {
      unsubscribe();
    };
  }, [handleCreateChatSession]);

  // Handle clicking on file references in chat messages
  const handleFileClick = useCallback<
    (filePath: string, lineInfo?: string | number | null) => void
  >((filePath, lineInfo) => {
    console.log("📂 File clicked:", filePath, "line:", lineInfo);

    const parsedLine =
      typeof lineInfo === "string"
        ? parseInt((lineInfo.match(/\d+/)?.[0] || ""), 10)
        : typeof lineInfo === "number"
        ? lineInfo
        : undefined;

    // Use app-level events so chat navigation matches the rest of the IDE flow.
    if (filePath) {
      eventBus.emit(Events.OPEN_FILE_BY_PATH, { path: filePath });

      if (Number.isFinite(parsedLine)) {
        // Give file-open handlers a tick to load the target file before reveal.
        window.setTimeout(() => {
          eventBus.emit(Events.EDITOR_SCROLL_TO_LINE, {
            file: filePath,
            line: parsedLine,
          });
        }, 80);
      }
    }

    // Also update current file in context if possible
    if (filePath) {
      // This would typically be handled by the workspace context
      console.log("🎯 Requesting to open:", filePath);
    }
  }, []);

  useEffect(() => {
    // Callback identity changes are rare, but when they happen we must rebuild
    // cached elements so handlers stay fresh.
    renderedMessageCacheRef.current.clear();
  }, [handleFileClick, onRegenerateResponse]);

  useEffect(() => {
    const previousCount = previousMessageCountRef.current;
    previousMessageCountRef.current = messages.length;

    // Keys can only disappear when the message list shrinks. Skip the O(n)
    // membership scan for streaming deltas and append-only updates.
    if (messages.length >= previousCount) {
      return;
    }

    const cache = renderedMessageCacheRef.current;
    if (cache.size === 0) {
      return;
    }

    const validKeys = new Set(assistantThreadMessages.map((message) => message.id));

    for (const key of cache.keys()) {
      if (!validKeys.has(key)) {
        cache.delete(key);
      }
    }
  }, [messages.length, assistantThreadMessages]);

  const renderChatMessageAtIndex = useCallback((index: number): React.ReactNode => {
    const currentMessages = messagesRef.current;
    const messagePayload = currentMessages[index];
    if (!messagePayload) {
      return null;
    }

    const messageKey = messagePayload.id || `msg-${index}`;
    const isLastMessage = index === currentMessages.length - 1;
    const cache = renderedMessageCacheRef.current;
    const cached = cache.get(messageKey);

    if (
      cached &&
      cached.payloadRef === messagePayload &&
      cached.isLastMessage === isLastMessage
    ) {
      return cached.element;
    }

    const turn = buildTurnFromMessage(messagePayload);
    const {
      isUserSubmitted,
      message,
      thoughtSteps,
      autoFixAttempted,
      autoFixFailureCount,
      reflectionAttemptCount,
      gitSafety,
      isComplete,
      isLoading,
      isStreaming,
      toolResults,
      codeReferences,
      type,
    } = messagePayload;

    if (type === "command_confirmation") {
      return null;
    }

    // Approved confirmations keep their command while execution is in flight
    // so the sticky footer can display it. They do not represent transcript
    // content and must not render as an empty "Thinking" assistant turn.
    if (
      !isUserSubmitted &&
      typeof messagePayload.command === "string" &&
      messagePayload.command.trim().length > 0 &&
      typeof message === "string" &&
      message.trim().length === 0 &&
      isLoading === true &&
      isStreaming === true &&
      isComplete !== true
    ) {
      return null;
    }

    let element: React.ReactElement;

    element = (
      <MessageByIndexProvider key={`scope-${messageKey}`} index={index}>
        <ChatMessage
          key={messageKey}
          turn={turn}
          modelId={messagePayload.modelId}
          usage={messagePayload.usage}
          isUserSubmitted={isUserSubmitted}
          isComplete={isComplete}
          isLastMessage={isLastMessage}
          isLoading={isLoading}
          thoughtSteps={thoughtSteps}
          autoFixAttempted={autoFixAttempted}
          autoFixFailureCount={autoFixFailureCount}
          reflectionAttemptCount={reflectionAttemptCount}
          gitSafety={gitSafety}
          onRegenerateResponse={onRegenerateResponse}
          toolResults={toolResults}
          codeReferences={codeReferences}
          streamRecovery={messagePayload.streamRecovery}
          onFileClick={handleFileClick}
          isStreaming={isStreaming}
        >
          {message}
        </ChatMessage>
      </MessageByIndexProvider>
    );

    cache.set(messageKey, {
      payloadRef: messagePayload,
      isLastMessage,
      element,
    });

    while (cache.size > RENDERED_MESSAGE_CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next();
      if (oldest.done) {
        break;
      }
      cache.delete(oldest.value);
    }

    return element;
  }, [onRegenerateResponse, handleFileClick]);

  // Keep the id→index map in a ref so renderChatMessageByAssistantUiId stays stable
  // across streaming updates (only the last message changes; the map content is the same
  // for all other entries).
  const assistantUiMessageIndexByIdRef = useRef(new Map<string, number>());
  const indexMap = assistantUiMessageIndexByIdRef.current;
  indexMap.clear();
  assistantThreadMessages.forEach((assistantMessage, index) => {
    indexMap.set(assistantMessage.id, index);
  });

  const assistantUiMessageIds = useMemo(
    () => assistantThreadMessages.map((assistantMessage) => assistantMessage.id),
    [assistantThreadMessages],
  );

  const renderChatMessageByAssistantUiId = useCallback((assistantMessageId: string): React.ReactNode => {
    const index = assistantUiMessageIndexByIdRef.current.get(assistantMessageId);
    if (typeof index !== "number") {
      return null;
    }

    return renderChatMessageAtIndex(index);
  }, [renderChatMessageAtIndex]);

  const handleVirtuosoAtBottomStateChange = useCallback((atBottom: boolean) => {
    if (programmaticScrollRef.current || suppressAutoScrollRef.current) {
      return;
    }
    if (atBottom) {
      if (scrollUnlockRafRef.current !== null) {
        cancelAnimationFrame(scrollUnlockRafRef.current);
        scrollUnlockRafRef.current = null;
      }
      setScrollFollowLocked(true);
      return;
    }

    if (scrollUnlockRafRef.current !== null) {
      return;
    }

    // Defer unlock one frame so we can ignore transient measurement jitter.
    scrollUnlockRafRef.current = requestAnimationFrame(() => {
      scrollUnlockRafRef.current = null;
      const container = messagesScrollContainerRef.current;
      if (!container) {
        setScrollFollowLocked(false);
        return;
      }

      const stillAtBottom = isAtBottom(container);
      if (stillAtBottom) {
        setScrollFollowLocked(true);
        return;
      }

      if (shouldKeepScrollLockDuringStreamingDrift({
        atBottom: stillAtBottom,
        isGenerating: isGeneratingRef.current,
        wasScrollLocked: scrollLockRef.current,
        scrollTop: container.scrollTop,
        clientHeight: container.clientHeight,
        scrollHeight: container.scrollHeight,
        gracePx: STREAMING_SCROLL_UNLOCK_GRACE_PX,
      })) {
        return;
      }

      setScrollFollowLocked(false);
    });
  }, [setScrollFollowLocked]);

  const virtuosoComponents = useMemo(() => {
    return {
      Scroller: React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
        (props, ref) => {
          const { onScroll, children, ...restProps } = props;
          return (
            <div
              {...restProps}
              id="messages"
              ref={(node) => {
                messagesScrollContainerRef.current = node;
                if (
                  node &&
                  pendingScrollToLatestRef.current &&
                  assistantThreadMessageCountRef.current > 0
                ) {
                  requestAnimationFrame(() => {
                    if (!pendingScrollToLatestRef.current) {
                      return;
                    }
                    const latestMessage = messagesRef.current[messagesRef.current.length - 1];
                    if (
                      pendingScrollToLatestWaitForAssistantRef.current &&
                      latestMessage?.isUserSubmitted === true
                    ) {
                      return;
                    }
                    setScrollFollowLocked(true);
                    scrollToBottom("auto");
                    pendingScrollToLatestRef.current = false;
                    pendingScrollToLatestWaitForAssistantRef.current = false;
                  });
                }
                if (typeof ref === "function") {
                  ref(node);
                } else if (ref) {
                  ref.current = node;
                }
              }}
              onScroll={(event) => {
                if (typeof onScroll === "function") {
                  onScroll(event);
                }
                handleMessagesScroll(event as React.UIEvent<HTMLDivElement>);
              }}
            >
              {children}
            </div>
          );
        },
      ),
      List: React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
        (props, ref) => {
          const { className, children, ...restProps } = props;
          return (
            <div
              {...restProps}
              ref={ref}
              className={[
                className,
                "chatbot-virtuoso-list",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {children}
            </div>
          );
        },
      ),
      Item: React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
        (props, ref) => {
          const { className, children, ...restProps } = props;
          return (
            <div
              {...restProps}
              ref={ref}
              className={[
                className,
                "chatbot-virtuoso-item",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {children}
            </div>
          );
        },
      ),
    };
  }, [handleMessagesScroll, scrollToBottom, setScrollFollowLocked]);

  const handleRemoveFile = useCallback((index: number) => {
    setFilesInContext((prev) => {
      const fileToRemove = prev[index];

      revokeTrackedContextEntryUrls(fileToRemove);

      return prev.filter((_, i) => i !== index);
    });
  }, [revokeTrackedContextEntryUrls]);

  const handleAddFile = useCallback((file: AnyRecord | null | undefined) => {
    if (!file?.path || !file?.name) {
      return;
    }

    if (isExcludedContextEntry(file)) {
      return;
    }

    setFilesInContext((prev) => {
      const incoming = file.id
        ? file
        : { ...file, id: getContextFileId(file) };
      const incomingId = incoming.id;
      const incomingKind = getContextEntryKind(incoming);

      if (incomingKind === "image") {
        const nextWithoutImages: AnyRecord[] = [];
        for (const existing of prev) {
          if (getContextEntryKind(existing) === "image") {
            if (existing !== incoming) {
              revokeTrackedContextEntryUrls(existing);
            }
            continue;
          }
          nextWithoutImages.push(existing);
        }

        return [...nextWithoutImages, incoming];
      }

      const existingIndex = prev.findIndex(
        (f) => getContextFileId(f) === incomingId,
      );

      if (existingIndex !== -1) {
        const existingFile = prev[existingIndex];

        // If the file is currently auto-added (tracking the active editor file),
        // promote it to a pinned/manual context file so it remains visible.
        if (existingFile?.isAuto) {
          const next = [...prev];
          next[existingIndex] = {
            ...existingFile,
            ...incoming,
            isAuto: false,
          };
          return next;
        }

        // If we created a temporary object URL for this incoming entry,
        // release it when de-duplicating to avoid leaking blob URLs.
        revokeTrackedContextEntryUrls(incoming);
        return prev;
      }

      return [...prev, incoming];
    });
  }, [revokeTrackedContextEntryUrls]);

  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.ADD_FILE_TO_CHAT, (payload) => {
      if (!payload || typeof payload !== "object") {
        return;
      }

      const file = payload as AnyRecord;
      if (!file.path || !file.name) {
        return;
      }

      handleAddFile(file);
    });

    return () => {
      unsubscribe();
    };
  }, [handleAddFile]);


  const handlePickFiles = useCallback(async () => {
    try {
      let filesToAdd: AnyRecord[] = [];

      if (isTauri()) {
        const selected = await dialog.open({
          multiple: true,
          directory: false,
          title: "Add Files to Context",
        });
        const selectedPaths = Array.isArray(selected)
          ? selected
          : selected
          ? [selected]
          : [];

        filesToAdd = selectedPaths
          .filter((filePath) => typeof filePath === "string")
          .map((filePath) => {
            const name = filePath.split(/[\\/]/).pop() || filePath;
            const inferredImageMimeType = inferImageMimeTypeFromFileName(name);
            return {
              id: filePath,
              name,
              path: filePath,
              type: inferredImageMimeType || undefined,
            };
          });
      } else {
        const selected = await dialog.open({
          multiple: true,
          directory: false,
          title: "Add Files to Context",
        });
        const selectedFiles = Array.isArray(selected)
          ? selected
          : selected
          ? [selected]
          : [];

        filesToAdd = await Promise.all(
          selectedFiles.map(async (selectedFile) => {
            const previewUrl = selectedFile.type.startsWith("image/")
              ? URL.createObjectURL(selectedFile)
              : null;
            if (previewUrl) {
              if (!window.blobUrls) {
                window.blobUrls = new Set();
              }
              window.blobUrls.add(previewUrl);
            }

            const entry: AnyRecord = {
              id: null,
              name: selectedFile.name,
              path: selectedFile.webkitRelativePath || selectedFile.name,
              fileObject: selectedFile,
              size: selectedFile.size,
              lastModified: selectedFile.lastModified,
              type: selectedFile.type,
              previewUrl: previewUrl || undefined,
            };
            entry.id = getContextFileId(entry);
            return entry;
          }),
        );
      }

      filesToAdd.forEach((file) => {
        handleAddFile(file);
      });
    } catch (error: unknown) {
      const err = error as AnyRecord;
      if (err?.name === "AbortError") {
        return;
      }

      console.error("Failed to pick files for context:", err);
    }
  }, [handleAddFile]);

  const handleQuickAddContext = useCallback(() => {
    const file = currentFileRef.current;
    if (!file?.path) {
      handlePickFiles();
      return;
    }

    if (isExcludedContextEntry(file)) {
      return;
    }

    setFilesInContext((prev) => {
      const targetId = getContextFileId(file);
      const alreadyExists = prev.some(
        (f) => getContextFileId(f) === targetId,
      );
      if (alreadyExists) {
        return prev;
      }

      return [...prev, { ...file, id: targetId }];
    });
  }, [handlePickFiles]);

  const renderedContextEntries = useMemo(() => {
    if (filesInContext.length === 0) {
      return [];
    }

    return filesInContext.map((file, index) => {
      const isCurrentFile =
        currentFile &&
        getContextFileId(file) === getContextFileId(currentFile);
      const kind = getContextEntryKind(file);
      const previewSource = getContextPreviewSource(file);
      const ext = file.name
        ? file.name.split(".").pop()?.toLowerCase() ?? ""
        : "";
      const extBadge =
        ext === "css"
          ? "#"
          : ext === "tsx" || ext === "ts"
          ? "TS"
          : ext === "jsx" || ext === "js"
          ? "JS"
          : ext === "json"
          ? "{}"
          : ext === "md"
          ? "MD"
          : ext === "html"
          ? "HTML"
          : ext === "py"
          ? "PY"
          : ext
          ? ext.slice(0, 3).toUpperCase()
          : kind === "image"
          ? "IMG"
          : "FILE";

      if (kind === "folder") {
        return (
          <div
            key={file.id || getContextFileId(file) || `ctx-${index}`}
            className="chatbot-inline-context-chip folder"
            title={file.path}
          >
            <Folder width={13} height={13} className="chatbot-inline-context-folder-icon" />
            <span className="chatbot-inline-context-name">{file.name}</span>
            <button
              className="chatbot-inline-context-remove"
              onClick={() => handleRemoveFile(index)}
              type="button"
              title="Remove from context"
              aria-label="Remove from context"
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        );
      }

      if (kind === "image") {
        return (
          <div
            key={file.id || getContextFileId(file) || `ctx-${index}`}
            className="chatbot-inline-context-chip image"
            title={file.path}
          >
            {previewSource ? (
              <img
                src={previewSource}
                alt=""
                className="chatbot-inline-context-thumbnail"
              />
            ) : (
              <span className="chatbot-inline-context-ext image">IMG</span>
            )}
            <span className="chatbot-inline-context-name">{file.name}</span>
            <button
              className="chatbot-inline-context-remove"
              onClick={() => handleRemoveFile(index)}
              type="button"
              title="Remove from context"
              aria-label="Remove from context"
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        );
      }

      return (
        <div
          key={file.id || getContextFileId(file) || `ctx-${index}`}
          className={`chatbot-inline-context-chip ${isCurrentFile ? "current" : ""}`.trim()}
          title={file.path}
        >
          <span className={`chatbot-inline-context-ext ${isCurrentFile ? "current" : ""}`.trim()}>
            {extBadge}
          </span>
          <span className="chatbot-inline-context-name">{file.name}</span>
          <button
            className="chatbot-inline-context-remove"
            onClick={() => handleRemoveFile(index)}
            type="button"
            title="Remove from context"
            aria-label="Remove from context"
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      );
    });
  }, [currentFile, filesInContext, handleRemoveFile]);

  const handleComposerChangeClick = useCallback((file: AnyRecord) => {
    const currentFile = currentFileRef.current;
    openDiffTab({
      filePath: file.filePath,
      diffContent: file.diff,
      linesAdded: file.linesAdded,
      linesRemoved: file.linesRemoved,
      originalContent: file.oldContent || "",
      modifiedContent: file.newContent || "",
      defaultContent:
        typeof currentFile?.content === "string" &&
        currentFile.path === file.filePath
          ? currentFile.content
          : undefined,
      fileExisted: file.fileExisted !== false,
    });
  }, []);

  const waitForKeepUndoNavigationAndResume = useCallback(async () => {
    await waitForKeepUndoNavigationAndResumeAction({
      pendingKeepUndoResumeRef,
      currentFileRef,
      onSendMessage,
    });
  }, [onSendMessage]);

  // Listen for per-hunk resolution that completes all hunks in a file.
  // When the DiffEditor resolves the last hunk, it emits CHAT_FILE_RESOLVED
  // so the composer can update currentFileChanges and close the edit session.
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(
      Events.CHAT_FILE_RESOLVED,
      (payload: any) => {
        handleChatFileResolvedPayload({
          payload,
          session: chatEditingSessionRef.current,
          setFileEntryStates,
          setCurrentFileChanges,
          setEditLifecycleModel,
        });
      },
    );

    return () => {
      unsubscribe();
    };
  }, []);

  const handleComposerKeepAll = useCallback(() => {
    handleComposerKeepAllAction({
      session: chatEditingSessionRef.current,
      currentFileChanges,
      setFileEntryStates,
      setCurrentFileChanges,
      setEditLifecycleModel,
      pendingKeepUndoResumeRef,
      waitForKeepUndoNavigationAndResume,
    });
  }, [currentFileChanges, waitForKeepUndoNavigationAndResume]);

  const handleComposerUndoAll = useCallback(() => {
    handleComposerUndoAllAction({
      session: chatEditingSessionRef.current,
      currentFileChanges,
      setFileEntryStates,
      setCurrentFileChanges,
      setEditLifecycleModel,
      pendingKeepUndoResumeRef,
      waitForKeepUndoNavigationAndResume,
    });
  }, [currentFileChanges, waitForKeepUndoNavigationAndResume]);

  useEffect(() => {
    const unsubscribeHunkResolved = eventBus.subscribe(
      Events.CHAT_HUNK_RESOLVED,
      (payload: any) => {
        handleChatHunkResolvedPayload({
          payload,
          session: chatEditingSessionRef.current,
          setFileEntryStates,
          setCurrentFileChanges,
          setEditLifecycleModel,
        });
      },
    );

    const unsubscribeKeepAll = eventBus.subscribe(Events.CHAT_KEEP_ALL_CHANGES, () => {
      handleComposerKeepAll();
    });

    const unsubscribeUndoAll = eventBus.subscribe(Events.CHAT_UNDO_ALL_CHANGES, () => {
      handleComposerUndoAll();
    });

    return () => {
      unsubscribeHunkResolved();
      unsubscribeKeepAll();
      unsubscribeUndoAll();
    };
  }, [handleComposerKeepAll, handleComposerUndoAll]);

  const handleComposerUndoFile = useCallback(
    (filePath: string) => {
      handleComposerUndoFileAction({
        filePath,
        session: chatEditingSessionRef.current,
        currentFileChanges,
        setFileEntryStates,
        setCurrentFileChanges,
        setEditLifecycleModel,
        pendingKeepUndoResumeRef,
        waitForKeepUndoNavigationAndResume,
      });
    },
    [currentFileChanges, waitForKeepUndoNavigationAndResume],
  );

  useEffect(() => {
    return () => {
      pendingKeepUndoResumeRef.current = null;
    };
  }, []);

  const prevMessageCountRef = useRef(0);
  const prevLastMessageSignatureRef = useRef<string>("");

  useEffect(() => {
    const newCount = messages.length;
    const prevCount = prevMessageCountRef.current;
    const hasNewMessage = newCount > prevCount;

    const lastMessage = newCount > 0 ? messages[newCount - 1] : null;
    const isActiveAssistantTurn =
      !!lastMessage &&
      lastMessage.isUserSubmitted !== true &&
      (lastMessage.isStreaming === true ||
        lastMessage.isLoading === true ||
        lastMessage.isComplete !== true);
    const getBoundedArrayFingerprint = (
      arr: unknown[] | undefined,
      maxItems = 5,
    ): string => {
      if (!Array.isArray(arr)) {
        return "";
      }
      const last = arr[arr.length - 1];
      const lastSummary = last && typeof last === "object"
        ? `${"name" in last ? String(last.name) : ""}|${"status" in last ? String(last.status) : ""}|${"result" in last && typeof last.result === "string" ? String(last.result.length) : ""}`
        : String(last);
      return `${arr.length}|${lastSummary}|${arr.length > maxItems ? "+" : ""}`;
    };

    const nextLastSignature = lastMessage
      ? [
          typeof lastMessage.id === "string" ? lastMessage.id : "",
          typeof lastMessage.message === "string" ? lastMessage.message : "",
          Array.isArray(lastMessage.thoughtSteps)
            ? `${lastMessage.thoughtSteps.length}|${lastMessage.thoughtSteps.length > 0 ? String(lastMessage.thoughtSteps[lastMessage.thoughtSteps.length - 1]).slice(0, 64) : ""}`
            : "",
          lastMessage.isComplete ? "1" : "0",
          lastMessage.isLoading ? "1" : "0",
          getBoundedArrayFingerprint(lastMessage.toolResults),
        ].join("|")
      : "";
    const prevLastSignature = prevLastMessageSignatureRef.current;

    prevMessageCountRef.current = newCount;
    prevLastMessageSignatureRef.current = nextLastSignature;

    // Only scroll when a new message is appended or the last message
    // content changes (streaming updates). Avoid triggering on
    // unrelated state updates that re-run this effect.
    if (newCount === 0) {
      return;
    }

    if (newCount === prevCount && nextLastSignature === prevLastSignature) {
      return;
    }

    const lastRawMessage = messagesRef.current[messagesRef.current.length - 1] as
      | ChatMessagePayload
      | undefined;
    if (
      pendingScrollToLatestRef.current &&
      pendingScrollToLatestAlignRef.current === "start" &&
      lastRawMessage?.isUserSubmitted === true
    ) {
      return;
    }

    const hasAssistantOutput =
      isActiveAssistantTurn &&
      lastRawMessage?.isUserSubmitted !== true &&
      ((typeof lastRawMessage?.message === "string" &&
        lastRawMessage.message.length > 0) ||
        (Array.isArray(lastRawMessage?.thoughtSteps) &&
          lastRawMessage.thoughtSteps.length > 0) ||
        (Array.isArray(lastRawMessage?.toolResults) &&
          lastRawMessage.toolResults.length > 0));

    if (pendingTurnStartBottomFollowRef.current) {
      if (!hasAssistantOutput) {
        return;
      }

      const container = messagesScrollContainerRef.current;
      const messageElements = container?.querySelectorAll<HTMLElement>(
        ".assistant-ui-message-root",
      );
      const latestMessageElement = messageElements?.[messageElements.length - 1];
      if (container && latestMessageElement) {
        const containerBottom = container.getBoundingClientRect().bottom;
        const messageBottom = latestMessageElement.getBoundingClientRect().bottom;
        if (messageBottom <= containerBottom + 1) {
          return;
        }
      }

      pendingTurnStartBottomFollowRef.current = false;
      setReserveTurnStartSpace(false);
      setScrollFollowLocked(true);
      requestAnimationFrame(() => scrollToBottom("auto", "end", true));
      return;
    }

    // Follow when a new message arrives, while an assistant turn is active,
    // OR when follow-lock is still enabled. This covers post-completion UI
    // expansions (warning banners, action rows, model badges) that can grow
    // the last message after streaming has ended.
    if (!hasNewMessage && !isActiveAssistantTurn && !scrollLockRef.current) {
      return;
    }

    // Using smooth scrolling for every streamed token causes repeated animation
    // restarts and visible vibration near the bottom. Keep follow pinned with
    // deterministic auto scrolling during active turns.
    const followBehavior: ScrollBehavior = "auto";

    withPersistedAutoScroll(() => {
      // messages changed; preserve follow behavior only if we were already pinned.
    }, followBehavior);
  }, [messages, scrollToBottom, setScrollFollowLocked, withPersistedAutoScroll]);

  useEffect(() => {
    const footer = footerRef.current;
    if (!footer || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(() => {
      const nextHeight = footer.getBoundingClientRect().height;
      const prevHeight = lastFooterHeightRef.current;
      const heightDelta = nextHeight - prevHeight;
      lastFooterHeightRef.current = nextHeight;

      // Ignore noise-level dimension changes.
      if (Math.abs(nextHeight - prevHeight) < 1) {
        return;
      }

      if (footerRelayoutRafRef.current !== null) {
        cancelAnimationFrame(footerRelayoutRafRef.current);
      }

      footerRelayoutRafRef.current = requestAnimationFrame(() => {
        footerRelayoutRafRef.current = null;
        // Only repin from footer resize when NOT actively streaming —
        // during streaming the [messages] effect owns scroll-to-bottom.
        if (!scrollLockRef.current || isGenerating) {
          return;
        }

        const activeElement = document.activeElement as HTMLElement | null;
        const isFooterInteraction =
          !!activeElement && !!footerRef.current?.contains(activeElement);
        if (isFooterInteraction) {
          adjustMessagesViewportForFooterResize(heightDelta);
          return;
        }

        scrollToBottom();
      });
    });

    lastFooterHeightRef.current = footer.getBoundingClientRect().height;
    observer.observe(footer);

    return () => {
      observer.disconnect();
    };
  }, [adjustMessagesViewportForFooterResize, scrollToBottom]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
      if (footerRelayoutRafRef.current !== null) {
        cancelAnimationFrame(footerRelayoutRafRef.current);
      }
      if (scrollUnlockRafRef.current !== null) {
        cancelAnimationFrame(scrollUnlockRafRef.current);
      }
      if (programmaticScrollReleaseRafRef.current !== null) {
        cancelAnimationFrame(programmaticScrollReleaseRafRef.current);
      }
      if (programmaticScrollTimeoutRef.current !== null) {
        window.clearTimeout(programmaticScrollTimeoutRef.current);
      }
      if (userScrollIntentTimeoutRef.current !== null) {
        window.clearTimeout(userScrollIntentTimeoutRef.current);
      }
    };
  }, []);

  const editLifecycleState: EditLifecycleState = editLifecycleModel.summary;
  const hasPendingComposerEdits = editLifecycleState === "pending-acceptance";
  const [isComposerDragOver, setIsComposerDragOver] = useState(false);
  const composerAreaClassName = [
    hasPendingComposerEdits ? "chatbot-composer-area--has-edit-session" : "",
    isComposerDragOver ? "chatbot-composer-area--drag-over" : "",
    composerSessionActive ? "chatbot-composer-area--loading" : "",
    "chatbot-composer-area",
  ].filter(Boolean).join(" ");
  const quickAddContextLabel = currentFile?.name
    ? `Add ${currentFile.name} to context`
    : "Add files to context";
  const slashPrefixMatch = composerValue.match(/^\/([a-zA-Z0-9-]*)$/);
  const slashPrefix = slashPrefixMatch ? slashPrefixMatch[1].toLowerCase() : null;
  const availableSlashCommands = slashCommands || [];
  const compactSlashCommand = useMemo(
    () =>
      availableSlashCommands.find(
        (command) =>
          command.executeImmediately === true &&
          (command.name.toLowerCase() === "compact" ||
            command.aliases.some((alias) => alias.toLowerCase() === "compact")),
      ) || null,
    [availableSlashCommands],
  );
  const compactCommandName = compactSlashCommand?.name || null;
  const canCompactConversation =
    !isSessionTransitioning &&
    messages.length > 1 &&
    typeof compactCommandName === "string";
  const handleCompactConversation = useCallback(() => {
    if (!canCompactConversation || !compactCommandName || activeCommandConfirmation) {
      return;
    }

    if (userScrollIntentTimeoutRef.current !== null) {
      window.clearTimeout(userScrollIntentTimeoutRef.current);
      userScrollIntentTimeoutRef.current = null;
    }

    userScrollIntentRef.current = "none";
    pendingTurnStartBottomFollowRef.current = true;
    setReserveTurnStartSpace(true);
    requestScrollToLatest({
      behavior: "smooth",
      align: "start",
      lock: false,
      target: "last-user",
    });

    void sendMessageIfAllowed(`/${compactCommandName}`);
  }, [
    activeCommandConfirmation,
    canCompactConversation,
    compactCommandName,
    requestScrollToLatest,
    sendMessageIfAllowed,
  ]);
  const slashSuggestions =
    slashPrefix === null
      ? []
      : availableSlashCommands
          .filter((command) => {
            if (!slashPrefix) {
              return true;
            }

            return (
              command.name.toLowerCase().startsWith(slashPrefix) ||
              command.aliases.some((alias) =>
                alias.toLowerCase().startsWith(slashPrefix),
              )
            );
          })
          .slice(0, 6);
  const showSlashSuggestions = slashSuggestions.length > 0;
  const composerContextData = useMemo(
    () => ({
      contextFiles: filesInContext.length,
    }),
    [
      filesInContext.length,
    ],
  );
  const composerContextActions = useMemo(
    () => ({
      contextFiles: () => {
        void handlePickFiles();
      },
    }),
    [handlePickFiles],
  );

  const normalizeDroppedPath = useCallback((value: string): string | null => {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    const withoutLineSuffix = trimmed.replace(/:(?:L)?\d+(?:-(?:L)?\d+)?$/, "");

    if (/^file:\/\//i.test(withoutLineSuffix)) {
      try {
        return decodeURIComponent(new URL(withoutLineSuffix).pathname) || null;
      } catch {
        return null;
      }
    }

    if (/^[a-z]+:\/\//i.test(withoutLineSuffix)) {
      return null;
    }

    return withoutLineSuffix;
  }, []);

  const createTrackedImagePreviewUrl = useCallback((file: File): string | undefined => {
    if (!(file instanceof File) || !file.type.startsWith("image/")) {
      return undefined;
    }

    const previewUrl = URL.createObjectURL(file);
    if (typeof window !== "undefined") {
      if (!window.blobUrls) {
        window.blobUrls = new Set();
      }
      window.blobUrls.add(previewUrl);
    }

    return previewUrl;
  }, []);

  const handleComposerDragEnter = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsComposerDragOver(true);
  }, []);

  const handleComposerDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    if (!isComposerDragOver) {
      setIsComposerDragOver(true);
    }
  }, [isComposerDragOver]);

  const handleComposerDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) {
      return;
    }
    setIsComposerDragOver(false);
  }, []);

  const handleComposerDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsComposerDragOver(false);

    const transfer = event.dataTransfer;
    if (!transfer) {
      return;
    }

    const droppedFiles = Array.from(transfer.files || []);
    for (const file of droppedFiles) {
      if (isTauri()) {
        const pathFromFile = ((file as unknown as { path?: string }).path || file.name || "").trim();
        if (!pathFromFile) {
          continue;
        }
        const fileName = pathFromFile.split(/[\\/]/).pop() || pathFromFile;
        handleAddFile({
          id: pathFromFile,
          name: fileName,
          path: pathFromFile,
        });
        continue;
      }

      const entry: AnyRecord = {
        id: null,
        name: file.name,
        path: file.webkitRelativePath || file.name,
        fileObject: file,
        size: file.size,
        lastModified: file.lastModified,
        type: file.type,
        previewUrl: createTrackedImagePreviewUrl(file),
      };
      entry.id = getContextFileId(entry);
      handleAddFile(entry);
    }

    const uriList = transfer.getData("text/uri-list") || "";
    const textPlain = transfer.getData("text/plain") || "";
    const textCandidates = `${uriList}\n${textPlain}`
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));

    for (const candidate of textCandidates) {
      const path = normalizeDroppedPath(candidate);
      if (!path) {
        continue;
      }
      const name = path.split(/[\\/]/).pop() || path;
      handleAddFile({
        id: path,
        name,
        path,
      });
    }
  }, [createTrackedImagePreviewUrl, handleAddFile, normalizeDroppedPath]);

  const handleComposerPaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const transfer = event.clipboardData;
      if (!transfer) {
        return;
      }

      const fileItems = Array.from(transfer.items || []).filter(
        (item) => item.kind === "file",
      );
      if (fileItems.length === 0) {
        return;
      }

      const pastedFiles = fileItems
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file));
      if (pastedFiles.length === 0) {
        return;
      }

      event.preventDefault();

      const imageNamePattern = /^clipboard-image-(\d+)\.(png|jpg|jpeg|gif|webp|bmp)$/i;
      const nextImageIndex =
        filesInContext.reduce((maxIndex, file) => {
          const name = typeof file?.name === "string" ? file.name : "";
          const match = name.match(imageNamePattern);
          if (!match) {
            return maxIndex;
          }
          const parsed = Number.parseInt(match[1], 10);
          return Number.isFinite(parsed) ? Math.max(maxIndex, parsed) : maxIndex;
        }, 0) + 1;
      let clipboardImageIndex = nextImageIndex;

      pastedFiles.forEach((file, index) => {
        const isImage = file.type.startsWith("image/");
        const fallbackExt = isImage
          ? file.type.split("/")[1] || "png"
          : "bin";
        const fallbackName = `pasted-${Date.now()}-${index + 1}.${fallbackExt}`;
        const name = isImage
          ? `clipboard-image-${clipboardImageIndex++}.${fallbackExt}`
          : (file.name || "").trim() || fallbackName;

        const entry: AnyRecord = {
          id: null,
          name,
          path: file.webkitRelativePath || name,
          fileObject: file,
          size: file.size,
          lastModified: file.lastModified,
          type: file.type,
          previewUrl: createTrackedImagePreviewUrl(file),
        };
        entry.id = getContextFileId(entry);
        handleAddFile(entry);
      });
    },
    [createTrackedImagePreviewUrl, filesInContext, handleAddFile],
  );

  const handleSlashSuggestionSelect = useCallback((commandName: string) => {
    setComposerValue(`/${commandName} `);
  }, []);

  useEffect(() => {
    if (!showSlashSuggestions) {
      setActiveSlashSuggestionIndex(0);
      return;
    }

    setActiveSlashSuggestionIndex((prev) =>
      Math.min(prev, Math.max(0, slashSuggestions.length - 1)),
    );
  }, [showSlashSuggestions, slashSuggestions.length]);

  const handleComposerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey) {
        if (event.key === "Backspace" || event.key === "Delete") {
          if (queuedPrompts.length > 0) {
            event.preventDefault();
            setQueuedPrompts([]);
            return true;
          }
        }
      }

      if (event.altKey && queuedPrompts.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setActiveQueuedPromptIndex((prev) =>
            prev + 1 >= queuedPrompts.length ? 0 : prev + 1,
          );
          return true;
        }

        if (event.key === "ArrowUp") {
          event.preventDefault();
          setActiveQueuedPromptIndex((prev) =>
            prev - 1 < 0 ? queuedPrompts.length - 1 : prev - 1,
          );
          return true;
        }

        if (event.key === "Enter") {
          event.preventDefault();
          handleQueuedPromptSelect(activeQueuedPromptIndex);
          return true;
        }
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey) {
        if (event.key.toLowerCase() === "r" && canRegenerateLatestResponse) {
          event.preventDefault();
          onRegenerateResponse();
          return true;
        }

        if (event.key.toLowerCase() === "k" && canCompactConversation) {
          event.preventDefault();
          handleCompactConversation();
          return true;
        }
      }

      if (!showSlashSuggestions) {
        return false;
      }

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveSlashSuggestionIndex((prev) =>
          prev + 1 >= slashSuggestions.length ? 0 : prev + 1,
        );
        return true;
      }

      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveSlashSuggestionIndex((prev) =>
          prev - 1 < 0 ? slashSuggestions.length - 1 : prev - 1,
        );
        return true;
      }

      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        const selected = slashSuggestions[activeSlashSuggestionIndex];
        if (selected) {
          handleSlashSuggestionSelect(selected.name);
          return true;
        }
      }

      return false;
    },
    [
      activeSlashSuggestionIndex,
      activeQueuedPromptIndex,
      handleSlashSuggestionSelect,
      handleQueuedPromptSelect,
      canRegenerateLatestResponse,
      onRegenerateResponse,
      canCompactConversation,
      handleCompactConversation,
      queuedPrompts,
      showSlashSuggestions,
      slashSuggestions,
    ],
  );

  const totalComposerLinesAdded = currentFileChanges.reduce(
    (sum, file) => sum + (file.linesAdded || 0),
    0,
  );
  const totalComposerLinesRemoved = currentFileChanges.reduce(
    (sum, file) => sum + (file.linesRemoved || 0),
    0,
  );
  const composerStateSummary = currentFileChanges.reduce(
    (acc, file) => {
      const state = fileEntryStates[file.filePath] || "modified";
      if (state === "accepted") {
        acc.accepted += 1;
      } else if (state === "rejected") {
        acc.rejected += 1;
      } else {
        acc.modified += 1;
      }
      return acc;
    },
    { modified: 0, accepted: 0, rejected: 0 },
  );

  const getSendButtonModifier = (
    generating: boolean,
    ready: boolean,
    hasQueuedAction: boolean,
  ) => {
    if (generating) {
      return "generating";
    }
    if (ready) {
      return "ready";
    }
    if (hasQueuedAction) {
      return "queued";
    }
    return "disabled";
  };

  const selectedSessionSummary = chatSessionSummaries.find(
    (session) => session.id === (selectedChatSessionId || activeChatSessionId),
  );
  const [sessionRecencyDayKey, setSessionRecencyDayKey] = useState<string>(() =>
    getLocalDayBoundaryKey(),
  );
  useEffect(() => {
    let timeoutId: number | null = null;

    const scheduleDayBoundaryTick = () => {
      timeoutId = window.setTimeout(() => {
        setSessionRecencyDayKey(getLocalDayBoundaryKey());
        scheduleDayBoundaryTick();
      }, getMsUntilNextLocalMidnight());
    };

    scheduleDayBoundaryTick();

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        setSessionRecencyDayKey(getLocalDayBoundaryKey());
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);
  const groupedSessionSummaries = useMemo(
    () => groupSessionsByRecency(chatSessionSummaries),
    [chatSessionSummaries, sessionRecencyDayKey],
  );
  const selectedSessionTitle = selectedSessionSummary?.title || "New Chat";
  const [dismissedTodoPanelKey, setDismissedTodoPanelKey] = useState<string | null>(null);
  const [isTodoPanelMinimized, setIsTodoPanelMinimized] = useState(false);
  const todoPanelState = useMemo(() => extractTodoPanelState(messages), [messages]);
  const todoPanelKey = useMemo(() => {
    if (!todoPanelState) {
      return null;
    }

    const itemSignature = hashString(
      todoPanelState.items
      .map((item) => `${item.id}:${item.status}:${item.updatedAt}`)
      .join("|"),
    );

    return `${todoPanelState.sessionId}:${todoPanelState.total}:${itemSignature}`;
  }, [todoPanelState]);
  const isTodoPanelVisible = Boolean(todoPanelState) && dismissedTodoPanelKey !== todoPanelKey;

  useEffect(() => {
    if (!todoPanelState) {
      if (dismissedTodoPanelKey !== null) {
        setDismissedTodoPanelKey(null);
      }
      if (isTodoPanelMinimized) {
        setIsTodoPanelMinimized(false);
      }
      return;
    }

    if (todoPanelKey && dismissedTodoPanelKey && todoPanelKey !== dismissedTodoPanelKey) {
      setDismissedTodoPanelKey(null);
    }
  }, [dismissedTodoPanelKey, isTodoPanelMinimized, todoPanelKey, todoPanelState]);

  const handleCloseTodoPanel = useCallback(() => {
    if (!todoPanelKey) {
      return;
    }
    setIsTodoPanelMinimized(false);
    setDismissedTodoPanelKey(todoPanelKey);
  }, [todoPanelKey]);

  const handleToggleTodoPanelMinimized = useCallback(() => {
    setIsTodoPanelMinimized((prev) => !prev);
  }, []);

  const visibleTodoItems = useMemo(
    () => (todoPanelState ? todoPanelState.items.slice(0, 6) : []),
    [todoPanelState],
  );
  const hiddenTodoCount =
    todoPanelState && todoPanelState.total > visibleTodoItems.length
      ? todoPanelState.total - visibleTodoItems.length
      : 0;

  const handleTodoPrefill = useCallback((todo: TodoPanelItem) => {
    const title = todo.title.trim();
    const description = typeof todo.description === "string" ? todo.description.trim() : "";
    const promptParts = [
      `Continue this task: ${title}`,
      description ? `Context: ${description}` : "",
      "Give me the next concrete implementation step and start applying it.",
    ].filter(Boolean);
    setComposerValue(promptParts.join("\n"));
  }, []);

  return (
    <AuiProvider value={assistantUiAui}>
      <ThreadPrimitive.ViewportProvider>
        <div className={`chatBot ${isExpanded ? "expanded" : "collapsed"}`}>
          <div className={`chatbot-session-sidebar ${isSessionListView ? "" : "chatbot-view-hidden"}`}>
            <div className="chatbot-session-sidebar-header">
              <span className="chatbot-header-channel">CHAT</span>
              <div className="chatbot-session-sidebar-actions">
                <button
                  type="button"
                  className="chatbot-new-session-button"
                  onClick={() => {
                    void handleCreateChatSessionFromList();
                  }}
                  title="Start a new chat session"
                  aria-label="Start a new chat session"
                >
                  <PlusCircle width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                </button>
                <button
                  type="button"
                  className="chatbot-delete-session-button"
                  onClick={() => {
                    void handleDeleteChatSession();
                  }}
                  title="Delete selected chat session"
                  aria-label="Delete selected chat session"
                  disabled={!selectedChatSessionId && !activeChatSessionId}
                >
                  <TrashBin width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                </button>
                {onToggleFullscreen && (
                  <>
                    <span className="chatbot-header-separator" aria-hidden="true" />
                    <button
                      type="button"
                      className="chatbot-fullscreen-button"
                      onClick={onToggleFullscreen}
                      title={isFullscreen ? "Exit full screen chat" : "Expand chat to full screen"}
                      aria-label={isFullscreen ? "Exit full screen chat" : "Expand chat to full screen"}
                    >
                      {isFullscreen ? (
                        <Minimize width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                      ) : (
                        <Maximize width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                      )}
                    </button>
                  </>
                )}
                {onHide && (
                  <button
                    type="button"
                    className="chatbot-hide-button"
                    onClick={onHide}
                    title="Hide chat panel"
                    aria-label="Hide chat panel"
                  >
                    <Close width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                  </button>
                )}
              </div>
            </div>
            <div className="chatbot-session-list-header">SESSIONS</div>
            <ul
              className="chatbot-session-list"
              role="listbox"
              aria-label="Chat sessions"
            >
              {chatSessionSummaries.length === 0 ? (
                <li className="chatbot-session-list-empty" role="status" aria-live="polite">
                  <p className="chatbot-session-list-empty-text">No chat sessions yet.</p>
                  <button
                    type="button"
                    className="chatbot-session-list-empty-button"
                    onClick={() => {
                      void handleCreateChatSessionFromList();
                    }}
                    title="Create your first chat session"
                    aria-label="Create your first chat session"
                  >
                    New Chat
                  </button>
                </li>
              ) : null}
              {groupedSessionSummaries.map((group) => (
                <React.Fragment key={group.key}>
                  <li className="chatbot-session-group-label" role="presentation" aria-hidden="true">
                    {group.label}
                  </li>
                  {group.sessions.map((session) => {
                    const isActiveSession =
                      session.id === (selectedChatSessionId || activeChatSessionId);
                    const isNewSession = session.messageCount <= 0;
                    return (
                      <li
                        key={session.id}
                        className={`chatbot-session-list-item ${
                          isActiveSession ? "active" : ""
                        }`}
                        role="option"
                        aria-selected={isActiveSession}
                        tabIndex={0}
                        onClick={() => {
                          void handleOpenChatSessionFromList(session.id);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            void handleOpenChatSessionFromList(session.id);
                          }
                        }}
                        title={session.title}
                      >
                        <span className="chatbot-session-list-row">
                          <span className="chatbot-session-list-title">
                            {session.title}
                          </span>
                          <span className="chatbot-session-list-meta">
                            {isActiveSession && composerSessionActive ? (
                              <span className="chatbot-session-list-badge chatbot-session-list-badge--active">
                                <CliDotsSpinner
                                  className="chatbot-session-list-badge-dot"
                                  label="Generating response"
                                />
                              </span>
                            ) : isActiveSession ? (
                              <span
                                className="chatbot-session-list-badge chatbot-session-list-badge--active"
                                aria-hidden="true"
                              >
                                Active
                              </span>
                            ) : null}
                            {isNewSession ? (
                              <span
                                className="chatbot-session-list-badge chatbot-session-list-badge--new"
                                aria-hidden="true"
                              >
                                New
                              </span>
                            ) : (
                              <span className="chatbot-session-list-count" aria-hidden="true">
                                {session.messageCount} msg{session.messageCount === 1 ? "" : "s"}
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            className="chatbot-session-list-delete-button"
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              void handleDeleteChatSessionById(session.id);
                            }}
                            title={`Delete ${session.title}`}
                            aria-label={`Delete ${session.title}`}
                          >
                            <TrashBin width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                          </button>
                        </span>
                        <span className="chatbot-session-list-time">
                          {formatRelativeTime(session.updatedAt)}
                        </span>
                      </li>
                    );
                  })}
                </React.Fragment>
              ))}
            </ul>
          </div>

          <div className={`chatbot-main ${isSessionListView ? "chatbot-view-hidden" : ""}`}>
            <div className="chatbot-header">
              <div className="chatbot-header-top">
                <span className="chatbot-header-channel">CHAT</span>
                <div className="chatbot-header-actions">
                  <button
                    type="button"
                    className="chatbot-open-session-button"
                    onClick={() => {
                      setIsSessionListView(true);
                    }}
                    title="Back to chat sessions"
                    aria-label="Back to chat sessions"
                  >
                    <ChevronRight
                      width={ICON_SIZE.compact}
                      height={ICON_SIZE.compact}
                      className="chatbot-open-session-icon"
                    />
                  </button>
                  {activeChatSessionId && (
                    <button
                      type="button"
                      className="clear-chat-button"
                      onClick={() => {
                        void onClearChat();
                      }}
                      title="Clear current session conversation"
                      aria-label="Clear current session conversation"
                    >
                      <Refresh width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                    </button>
                  )}
                  {onHide && <span className="chatbot-header-separator" aria-hidden="true" />}
                  {onToggleFullscreen && (
                    <button
                      type="button"
                      className="chatbot-fullscreen-button"
                      onClick={onToggleFullscreen}
                      title={isFullscreen ? "Exit full screen chat" : "Expand chat to full screen"}
                      aria-label={isFullscreen ? "Exit full screen chat" : "Expand chat to full screen"}
                    >
                      {isFullscreen ? (
                        <Minimize width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                      ) : (
                        <Maximize width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                      )}
                    </button>
                  )}
                  {onHide && (
                    <button
                      type="button"
                      className="chatbot-hide-button"
                      onClick={onHide}
                      title="Hide chat panel"
                      aria-label="Hide chat panel"
                    >
                      <Close width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                    </button>
                  )}
                </div>
              </div>
              <div className="chatbot-session-row">
                <h3 className="chatbot-session-title" title={selectedSessionTitle}>
                  {selectedSessionTitle.toUpperCase()}
                </h3>
              </div>
            </div>

            {messages.length === 0 ? (
              <WelcomeBackdrop />
            ) : (
              <div className="chatbot-messages-shell">
                {shouldUseVirtualizedMessages ? (
                  <AssistantThreadVirtualizedMessages
                    messagesVirtuosoRef={messagesVirtuosoRef}
                    virtuosoComponents={virtuosoComponents}
                    assistantUiMessageIds={assistantUiMessageIds}
                    renderChatMessageByAssistantUiId={renderChatMessageByAssistantUiId}
                    onAtBottomStateChange={handleVirtuosoAtBottomStateChange}
                    reserveTurnStartSpace={reserveTurnStartSpace}
                  />
                ) : (
                  <div
                    id="messages"
                    ref={messagesScrollContainerRef}
                    onScroll={handleMessagesScroll}
                  >
                    <ThreadPrimitive.Messages>
                      {({ message }) => renderChatMessageByAssistantUiId(message.id)}
                    </ThreadPrimitive.Messages>
                  </div>
                )}
                {showScrollToLatestButton ? (
                  <button
                    type="button"
                    className="chatbot-scroll-to-latest-button"
                    onClick={handleScrollToLatest}
                    title="Scroll to latest message"
                    aria-label="Scroll to latest message"
                  >
                    <ChevronRight
                      width={ICON_SIZE.compact}
                      height={ICON_SIZE.compact}
                      className="chatbot-scroll-to-latest-icon"
                    />
                  </button>
                ) : null}
              </div>
            )}

            <div
              className="chatbot-sticky-footer"
              ref={footerRef}
            >
        {isTodoPanelVisible && todoPanelState ? (
          <TodoPanel
            stats={{
              completed: todoPanelState.completed,
              total: todoPanelState.total,
              inProgress: todoPanelState.inProgress,
              pending: todoPanelState.pending,
              failed: todoPanelState.failed,
            }}
            items={visibleTodoItems}
            hiddenCount={hiddenTodoCount}
            isMinimized={isTodoPanelMinimized}
            onToggleMinimize={handleToggleTodoPanelMinimized}
            onClose={handleCloseTodoPanel}
            onPrefill={handleTodoPrefill}
          />
        ) : null}
        {activeRunningCommand ? (
          <div
            className="chatbot-running-command-bar"
            role="status"
            aria-live="polite"
            aria-label={`Running command: ${activeRunningCommand}`}
          >
            <CliDotsSpinner className="chatbot-running-command-spinner" />
            <code
              className="chatbot-running-command-text"
              title={activeRunningCommand}
            >
              {activeRunningCommand}
            </code>
          </div>
        ) : null}
        {activeCommandConfirmation ? (
          <div className="chatbot-composer-confirmation">
            <CommandConfirmationMessage
              command={activeCommandConfirmation.command}
              onApprove={activeCommandConfirmation.onApprove}
              onSkip={activeCommandConfirmation.onSkip}
              onAlwaysAllow={activeCommandConfirmation.onAlwaysAllow}
              description={activeCommandConfirmation.description}
              pendingCount={activeCommandConfirmation.pendingCount}
              mode={activeCommandConfirmation.mode}
            />
          </div>
        ) : null}
        {composerSessionActive ? (
          <div className="chatbot-streaming-bar" role="status" aria-live="polite">
            <CliDotsSpinner className="chatbot-streaming-bar-dot" />
            <span className="chatbot-streaming-bar-label">Generating response</span>
          </div>
        ) : null}
        <TextField
          onSubmit={handleComposerSubmit}
          value={composerValue}
          onValueChange={handleComposerValueChange}
          onKeyDown={handleComposerKeyDown}
          onDragEnter={handleComposerDragEnter}
          onDragOver={handleComposerDragOver}
          onDragLeave={handleComposerDragLeave}
          onDrop={handleComposerDrop}
          onPaste={handleComposerPaste}
          composerContextData={composerContextData}
          composerContextActions={composerContextActions}
          placeholder={
            isGenerating
              ? "Add follow-up while generating"
              : "Describe what to build next"
          }
          submitLabel={<Send className="svg-color-stroke-primary" />}
          disabled={
            isSessionTransitioning ||
            Boolean(activeCommandConfirmation) ||
            Boolean(activeRunningCommand) ||
            isConfirmationFlowActive
          }
          containerClassName="chatbot-composer"
          areaClassName={composerAreaClassName}
          textareaClassName="chatbot-composer-textarea"
          topContent={
            <div className="chatbot-composer-top">
              {showSlashSuggestions ? (
                <div
                  className="chatbot-slash-suggestions"
                  role="listbox"
                  aria-label="Slash command suggestions"
                >
                  {slashSuggestions.map((command) => (
                    <button
                      key={command.name}
                      className={`chatbot-slash-suggestion ${
                        command === slashSuggestions[activeSlashSuggestionIndex]
                          ? "active"
                          : ""
                      }`.trim()}
                      type="button"
                      onClick={() => handleSlashSuggestionSelect(command.name)}
                      title={command.description}
                      role="option"
                      aria-selected={
                        command === slashSuggestions[activeSlashSuggestionIndex]
                      }
                    >
                      <span className="chatbot-slash-suggestion-name">
                        /{command.name}
                      </span>
                      <span className="chatbot-slash-suggestion-tags" aria-hidden="true">
                        {command.executeImmediately ? (
                          <span className="chatbot-slash-suggestion-tag chatbot-slash-suggestion-tag--run">
                            Enter inserts
                          </span>
                        ) : null}
                        <span className="chatbot-slash-suggestion-tag">
                          {command.kind === "shell" ? "Shell" : "Built-in"}
                        </span>
                      </span>
                      {command.aliases.length > 0 ? (
                        <span className="chatbot-slash-suggestion-aliases">
                          {command.aliases.map((alias) => `/${alias}`).join(" ")}
                        </span>
                      ) : null}
                      <span className="chatbot-slash-suggestion-description">
                        {command.description}
                      </span>
                    </button>
                  ))}
                  <div className="chatbot-slash-suggestions-help" role="note">
                    ↑↓ select, Enter or Tab insert
                  </div>
                </div>
              ) : null}

              {queuedPrompts.length > 0 ? (
                <div
                  className="chatbot-queued-prompts-preview"
                  role="listbox"
                  aria-label="Queued prompts"
                >
                  <div className="chatbot-queued-prompts-preview-header">
                    <span className="chatbot-queued-prompts-preview-title">
                      Queued Prompts
                    </span>
                    <span className="chatbot-queued-prompts-shortcuts">
                      Alt+↑/↓ move · Alt+Enter load · Cmd/Ctrl+Shift+⌫ clear
                    </span>
                  </div>
                  <div className="chatbot-queued-prompts-list">
                    {queuedPrompts.slice(0, 5).map((prompt, index) => {
                      const isActive = index === activeQueuedPromptIndex;
                      return (
                        <div
                          key={`${prompt}-${index}`}
                          className={`chatbot-queued-prompts-item ${
                            isActive ? "active" : ""
                          }`.trim()}
                        >
                          <button
                            className="chatbot-queued-prompts-item-button"
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            title={prompt}
                            onMouseEnter={() => setActiveQueuedPromptIndex(index)}
                            onClick={() => handleQueuedPromptSelect(index)}
                          >
                            {prompt}
                          </button>
                          <button
                            className="chatbot-queued-prompts-item-remove"
                            type="button"
                            title="Remove queued prompt"
                            aria-label="Remove queued prompt"
                            onClick={() => handleQueuedPromptRemove(index)}
                          >
                            <Close width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                          </button>
                        </div>
                      );
                    })}
                    {queuedPrompts.length > 5 ? (
                      <div className="chatbot-queued-prompts-more">
                        +{queuedPrompts.length - 5} more queued
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {hasPendingComposerEdits ? (
                <div className="chatbot-composer-edit-session">
                    <div className="chatbot-composer-session-row">
                      <button
                        className="chatbot-edit-session-summary"
                        onClick={() =>
                          setIsComposerEditListExpanded((prev) => !prev)
                        }
                        type="button"
                        title="Toggle changed files"
                      >
                        <span className="chatbot-edit-session-chevron">
                          {isComposerEditListExpanded ? "▾" : "▸"}
                        </span>
                        <span className="chatbot-edit-session-label">
                          {currentFileChanges.length} file
                          {currentFileChanges.length !== 1 ? "s" : ""} changed
                        </span>
                        <span className="chatbot-edit-session-stats">
                          {composerStateSummary.modified > 0 ? (
                            <span className="chatbot-edit-session-stat">
                              {composerStateSummary.modified} pending
                            </span>
                          ) : null}
                          {composerStateSummary.accepted > 0 ? (
                            <span className="chatbot-edit-session-stat added">
                              {composerStateSummary.accepted} kept
                            </span>
                          ) : null}
                          {composerStateSummary.rejected > 0 ? (
                            <span className="chatbot-edit-session-stat removed">
                              {composerStateSummary.rejected} undone
                            </span>
                          ) : null}
                        </span>
                        {(totalComposerLinesAdded > 0 ||
                          totalComposerLinesRemoved > 0) && (
                          <span className="chatbot-edit-session-stats">
                            {totalComposerLinesAdded > 0 ? (
                              <span className="chatbot-edit-session-stat added">
                                +{totalComposerLinesAdded}
                              </span>
                            ) : null}
                            {totalComposerLinesRemoved > 0 ? (
                              <span className="chatbot-edit-session-stat removed">
                                -{totalComposerLinesRemoved}
                              </span>
                            ) : null}
                          </span>
                        )}
                      </button>
                      <div className="chatbot-edit-session-actions">
                        <button
                          className="chatbot-edit-session-button keep"
                          onClick={handleComposerKeepAll}
                          type="button"
                          title="Keep all pending chat edits"
                        >
                          Keep
                        </button>
                        <button
                          className="chatbot-edit-session-button undo"
                          onClick={handleComposerUndoAll}
                          type="button"
                          title="Undo all pending chat edits"
                        >
                          Undo
                        </button>
                        <button
                          className="chatbot-edit-session-button icon"
                          onClick={() => {
                            if (currentFileChanges.length > 0) {
                              handleComposerChangeClick(currentFileChanges[0]);
                            }
                          }}
                          type="button"
                          title="Open changes"
                          aria-label="Open changes"
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 16 16"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M8 2.75V9.25"
                              stroke="currentColor"
                              strokeWidth="1.4"
                              strokeLinecap="round"
                            />
                            <path
                              d="M5.75 7L8 9.25L10.25 7"
                              stroke="currentColor"
                              strokeWidth="1.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M3 12.25H13"
                              stroke="currentColor"
                              strokeWidth="1.4"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {isComposerEditListExpanded ? (
                      <div className="chatbot-edit-session-file-list">
                        {currentFileChanges.map((file, index) => {
                          const fileName = file.filePath.split(/[\\/]/).pop();
                          const entryState = fileEntryStates[file.filePath] || "modified";

                          return (
                            <div
                              key={`${file.filePath}-${index}`}
                              className="chatbot-edit-session-file-row"
                            >
                              <button
                                className="chatbot-edit-session-file-item"
                                onClick={() => handleComposerChangeClick(file)}
                                type="button"
                                title={`Open diff for ${file.filePath}`}
                              >
                                <span className="chatbot-edit-session-file-name">
                                  {fileName}
                                </span>
                                <span className="chatbot-edit-session-stat">
                                  {entryState}
                                </span>
                                <span className="chatbot-edit-session-file-stats">
                                  {(file.linesAdded ?? 0) > 0 ? (
                                    <span className="chatbot-edit-session-stat added">
                                      +{file.linesAdded}
                                    </span>
                                  ) : null}
                                  {(file.linesRemoved ?? 0) > 0 ? (
                                    <span className="chatbot-edit-session-stat removed">
                                      -{file.linesRemoved}
                                    </span>
                                  ) : null}
                                </span>
                              </button>
                              <button
                                className="chatbot-edit-session-file-undo"
                                onClick={() => handleComposerUndoFile(file.filePath)}
                                type="button"
                                title={`Undo changes for ${file.filePath}`}
                              >
                                Undo
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                </div>
              ) : null}

              {renderedContextEntries.length > 0 ? (
                <div className="chatbot-inline-context-list">{renderedContextEntries}</div>
              ) : null}
            </div>
          }
          footerContent={({ submit, hasValue, disabled }: any) => (
            <div className="chatbot-composer-toolbar">
              <div className="chatbot-composer-toolbar-left">
                <button
                  className="chatbot-toolbar-icon-button chatbot-toolbar-add-context-button"
                  onClick={handleQuickAddContext}
                  type="button"
                  title={quickAddContextLabel}
                  aria-label={quickAddContextLabel}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M8 3V13M3 8H13"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <AgentSelector
                  selectedAgentId={selectedAgentId}
                  onAgentChange={handleAgentChange}
                  agents={acpAgents}
                  disabled={composerSessionActive}
                  isGenerating={composerSessionActive}
                  compact
                />
                <ModelSelector
                  selectedModel={selectedModel}
                  onModelChange={setSelectedModel}
                  compact
                />
              </div>
              <div className="chatbot-composer-toolbar-right">
                {(() => {
                  const hasQueuedAction = !composerSessionActive && !hasValue && !disabled && queuedPrompts.length > 0;
                  const sendAction = composerSessionActive
                    ? handleForceEndSession
                    : hasQueuedAction
                      ? () => handleQueuedPromptSelect(activeQueuedPromptIndex)
                      : submit;
                  const sendTitle = composerSessionActive
                    ? "End active session"
                    : hasQueuedAction
                      ? "Run queued prompt"
                      : "Send message";
                  const sendLabel = composerSessionActive
                    ? "End active session"
                    : hasQueuedAction
                      ? "Run queued prompt"
                      : "Send message";

                  return (
                    <>
                {queuedPrompts.length > 0 ? (
                  <div className="chatbot-queued-prompts-indicator" title={`${queuedPrompts.length} queued prompt${queuedPrompts.length === 1 ? "" : "s"}`}>
                    <span className="chatbot-queued-prompts-count">
                      Queued {queuedPrompts.length}
                    </span>
                    <button
                      className="chatbot-queued-prompts-clear"
                      type="button"
                      onClick={() => setQueuedPrompts([])}
                      title="Clear queued prompts"
                      aria-label="Clear queued prompts"
                    >
                      <Close width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                    </button>
                  </div>
                ) : null}
                {canCompactConversation ? (
                  <button
                    className="chatbot-toolbar-icon-button chatbot-toolbar-quick-action-button chatbot-toolbar-compact-button"
                    onClick={handleCompactConversation}
                    type="button"
                    disabled={!canCompactConversation}
                    title={
                      composerSessionActive
                        ? `Queue /${compactCommandName} to run after the current response (Cmd/Ctrl+Shift+K)`
                        : `Run /${compactCommandName} to compress conversation history (Cmd/Ctrl+Shift+K)`
                    }
                    aria-label="Compact conversation history"
                  >
                    <DiffCollapse width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                  </button>
                ) : null}
                <button
                  className={`chatbot-toolbar-send-button chatbot-toolbar-pinned-button ${getSendButtonModifier(composerSessionActive, hasValue && !disabled, hasQueuedAction)}`}
                  onClick={sendAction}
                  type="button"
                  disabled={
                    composerSessionActive
                      ? false
                      : disabled || (!hasValue && !hasQueuedAction)
                  }
                  title={sendTitle}
                  aria-label={sendLabel}
                  aria-pressed={composerSessionActive}
                >
                  {composerSessionActive ? (
                    <Close width={ICON_SIZE.control} height={ICON_SIZE.control} />
                  ) : hasQueuedAction ? (
                    <Refresh width={ICON_SIZE.control} height={ICON_SIZE.control} />
                  ) : (
                    <Send />
                  )}
                </button>
                    </>
                  );
                })()}
              </div>
            </div>
          )}
        />
        <div className="chatbot-footer-context-status">
          <div className="chatbot-context-meta-left">
            <span className="chatbot-context-meta-item">Local</span>
            <span className="chatbot-context-meta-separator">|</span>
            <div className="chatbot-context-approvals" ref={approvalMenuRef}>
              <button
                ref={approvalMenuButtonRef}
                className="chatbot-context-approvals-button"
                type="button"
                aria-label="Approval mode"
                id={approvalMenuIdsRef.current.buttonId}
                aria-haspopup="dialog"
                aria-expanded={isApprovalMenuOpen}
                aria-controls={isApprovalMenuOpen ? approvalMenuIdsRef.current.menuId : undefined}
                title={`Approval mode: ${approvalMode}`}
                onClick={() => setIsApprovalMenuOpen((prev) => !prev)}
              >
                <span>{approvalMode}</span>
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M4 6L8 10L12 6"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {isApprovalMenuOpen && (
                <div
                  className="chatbot-context-approvals-menu"
                  id={approvalMenuIdsRef.current.menuId}
                  role="menu"
                  aria-labelledby={approvalMenuIdsRef.current.buttonId}
                >
                  {visibleApprovalModes.map((mode) => (
                    <button
                      key={mode}
                      ref={(node) => {
                        approvalOptionRefs.current[mode] = node;
                      }}
                      className={`chatbot-context-approvals-option ${approvalMode === mode ? "selected" : ""}`}
                      type="button"
                      role="menuitemradio"
                      aria-checked={approvalMode === mode}
                      tabIndex={approvalMode === mode ? 0 : -1}
                      onClick={() => {
                        handleApprovalModeChange(mode);
                      }}
                      onKeyDown={(event) => handleApprovalOptionKeyDown(event, mode)}
                    >
                      {mode}
                    </button>
                  ))}
                  {activeAlwaysAllowConfirmation ? (
                    <>
                      <div className="chatbot-context-approvals-divider" aria-hidden="true" />
                      <button
                        ref={(node) => {
                          approvalOptionRefs.current[approvalAlwaysAllowKey] = node;
                        }}
                        className="chatbot-context-approvals-option chatbot-context-approvals-option--action"
                        type="button"
                        role="menuitem"
                        tabIndex={-1}
                        title={`Always allow: ${activeAlwaysAllowConfirmation.command}`}
                        onClick={() => {
                          void handleApprovalMenuAlwaysAllow();
                        }}
                        onKeyDown={handleApprovalAlwaysAllowKeyDown}
                      >
                        <span className="chatbot-context-approvals-action-title">
                          Always Allow This Command
                        </span>
                        <span className="chatbot-context-approvals-action-subtitle">
                          {activeAlwaysAllowConfirmation.command}
                        </span>
                      </button>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          </div>
          <div
            className="chatbot-context-meta-right"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <span className={`chatbot-context-usage-label${isContextFull ? " full" : isContextWarning ? " warning" : ""}`}>
              {isContextFull ? "Context full" : `${contextUsagePercent}% used`}
            </span>
            <span className="chatbot-context-window-label">{selectedModelContextWindow}</span>
            <span
              className={`chatbot-context-spinner idle${isContextWarning ? " warning" : ""}${isContextFull ? " full" : ""}`}
              style={{ ["--context-usage" as string]: `${contextUsagePercent}%` } as React.CSSProperties}
              aria-hidden="true"
              title={
                isContextFull
                  ? `Context almost full (${contextUsagePercent}% used)`
                  : isContextWarning
                    ? `Context filling up (${contextUsagePercent}% used)`
                    : `Context ${contextUsagePercent}% used`
              }
            />
          </div>
        </div>
        </div>
        </div>
        </div>
      </ThreadPrimitive.ViewportProvider>
    </AuiProvider>
  );
};

// Memoized so App-level state churn (cursor moves, tab focus, footer state)
// doesn't re-render the entire chat panel. Re-renders only when its props
// (auth, isExpanded, pendingDiffChanges, callbacks) actually change.
export default withAuth(React.memo(ChatBot));
