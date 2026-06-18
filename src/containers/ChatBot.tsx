import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";

import withAuth from "../auth/withAuth";
import TextField from "./TextField";
import ChatMessage, {
  globalOpenedDiffs,
  type ChatTurn,
  type ChatTurnState,
  type ChatTimelineEvent,
} from "./ChatMessage";

import ModelSelector, { getModelContextWindow } from "../components/ModelSelector";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { ContextStore } from "../agent/utils/contextStore";

import {
  Send,
  AiAgent,
  Close,
  Folder,
  PlusCircle,
  TrashBin,
  Refresh,
  ChevronRight,
} from "../components/icons";
import WelcomeBackdrop from "../components/WelcomeBackdrop";
import { ICON_SIZE } from "../library/iconSizes";

import "../styles/ChatBot.css";
import { isTauri, dialog } from "../library/tauri";
import { tauriTools, TAURI_LOCAL_TOOLS } from "../library/tauriTools";
import { tauriImport } from "../library/tauriImport";
import { getDesktopWorkspacePath } from "../library/desktopWorkspace";
import { resolveApiUrl, agentHeaders, initDesktopConnection } from "../library/agentApi";
import { eventBus, Events } from "../library/eventBus";
import {
  createChatSessionStore,
  createHttpChatSessionRemoteAdapter,
  type ChatSessionSummary,
  type StoredChatMessage,
} from "../library/chatSessionStore";
import { useSkillsPreferences } from "../hooks/useSkillsPreferences";
import { getEnabledMcpServersFromStorage } from "../library/mcpSettings";
import {
  applyUndoCloseDiffCompletion,
  createUndoCloseDiffPayload,
  type PendingFileChange,
} from "../library/closeDiffTabUndo";
import { handleAIConversationWithTools } from "../agent/chatService";
import { isExtensionTabPath } from "../addons/extensions";
import { getSetting } from "../components/Settings";
import type { TerminalBridgeRef } from "../types/terminalBridge";
// Only enable verbose logging in development mode
const isDevelopment = process.env.NODE_ENV !== "production";

type AnyRecord = Record<string, any>;

type FileChange = PendingFileChange & {
  diff?: string;
  linesAdded?: number;
  linesRemoved?: number;
  newContent?: string;
};

type ChatToolResult = {
  tool?: string;
  name?: string;
  args?: AnyRecord;
  status?: string;
  result?: AnyRecord | null;
};

type ApprovalMode =
  | "Default Approvals"
  | "Bypass Approvals"
  | "Autopilot (Preview)";

const DEFAULT_APPROVAL_MODES = [
  "Default Approvals",
  "Bypass Approvals",
  "Autopilot (Preview)",
] as const;

const TAURI_APPROVAL_MODES = ["Default Approvals"] as const;

const normalizeToolName = (value: unknown): string => {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : "unknown";
};

const toToolStatus = (value: unknown): string => {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim().toLowerCase();
  }
  return "pending";
};

const upsertToolProgress = (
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

type GitSafetyPayload = {
  enabled?: boolean;
  gitDetected?: boolean;
  policyMode?: "off" | "suggest" | "enforce";
  undoHint?: string;
  checkpointHint?: string;
};

type ChatMessagePayload = {
  id?: string;
  message?: string;
  thoughtSteps?: string[];
  isUserSubmitted?: boolean;
  isComplete?: boolean;
  isLoading?: boolean;
  isTemporary?: boolean;
  isStreaming?: boolean;
  autoFixAttempted?: boolean;
  autoFixFailureCount?: number;
  reflectionAttemptCount?: number;
  gitSafety?: GitSafetyPayload;
  toolResults?: ChatToolResult[];
  codeReferences?: any[];
  type?: string;
  command?: string;
  onApprove?: () => Promise<void> | void;
  onSkip?: () => void;
  confirmationMode?: "command" | "question";
  waitingForUserInput?: boolean;
  [key: string]: any;
};

const isToolResultsContinuationMessage = (message: AnyRecord | undefined): boolean => {
  if (!message || message.role !== "user") {
    return false;
  }

  return message.continuationType === "tool_results";
};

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
  const normalized = typeof status === "string" ? status.toLowerCase() : "";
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

const toolNameToKind = (name: string): ChatTimelineEvent["kind"] => {
  switch (name) {
    case "readFile":
    case "read_file":
      return "read";
    case "writeFile":
    case "create_file":
      return "create";
    case "editFile":
    case "replace_string_in_file":
      return "edit";
    case "deleteFile":
      return "delete";
    case "searchFiles":
    case "grep_search":
    case "semantic_search":
    case "grepSearch":
    case "regexSearch":
      return "search";
    case "runTerminalCommand":
    case "run_in_terminal":
    case "executeCommand":
    case "execute_command":
      return "command";
    case "applyDiff":
      return "diff";
    default:
      return "tool";
  }
};

const toolNameToLabel = (name: string): string => {
  switch (name) {
    case "readFile":
    case "read_file":
      return "Read";
    case "writeFile":
    case "create_file":
      return "Created";
    case "editFile":
    case "replace_string_in_file":
      return "Edited";
    case "deleteFile":
      return "Deleted";
    case "searchFiles":
    case "grep_search":
    case "semantic_search":
    case "grepSearch":
    case "regexSearch":
      return "Searched";
    case "runTerminalCommand":
    case "run_in_terminal":
    case "executeCommand":
    case "execute_command":
      return "Ran";
    case "applyDiff":
      return "Applied diff";
    default:
      return "Executed";
  }
};

const toolDetailFromArgs = (name: string, args: AnyRecord | undefined): string | undefined => {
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
    const base = filePath.split("/").pop();
    return base || filePath;
  }

  if (typeof args?.query === "string") {
    return args.query;
  }

  return undefined;
};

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

  const timelineEvents: ChatTimelineEvent[] = (messagePayload.toolResults || []).map(
    (toolResult, index) => {
      const toolName = normalizeToolName(toolResult.name || toolResult.tool);
      return {
        id: `${messagePayload.id || "turn"}-tool-${index}-${toolName}`,
        kind: toolNameToKind(toolName),
        label: toolNameToLabel(toolName),
        detail: toolDetailFromArgs(toolName, toolResult.args),
        status: toTimelineEventStatus(
          toolResult.status,
          Boolean(toolResult.result),
          state === "streaming",
        ),
      };
    },
  );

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
      timelineEvents.length > 0 || (messagePayload.thoughtSteps || []).length > 0
        ? {
            events: timelineEvents,
            thinking: (messagePayload.thoughtSteps || []).filter(
              (step): step is string => typeof step === "string" && step.trim().length > 0,
            ),
          }
        : undefined,
  };
};

type StreamReducerState = {
  answerText: string;
  thoughtText: string;
  streamedToolResults: ChatToolResult[];
};

const splitStreamingThoughtText = (rawThoughtText: string): string[] => {
  if (typeof rawThoughtText !== "string" || rawThoughtText.trim().length === 0) {
    return [];
  }

  return rawThoughtText
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .flatMap((line) => line.match(/[^.!?]+(?:[.!?]+|$)/g) || [line])
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
};

const createInitialStreamReducerState = (): StreamReducerState => ({
  answerText: "",
  thoughtText: "",
  streamedToolResults: [],
});

const applyStreamEventToState = (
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
    };
  }

  if (event.type === "text_delta") {
    return {
      ...state,
      answerText: `${state.answerText}${event.text}`,
    };
  }

  if (event.type === "tool_call") {
    return {
      ...state,
      streamedToolResults: upsertToolProgress(state.streamedToolResults, {
        tool: normalizeToolName(event.payload?.name),
        name: normalizeToolName(event.payload?.name),
        args: (event.payload?.args as AnyRecord) || {},
        status: toToolStatus(event.payload?.status || "pending"),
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

  return {
    ...state,
    streamedToolResults: upsertToolProgress(state.streamedToolResults, {
      tool: normalizeToolName(event.payload?.name),
      name: normalizeToolName(event.payload?.name),
      args: (event.payload?.args as AnyRecord) || {},
      status: toToolStatus(event.payload?.status || "completed"),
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

const applyStreamStateToMessageList = (
  prev: ChatMessagePayload[],
  state: StreamReducerState,
): ChatMessagePayload[] => {
  const updated = [...prev];
  const lastIdx = updated.length - 1;
  if (lastIdx < 0 || updated[lastIdx].isUserSubmitted) {
    return prev;
  }

  const nextThoughtSteps = splitStreamingThoughtText(state.thoughtText);
  const previous = updated[lastIdx];

  const thoughtStepsUnchanged =
    (previous.thoughtSteps || []).length === nextThoughtSteps.length &&
    (previous.thoughtSteps || []).every((step, index) => step === nextThoughtSteps[index]);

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

  updated[lastIdx] = {
    ...previous,
    message: state.answerText,
    thoughtSteps: nextThoughtSteps,
    toolResults: state.streamedToolResults,
    isComplete: false,
    isLoading: true,
    isStreaming: true,
  };

  return updated;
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
  terminalRef?: TerminalBridgeRef;
  onOpenTerminal?: () => void;
  onHide?: () => void;
};

/**
 * Wait for a condition to be true with timeout
 * @param {Function} condition - Function that returns true when ready
 * @param {number} timeout - Maximum time to wait in ms
 * @param {number} interval - Polling interval in ms
 * @returns {Promise<boolean>} - Resolves to true if condition met, false if timeout
 */
const waitForCondition = (
  condition: () => boolean,
  timeout: number,
  interval = 100,
): Promise<boolean> => {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const check = () => {
      if (condition()) {
        resolve(true);
      } else if (Date.now() - startTime >= timeout) {
        resolve(false);
      } else {
        setTimeout(check, interval);
      }
    };
    check();
  });
};

// URL resolution and auth headers are provided by ../library/agentApi

const MAX_INLINE_CONTEXT_FILE_SIZE = 1024 * 1024;
const INLINE_TEXT_FILE_EXTENSIONS = new Set([
  "c",
  "cc",
  "cpp",
  "cs",
  "css",
  "csv",
  "go",
  "h",
  "hpp",
  "html",
  "java",
  "js",
  "json",
  "jsx",
  "md",
  "php",
  "py",
  "rb",
  "rs",
  "sh",
  "sql",
  "svg",
  "ts",
  "tsx",
  "txt",
  "xml",
  "yaml",
  "yml",
]);

const canInlineContextFile = (fileObject: AnyRecord | null | undefined): boolean => {
  if (!fileObject) {
    return false;
  }

  if (
    typeof fileObject.size === "number" &&
    fileObject.size > MAX_INLINE_CONTEXT_FILE_SIZE
  ) {
    return false;
  }

  const mimeType = (fileObject.type || "").toLowerCase();
  if (
    mimeType.startsWith("text/") ||
    /^(application\/(json|javascript|ld\+json|sql|toml|typescript|x-httpd-php|x-sh|xml))$/.test(
      mimeType,
    )
  ) {
    return true;
  }

  const extension = fileObject.name?.split(".").pop()?.toLowerCase();
  return INLINE_TEXT_FILE_EXTENSIONS.has(extension);
};

/**
 * Derive a stable identity string for a context-file entry.
 *
 * Mirrors VS Code's approach where every attachment carries a unique `id`
 * (typically `uri.toString()`).  When the entry already has an explicit `id`
 * we use it directly; otherwise we derive one from the best information
 * available:
 *   1. A full / absolute path (contains separators or a drive letter).
 *   2. A blob: URL (unique per object-URL allocation).
 *   3. A composite of {name, size, lastModified, type} as a last resort.
 */
const getContextFileId = (file: AnyRecord | null | undefined): string => {
  if (!file) {
    return "";
  }

  if (typeof file.id === "string" && file.id.length > 0) {
    return file.id;
  }

  const p = file.path;
  if (typeof p === "string" && p.length > 0) {
    // blob: URLs and absolute / relative-with-separator paths are unique
    if (p.startsWith("blob:") || /[\\/]/.test(p) || /^[A-Za-z]:/.test(p)) {
      return p;
    }
  }

  // Basename-only path from browser picker — build a composite key
  if (
    file.name &&
    typeof file.size === "number" &&
    typeof file.lastModified === "number"
  ) {
    return `${file.name}::${file.size}::${file.lastModified}::${
      file.type || ""
    }`;
  }

  // Fallback: use whatever path we have (may still collide on basenames)
  return p || file.name || "";
};

const isReleaseNotesContextEntry = (
  file: AnyRecord | null | undefined,
): boolean => {
  const path = file?.path;
  return typeof path === "string" && path.startsWith("release://");
};

const isExtensionContextEntry = (
  file: AnyRecord | null | undefined,
): boolean => {
  const p = file?.path;
  return isExtensionTabPath(typeof p === "string" ? p : null);
};

const CONTEXT_EXCLUSION_MATCHERS: Array<
  (file: AnyRecord | null | undefined) => boolean
> = [isReleaseNotesContextEntry, isExtensionContextEntry];

const isExcludedContextEntry = (
  file: AnyRecord | null | undefined,
): boolean => {
  return CONTEXT_EXCLUSION_MATCHERS.some((matcher) => matcher(file));
};

const getContextFilePathFromHandle = async (
  handle: AnyRecord,
  selectedFile: AnyRecord,
): Promise<{ path: string; isWorkspaceRelative: boolean }> => {
  const fallbackPath = handle?.name || selectedFile?.name || "";

  if (
    typeof window === "undefined" ||
    !window.directoryHandle ||
    !handle ||
    typeof window.directoryHandle.resolve !== "function"
  ) {
    return {
      path: fallbackPath,
      isWorkspaceRelative: false,
    };
  }

  try {
    const relativePathParts = await window.directoryHandle.resolve(handle);

    if (Array.isArray(relativePathParts) && relativePathParts.length > 0) {
      return {
        path: relativePathParts.join("/"),
        isWorkspaceRelative: true,
      };
    }
  } catch (error) {
    void error;
  }

  return {
    path: fallbackPath,
    isWorkspaceRelative: false,
  };
};

const buildContextFilePayload = async (
  fileObject: AnyRecord | null | undefined,
  baseFile: AnyRecord,
): Promise<AnyRecord> => {
  const contextFile = {
    name: baseFile.name,
    path: baseFile.path,
    size: fileObject?.size ?? baseFile.size,
    type: fileObject?.type || baseFile.type,
    content: null,
    skippedReason: undefined,
  };

  if (!fileObject) {
    return contextFile;
  }

  if (!canInlineContextFile(fileObject)) {
    const skippedReason =
      typeof fileObject.size === "number" &&
      fileObject.size > MAX_INLINE_CONTEXT_FILE_SIZE
        ? "File exceeds inline context size limit"
        : "File type is not supported for inline context";

    return {
      ...contextFile,
      content: null,
      skippedReason,
    };
  }

  return {
    ...contextFile,
    content: await fileObject.text(),
  };
};

const formatAssistantDisplayMessage = (
  responseText: unknown,
): string => {
  const safeResponse = typeof responseText === "string" ? responseText : "";
  return safeResponse;
};

const normalizeThoughtSteps = (thoughtSteps: unknown[] = []): string[] =>
  Array.isArray(thoughtSteps)
    ? thoughtSteps
        .map((step: unknown) => (typeof step === "string" ? step.trim() : ""))
        .filter((step: string) => step.length > 0)
    : [];

const getToolResultValue = (rawResult: any): AnyRecord => {
  if (!rawResult || typeof rawResult !== "object") {
    return {};
  }

  if (rawResult.value && typeof rawResult.value === "object") {
    return rawResult.value;
  }

  return rawResult;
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

const createMessageId = (prefix: "user" | "assistant" | "system" = "assistant"): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const normalizeText = (value: unknown): string => {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/\r\n/g, "\n");
};

const prefixedDiffLines = (value: string, prefix: string): string => {
  const lines = value.split("\n");
  return lines.map((line) => `${prefix}${line}`).join("\n");
};

const buildSyntheticDiff = (
  filePath: string,
  oldContent: string,
  newContent: string,
): string => {
  return [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    "@@",
    prefixedDiffLines(oldContent, "-"),
    prefixedDiffLines(newContent, "+"),
  ].join("\n");
};

const TERMINAL_REF_TIMEOUT = 6000;
const TERMINAL_READY_TIMEOUT = 15000;

type CommandExecutionResult = {
  result: AnyRecord;
};

const executeCommandConfirmation = async ({
  confirmation,
  terminalRef,
  onOpenTerminal,
  abortSignal,
  onCommand,
}: {
  confirmation: AnyRecord;
  terminalRef?: TerminalBridgeRef;
  onOpenTerminal?: () => void;
  abortSignal?: AbortSignal;
  onCommand?: (e: React.MouseEvent) => void;
}): Promise<CommandExecutionResult> => {
  const isTauriMode = isTauri();

  if (isTauriMode) {
    // TerminalPanel stays mounted even when hidden, so ref can exist while
    // the terminal is actually closed/not ready. Ensure we request opening
    // whenever the terminal isn't ready yet.
    if (onOpenTerminal && !terminalRef?.current?.isTerminalReady?.()) {
      onOpenTerminal();
    }

    const refAvailable = await waitForCondition(
      () => !!terminalRef?.current,
      TERMINAL_REF_TIMEOUT,
    );

    if (!refAvailable) {
      throw new Error("Terminal ref not available after timeout");
    }

    if (!terminalRef?.current) {
      throw new Error("Terminal ref not available");
    }

    if (!terminalRef.current?.isTerminalReady()) {
      const isBridgeTerminalReady = (): boolean => {
        const bridge = terminalRef.current;
        if (!bridge) {
          return false;
        }
        return bridge.isTerminalReady();
      };

      const terminalReady = await waitForCondition(
        isBridgeTerminalReady,
        TERMINAL_READY_TIMEOUT,
      );

      if (!terminalReady) {
        throw new Error("Terminal not ready after timeout");
      }
    }

    const terminalExecutionResult =
      await terminalRef.current?.executeInTerminal(confirmation.command);

    if (!terminalExecutionResult?.success) {
      throw new Error(
        terminalExecutionResult?.error || "Failed to execute in terminal",
      );
    }

    const markerId =
      typeof terminalExecutionResult.commandMarkerId === "number"
        ? terminalExecutionResult.commandMarkerId
        : 0;

    let polledOutput = "";
    if (
      markerId > 0
      && typeof terminalRef.current?.waitForCommandOutput === "function"
    ) {
      try {
        const polledResult = await terminalRef.current.waitForCommandOutput({
          sinceChunkId: markerId,
        });
        if (polledResult?.success && typeof polledResult.output === "string") {
          polledOutput = polledResult.output.trim();
        }
      } catch (pollError) {
        console.warn("Failed to poll terminal output:", pollError);
      }
    }

    return {
      result: {
        output: polledOutput || "Command sent to terminal",
      },
    };
  }

  const _execRes = await fetch(resolveApiUrl("/api/agent/command-confirmation"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...agentHeaders() },
    body: JSON.stringify({
      confirmationId: confirmation.confirmationId,
      approved: true,
      toolArgs: confirmation.toolArgs,
    }),
    signal: abortSignal,
  });

  if (!_execRes.ok) {
    throw new Error(`HTTP error ${_execRes.status}`);
  }

  const execResponse = await _execRes.json();
  return {
    result: execResponse.result,
  };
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

const ChatBot = ({ auth, isExpanded, terminalRef, onOpenTerminal, onHide }: ChatBotProps) => {
  const { workspaceRoot, currentFile } = useWorkspace();
  const { skills: allSkills, loading: skillsLoading } = useSkillsPreferences();

  // Context store instance (persists across renders and accumulates knowledge)
  const contextStoreRef = useRef<ContextStore | null>(null);
  const chatSessionStoreRef = useRef<ReturnType<typeof createChatSessionStore> | null>(
    null,
  );

  const [messages, setMessages] = useState<ChatMessagePayload[]>([]);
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

  const [selectedModel, setSelectedModel] = useState("gpt-5.3-codex");
  const [filesInContext, setFilesInContext] = useState<AnyRecord[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(
    "Default Approvals",
  );
  const [isApprovalMenuOpen, setIsApprovalMenuOpen] = useState(false);
  const isTauriMode = isTauri();
  const selectedModelContextWindow = getModelContextWindow(selectedModel);
  const showContextSpinner = isGenerating && filesInContext.length > 0;
  const contextUsageRatio = useMemo(() => {
    const totalTokens = parseContextWindowTokens(selectedModelContextWindow);
    if (!totalTokens) {
      return 0;
    }
    let usedTokens = estimateConversationTokens(messages);
    for (const file of filesInContext) {
      const content = typeof file?.content === "string" ? file.content : "";
      usedTokens += Math.ceil(content.length / 4);
    }
    return Math.min(usedTokens / totalTokens, 1);
  }, [messages, filesInContext, selectedModelContextWindow]);
  const contextUsagePercent = Math.round(contextUsageRatio * 100);
  const isContextWarning = contextUsageRatio >= 0.7 && contextUsageRatio < 0.9;
  const isContextFull = contextUsageRatio >= 0.9;
  const [currentFileChanges, setCurrentFileChanges] = useState<FileChange[]>([]);
  const [areChangesAccepted, setAreChangesAccepted] = useState(false);
  const [isComposerEditListExpanded, setIsComposerEditListExpanded] =
    useState(true);
  const [composerValue, setComposerValue] = useState("");
  const [queuedPrompts, setQueuedPrompts] = useState<string[]>([]);
  const [activeQueuedPromptIndex, setActiveQueuedPromptIndex] = useState(0);
  const [slashCommands, setSlashCommands] = useState<SlashCommandDescriptor[] | null>(null);
  const [activeSlashSuggestionIndex, setActiveSlashSuggestionIndex] = useState(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<ChatMessagePayload[]>([]);
  const streamReducerStateRef = useRef<StreamReducerState>(
    createInitialStreamReducerState(),
  );
  const messagesEnd = useRef<HTMLDivElement | null>(null);
  const messagesScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const footerRelayoutRafRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollReleaseRafRef = useRef<number | null>(null);
  const programmaticScrollTimeoutRef = useRef<number | null>(null);
  const suppressAutoScrollRef = useRef(false);
  const lastFooterHeightRef = useRef<number>(0);
  const scrollLockRef = useRef(true);
  const approvalMenuRef = useRef<HTMLDivElement | null>(null);
  const approvalMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const approvalOptionRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const approvalMenuIdsRef = useRef({
    buttonId: `approval-mode-button-${Math.random().toString(36).slice(2, 10)}`,
    menuId: `approval-mode-menu-${Math.random().toString(36).slice(2, 10)}`,
  });
  const approvalModes: readonly ApprovalMode[] = isTauriMode
    ? TAURI_APPROVAL_MODES
    : DEFAULT_APPROVAL_MODES;

  useEffect(() => {
    if (isTauriMode && approvalMode !== "Default Approvals") {
      setApprovalMode("Default Approvals");
    }
  }, [isTauriMode, approvalMode]);

  const closeApprovalMenu = (restoreFocus = false) => {
    setIsApprovalMenuOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => approvalMenuButtonRef.current?.focus(), 0);
    }
  };

  useEffect(() => {
    let disposed = false;

    const remoteAdapter = createHttpChatSessionRemoteAdapter({
      resolveSessionUrl: (sessionId) =>
        resolveApiUrl(`/api/agent/chat-sessions/${encodeURIComponent(sessionId)}`),
      getHeaders: () => agentHeaders(),
    });

    const disableRemoteSyncForTests =
      typeof process !== "undefined" && process.env.NODE_ENV === "test";

    const store = createChatSessionStore({
      remoteAdapter,
      disableRemoteSync: disableRemoteSyncForTests,
    });
    chatSessionStoreRef.current = store;

    const bootstrapSessions = async () => {
      try {
        const boot = await store.bootstrap();
        if (disposed) {
          return;
        }

        setActiveChatSessionId(boot.activeSessionId);
        setSelectedChatSessionId(boot.activeSessionId);
        setChatSessionSummaries(boot.sessions);
        setMessages(boot.messages as ChatMessagePayload[]);
      } catch (error) {
        console.error("Failed to bootstrap chat sessions:", error);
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
  }, []);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target;
      if (
        approvalMenuRef.current &&
        target instanceof Node &&
        !approvalMenuRef.current.contains(target)
      ) {
        closeApprovalMenu();
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!isApprovalMenuOpen) {
      return undefined;
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeApprovalMenu(true);
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isApprovalMenuOpen]);

  useEffect(() => {
    if (!isApprovalMenuOpen) {
      return;
    }

    const selectedOption = approvalOptionRefs.current[approvalMode];
    if (selectedOption) {
      window.setTimeout(() => selectedOption.focus(), 0);
    }
  }, [approvalMode, isApprovalMenuOpen]);

  const handleApprovalModeChange = (nextMode: ApprovalMode) => {
    if (!approvalModes.includes(nextMode)) {
      return;
    }
    setApprovalMode(nextMode);
    closeApprovalMenu(true);
  };

  const moveApprovalModeFocus = (direction: 1 | -1) => {
    const currentIndex = approvalModes.indexOf(approvalMode);
    const nextIndex =
      currentIndex >= 0
        ? (currentIndex + direction + approvalModes.length) % approvalModes.length
        : 0;
    const nextMode = approvalModes[nextIndex];
    setApprovalMode(nextMode);
    approvalOptionRefs.current[nextMode]?.focus();
  };

  const handleApprovalOptionKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    mode: (typeof approvalModes)[number],
  ) => {
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      moveApprovalModeFocus(1);
      return;
    }

    if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      moveApprovalModeFocus(-1);
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setApprovalMode(approvalModes[0]);
      approvalOptionRefs.current[approvalModes[0]]?.focus();
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      const lastMode = approvalModes[approvalModes.length - 1];
      setApprovalMode(lastMode);
      approvalOptionRefs.current[lastMode]?.focus();
      return;
    }

    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      handleApprovalModeChange(mode);
    }
  };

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
    if (!composerValue.startsWith("/") || slashCommands !== null) {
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
  }, [composerValue, getClientSlashCommandsEnabled, slashCommands]);
  // Collect file changes from the latest assistant message for footer panel
  useEffect(() => {
    const lastMessage = messages[messages.length - 1];

    // Reset on new user message - check explicitly for user-submitted messages
    // User messages have isUserSubmitted: true, assistant messages have isUserSubmitted: false
    if (lastMessage && lastMessage.isUserSubmitted === true) {
      // Reset on new user message
      setCurrentFileChanges([]);
      setAreChangesAccepted(false);
      setIsComposerEditListExpanded(true);
      return;
    }

    // Only process assistant messages with tool results
    if (
      lastMessage &&
      lastMessage.isUserSubmitted === false &&
      lastMessage?.toolResults
    ) {
      const fileChangesMap = new Map<string, FileChange>();
      lastMessage.toolResults.forEach(({ args, result }: AnyRecord) => {
        const resolvedResult = getToolResultValue(result);
        const filePath =
          resolvedResult?.filePath ||
          resolvedResult?.path ||
          args?.filePath ||
          args?.path;

        if (!filePath) {
          return;
        }

        const hasDirectDiff =
          typeof resolvedResult?.diff === "string" &&
          resolvedResult.diff.length > 0;

        const fallbackOld = normalizeText(args?.old_string ?? args?.oldContent);
        const fallbackNew = normalizeText(args?.new_string ?? args?.newContent);
        const hasFallbackDiff = fallbackOld.length > 0 || fallbackNew.length > 0;

        if (!hasDirectDiff && !hasFallbackDiff) {
          return;
        }

        const diff = hasDirectDiff
          ? resolvedResult.diff
          : buildSyntheticDiff(filePath, fallbackOld, fallbackNew);

        const oldContent = hasDirectDiff
          ? resolvedResult.oldContent
          : fallbackOld;
        const newContent = hasDirectDiff
          ? resolvedResult.newContent ?? resolvedResult.content ?? ""
          : fallbackNew;

        const existing = fileChangesMap.get(filePath);
        fileChangesMap.set(filePath, {
          filePath,
          diff,
          linesAdded:
            resolvedResult.linesAdded ?? (diff.match(/^\+(?!\+)/gm) || []).length,
          linesRemoved:
            resolvedResult.linesRemoved ?? (diff.match(/^-(?!-)/gm) || []).length,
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
        changes.forEach((change) => {
          const diffKey = `${change.filePath}-${hashString(change.diff || "")}`;
          if (!globalOpenedDiffs.has(diffKey)) {
            eventBus.emit(Events.OPEN_DIFF_TAB, {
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
          }
        });

        setCurrentFileChanges(changes);
        setAreChangesAccepted(false); // CRITICAL: Reset when new changes arrive
        setIsComposerEditListExpanded(true);
      }
    }
  }, [messages]);

  // Listen for changes accepted/undone events from inline Keep/Undo buttons
  useEffect(() => {
    const unsubscribeAccepted = eventBus.subscribe(
      Events.CHANGES_ACCEPTED,
      () => {
        console.log("📢 Changes accepted from inline button");
        setAreChangesAccepted(true);
        // CRITICAL: Also clear currentFileChanges so footer disappears
        setCurrentFileChanges([]);
      },
    );

    const unsubscribeUndone = eventBus.subscribe(Events.CHANGES_UNDONE, () => {
      console.log("📢 Changes undone from inline button");
      setAreChangesAccepted(true);
      // CRITICAL: Also clear currentFileChanges so footer disappears
      setCurrentFileChanges([]);
    });

    return () => {
      unsubscribeAccepted();
      unsubscribeUndone();
    };
  }, []);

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
          if (m.isComplete === false) return false;
          return true;
        })
        .map((m) => {
          const rest = { ...m } as AnyRecord;
          delete rest.toolResults;
          return rest;
        });

      void chatSessionStoreRef.current
        .persistSession(activeChatSessionId, messagesToSave as StoredChatMessage[])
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

      // Try to restore from localStorage
      try {
        const savedContext = localStorage.getItem("iris_context_store");
        if (savedContext) {
          const parsed = JSON.parse(savedContext);
          contextStoreRef.current.import(parsed);
          console.log(
            `📂 Restored ${contextStoreRef.current.size()} contexts from storage`,
          );
        }
      } catch (error) {
        console.error("Failed to restore context store:", error);
      }
    }
  }, []);

  // Save context store to localStorage whenever messages change
  useEffect(() => {
    if (contextStoreRef.current && contextStoreRef.current.size() > 0) {
      try {
        const exported = contextStoreRef.current.export();
        localStorage.setItem("iris_context_store", JSON.stringify(exported));
      } catch (error) {
        console.error("Failed to save context store:", error);
      }
    }
  }, [messages]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    setFilesInContext((prev) => {
      const filtered = prev.filter((f) => !isExcludedContextEntry(f));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [filesInContext]);

  // Auto-add current file to context when it changes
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
          const existingFile = prev[existingIndex];

          // Check if we need to update cursor info
          if (
            existingFile.cursorInfo?.line !== currentFile.cursorInfo?.line ||
            existingFile.cursorInfo?.col !== currentFile.cursorInfo?.col ||
            existingFile.cursorInfo?.startLine !==
              currentFile.cursorInfo?.startLine ||
            existingFile.cursorInfo?.endLine !== currentFile.cursorInfo?.endLine
          ) {
            if (isDevelopment) {
              console.log("📝 Updating cursor info for:", currentFile.path);
            }
            // We need to find the index in the filtered list (newFiles)
            const newIndex = newFiles.findIndex(
              (f) => getContextFileId(f) === currentId,
            );
            if (newIndex !== -1) {
              newFiles[newIndex] = {
                ...newFiles[newIndex],
                cursorInfo: currentFile.cursorInfo,
              };
            }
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
    }, [
      currentFile,
    currentFile?.path,
    currentFile?.cursorInfo?.line,
    currentFile?.cursorInfo?.col,
    currentFile?.cursorInfo?.startLine,
    currentFile?.cursorInfo?.endLine,
  ]);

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

  const isAtBottom = (container: HTMLDivElement, threshold = 6): boolean => {
    return container.scrollTop + container.clientHeight >= container.scrollHeight - threshold;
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

  const scrollToBottom = useCallback(() => {
    if (!scrollLockRef.current) {
      return;
    }
    if (suppressAutoScrollRef.current) {
      return;
    }

    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }

    scrollRafRef.current = requestAnimationFrame(() => {
      const container = messagesScrollContainerRef.current;
      if (container && scrollLockRef.current) {
        const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
        const targetTop = maxTop;
        const distance = Math.abs(targetTop - container.scrollTop);
        if (distance < 2) {
          scrollRafRef.current = null;
          return;
        }

        beginProgrammaticScroll();
        if (typeof container.scrollTo === "function") {
          container.scrollTo({
            top: targetTop,
            behavior: "auto",
          });
        } else {
          container.scrollTop = targetTop;
        }
      } else if (messagesEnd.current && scrollLockRef.current) {
        // Fallback for older layouts that still rely on the sentinel element.
        beginProgrammaticScroll();
        messagesEnd.current.scrollIntoView({ behavior: "auto", block: "end" });
      }
      scrollRafRef.current = null;
    });
  }, [beginProgrammaticScroll]);

  const withPersistedAutoScroll = useCallback((fn: () => void) => {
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
      scrollLockRef.current = true;
      scrollToBottom();
    }
  }, [scrollToBottom]);

  const handleComposerValueChange = useCallback((nextValue: string) => {
    const container = messagesScrollContainerRef.current;
    const preservedTop = container?.scrollTop ?? 0;
    const preservedLock = scrollLockRef.current;

    setComposerValue(nextValue);

    // Typing in the composer should never move the chat viewport.
    // Restore scroll position on the next frame in case footer/content
    // relayout nudges the messages container.
    requestAnimationFrame(() => {
      const currentContainer = messagesScrollContainerRef.current;
      if (!currentContainer) {
        return;
      }

      if (Math.abs(currentContainer.scrollTop - preservedTop) < 1) {
        return;
      }

      beginProgrammaticScroll();
      currentContainer.scrollTop = preservedTop;
      scrollLockRef.current = preservedLock;
    });
  }, [beginProgrammaticScroll]);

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
    scrollLockRef.current = atBottom;
    // no-op: we intentionally keep scroll lock internal without a jump button.
  }, []);

  // When generation starts, just relock — the [messages] effect handles
  // the actual scroll-to-bottom via withPersistedAutoScroll.
  useEffect(() => {
    if (isGenerating) {
      scrollLockRef.current = true;
    }
  }, [isGenerating]);

  // Simulate streaming by progressively displaying text character by character
  const simulateStreaming = async (
    text: string,
    newMessages: ChatMessagePayload[],
    setMessagesFn: React.Dispatch<React.SetStateAction<ChatMessagePayload[]>>,
    thoughtSteps: string[] = [],
    autoFixAttempted = false,
    autoFixFailureCount = 0,
    reflectionAttemptCount = 0,
    gitSafety: GitSafetyPayload | undefined = undefined,
  ) => {
    const shouldAnimateTyping = false;
    if (!shouldAnimateTyping) {
      setMessagesFn([
        ...newMessages.slice(0, newMessages.length - 1),
        {
          message: text,
          thoughtSteps,
          autoFixAttempted,
          autoFixFailureCount,
          reflectionAttemptCount,
          gitSafety,
          isUserSubmitted: false,
          isComplete: false,
          isLoading: false,
          isStreaming: false,
        },
      ]);
      return;
    }

    const chars = text.split("");
    const chunkSize = 3; // Display 3 characters at a time for smooth, fluid appearance
    const delayMs = 20; // Balanced delay for natural typing feel

    let displayedText = "";

    for (let i = 0; i < chars.length; i += chunkSize) {
      const chunk = chars.slice(i, i + chunkSize).join("");
      displayedText += chunk;

      setMessagesFn([
        ...newMessages.slice(0, newMessages.length - 1),
        {
          message: displayedText + (i + chunkSize < chars.length ? "▋" : ""), // Add cursor while streaming
          thoughtSteps,
          autoFixAttempted,
          autoFixFailureCount,
          reflectionAttemptCount,
          gitSafety,
          isUserSubmitted: false,
          isComplete: false,
          isLoading: true,
          isStreaming: true,
        },
      ]);

      // Small delay to create typing effect
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    // Final update without cursor
    setMessagesFn([
      ...newMessages.slice(0, newMessages.length - 1),
      {
        message: text,
        thoughtSteps,
        autoFixAttempted,
        autoFixFailureCount,
        reflectionAttemptCount,
        gitSafety,
        isUserSubmitted: false,
        isComplete: false,
        isLoading: false,
        isStreaming: false,
      },
    ]);
  };

  const simulateThoughtStepsStreaming = async (
    thoughtSteps: string[],
    newMessages: ChatMessagePayload[],
    setMessagesFn: React.Dispatch<React.SetStateAction<ChatMessagePayload[]>>,
  ) => {
    if (!thoughtSteps || thoughtSteps.length === 0) {
      return;
    }

    const shouldAnimateThoughtSteps = false;
    if (!shouldAnimateThoughtSteps) {
      setMessagesFn([
        ...newMessages.slice(0, newMessages.length - 1),
        {
          message: "",
          thoughtSteps: [...thoughtSteps],
          isUserSubmitted: false,
          isComplete: false,
          isLoading: true,
          isStreaming: true,
        },
      ]);
      return;
    }

    const delayMs = 180;
    const streamedThoughts: string[] = [];

    for (const step of thoughtSteps) {
      streamedThoughts.push(step);

      setMessagesFn([
        ...newMessages.slice(0, newMessages.length - 1),
        {
          message: "",
          thoughtSteps: [...streamedThoughts],
          isUserSubmitted: false,
          isComplete: false,
          isLoading: true,
          isStreaming: true,
        },
      ]);

      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  };

  const onSendMessage = useCallback(
    async (
      message: string,
      isRegeneration = false,
      options?: {
        preserveLastMessage?: boolean;
        continuationMessageId?: string;
        toolResults?: ChatToolResult[];
      },
    ) => {
      console.group("🚀 onSendMessage Called");
      console.log("📝 Message:", message);
      console.log("🔄 Is Regeneration:", isRegeneration);
      console.log("👤 Auth Status:", auth.isAuthenticated);
      const currentMessages = messagesRef.current;

      const normalizedMessage =
        typeof message === "string" ? message.trimEnd() : "";
      const incomingToolResults = Array.isArray(options?.toolResults)
        ? options.toolResults
        : [];
      const hasIncomingToolResults = incomingToolResults.length > 0;

      if (!normalizedMessage.trim() && !hasIncomingToolResults) {
        console.groupEnd();
        return;
      }

      // Match VS Code chat flow: while a request is running, accept additional
      // prompts and queue them instead of blocking the composer.
      if (isGenerating && !isRegeneration) {
        setQueuedPrompts((prev) => [...prev, normalizedMessage]);
        console.log("📬 Prompt queued while generating");
        console.groupEnd();
        return;
      }

      // Explicitly relock auto-follow on user send, matching VS Code behavior.
      scrollLockRef.current = true;

      // Clear previous diffs when sending a new message
      // Only keep the latest output's diffs
      eventBus.emit(Events.CLEAR_ALL_DIFFS);

      const { isAuthenticated } = auth;

      if (!isAuthenticated) {
        console.warn("⚠️ User not authenticated - showing login message");
        setMessages([
          ...currentMessages,
          { message, isUserSubmitted: true, isComplete: true },
          {
            message: "You must be logged in to use the chatbot.",
            isUserSubmitted: false,
            isComplete: false,
          },
        ]);
        console.groupEnd();
        return;
      }

      console.log("✅ User authenticated - proceeding...");

      const preserveLastMessage = options?.preserveLastMessage === true;
      const continuationMessageId =
        typeof options?.continuationMessageId === "string"
          && options.continuationMessageId.length > 0
          ? options.continuationMessageId
          : null;

      const newMessages = isRegeneration
        ? continuationMessageId
          ? currentMessages.map((msg: ChatMessagePayload) =>
              msg.id === continuationMessageId
                ? {
                    ...msg,
                    type: undefined,
                    command: undefined,
                    confirmationMode: undefined,
                    onApprove: undefined,
                    onSkip: undefined,
                    isUserSubmitted: false,
                    isComplete: false,
                    isLoading: true,
                    isStreaming: true,
                    thoughtSteps: [],
                    toolResults: [],
                    timestamp: new Date().toISOString(),
                  }
                : msg,
            )
          : [
              ...(preserveLastMessage
                ? currentMessages
                : currentMessages.slice(0, currentMessages.length - 1)),
              {
                id: createMessageId("assistant"),
                message: "",
                isUserSubmitted: false,
                isComplete: false,
                isLoading: true,
              },
            ]
        : [
            ...currentMessages,
            ...(!hasIncomingToolResults
              ? [
                  {
                    id: createMessageId("user"),
                    message: normalizedMessage,
                    isUserSubmitted: true,
                    isComplete: false,
                  },
                ]
              : []),
            {
              id: createMessageId("assistant"),
              message: "",
              isUserSubmitted: false,
              isComplete: false,
              isLoading: true,
            },
          ];

      console.log("📨 New messages array length:", newMessages.length);

      setMessages(newMessages);
  messagesRef.current = newMessages;
      setIsGenerating(true);
      streamReducerStateRef.current = createInitialStreamReducerState();

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      try {
        // Use workspaceRoot from context if available, otherwise fallback to window.workspaceStructure.name
        // If neither is available, use null to let the backend decide
        let workspaceRootPath =
          workspaceRoot || window.workspaceStructure?.name || null;

        // If the path is just a name like "social-bot" and we are NOT in Tauri (web mode),
        // we should probably treat it as a web workspace path
        if (
          workspaceRootPath &&
          !workspaceRootPath.includes("/") &&
          !workspaceRootPath.includes("\\")
        ) {
          // It's likely just a name, not a path.
          // If we are in web mode, we might want to prefix it or leave it null if the backend handles it.
          // But the issue is the backend tries to use it as a path.

          // If we are in a real environment (not web), we should probably use null if it's just a name
          // so the backend uses process.cwd()
          if (!window.location.pathname.includes("/workspace/")) {
            workspaceRootPath = null;
          }
        }

        // If workspaceRootPath is still "social-bot" (or any single name) and we are in a local dev environment,
        // it's likely incorrect. Let's force it to null to let the backend use process.cwd()
        if (
          workspaceRootPath &&
          !workspaceRootPath.includes("/") &&
          !workspaceRootPath.includes("\\")
        ) {
          workspaceRootPath = null;
        }

        console.log("Workspacerootpath", workspaceRootPath);

        if (isTauri()) {
          const savedPath = getDesktopWorkspacePath();
          if (savedPath) {
            workspaceRootPath = savedPath;
            console.log(
              "🖥️ Using Tauri workspace path from desktop workspace state:",
              savedPath,
            );
          }
        }

        if (!workspaceRootPath) {
          workspaceRootPath = "/Users/uka.osim/iris";
        }

        if (isDevelopment) {
          console.group("📂 Workspace & Files Context");
          console.log("📁 Workspace Root:", workspaceRootPath);
          console.log("🖥️ Is Tauri:", isTauri());
          console.log(
            "📋 User-selected files:",
            filesInContext.length,
            "files",
          );
        }

        // ✅ Process user-selected files from context panel
        const filesWithContent = [];
        const getSkippedContextReason = (file: AnyRecord): string | null => {
          if (file.type === "folder") {
            return "Folder entries are not read as text files";
          }
          if (file.type === "image") {
            return "Image entries are not read as text files";
          }
          if (
            typeof file.path === "string" &&
            file.path.startsWith("release://")
          ) {
            return "Release notes are app documentation, not workspace files";
          }
          if (
            typeof file.path === "string" &&
            file.path.startsWith("blob:") &&
            !(file.fileObject instanceof File) &&
            !(file.handle && typeof file.handle.getFile === "function")
          ) {
            return "Blob URL entries are not read as text files";
          }
          return null;
        };

        if (
          workspaceRoot &&
          (workspaceRoot.startsWith("/workspace/") || isTauri())
        ) {
          if (isDevelopment) {
            console.group("🔍 Reading user-selected files...");
          }

          for (const file of filesInContext) {
            if (isDevelopment) {
              console.group(`📄 Processing: ${file.name}`);
            }

            const skippedReason = getSkippedContextReason(file);
            if (skippedReason) {
              if (isDevelopment) {
                console.log(
                  `ℹ️ Skipping non-text entry in file context: ${skippedReason}`,
                );
              }
              filesWithContent.push({
                name: file.name,
                path: file.path,
                type: file.type,
                content: null,
                skippedReason,
              });
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            // If file already has content, use it
            if (file.content != null) {
              if (isDevelopment) {
                console.log("✅ Already has content");
              }
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: file.content,
                size: file.content.length,
              });
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            // Prefer browser-provided File objects when available.
            // This keeps blob-backed drops readable in web mode and avoids fs reads.
            if (file.fileObject instanceof File) {
              try {
                filesWithContent.push(
                  await buildContextFilePayload(file.fileObject, file),
                );
              } catch (err: any) {
                console.error("❌ Failed to read selected file:", err);
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              console.groupEnd();
              continue;
            }

            // Web mode: read from file handle
            if (isDevelopment) {
              console.log("Path:", file.path);
              console.log("Has handle:", !!file.handle);
            }

            if (file.handle && typeof file.handle.getFile === "function") {
              try {
                const fileObj = await file.handle.getFile();
                if (isDevelopment) {
                  console.log("📥 File object retrieved, size:", fileObj.size);
                }

                const contextFile = await buildContextFilePayload(
                  fileObj,
                  file,
                );
                if (isDevelopment) {
                  console.log(
                    contextFile.content != null
                      ? "✅ Content read successfully"
                      : `ℹ️ Skipped inline read: ${contextFile.skippedReason}`,
                  );
                }

                filesWithContent.push(contextFile);
              } catch (err: any) {
                if (isDevelopment) {
                  console.error("❌ Failed to read file:", err);
                }
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            // Tauri mode: read file using Tauri API
            if (isTauri()) {
              try {
                const { readTextFile } = await tauriImport(
                  "@tauri-apps/api/fs",
                );
                const content = await readTextFile(file.path);
                if (isDevelopment) {
                  console.log(
                    "✅ Tauri file read successfully:",
                    content.length,
                    "chars",
                  );
                }

                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: content,
                  size: content.length,
                });
              } catch (err: any) {
                console.error("❌ Failed to read Tauri file:", err);
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            if (isDevelopment) {
              console.warn("⚠️ No valid handle for file");
            }
            filesWithContent.push({
              name: file.name,
              path: file.path,
              size: file.size,
              type: file.type,
              content: file.content ?? null,
            });
            if (isDevelopment) {
              console.groupEnd();
            }
          }

          if (isDevelopment) {
            console.log(
              "✅ User-selected files with content:",
              filesWithContent.length,
            );
            console.groupEnd();
          }
        } else {
          if (isDevelopment) {
            console.log(
              "ℹ️ Not a web/Tauri workspace - using filesInContext as-is",
            );
          }

          for (const file of filesInContext) {
            const skippedReason = getSkippedContextReason(file);
            if (skippedReason) {
              filesWithContent.push({
                name: file.name,
                path: file.path,
                type: file.type,
                content: null,
                skippedReason,
              });
              continue;
            }

            if (file.content != null) {
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: file.content,
                size: file.size ?? file.content.length,
                type: file.type,
              });
              continue;
            }

            if (file.fileObject instanceof File) {
              try {
                filesWithContent.push(
                  await buildContextFilePayload(file.fileObject, file),
                );
              } catch (err: any) {
                if (isDevelopment) {
                  console.error("❌ Failed to process selected file:", err);
                }
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              continue;
            }

            filesWithContent.push({
              name: file.name,
              path: file.path,
              size: file.size,
              type: file.type,
              content: null,
            });
          }
        }

        // Get workspace structure if available (for web workspaces)
        // For filesystem-based workspaces, AI will discover it using tools
        let workspaceStructureInfo = null;
        if (workspaceRootPath && workspaceRootPath.startsWith("/workspace/")) {
          // Web workspace - use structure from window if available
          workspaceStructureInfo = window.workspaceStructure || null;
          if (workspaceStructureInfo) {
            console.log(
              "📊 Using workspace structure from window.workspaceStructure",
            );
          } else {
            console.log("⚠️ Web workspace but no structure available");
          }
        } else if (isTauri()) {
          // Tauri workspace - check for structure
          workspaceStructureInfo = window.tauriWorkspaceStructure || null;
          if (workspaceStructureInfo) {
            console.log(
              "📊 Using workspace structure from window.tauriWorkspaceStructure",
            );
          } else {
            console.log("⚠️ Tauri workspace but no structure available");
          }
        } else {
          console.log(
            "📊 Filesystem workspace: AI will discover structure using tools",
          );
        }
        console.groupEnd();

        console.log("🚀 Starting AI conversation with tool execution...");

        // ✅ Call the conversation handler
        const result = await handleAIConversationWithTools({
          initialMessage: normalizedMessage,
          modelId: selectedModel,
          filesInContext: filesWithContent,
          workspaceRoot: workspaceRootPath,
          workspaceStructure: workspaceStructureInfo,
          abortSignal: abortController.signal,
          newMessages,
          incomingToolResults,
          streamHandlers: {
            onThoughtDelta: async (text: string) => {
              if (typeof text !== "string" || text.length === 0) return;
              setMessages((prev) => {
                streamReducerStateRef.current = applyStreamEventToState(
                  streamReducerStateRef.current,
                  { type: "thought_delta", text },
                );
                return applyStreamStateToMessageList(prev, streamReducerStateRef.current);
              });
            },
            onTextDelta: async (text: string) => {
              if (typeof text !== "string" || text.length === 0) return;
              setMessages((prev) => {
                streamReducerStateRef.current = applyStreamEventToState(
                  streamReducerStateRef.current,
                  { type: "text_delta", text },
                );
                return applyStreamStateToMessageList(prev, streamReducerStateRef.current);
              });
            },
            onToolCall: async (payload: AnyRecord) => {
              setMessages((prev) => {
                streamReducerStateRef.current = applyStreamEventToState(
                  streamReducerStateRef.current,
                  { type: "tool_call", payload: payload || {} },
                );
                return applyStreamStateToMessageList(prev, streamReducerStateRef.current);
              });
            },
            onToolResult: async (payload: AnyRecord) => {
              setMessages((prev) => {
                streamReducerStateRef.current = applyStreamEventToState(
                  streamReducerStateRef.current,
                  { type: "tool_result", payload: payload || {} },
                );
                return applyStreamStateToMessageList(prev, streamReducerStateRef.current);
              });
            },
          },
        });
        const resultData = result as AnyRecord;

        // Handle command confirmations (default approvals or auto-approve modes)
        if (resultData.requiresConfirmation) {
          const confirmations = Array.isArray(resultData.pendingConfirmations)
            ? resultData.pendingConfirmations
            : [];

          if (confirmations.length === 0) {
            setMessages([
              ...newMessages.slice(0, newMessages.length - 1),
              {
                message: "I couldn't process the confirmation request.",
                isUserSubmitted: false,
                isComplete: true,
                isLoading: false,
              },
            ]);
            return;
          }

          // Auto-approve for non-default modes
          if (!isTauriMode && approvalMode !== "Default Approvals") {
            const autoExecutedToolResults: ChatToolResult[] = [];
            let failedApprovals = 0;

            for (const confirmation of confirmations) {
              try {
                const execData = await executeCommandConfirmation({
                  confirmation,
                  terminalRef,
                  onOpenTerminal,
                  abortSignal: abortController.signal,
                });

                autoExecutedToolResults.push({
                  tool: confirmation.toolName,
                  name: confirmation.toolName,
                  args: confirmation.toolArgs,
                  status: execData.result?.success ? "completed" : "failed",
                  result: execData.result,
                });
              } catch (error) {
                failedApprovals += 1;
                autoExecutedToolResults.push({
                  tool: confirmation.toolName,
                  name: confirmation.toolName,
                  args: confirmation.toolArgs,
                  status: "failed",
                  result: {
                    success: false,
                    error: (error as Error).message,
                  },
                });
              }
            }

            const successfulCount = confirmations.length - failedApprovals;
            const autoModeLabel =
              approvalMode === "Autopilot (Preview)"
                ? "Autopilot (Preview)"
                : "Bypass Approvals";
            const summary =
              `⚡ ${autoModeLabel} auto-approved ${confirmations.length} command` +
              `${confirmations.length === 1 ? "" : "s"}. ` +
              `${successfulCount} executed, ${failedApprovals} failed.`;

            setMessages([
              ...newMessages.slice(0, newMessages.length - 1),
              {
                message: summary,
                isUserSubmitted: false,
                isComplete: true,
                isLoading: false,
                toolResults: autoExecutedToolResults,
              },
            ]);
            return;
          }

          // Default mode: render command confirmations for user action
          const resolvedConfirmationResults: ChatToolResult[] = [];

          const resumeAfterConfirmations = async (continuationMessageId?: string) => {
            if (resolvedConfirmationResults.length === 0) {
              return;
            }

            await onSendMessage("", true, {
              ...(continuationMessageId
                ? { continuationMessageId }
                : { preserveLastMessage: true }),
              toolResults: resolvedConfirmationResults,
            });
          };

          const showConfirmationAtIndex = (index: number) => {
            const confirmation = confirmations[index];
            if (!confirmation) {
              return;
            }

            const confirmationId =
              typeof crypto !== "undefined" && crypto.randomUUID
                ? `confirm-${crypto.randomUUID()}`
                : `confirm-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 11)}`;

            const queueNext = async (
              continuationMessageId?: string,
              shouldResume = true,
            ) => {
              const nextIndex = index + 1;
              if (nextIndex < confirmations.length) {
                showConfirmationAtIndex(nextIndex);
                return;
              }

              if (!shouldResume) {
                return;
              }

              await resumeAfterConfirmations(continuationMessageId);
            };

            setMessages((prev: ChatMessagePayload[]) => [
              ...prev,
              {
                id: confirmationId,
                type: "command_confirmation",
                sender: "system",
                command: confirmation.command,
                action: confirmation.action,
                target: confirmation.target,
                confirmationData: confirmation,
                onApprove: async () => {
                  setMessages((messagesPrev: ChatMessagePayload[]) =>
                    messagesPrev.map((msg: ChatMessagePayload) =>
                      msg.id === confirmationId
                        ? {
                            ...msg,
                            type: undefined,
                            command: undefined,
                            confirmationMode: undefined,
                            onApprove: undefined,
                            onSkip: undefined,
                            message: `Running command: \`${confirmation.command}\``,
                            isLoading: true,
                            isStreaming: false,
                            isComplete: false,
                          }
                        : msg,
                    ),
                  );

                  try {
                    const isTauriMode = isTauri();
                    const execData = await executeCommandConfirmation({
                      confirmation,
                      terminalRef,
                      onOpenTerminal,
                    });

                    resolvedConfirmationResults.push({
                      tool: confirmation.toolName,
                      name: confirmation.toolName,
                      args: confirmation.toolArgs,
                      status: "completed",
                      result: execData.result,
                    });

                    if (isTauriMode) {
                      setMessages((messagesPrev: ChatMessagePayload[]) =>
                        messagesPrev.map((msg: ChatMessagePayload) =>
                          msg.id === confirmationId
                            ? {
                                ...msg,
                                message: `**Command:** \`${confirmation.command}\`\n\n✓ Executing in terminal...`,
                                isLoading: false,
                                isStreaming: false,
                                isComplete: true,
                              }
                            : msg,
                        ),
                      );
                    } else {
                      const output =
                        execData.result?.output || "Command executed successfully";
                      const exitCode = execData.result?.exitCode;
                      setMessages((messagesPrev: ChatMessagePayload[]) =>
                        messagesPrev.map((msg: ChatMessagePayload) =>
                          msg.id === confirmationId
                            ? {
                                ...msg,
                                message: `**Command:** \`${confirmation.command}\`\n\n**Output:**\n\`\`\`\n${output}\n\`\`\`${
                                  exitCode !== undefined
                                    ? `\n\n**Exit code:** ${exitCode}`
                                    : ""
                                }`,
                                isLoading: false,
                                isStreaming: false,
                                isComplete: true,
                              }
                            : msg,
                        ),
                      );
                    }
                  } catch (error: unknown) {
                    const err = error as AnyRecord;
                    resolvedConfirmationResults.push({
                      tool: confirmation.toolName,
                      name: confirmation.toolName,
                      args: confirmation.toolArgs,
                      status: "failed",
                      result: {
                        success: false,
                        error: err.message || "Command execution failed",
                      },
                    });

                    setMessages((messagesPrev: ChatMessagePayload[]) =>
                      messagesPrev.map((msg: ChatMessagePayload) =>
                        msg.id === confirmationId
                          ? {
                              ...msg,
                              message: `Command execution failed: ${err.message}`,
                              isLoading: false,
                              isStreaming: false,
                              isComplete: true,
                            }
                          : msg,
                      ),
                    );
                  } finally {
                    await queueNext(confirmationId, true);
                  }
                },
                onSkip: () => {
                  resolvedConfirmationResults.push({
                    tool: confirmation.toolName,
                    name: confirmation.toolName,
                    args: confirmation.toolArgs,
                    status: "completed",
                    result: {
                      success: true,
                      skipped: true,
                      output: "Command execution skipped by user",
                    },
                  });

                  setMessages((messagesPrev: ChatMessagePayload[]) =>
                    messagesPrev.map((msg: ChatMessagePayload) =>
                      msg.id === confirmationId
                        ? {
                            ...msg,
                            type: undefined,
                            command: undefined,
                            confirmationMode: undefined,
                            onApprove: undefined,
                            onSkip: undefined,
                            message: "Command execution skipped",
                            isLoading: false,
                            isStreaming: false,
                            isComplete: true,
                          }
                        : msg,
                    ),
                  );

                  void queueNext(confirmationId, false);
                },
                isUserSubmitted: false,
                isComplete: true,
              },
            ]);
          };

          setMessages((prev: ChatMessagePayload[]) =>
            prev.filter((msg: ChatMessagePayload) => !(msg.isLoading && !msg.isUserSubmitted)),
          );
          showConfirmationAtIndex(0);
          return;
        }

        const hasSuspendedTools =
          Array.isArray(resultData.suspendedTools) && resultData.suspendedTools.length > 0;

        if (
          resultData.requiresQuestionConfirmation ||
          (resultData.waitingForUserInput === true && hasSuspendedTools)
        ) {
          const firstSuspension = hasSuspendedTools ? resultData.suspendedTools[0] || {} : {};
          const suspendPayload =
            firstSuspension.suspendPayload &&
            typeof firstSuspension.suspendPayload === "object"
              ? firstSuspension.suspendPayload
              : {};
          const questionText =
            typeof resultData.response === "string" && resultData.response.trim().length > 0
              ? resultData.response.trim()
              : "Additional input is required to continue.";
          const runValue =
            typeof resultData.questionRunValue === "string" &&
            resultData.questionRunValue.trim().length > 0
              ? resultData.questionRunValue.trim()
              : typeof suspendPayload.runValue === "string" &&
                  suspendPayload.runValue.trim().length > 0
                ? suspendPayload.runValue.trim()
                : typeof suspendPayload.defaultValue === "string" &&
                    suspendPayload.defaultValue.trim().length > 0
                  ? suspendPayload.defaultValue.trim()
              : "run";
          const skipValue =
            typeof resultData.questionSkipValue === "string" &&
            resultData.questionSkipValue.trim().length > 0
              ? resultData.questionSkipValue.trim()
              : typeof suspendPayload.skipValue === "string" &&
                  suspendPayload.skipValue.trim().length > 0
                ? suspendPayload.skipValue.trim()
              : "skip";

          const confirmationId = `question-confirm-${Date.now()}`;

          setMessages((prev: ChatMessagePayload[]) => {
            // Clear stale assistant loading rows before rendering question
            // confirmation actions so the process tree stays single-threaded.
            const withoutLoading = prev.filter(
              (msg: ChatMessagePayload) => !(msg.isLoading && !msg.isUserSubmitted),
            );

            return [
              ...withoutLoading,
              {
                id: confirmationId,
                type: "command_confirmation",
                command: questionText,
                confirmationMode: "question",
                onApprove: async () => {
                  await onSendMessage(runValue, true, {
                    continuationMessageId: confirmationId,
                  });
                },
                onSkip: () => {
                  void onSendMessage(skipValue, true, {
                    continuationMessageId: confirmationId,
                  });
                },
                isUserSubmitted: false,
                isComplete: true,
              },
            ];
          });

          return;
        }

        if (resultData.success) {
          let responseText =
            typeof resultData.response === "string" ? resultData.response : "";
          const thoughtSteps = normalizeThoughtSteps(
            Array.isArray(resultData.thoughtSteps)
              ? resultData.thoughtSteps
              : [],
          );

          if (responseText.trim().length === 0) {
            const quotaLikeError =
              typeof resultData.error === "string"
                && /insufficient_quota|exceeded your current quota|quota/i.test(
                  resultData.error,
                );

            responseText = quotaLikeError
              ? "⚠️ You have reached your API quota. Please check billing/plan limits and try again."
              : "⚠️ I couldn't render a response from the agent stream. Please try again.";
          }

          // Don't show tool execution details - keep it clean and human-friendly
          // The AI response already incorporates the tool results naturally

          // If waiting for user input, keep message interactive (not complete)
          const isWaitingForInput = resultData.waitingForUserInput === true;

          // Get tool results from the function return value
          const existingToolResults = resultData.toolResults || [];

          console.log("✅ AI conversation complete...............");
          console.log("🎯 isWaitingForInput:", isWaitingForInput);
          console.log(
            "📦 Tool results to preserve:",
            existingToolResults.length,
          );

          setMessages([
            ...(continuationMessageId
              ? newMessages.map((msg: ChatMessagePayload) =>
                  msg.id === continuationMessageId
                    ? {
                        ...msg,
                        message: responseText,
                        thoughtSteps,
                        isUserSubmitted: false,
                        isComplete: true,
                        isLoading: false,
                        isStreaming: false,
                        waitingForUserInput: isWaitingForInput,
                        isMaxStepsPrompt: resultData.isMaxStepsPrompt === true,
                        toolResults: existingToolResults,
                      }
                    : msg,
                )
              : [
                  ...newMessages.slice(0, newMessages.length - 1),
                  {
                    message: responseText,
                    thoughtSteps,
                    isUserSubmitted: false,
                    isComplete: true,
                    isLoading: false,
                    waitingForUserInput: isWaitingForInput,
                    isMaxStepsPrompt: resultData.isMaxStepsPrompt === true,
                    toolResults: existingToolResults, // Preserve tool results from return value
                  },
                ]),
          ]);
        } else {
          throw new Error(resultData.error);
        }
      } catch (error: unknown) {
        const err = error as AnyRecord;
        console.group("❌ Error Caught");
        console.error("Error type:", err.name);
        console.error("Error message:", err.message);

        if (err.name === "AbortError" || err.name === "CanceledError") {
          console.warn("🛑 Request was cancelled by user");
          setMessages([
            ...(continuationMessageId
              ? newMessages.map((msg: ChatMessagePayload) =>
                  msg.id === continuationMessageId
                    ? {
                        ...msg,
                        message: "_Response cancelled by user._",
                        isUserSubmitted: false,
                        isComplete: true,
                        isLoading: false,
                        isStreaming: false,
                      }
                    : msg,
                )
              : [
                  ...newMessages.slice(0, newMessages.length - 1),
                  {
                    message: "_Response cancelled by user._",
                    isUserSubmitted: false,
                    isComplete: true,
                    isLoading: false,
                  },
                ]),
          ]);
        } else {
          console.error("💥 Unexpected error:", error);

          const rawErrorMessage = String(
            err?.message || (error as AnyRecord)?.error?.message || "",
          );
          const isQuotaError = /insufficient_quota|exceeded your current quota|quota/i.test(
            rawErrorMessage,
          );
          const errorMessage = isQuotaError
            ? "⚠️ You have reached your API quota. Please check billing/plan limits and try again."
            : `Error: ${err.message || "Failed to generate response"}`;

          setMessages([
            ...(continuationMessageId
              ? newMessages.map((msg: ChatMessagePayload) =>
                  msg.id === continuationMessageId
                    ? {
                        ...msg,
                        message: errorMessage,
                        isUserSubmitted: false,
                        isComplete: true,
                        isLoading: false,
                        isStreaming: false,
                      }
                    : msg,
                )
              : [
                  ...newMessages.slice(0, newMessages.length - 1),
                  {
                    message: errorMessage,
                    isUserSubmitted: false,
                    isComplete: true,
                    isLoading: false,
                  },
                ]),
          ]);
        }
        console.groupEnd();
      } finally {
        console.log("🏁 Cleaning up...");
        setIsGenerating(false);
        abortControllerRef.current = null;
        console.log("✅ Cleanup complete");
        console.groupEnd();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      auth,
      isGenerating,
      approvalMode,
      terminalRef,
      onOpenTerminal,
      workspaceRoot,
      filesInContext,
      selectedModel,
      handleAIConversationWithTools,
    ],
  );

  useEffect(() => {
    if (isGenerating || queuedPrompts.length === 0) {
      return;
    }

    const [nextPrompt, ...remaining] = queuedPrompts;
    setQueuedPrompts(remaining);
    void onSendMessage(nextPrompt, false);
  }, [isGenerating, onSendMessage, queuedPrompts]);

  useEffect(() => {
    if (queuedPrompts.length === 0) {
      setActiveQueuedPromptIndex(0);
      return;
    }

    setActiveQueuedPromptIndex((prev) =>
      Math.min(prev, Math.max(0, queuedPrompts.length - 1)),
    );
  }, [queuedPrompts]);

  const onStopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const handleOpenChatSession = useCallback(async (sessionId: string) => {
    const store = chatSessionStoreRef.current;
    if (!store || !sessionId) {
      return;
    }

    try {
      const result = await store.openSession(sessionId, { preferRemote: true });
      setActiveChatSessionId(result.activeSessionId);
      setSelectedChatSessionId(result.activeSessionId);
      setChatSessionSummaries(result.sessions);
      setMessages(result.messages as ChatMessagePayload[]);
      setCurrentFileChanges([]);
      setAreChangesAccepted(false);
      setIsComposerEditListExpanded(true);
      eventBus.emit(Events.CLEAR_ALL_DIFFS);
    } catch (error) {
      console.error("Failed to open chat session:", error);
    }
  }, []);

  const handleCreateChatSession = useCallback(async () => {
    const store = chatSessionStoreRef.current;
    if (!store) {
      return;
    }

    try {
      const result = await store.createSession();
      setActiveChatSessionId(result.activeSessionId);
      setSelectedChatSessionId(result.activeSessionId);
      setChatSessionSummaries(result.sessions);
      setMessages([]);
      setCurrentFileChanges([]);
      setAreChangesAccepted(false);
      setIsComposerEditListExpanded(true);
      eventBus.emit(Events.CLEAR_ALL_DIFFS);
    } catch (error) {
      console.error("Failed to create chat session:", error);
    }
  }, []);

  const handleDeleteChatSession = useCallback(async () => {
    const store = chatSessionStoreRef.current;
    const targetSessionId = selectedChatSessionId || activeChatSessionId;
    if (!store || !targetSessionId) {
      return;
    }

    const selectedSession = chatSessionSummaries.find(
      (session) => session.id === targetSessionId,
    );
    const title = selectedSession?.title || "this chat session";
    const confirmed = await dialog.confirm(
      `Delete ${title}? This action cannot be undone.`,
      { title: "Confirm Delete Session" },
    );

    if (!confirmed) {
      return;
    }

    try {
      const result = await store.deleteSession(targetSessionId);
      setActiveChatSessionId(result.activeSessionId);
      setSelectedChatSessionId(result.activeSessionId);
      setChatSessionSummaries(result.sessions);
      setMessages(result.messages as ChatMessagePayload[]);
      setCurrentFileChanges([]);
      setAreChangesAccepted(false);
      setIsComposerEditListExpanded(true);
      eventBus.emit(Events.CLEAR_ALL_DIFFS);
    } catch (error) {
      console.error("Failed to delete chat session:", error);
    }
  }, [activeChatSessionId, selectedChatSessionId, chatSessionSummaries]);

  const onRegenerateResponse = useCallback(() => {
    const lastQuery = messages[messages.length - 2].message;
    if (typeof lastQuery !== "string") {
      return;
    }
    onSendMessage(lastQuery, true);
  }, [messages, onSendMessage]); // onSendMessage is now stable with useCallback

  const onClearChat = useCallback(async () => {
    if (activeChatSessionId && chatSessionStoreRef.current) {
      try {
        const result = await chatSessionStoreRef.current.persistSession(
          activeChatSessionId,
          [],
        );
        setChatSessionSummaries(result.sessions);
      } catch (error) {
        console.error("Failed to clear active chat session:", error);
      }
    }

    setMessages([]);
    console.log("🗑️ Active conversation cleared");

    // VS Code style: Clear diff tabs via event (session-only, no IndexedDB)
    eventBus.emit(Events.CLEAR_ALL_DIFFS);
    console.log("🗑️ All diff tabs cleared (VS Code style)");
  }, [activeChatSessionId]);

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

  const onContinueAction = useCallback(
    (action: string, data?: unknown) => {
      console.log("Continue action:", action, data);
      // Send the action as a new message to the AI
      onSendMessage(action, false);
    },
    [onSendMessage],
  );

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

  const renderChatMessages = useCallback(() => {
    return messages.map((messagePayload, index) => {
      const turn = buildTurnFromMessage(messagePayload);
      const {
        id,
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
        command,
        onApprove,
        onSkip,
        confirmationMode,
      } = messagePayload;

      // Handle command confirmation messages
      if (type === "command_confirmation") {
        const safeCommand = typeof command === "string" ? command : "";
        const safeOnApprove =
          typeof onApprove === "function" ? onApprove : async () => undefined;
        const safeOnSkip = typeof onSkip === "function" ? onSkip : () => undefined;
        const confirmationData = {
          type: "command_confirmation",
          command: safeCommand,
          onApprove: safeOnApprove,
          onSkip: safeOnSkip,
          mode: confirmationMode,
        } as const;

        return (
          <ChatMessage
            key={id || `msg-${index}`}
            turn={turn}
            isUserSubmitted={isUserSubmitted}
            isComplete={isComplete}
            isLastMessage={index === messages.length - 1}
            onFileClick={handleFileClick}
          >
            {confirmationData}
          </ChatMessage>
        );
      }

      return (
        <ChatMessage
          key={id || `msg-${index}`}
          turn={turn}
          isUserSubmitted={isUserSubmitted}
          isComplete={isComplete}
          isLastMessage={index === messages.length - 1}
          isLoading={isLoading}
          thoughtSteps={thoughtSteps}
          autoFixAttempted={autoFixAttempted}
          autoFixFailureCount={autoFixFailureCount}
          reflectionAttemptCount={reflectionAttemptCount}
          gitSafety={gitSafety}
          onRegenerateResponse={onRegenerateResponse}
          toolResults={toolResults}
          codeReferences={codeReferences}
          onContinueAction={onContinueAction}
          onFileClick={handleFileClick}
          isStreaming={isStreaming}
        >
          {message}
        </ChatMessage>
      );
    });
  }, [messages, onRegenerateResponse, onContinueAction, handleFileClick]);

  const revokeTrackedBlobUrl = useCallback((path: unknown) => {
    if (typeof path !== "string" || !path.startsWith("blob:")) {
      return;
    }

    URL.revokeObjectURL(path);

    if (typeof window !== "undefined" && window.blobUrls) {
      window.blobUrls.delete(path);
    }
  }, []);

  const handleRemoveFile = useCallback((index: number) => {
    setFilesInContext((prev) => {
      const fileToRemove = prev[index];

      revokeTrackedBlobUrl(fileToRemove?.path);

      return prev.filter((_, i) => i !== index);
    });
  }, [revokeTrackedBlobUrl]);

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
        revokeTrackedBlobUrl(incoming.path);
        return prev;
      }

      return [...prev, incoming];
    });
  }, [revokeTrackedBlobUrl]);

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
          .map((filePath) => ({
            id: filePath,
            name: filePath.split(/[\\/]/).pop(),
            path: filePath,
          }));
      } else if (
        typeof window !== "undefined" &&
        typeof window.showOpenFilePicker === "function"
      ) {
        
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
            const entry: AnyRecord = {
              id: null,
              name: selectedFile.name,
              path: selectedFile.webkitRelativePath || selectedFile.name,
              fileObject: selectedFile,
              size: selectedFile.size,
              lastModified: selectedFile.lastModified,
              type: selectedFile.type,
            };
            entry.id = getContextFileId(entry);
            return entry;
          }),
        );
      }

      setFilesInContext((prev) => {
        const existingIds = new Set(prev.map((file) => getContextFileId(file)));
        const nextFiles = [...prev];

        filesToAdd.forEach((file) => {
          if (!file?.path || !file?.name) {
            return;
          }

          if (isExcludedContextEntry(file)) {
            return;
          }

          const incoming = file.id
            ? file
            : { ...file, id: getContextFileId(file) };
          const incomingId = incoming.id;

          if (existingIds.has(incomingId)) {
            return;
          }

          existingIds.add(incomingId);
          nextFiles.push(incoming);
        });

        return nextFiles.length === prev.length ? prev : nextFiles;
      });
    } catch (error: unknown) {
      const err = error as AnyRecord;
      if (err?.name === "AbortError") {
        return;
      }

      console.error("Failed to pick files for context:", err);
    }
  }, []);

  const handleQuickAddContext = useCallback(() => {
    if (!currentFile?.path) {
      handlePickFiles();
      return;
    }

    if (isExcludedContextEntry(currentFile)) {
      return;
    }

    setFilesInContext((prev) => {
      const targetId = getContextFileId(currentFile);
      const alreadyExists = prev.some(
        (file) => getContextFileId(file) === targetId,
      );
      if (alreadyExists) {
        return prev;
      }

      return [...prev, { ...currentFile, id: targetId }];
    });
  }, [currentFile, handlePickFiles]);

  const handleComposerChangeClick = useCallback((file: AnyRecord) => {
    eventBus.emit(Events.OPEN_DIFF_TAB, {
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

  const handleComposerKeepAll = useCallback(() => {
    currentFileChanges.forEach((file) => {
      eventBus.emit(Events.CLOSE_DIFF_TAB, {
        filePath: file.filePath,
        accept: true,
        newContent: file.newContent || "",
      });
    });

    setAreChangesAccepted(true);
    setCurrentFileChanges([]);
    eventBus.emit(Events.CHANGES_ACCEPTED);
  }, [currentFileChanges]);

  const handleComposerUndoAll = useCallback(() => {
    if (currentFileChanges.length === 0) {
      return;
    }

    const pendingFiles = [...currentFileChanges];
    let completedCount = 0;
    const failedPaths = new Set<string>();

    pendingFiles.forEach((file) => {
      eventBus.emit(
        Events.CLOSE_DIFF_TAB,
        createUndoCloseDiffPayload(file, (result) => {
          completedCount += 1;

          if (!result?.success) {
            failedPaths.add(file.filePath);
          }

          if (completedCount !== pendingFiles.length) {
            return;
          }

          setCurrentFileChanges((prev) => {
            const { nextChanges, allUndone } = applyUndoCloseDiffCompletion(
              prev,
              file.filePath,
              result,
            );
            if (allUndone) {
              setAreChangesAccepted(true);
              eventBus.emit(Events.CHANGES_UNDONE);
            }
            return nextChanges;
          });
        }),
      );
    });
  }, [currentFileChanges]);

  const handleComposerUndoFile = useCallback(
    (filePath: string) => {
      const targetFile = currentFileChanges.find((file) => file.filePath === filePath);
      if (!targetFile) {
        return;
      }

      eventBus.emit(
        Events.CLOSE_DIFF_TAB,
        createUndoCloseDiffPayload(targetFile, (result) => {
          if (!result?.success) {
            return;
          }

          setCurrentFileChanges((prev) => {
            const { nextChanges, allUndone } = applyUndoCloseDiffCompletion(
              prev,
              filePath,
              result,
            );
            if (allUndone) {
              setAreChangesAccepted(true);
              eventBus.emit(Events.CHANGES_UNDONE);
            }
            return nextChanges;
          });
        }),
      );
    },
    [currentFileChanges],
  );

  const prevMessageCountRef = useRef(0);

  useEffect(() => {
    const newCount = messages.length;
    const prevCount = prevMessageCountRef.current;
    prevMessageCountRef.current = newCount;

    // Only scroll when a new message is appended or the last message
    // content changes (streaming updates). Avoid triggering on
    // unrelated state updates that re-run this effect.
    if (newCount === 0) {
      return;
    }

    withPersistedAutoScroll(() => {
      // messages changed; preserve follow behavior only if we were already pinned.
    });
  }, [messages, withPersistedAutoScroll]);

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

        // Typing in the composer can resize the footer (auto-grow textarea).
        // Don't force-scroll the chat while the user is actively interacting
        // with footer controls; this avoids jittery movement during typing.
        // When the user is actively interacting with the footer (e.g.
        // typing in the composer), skip all scroll compensation.  The
        // auto-grow textarea triggers shrink→grow resize cycles that
        // cause jittery upward scrolling of the chat.  The browser's
        // own layout keeps the viewport stable without help.
        const activeElement = document.activeElement as HTMLElement | null;
        const isFooterInteraction =
          !!activeElement && !!footerRef.current?.contains(activeElement);
        if (isFooterInteraction) {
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
      if (programmaticScrollReleaseRafRef.current !== null) {
        cancelAnimationFrame(programmaticScrollReleaseRafRef.current);
      }
      if (programmaticScrollTimeoutRef.current !== null) {
        window.clearTimeout(programmaticScrollTimeoutRef.current);
      }
    };
  }, []);

  const hasPendingComposerEdits =
    currentFileChanges.length > 0 && !areChangesAccepted;
  const composerAreaClassName = [
    hasPendingComposerEdits ? "chatbot-composer-area--has-edit-session" : "",
    "chatbot-composer-area",
  ].filter(Boolean).join(" ");
  const quickAddContextLabel = currentFile?.name
    ? `Add ${currentFile.name} to context`
    : "Add files to context";
  const slashPrefixMatch = composerValue.match(/^\/([a-zA-Z0-9-]*)$/);
  const slashPrefix = slashPrefixMatch ? slashPrefixMatch[1].toLowerCase() : null;
  const availableSlashCommands = slashCommands || [];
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

  const handleSlashSuggestionSelect = useCallback((commandName: string) => {
    setComposerValue(`/${commandName} `);
  }, []);

  const handleQueuedPromptSelect = useCallback((index: number) => {
    const selectedPrompt = queuedPrompts[index];
    if (!selectedPrompt) {
      return;
    }

    setComposerValue(selectedPrompt);
    setQueuedPrompts((prev) => prev.filter((_, idx) => idx !== index));
  }, [queuedPrompts]);

  const handleQueuedPromptRemove = useCallback((index: number) => {
    setQueuedPrompts((prev) => prev.filter((_, idx) => idx !== index));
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

  const getSendButtonModifier = (generating: boolean, ready: boolean) =>
    generating ? "generating" : ready ? "ready" : "disabled";

  const selectedSessionSummary = chatSessionSummaries.find(
    (session) => session.id === (selectedChatSessionId || activeChatSessionId),
  );
  const selectedSessionTitle = selectedSessionSummary?.title || "New Chat";

  return (
    <div className={`chatBot ${isExpanded ? "expanded" : "collapsed"}`}>
      <div className="chatbot-header">
        <div className="chatbot-header-top">
          <span className="chatbot-header-channel">CHAT</span>
          <div className="chatbot-header-actions">
            <button
              type="button"
              className="chatbot-new-session-button"
              onClick={() => {
                void handleCreateChatSession();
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
          <button
            type="button"
            className="chatbot-open-session-button"
            onClick={() => {
              const targetSessionId = selectedChatSessionId || activeChatSessionId;
              if (targetSessionId) {
                void handleOpenChatSession(targetSessionId);
              }
            }}
            title="Open selected chat session"
            aria-label="Open selected chat session"
            disabled={
              !selectedChatSessionId || selectedChatSessionId === activeChatSessionId
            }
          >
            <ChevronRight
              width={ICON_SIZE.compact}
              height={ICON_SIZE.compact}
              className="chatbot-open-session-icon"
            />
          </button>

          <h3 className="chatbot-session-title" title={selectedSessionTitle}>
            {selectedSessionTitle.toUpperCase()}
          </h3>

          <div className="chatbot-session-picker" title="Select a chat session">
            <select
              className="chatbot-session-picker-select"
              value={selectedChatSessionId || activeChatSessionId || ""}
              onChange={(event) => {
                setSelectedChatSessionId(event.target.value);
              }}
              aria-label="Select a chat session"
              disabled={chatSessionSummaries.length === 0}
            >
              {chatSessionSummaries.map((session) => (
                <option key={session.id} value={session.id}>
                  {session.title}
                </option>
              ))}
            </select>
            <ChevronRight
              width={ICON_SIZE.compact}
              height={ICON_SIZE.compact}
              className="chatbot-session-picker-icon"
            />
          </div>
        </div>
      </div>

      {messages.length === 0 ? (
        <WelcomeBackdrop />
      ) : (
        <div className="chatbot-messages-shell">
          <div id="messages" ref={messagesScrollContainerRef} onScroll={handleMessagesScroll}>
            {renderChatMessages()}
            <div style={{ float: "left", clear: "both" }} ref={messagesEnd}></div>
          </div>
        </div>
      )}

      <div
        className="chatbot-sticky-footer"
        ref={footerRef}
      >
        <TextField
          onSubmit={onSendMessage}
          value={composerValue}
          onValueChange={handleComposerValueChange}
          onKeyDown={handleComposerKeyDown}
          placeholder={
            isGenerating
              ? "Add follow-up while generating"
              : "Describe what to build next"
          }
          submitLabel={<Send className="svg-color-stroke-primary" />}
          disabled={false}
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

              {filesInContext.length > 0 ? (
                <div className="chatbot-inline-context-list">
                  {filesInContext.map((file, index) => {
                    const isCurrentFile =
                      currentFile &&
                      getContextFileId(file) === getContextFileId(currentFile);
                    const isImage = file.type === "image";
                    const isFolder = file.type === "folder";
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
                        : "FILE";

                    return isFolder ? (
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
                    ) : isImage ? (
                      <div
                        key={
                          file.id || getContextFileId(file) || `ctx-${index}`
                        }
                        className="chatbot-inline-context-chip image"
                        title={file.path}
                      >
                        {file.path && (
                          <img
                            src={file.path}
                            alt=""
                            className="chatbot-inline-context-thumbnail"
                          />
                        )}
                        <span className="chatbot-inline-context-name">
                          {file.name}
                        </span>
                        <button
                          className="chatbot-inline-context-remove"
                          onClick={() => handleRemoveFile(index)}
                          type="button"
                          title="Remove from context"
                          aria-label="Remove from context"
                        >
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 16 16"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M12 4L4 12M4 4L12 12"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </div>
                    ) : (
                      <div
                        key={
                          file.id || getContextFileId(file) || `ctx-${index}`
                        }
                        className={`chatbot-inline-context-chip ${
                          isCurrentFile ? "current" : ""
                        }`.trim()}
                        title={file.path}
                      >
                        <span
                          className={`chatbot-inline-context-ext ${
                            isCurrentFile ? "current" : ""
                          }`.trim()}
                        >
                          {extBadge}
                        </span>
                        <span className="chatbot-inline-context-name">
                          {file.name}
                        </span>
                        <button
                          className="chatbot-inline-context-remove"
                          onClick={() => handleRemoveFile(index)}
                          type="button"
                          title="Remove from context"
                          aria-label="Remove from context"
                        >
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 16 16"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M12 4L4 12M4 4L12 12"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          }
          footerContent={({ submit, hasValue, disabled }: any) => (
            <div className="chatbot-composer-toolbar">
              <div className="chatbot-composer-toolbar-left">
                <button
                  className="chatbot-toolbar-icon-button"
                  onClick={handleQuickAddContext}
                  type="button"
                  title={quickAddContextLabel}
                  aria-label={quickAddContextLabel}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M8 3V13M3 8H13"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <div
                  className={`chatbot-toolbar-agent-icon ${
                    isGenerating ? "generating" : ""
                  }`.trim()}
                  title={isGenerating ? "Generating…" : "Agent mode"}
                >
                  <AiAgent width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                </div>
                <ModelSelector
                  selectedModel={selectedModel}
                  onModelChange={setSelectedModel}
                  compact
                />
              </div>
              <div className="chatbot-composer-toolbar-right">
                {(() => {
                  const canQueuePrompt = isGenerating && hasValue && !disabled;
                  const sendAction = canQueuePrompt
                    ? submit
                    : isGenerating
                      ? onStopGeneration
                      : submit;
                  const sendTitle = canQueuePrompt
                    ? "Queue follow-up prompt"
                    : isGenerating
                      ? "Stop generating"
                      : "Send message";
                  const sendLabel = canQueuePrompt
                    ? "Queue follow-up prompt"
                    : isGenerating
                      ? "Stop generating"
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
                <button
                  className={`chatbot-toolbar-send-button chatbot-toolbar-pinned-button ${getSendButtonModifier(isGenerating, hasValue && !disabled)}`}
                  onClick={sendAction}
                  type="button"
                  disabled={!isGenerating && (!hasValue || disabled)}
                  title={sendTitle}
                  aria-label={sendLabel}
                  aria-pressed={isGenerating}
                >
                  {canQueuePrompt ? (
                    <Send />
                  ) : isGenerating ? (
                    <Close width={ICON_SIZE.control} height={ICON_SIZE.control} />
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
                aria-haspopup={approvalModes.length > 1 ? "dialog" : undefined}
                aria-expanded={approvalModes.length > 1 ? isApprovalMenuOpen : false}
                aria-controls={
                  approvalModes.length > 1 && isApprovalMenuOpen
                    ? approvalMenuIdsRef.current.menuId
                    : undefined
                }
                title={`Approval mode: ${approvalMode}`}
                onClick={() => {
                  if (approvalModes.length <= 1) {
                    return;
                  }
                  setIsApprovalMenuOpen((prev) => !prev);
                }}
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
              {isApprovalMenuOpen && approvalModes.length > 1 && (
                <div
                  className="chatbot-context-approvals-menu"
                  id={approvalMenuIdsRef.current.menuId}
                  role="radiogroup"
                  aria-labelledby={approvalMenuIdsRef.current.buttonId}
                >
                  {approvalModes.map((mode) => (
                    <button
                      key={mode}
                      ref={(node) => {
                        approvalOptionRefs.current[mode] = node;
                      }}
                      className={`chatbot-context-approvals-option ${approvalMode === mode ? "selected" : ""}`}
                      type="button"
                      role="radio"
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
            <span className="chatbot-context-window-label">{selectedModelContextWindow}</span>
            <span
              className={`chatbot-context-spinner ${showContextSpinner ? "loading" : "idle"}${isContextWarning ? " warning" : ""}${isContextFull ? " full" : ""}`}
              style={{ ["--context-usage" as string]: `${contextUsagePercent}%` } as React.CSSProperties}
              aria-hidden="true"
              title={
                showContextSpinner
                  ? "Loading context"
                  : isContextFull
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
  );
};

export default withAuth(ChatBot);
