import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  useImperativeHandle,
  forwardRef,
} from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isAbsolute } from "@tauri-apps/api/path";
import { useTheme } from "../contexts/ThemeContext";
import { getTheme, normalizeThemeMode } from "../library/theme";
import { fileSystem, isTauri } from "../library/tauri";
import { getWorkspaceRoot } from "../library/workspaceIdentity";
import { recordValidationEvidence } from "../library/validationEvidence";
import {
  loadTerminalAllowOutsideWorkspaceLinks,
  parseTerminalAllowOutsideWorkspaceLinks,
  TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_SETTING_ID,
} from "./linkSettings";
import { uiZoomLevelToScale } from "../library/appZoom";
import { ICON_SIZE } from "../library/iconSizes";
import { eventBus, Events } from "../library/eventBus";
import {
  Folder,
  Warning,
  Zap,
  Edit,
  Refresh,
  Close,
  Minimize,
  PlusCircle,
} from "../components/icons";
import type {
  CommandTaskInfo,
  CommandTaskStatus,
  ExecuteInTerminalResult,
  GetTerminalOutputParams,
  GetTerminalOutputResult,
  TerminalBridgeHandle,
  TerminalContext,
  WaitForCommandOutputParams,
  WaitForCommandOutputResult,
} from "./bridge";
import "./Xterm.css";
import "./TerminalPanel.css";
import "./TerminalSecurity.css";
import { OwnedTerminalRegistry } from "./commandLifecycle";

const ownedTerminals = new OwnedTerminalRegistry({
  create: (workingDir) => invoke<string>("create_terminal", { workingDir, startPaused: true }),
  listenOutput: (id, callback) => listen<string>(`terminal-output-${id}`, (event) => callback(event.payload)),
  listenExit: (id, callback) => listen(`terminal-exit-${id}`, callback),
  resume: (terminalId) => invoke("resume_terminal_output", { terminalId }),
  close: (terminalId) => invoke("close_terminal", { terminalId }),
});

// Shared registries are namespaced by instance key to avoid cross-instance collisions.
const globalTerminalSessions = new Map();
const globalTerminalCreationLocks = new Map();
const globalTerminalInitializationGenerations = new Map<string, number>();

// Resolve xterm theme from the active app theme tokens.
const getXtermTheme = (mode: string) => {
  const resolvedTheme = getTheme(normalizeThemeMode(mode));
  const terminal = resolvedTheme.terminal;

  return {
    background: terminal.background,
    foreground: terminal.text,
    cursor: terminal.cursor,
    selectionBackground: terminal.selection,
    black: terminal.black,
    red: terminal.red,
    green: terminal.green,
    yellow: terminal.yellow,
    blue: terminal.blue,
    magenta: terminal.magenta,
    cyan: terminal.cyan,
    white: terminal.white,
    brightBlack: terminal.brightBlack,
    brightRed: terminal.brightRed,
    brightGreen: terminal.brightGreen,
    brightYellow: terminal.brightYellow,
    brightBlue: terminal.brightBlue,
    brightMagenta: terminal.brightMagenta,
    brightCyan: terminal.brightCyan,
    brightWhite: terminal.brightWhite,
  };
};

const isColorDark = (color: string): boolean => {
  const value = color.trim();

  const hexMatch = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = hex
        .split("")
        .map((char) => char + char)
        .join("");
    }

    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return luminance < 0.5;
  }

  const rgbMatch = value.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i,
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return luminance < 0.5;
  }

  return true;
};

const isMacPlatform = (): boolean => {
  const platformInfo =
    (navigator as any)?.userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    "";
  return /mac|iphone|ipad|ipod/i.test(platformInfo);
};

const shouldActivateTerminalLink = (event: MouseEvent): boolean => {
  if (event.button !== 0) {
    return false;
  }

  return isMacPlatform() ? event.metaKey : event.ctrlKey;
};

const resolvePathAgainstCwd = (cwd: string | null, filePath: string): string => {
  const normalized = filePath.trim();
  if (!normalized) return normalized;

  if (
    normalized.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(normalized) ||
    normalized.startsWith("\\\\")
  ) {
    return normalized;
  }

  if (!cwd) return normalized;

  const separator = cwd.includes("\\") ? "\\" : "/";
  const base = cwd.endsWith("/") || cwd.endsWith("\\") ? cwd.slice(0, -1) : cwd;
  return `${base}${separator}${normalized}`;
};

const getTerminalFontFamily = () => {
  const rootStyles = window.getComputedStyle(document.documentElement);
  const fontFamily = rootStyles.getPropertyValue("--app-mono-font-family").trim();
  return (
    fontFamily ||
    "\"SF Mono\", Monaco, \"Cascadia Code\", \"Roboto Mono\", Consolas, \"Courier New\", monospace"
  );
};

const DEFAULT_TERMINAL_FONT_SIZE_BASE_PX = 12;
const TERMINAL_INIT_TIMEOUT_MS = 90000;
const MAX_TERMINAL_OUTPUT_CHUNKS = 1200;
const MAX_TERMINAL_CAPTURE_CHARS = 12000;
const TERMINAL_CURSOR_BLINK_ENABLED = true;
const MAX_TRACKED_COMMAND_TASKS = 200;
const COMPLETION_SIGNAL_BUFFER_MAX_CHARS = 4096;
const COMPLETION_SIGNAL_REGEX = /\u001b\]633;D;(-?\d+)(?:\u0007|\u001b\\)/g;
const CWD_SIGNAL_REGEX = /\u001b\]633;P;Cwd=([^\u0007]*?)(?:\u0007|\u001b\\)/;
const COMMAND_LINE_SIGNAL_REGEX =
  /\u001b\]633;E;((?:\\x[0-9a-f]{2}|\\\\|[^\u0007\u001b])*)(?:\u0007|\u001b\\)/gi;
// Any OSC 633 sequence means the shell has VS Code-style integration, so we can
// trust its command-completion signals instead of guessing from output timing.
const SHELL_INTEGRATION_SEQUENCE_PREFIX = "\u001b]633;";
// Fallback only, for shells without integration: how long terminal output must
// stay quiet after a submitted command before we re-scan the working directory.
const TERMINAL_WORKSPACE_SIGNAL_IDLE_MS = 500;

// Sleeps for ms, but resolves immediately if signal fires first instead of
// waiting out the rest of the interval. Used by waitForCommandOutput's poll
// loop so a caller's cancellation is noticed right away rather than only
// after the current poll interval elapses.
const sleepUnlessAborted = (ms: number, signal?: AbortSignal): Promise<void> => {
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
};

type TerminalCommandTask = CommandTaskInfo;

const globalTerminalCommandTasks = new Map<string, TerminalCommandTask>();
const globalTerminalActiveTaskIds = new Map<string, string>();
const globalTerminalInputGenerations = new Map<string, number>();
const globalTerminalWriteQueues = new Map<string, Promise<void>>();
const globalTerminalOutputChunks: TerminalOutputChunk[] = [];
const globalTerminalOutputChunkCounts = new Map<string, number>();
const globalNextTerminalOutputChunkIdRef = { current: 1 };
const globalPendingTerminalCleanupIds = new Set<string>();
const observedTerminalCleanupTails = new WeakSet<Promise<void>>();

export const pruneSettledCommandTasks = (
  tasks: Map<string, TerminalCommandTask>,
  maxTasks = MAX_TRACKED_COMMAND_TASKS,
): void => {
  if (tasks.size <= maxTasks) {
    return;
  }

  const settledTasks = Array.from(tasks.values())
    .filter((task) => task.status === "completed" || task.status === "failed")
    .sort((a, b) => a.updatedAt - b.updatedAt);
  const removalCount = Math.min(tasks.size - maxTasks, settledTasks.length);
  for (let index = 0; index < removalCount; index += 1) {
    tasks.delete(settledTasks[index].taskId);
  }
};

export const findLatestCommandTask = (
  tasks: Map<string, TerminalCommandTask>,
  {
    chatSessionId,
    workspaceRoot,
    panelScope,
  }: {
    chatSessionId: string;
    workspaceRoot: string | null;
    panelScope: string;
  },
): TerminalCommandTask | undefined =>
  [...tasks.values()]
    .reverse()
    .find(
      (task) =>
        task.chatSessionId === chatSessionId &&
        task.workspaceRoot === workspaceRoot &&
        task.panelScope === panelScope,
    );

export const isCommandTaskOwnershipCurrent = ({
  taskId,
  task,
  activeTaskId,
  inputGeneration,
}: {
  taskId: string;
  task?: TerminalCommandTask;
  activeTaskId?: string;
  inputGeneration?: number;
}): boolean =>
  Boolean(
    task &&
      task.taskId === taskId &&
      task.status !== "completed" &&
      task.status !== "failed" &&
      activeTaskId === taskId &&
      task.inputGeneration === inputGeneration,
  );

export const canDiscardTerminalOwnership = ({
  terminalId,
  tasks,
  activeTaskIds,
  writeQueues,
}: {
  terminalId: string;
  tasks: Map<string, TerminalCommandTask>;
  activeTaskIds: Map<string, string>;
  writeQueues: Map<string, Promise<void>>;
}): boolean => {
  if (writeQueues.has(terminalId)) {
    return false;
  }

  const activeTaskId = activeTaskIds.get(terminalId);
  const activeTask = activeTaskId ? tasks.get(activeTaskId) : undefined;
  return (
    !activeTask ||
    activeTask.status === "completed" ||
    activeTask.status === "failed"
  );
};

type TerminalGlobalCleanupState = {
  tasks: Map<string, TerminalCommandTask>;
  activeTaskIds: Map<string, string>;
  inputGenerations: Map<string, number>;
  writeQueues: Map<string, Promise<void>>;
  outputChunks: TerminalOutputChunk[];
  outputChunkCounts: Map<string, number>;
  pendingCleanupIds: Set<string>;
};

export const flushDeferredTerminalCleanup = (
  terminalId: string,
  state: TerminalGlobalCleanupState,
): boolean => {
  if (
    !state.pendingCleanupIds.has(terminalId) ||
    !canDiscardTerminalOwnership({
      terminalId,
      tasks: state.tasks,
      activeTaskIds: state.activeTaskIds,
      writeQueues: state.writeQueues,
    })
  ) {
    return false;
  }

  const retainedChunks = state.outputChunks.filter(
    (chunk) => chunk.terminalId !== terminalId,
  );
  state.outputChunks.splice(0, state.outputChunks.length, ...retainedChunks);
  state.outputChunkCounts.delete(terminalId);
  state.activeTaskIds.delete(terminalId);
  state.inputGenerations.delete(terminalId);
  for (const [taskId, task] of state.tasks) {
    if (task.terminalId === terminalId) {
      state.tasks.delete(taskId);
    }
  }
  state.pendingCleanupIds.delete(terminalId);
  return true;
};

const globalTerminalCleanupState: TerminalGlobalCleanupState = {
  tasks: globalTerminalCommandTasks,
  activeTaskIds: globalTerminalActiveTaskIds,
  inputGenerations: globalTerminalInputGenerations,
  writeQueues: globalTerminalWriteQueues,
  outputChunks: globalTerminalOutputChunks,
  outputChunkCounts: globalTerminalOutputChunkCounts,
  pendingCleanupIds: globalPendingTerminalCleanupIds,
};

const flushGlobalTerminalCleanup = (terminalId: string): boolean => {
  const cleaned = flushDeferredTerminalCleanup(
    terminalId,
    globalTerminalCleanupState,
  );
  if (cleaned) {
    return true;
  }

  const queueTail = globalTerminalWriteQueues.get(terminalId);
  if (queueTail && !observedTerminalCleanupTails.has(queueTail)) {
    observedTerminalCleanupTails.add(queueTail);
    void queueTail.finally(() => {
      observedTerminalCleanupTails.delete(queueTail);
      flushGlobalTerminalCleanup(terminalId);
    });
  }
  return false;
};

const requestGlobalTerminalCleanup = (terminalId: string): boolean => {
  globalPendingTerminalCleanupIds.add(terminalId);
  return flushGlobalTerminalCleanup(terminalId);
};

export type TerminalTab = {
  id: string;
  chatSessionId?: string;
};

type TerminalHistoryEntry = {
  id: number;
  content: string;
  type: string;
  timestamp: Date;
};

type SimulatedTerminalState = {
  history: TerminalHistoryEntry[];
  currentInput: string;
  commandHistory: string[];
  historyIndex: number;
};

type TerminalOutputChunk = {
  id: number;
  text: string;
  timestamp: number;
  source: "terminal" | "synthetic";
  terminalId?: string;
};

const createTerminalTab = (): TerminalTab => ({
  id: `terminal-tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
});

export const getTerminalTabsAfterClose = (
  tabs: TerminalTab[],
  tabId: string,
  replacementTab: TerminalTab,
): TerminalTab[] => {
  const closingTab = tabs.find((tab) => tab.id === tabId);
  if (!closingTab || (tabs.length <= 1 && !closingTab.chatSessionId)) {
    return tabs;
  }
  return tabs.length === 1
    ? [replacementTab]
    : tabs.filter((tab) => tab.id !== tabId);
};

const createSimulatedTerminalState = (): SimulatedTerminalState => ({
  history: [],
  currentInput: "",
  commandHistory: [],
  historyIndex: -1,
});

const normalizeWorkspacePath = (path: string): string => {
  let normalized = path.trim();

  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1).trim();
  }

  if (normalized.startsWith("file://")) {
    try {
      const fileUrl = new URL(normalized);
      normalized = decodeURIComponent(fileUrl.pathname);
    } catch (error) {
      console.warn("⚠️ Failed to parse file URL workspace path:", error);
    }
  }

  return normalized;
};

const isLikelyAbsolutePath = (path: string): boolean => {
  if (!path) {
    return false;
  }

  // Unix absolute path
  if (path.startsWith("/")) {
    return true;
  }

  // Windows drive letter absolute path, e.g. C:\\repo
  if (/^[A-Za-z]:[\\/]/.test(path)) {
    return true;
  }

  // UNC path, e.g. \\\\server\\share
  if (path.startsWith("\\\\")) {
    return true;
  }

  return false;
};

const getTerminalFontSizeBasePx = () => {
  const rootStyles = window.getComputedStyle(document.documentElement);
  const rawValue = rootStyles
    .getPropertyValue("--app-chat-terminal-font-size-base")
    .trim();
  const parsedValue = Number.parseFloat(rawValue);
  return Number.isFinite(parsedValue) && parsedValue > 0
    ? parsedValue
    : DEFAULT_TERMINAL_FONT_SIZE_BASE_PX;
};

const getTerminalFontSize = (uiZoom = 0) => {
  const baseSize = getTerminalFontSizeBasePx();
  const rawSize = baseSize * uiZoomLevelToScale(uiZoom);
  const fontSize = Number(rawSize.toFixed(2));
  return Number.isFinite(fontSize) ? fontSize : baseSize;
};

const isTerminalInitTimeoutError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("Terminal initialization timed out");
};

const stripAnsiSequences = (value: string): string => {
  return value
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b[@-_]/g, "");
};

const sanitizeTerminalOutput = (value: string): string => {
  const stripped = stripAnsiSequences(value);
  return stripped
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[\u0008\u000B\u000C]/g, "");
};

export const sanitizeTerminalOutputForDisplay = (value: string): string => {
  return sanitizeTerminalOutput(value);
};

export const countSubmittedTerminalLines = (data: string): number => {
  return (data.match(/\r\n|\r|\n/g) || []).length;
};

// Sentinel stored in terminalActiveTaskIdByTerminalIdRef when a user submits
// a command by typing directly into the terminal (the onData path), rather
// than through executeInTerminal. Manual input never gets its own taskId,
// but it does take over the PTY's foreground process just like an
// executeInTerminal-launched command would — so any previously-approved
// taskId recorded for that terminal must stop being considered "current"
// the moment the user submits their own command line, otherwise
// interruptCommand could still send Ctrl+C to that unrelated manual command.
export const MANUAL_TERMINAL_INPUT_TASK_MARKER = "manual-terminal-input";

export async function runSerializedTerminalOperation<T>(
  queue: Map<string, Promise<void>>,
  terminalId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previousOperation = queue.get(terminalId) ?? Promise.resolve();
  const operationResult = previousOperation
    .catch(() => undefined)
    .then(operation);
  const queueTail = operationResult.then(
    () => undefined,
    () => undefined,
  );
  queue.set(terminalId, queueTail);

  try {
    return await operationResult;
  } finally {
    if (queue.get(terminalId) === queueTail) {
      queue.delete(terminalId);
    }
  }
}

type CompletionSignalParseResult = {
  completionSignalBuffer: string;
  completed: boolean;
  completionCount: number;
  exitCode?: number;
};

export const parseCompletionSignalFromTerminalOutput = ({
  completionSignalBuffer,
  terminalOutputChunk,
}: {
  completionSignalBuffer: string;
  terminalOutputChunk: string;
}): CompletionSignalParseResult => {
  if (!terminalOutputChunk) {
    return {
      completionSignalBuffer,
      completed: false,
      completionCount: 0,
      exitCode: undefined,
    };
  }

  let nextBuffer = completionSignalBuffer + terminalOutputChunk;
  if (nextBuffer.length > COMPLETION_SIGNAL_BUFFER_MAX_CHARS) {
    nextBuffer = nextBuffer.slice(-COMPLETION_SIGNAL_BUFFER_MAX_CHARS);
  }

  const completionMatches = [...nextBuffer.matchAll(COMPLETION_SIGNAL_REGEX)];
  const completionMatch = completionMatches.at(-1);
  if (!completionMatch) {
    return {
      completionSignalBuffer: nextBuffer,
      completed: false,
      completionCount: 0,
      exitCode: undefined,
    };
  }

  const parsedExitCode = Number.parseInt(completionMatch[1], 10);
  return {
    completionSignalBuffer: nextBuffer.slice(
      (completionMatch.index || 0) + completionMatch[0].length,
    ),
    completed: true,
    completionCount: completionMatches.length,
    exitCode: Number.isFinite(parsedExitCode) ? parsedExitCode : undefined,
  };
};

export const parseCompletionSignalFromTerminalChunks = ({
  completionSignalBuffer,
  lastBufferedTerminalChunkId,
  terminalChunks,
}: {
  completionSignalBuffer: string;
  lastBufferedTerminalChunkId: number;
  terminalChunks: Array<{ id: number; text: string }>;
}): CompletionSignalParseResult & { lastBufferedTerminalChunkId: number } => {
  const newTerminalChunks = terminalChunks.filter(
    (chunk) => chunk.id > lastBufferedTerminalChunkId,
  );
  if (newTerminalChunks.length === 0) {
    return {
      completionSignalBuffer,
      completed: false,
      completionCount: 0,
      exitCode: undefined,
      lastBufferedTerminalChunkId,
    };
  }

  const latestTerminalChunkId = newTerminalChunks[newTerminalChunks.length - 1].id;
  const completionResult = parseCompletionSignalFromTerminalOutput({
    completionSignalBuffer,
    terminalOutputChunk: newTerminalChunks.map((chunk) => chunk.text).join(""),
  });

  return {
    ...completionResult,
    lastBufferedTerminalChunkId: latestTerminalChunkId,
  };
};

type CwdSignalParseResult = {
  cwdSignalBuffer: string;
  cwd?: string;
};

type CommandLineSignalParseResult = {
  commandLineSignalBuffer: string;
  command?: string;
};

const decodeShellIntegrationCommandLine = (value: string): string =>
  value.replace(/\\x([0-9a-f]{2})|\\\\/gi, (match, hex: string | undefined) =>
    hex ? String.fromCharCode(Number.parseInt(hex, 16)) : "\\",
  );

export const parseCommandLineSignalFromTerminalOutput = ({
  commandLineSignalBuffer,
  terminalOutputChunk,
}: {
  commandLineSignalBuffer: string;
  terminalOutputChunk: string;
}): CommandLineSignalParseResult => {
  let nextBuffer = commandLineSignalBuffer + terminalOutputChunk;
  const commandMatches = [...nextBuffer.matchAll(COMMAND_LINE_SIGNAL_REGEX)];
  const commandMatch = commandMatches.at(-1);

  if (commandMatch) {
    const command = decodeShellIntegrationCommandLine(commandMatch[1]).trim();
    nextBuffer = nextBuffer.slice(
      (commandMatch.index || 0) + commandMatch[0].length,
    );
    return {
      commandLineSignalBuffer: nextBuffer.slice(-COMPLETION_SIGNAL_BUFFER_MAX_CHARS),
      ...(command ? { command } : {}),
    };
  }

  if (nextBuffer.length > COMPLETION_SIGNAL_BUFFER_MAX_CHARS) {
    nextBuffer = nextBuffer.slice(-COMPLETION_SIGNAL_BUFFER_MAX_CHARS);
  }
  return { commandLineSignalBuffer: nextBuffer };
};

export const commandsMatchForTerminalCompletion = (
  expectedCommand: string,
  observedCommand: string,
): boolean =>
  expectedCommand.trim().replace(/\r\n?/g, "\n") ===
  observedCommand.trim().replace(/\r\n?/g, "\n");

export const shouldAcceptTerminalCompletion = ({
  completionObserved,
  requireMatchingCommand,
  matchingCommandObserved,
}: {
  completionObserved: boolean;
  requireMatchingCommand: boolean;
  matchingCommandObserved: boolean;
}): boolean =>
  completionObserved &&
  (!requireMatchingCommand || matchingCommandObserved);

export const parseCwdSignalFromTerminalOutput = ({
  cwdSignalBuffer,
  terminalOutputChunk,
}: {
  cwdSignalBuffer: string;
  terminalOutputChunk: string;
}): CwdSignalParseResult => {
  let buffer = cwdSignalBuffer + terminalOutputChunk;
  let cwd: string | undefined;
  let match = buffer.match(CWD_SIGNAL_REGEX);

  while (match) {
    const parsedCwd = match[1].trim();
    if (parsedCwd) {
      cwd = parsedCwd;
    }
    buffer = buffer.slice((match.index || 0) + match[0].length);
    match = buffer.match(CWD_SIGNAL_REGEX);
  }

  return {
    cwdSignalBuffer: buffer.slice(-COMPLETION_SIGNAL_BUFFER_MAX_CHARS),
    cwd,
  };
};

export const getCommandTaskStatusForCompletion = (
  exitCode: number | undefined,
): CommandTaskStatus => {
  if (typeof exitCode === "number" && exitCode !== 0) {
    return "failed";
  }

  return "completed";
};

export type WorkspaceSignalAction =
  | "none"
  | "emit"
  | "scheduleFallback"
  | "cancelFallback";

export type WorkspaceSignalDecision = {
  action: WorkspaceSignalAction;
  completionSignalBuffer: string;
  shellIntegrationDetected: boolean;
  pendingCount: number;
};

/**
 * Decides whether a chunk of terminal output means a submitted command has
 * finished mutating the workspace.
 *
 * Output idleness alone is not command completion: `sleep 1; touch new.ts`
 * goes quiet right after the echo, long before `touch` runs. So when the shell
 * reports completion via OSC 633;D we use that, and only shells without
 * integration fall back to an idle timer.
 *
 * `pendingCount` tracks *outstanding* submitted commands rather than a single
 * boolean flag: submitting `sleep 1` then `touch new.ts` while `sleep` is
 * still running leaves two commands outstanding, and each one's own OSC
 * 633;D must still be able to trigger a refresh. A boolean cleared by the
 * first completion would silently discard the second.
 */
export const decideWorkspaceSignalForOutput = ({
  completionSignalBuffer,
  terminalOutputChunk,
  pendingCount,
  shellIntegrationDetected,
}: {
  completionSignalBuffer: string;
  terminalOutputChunk: string;
  pendingCount: number;
  shellIntegrationDetected: boolean;
}): WorkspaceSignalDecision => {
  const completionResult = parseCompletionSignalFromTerminalOutput({
    completionSignalBuffer,
    terminalOutputChunk,
  });

  // Inspect the accumulated buffer, not just this chunk: the PTY can split
  // `\u001b]633;` across transport chunks, and a parsed completion is itself
  // proof that integration is active.
  const nextShellIntegrationDetected =
    shellIntegrationDetected ||
    completionResult.completed ||
    completionResult.completionSignalBuffer.includes(
      SHELL_INTEGRATION_SEQUENCE_PREFIX,
    );

  if (pendingCount <= 0) {
    // Commands sent through executeInTerminal bypass term.onData, so their
    // completion is observed here with no pending command. If we kept the
    // buffer as-is, that stale completion would still be sitting in it, and
    // the next manual command's first output chunk would immediately
    // re-match it, emitting a refresh and clearing `pendingCount` before the
    // new command actually finishes. Consume it so only genuinely new
    // signals can complete a future command.
    return {
      action: "none",
      completionSignalBuffer: completionResult.completionSignalBuffer,
      shellIntegrationDetected: nextShellIntegrationDetected,
      pendingCount,
    };
  }

  if (completionResult.completed) {
    return {
      action: "emit",
      completionSignalBuffer: completionResult.completionSignalBuffer,
      shellIntegrationDetected: nextShellIntegrationDetected,
      pendingCount: Math.max(
        0,
        pendingCount - completionResult.completionCount,
      ),
    };
  }

  if (nextShellIntegrationDetected) {
    // Wait for the authoritative completion signal instead of guessing, and
    // cancel any fallback armed before we knew integration was available. A
    // split OSC 633 prefix can arm one chunk before detection succeeds.
    return {
      action: "cancelFallback",
      completionSignalBuffer: completionResult.completionSignalBuffer,
      shellIntegrationDetected: nextShellIntegrationDetected,
      pendingCount,
    };
  }

  // No shell integration: guess from idleness but stay armed, so late output
  // from a slow command still produces another refresh.
  return {
    action: "scheduleFallback",
    completionSignalBuffer: completionResult.completionSignalBuffer,
    shellIntegrationDetected: nextShellIntegrationDetected,
    pendingCount,
  };
};

export const mergeCommandTask = ({
  taskId,
  patch,
  base,
  current,
  now,
}: {
  taskId: string;
  patch: Partial<TerminalCommandTask>;
  base?: Omit<TerminalCommandTask, "taskId" | "updatedAt">;
  current?: TerminalCommandTask;
  now: number;
}): TerminalCommandTask => {
  return {
    taskId,
    command: current?.command ?? base?.command ?? "",
    commandMarkerId: current?.commandMarkerId ?? base?.commandMarkerId ?? 0,
    terminalId: patch.terminalId ?? current?.terminalId ?? base?.terminalId,
    status: patch.status ?? current?.status ?? base?.status ?? "started",
    startedAt: current?.startedAt ?? base?.startedAt ?? now,
    updatedAt: now,
    finishedAt: patch.finishedAt ?? current?.finishedAt ?? base?.finishedAt,
    exitCode: patch.exitCode ?? current?.exitCode ?? base?.exitCode,
    inputGeneration:
      patch.inputGeneration ??
      current?.inputGeneration ??
      base?.inputGeneration,
    chatSessionId: patch.chatSessionId ?? current?.chatSessionId ?? base?.chatSessionId,
    workspaceRoot: patch.workspaceRoot ?? current?.workspaceRoot ?? base?.workspaceRoot,
    panelScope: patch.panelScope ?? current?.panelScope ?? base?.panelScope,
  };
};

// Helper to convert relative paths to absolute
const toAbsolutePath = (cwd: string | null, filePath: string): string => {
  const normalized = filePath.trim();
  if (!normalized) return normalized;

  if (
    normalized.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(normalized) ||
    normalized.startsWith("\\\\")
  ) {
    return normalized;
  }

  if (!cwd) return normalized;
  const separator = cwd.includes("\\") ? "\\" : "/";
  const base = cwd.endsWith("/") || cwd.endsWith("\\") ? cwd.slice(0, -1) : cwd;
  return `${base}${separator}${normalized}`;
};

const TerminalPanel = forwardRef(
  (
    {
      isOpen = false,
      onClose = undefined,
      onToggle = undefined,
      uiZoom = 0,
      instanceId = "default",
    }: any,
    ref: any,
  ) => {
  const { mode: themeMode } = useTheme();
  const [currentDir, setCurrentDir] = useState("");
  const [connected, setConnected] = useState(false);
  const [useRealTerminal, setUseRealTerminal] = useState(() => isTauri());
  const [workingDir, setWorkingDir] = useState<string | null>(null);
  const workingDirRef = useRef<string | null>(workingDir);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [allowOutsideWorkspaceLinks, setAllowOutsideWorkspaceLinks] = useState(
    () => loadTerminalAllowOutsideWorkspaceLinks(),
  );
  const [terminalTabs, setTerminalTabs] = useState<TerminalTab[]>(() => [
    { id: "terminal-tab-initial" },
  ]);
  const terminalTabsRef = useRef<TerminalTab[]>(terminalTabs);
  const [activeTerminalTabId, setActiveTerminalTabId] = useState("terminal-tab-initial");
  const [terminalSessionRevision, setTerminalSessionRevision] = useState(0);
  const [, setCommandTaskRevision] = useState(0);
  const [simulatedTerminalStates, setSimulatedTerminalStates] = useState<
    Record<string, SimulatedTerminalState>
  >(() => ({
    "terminal-tab-initial": createSimulatedTerminalState(),
  }));
  const workspacePathRequestIdRef = useRef(0);
  const [securityWarningDismissed, setSecurityWarningDismissed] = useState(
    () => {
      return (
        localStorage.getItem("terminalSecurityWarningDismissed") === "true"
      );
    },
  );

  const terminalInstanceKey =
    typeof instanceId === "string" && instanceId.trim().length > 0
      ? instanceId.trim()
      : "default";
  const getScopedSessionKey = useCallback(
    (workspaceSessionKey?: string | null): string =>
      `${terminalInstanceKey}::${workspaceSessionKey || "default"}`,
    [terminalInstanceKey],
  );
  const getWorkspaceSessionKey = useCallback(
    (workspaceSessionKey?: string | null, terminalTabId = activeTerminalTabId): string =>
      `${workspaceSessionKey || "default"}::${terminalTabId}`,
    [activeTerminalTabId],
  );

  useEffect(() => {
    terminalTabsRef.current = terminalTabs;
  }, [terminalTabs]);

  useEffect(() => {
    const tabWrapper = terminalTabWrapperRefs.current.get(activeTerminalTabId);
    if (!tabWrapper) {
      return;
    }

    window.requestAnimationFrame(() => {
      if (typeof tabWrapper.scrollIntoView === "function") {
        tabWrapper.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  }, [activeTerminalTabId, terminalTabs.length]);

  const activeTerminalTab = useMemo(
    () =>
      terminalTabs.find((tab) => tab.id === activeTerminalTabId) ??
      terminalTabs[0],
    [activeTerminalTabId, terminalTabs],
  );
  const activeSimulatedTerminalState =
    simulatedTerminalStates[activeTerminalTabId] ??
    createSimulatedTerminalState();
  const history = activeSimulatedTerminalState.history;
  const currentInput = activeSimulatedTerminalState.currentInput;
  const commandHistory = activeSimulatedTerminalState.commandHistory;
  const historyIndex = activeSimulatedTerminalState.historyIndex;

  const updateActiveSimulatedTerminalState = useCallback(
    (
      updater: (
        current: SimulatedTerminalState,
      ) => SimulatedTerminalState,
    ) => {
      setSimulatedTerminalStates((prev) => {
        const current =
          prev[activeTerminalTabId] ?? createSimulatedTerminalState();
        return {
          ...prev,
          [activeTerminalTabId]: updater(current),
        };
      });
    },
    [activeTerminalTabId],
  );

  const setHistory = useCallback(
    (value: React.SetStateAction<TerminalHistoryEntry[]>) => {
      updateActiveSimulatedTerminalState((current) => ({
        ...current,
        history:
          typeof value === "function"
            ? value(current.history)
            : value,
      }));
    },
    [updateActiveSimulatedTerminalState],
  );

  const setCurrentInput = useCallback(
    (value: React.SetStateAction<string>) => {
      updateActiveSimulatedTerminalState((current) => ({
        ...current,
        currentInput:
          typeof value === "function"
            ? value(current.currentInput)
            : value,
      }));
    },
    [updateActiveSimulatedTerminalState],
  );

  const setCommandHistory = useCallback(
    (value: React.SetStateAction<string[]>) => {
      updateActiveSimulatedTerminalState((current) => ({
        ...current,
        commandHistory:
          typeof value === "function"
            ? value(current.commandHistory)
            : value,
      }));
    },
    [updateActiveSimulatedTerminalState],
  );

  const setHistoryIndex = useCallback(
    (value: React.SetStateAction<number>) => {
      updateActiveSimulatedTerminalState((current) => ({
        ...current,
        historyIndex:
          typeof value === "function"
            ? value(current.historyIndex)
            : value,
      }));
    },
    [updateActiveSimulatedTerminalState],
  );

  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const terminalRef = useRef<HTMLDivElement | null>(null);
  const terminalTabWrapperRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const xtermRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const terminalOutputChunksRef = useRef(globalTerminalOutputChunks);
  const terminalOutputChunkCountsRef = useRef(globalTerminalOutputChunkCounts);
  const nextTerminalOutputChunkIdRef = globalNextTerminalOutputChunkIdRef;
  const lastExecutedCommandByTerminalIdRef = useRef<Map<string, string>>(new Map());
  const terminalCwdRef = useRef<string | null>(workingDir);
  const terminalCwdSignalBufferRef = useRef<string>("");
  const terminalCwdByTerminalIdRef = useRef<Map<string, string>>(new Map());
  const terminalCwdSignalBufferByTerminalIdRef = useRef<Map<string, string>>(new Map());
  const terminalCommandLineSignalBufferByTerminalIdRef = useRef<Map<string, string>>(
    new Map(),
  );
  const activeSessionKeyRef = useRef<string>("");
  const terminalCommandTasksRef = useRef(globalTerminalCommandTasks);
  // Tracks, per terminalId, the taskId of the most recently started command
  // for that PTY. interruptCommand uses this to refuse sending Ctrl+C when
  // the caller's taskId is no longer the terminal's current foreground
  // command — e.g. it already completed and a newer, unrelated command has
  // since started in the same tab — instead of only checking that some
  // (possibly stale) task entry exists for that terminalId.
  const terminalActiveTaskIdByTerminalIdRef = useRef(globalTerminalActiveTaskIds);
  // The per-terminal write queue serializes ownership changes with PTY
  // writes. This generation additionally protects the short gap after a
  // queued command write resolves but before executeInTerminal records its
  // taskId: if the next queued operation claims the terminal first, the
  // older command must not overwrite that newer ownership marker.
  const terminalInputGenerationByTerminalIdRef = useRef(globalTerminalInputGenerations);
  const terminalWriteQueueByTerminalIdRef = useRef(globalTerminalWriteQueues);
  const claimTerminalForNewInput = (terminalId: string): number => {
    const nextGeneration =
      (terminalInputGenerationByTerminalIdRef.current.get(terminalId) ?? 0) + 1;
    terminalInputGenerationByTerminalIdRef.current.set(terminalId, nextGeneration);
    return nextGeneration;
  };
  activeSessionKeyRef.current = getScopedSessionKey(
    getWorkspaceSessionKey(
      workingDirRef.current || workingDir || "default",
      activeTerminalTabId,
    ),
  );
  // Counts submitted commands not yet resolved by a completion signal.
  // Incremented when the user submits a line or an agent runs a command via
  // executeInTerminal, decremented once that command's completion is
  // observed (OSC 633;D) and the workspace-change signal has been emitted. A
  // plain boolean would let one command's completion silently swallow a
  // second command submitted while the first was still running.
  const pendingWorkspaceSignalRef = useRef(0);
  const workspaceSignalTimerRef = useRef<number | null>(null);
  const workspaceSignalCompletionBufferRef = useRef<string>("");
  // Shells with VS Code shell integration emit OSC 633 sequences. Once we have
  // seen one we can rely on real completion signals and stop guessing from
  // output idleness.
  const shellIntegrationDetectedRef = useRef(false);

  useEffect(() => {
    pendingWorkspaceSignalRef.current = 0;
    workspaceSignalCompletionBufferRef.current = "";
    shellIntegrationDetectedRef.current = false;
    terminalCwdByTerminalIdRef.current.clear();
    terminalCwdSignalBufferByTerminalIdRef.current.clear();

    if (workspaceSignalTimerRef.current !== null) {
      window.clearTimeout(workspaceSignalTimerRef.current);
      workspaceSignalTimerRef.current = null;
    }
  }, [workingDir]);

  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const customEvent = event as CustomEvent<{
        key?: string;
        value?: unknown;
        settings?: Record<string, unknown>;
      }>;
      const detail = customEvent?.detail;
      if (!detail) {
        return;
      }

      if (detail.key === TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_SETTING_ID) {
        const rawValue =
          typeof detail.value === "boolean"
            ? JSON.stringify(detail.value)
            : typeof detail.value === "string"
            ? detail.value
            : undefined;
        setAllowOutsideWorkspaceLinks(
          parseTerminalAllowOutsideWorkspaceLinks(rawValue),
        );
        return;
      }

      if (
        detail.settings &&
        Object.prototype.hasOwnProperty.call(
          detail.settings,
          TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_SETTING_ID,
        )
      ) {
        const settingsValue = detail.settings[
          TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_SETTING_ID
        ];
        setAllowOutsideWorkspaceLinks(Boolean(settingsValue));
      }
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () =>
      window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, []);

  const cleanupTrackedTasks = useCallback(() => {
    pruneSettledCommandTasks(terminalCommandTasksRef.current);
  }, []);

  const upsertCommandTask = useCallback(
    (
      taskId: string,
      patch: Partial<TerminalCommandTask>,
      base?: Omit<TerminalCommandTask, "taskId" | "updatedAt">,
    ) => {
      const now = Date.now();
      const current = terminalCommandTasksRef.current.get(taskId);

      const next = mergeCommandTask({
        taskId,
        patch,
        base,
        current,
        now,
      });

      terminalCommandTasksRef.current.set(taskId, next);
      cleanupTrackedTasks();
      if (next.terminalId && globalPendingTerminalCleanupIds.has(next.terminalId)) {
        flushGlobalTerminalCleanup(next.terminalId);
      }
      return next;
    },
    [cleanupTrackedTasks],
  );

  const discardTerminalBuffer = useCallback((terminalId?: string | null) => {
    if (!terminalId) {
      return;
    }

    if (!requestGlobalTerminalCleanup(terminalId)) {
      return;
    }

    lastExecutedCommandByTerminalIdRef.current.delete(terminalId);
    terminalCwdByTerminalIdRef.current.delete(terminalId);
    terminalCwdSignalBufferByTerminalIdRef.current.delete(terminalId);
    terminalCommandLineSignalBufferByTerminalIdRef.current.delete(terminalId);
  }, []);

  const appendTerminalOutputChunk = useCallback((
    text: string,
    source: "terminal" | "synthetic" = "terminal",
    terminalId?: string,
  ) => {
    if (typeof text !== "string" || text.length === 0) {
      return;
    }

    const id = nextTerminalOutputChunkIdRef.current++;
    const chunks = terminalOutputChunksRef.current;
    chunks.push({ id, text, timestamp: Date.now(), source, terminalId });

    // Track each terminal's retained chunk count so we only touch the
    // shared buffer when this terminal is actually over its limit, instead
    // of rescanning the whole (potentially multi-terminal) array on every
    // single output event — that unconditional scan can add up to a
    // noticeable main-thread stall under heavy output across several tabs.
    const retainedKey = terminalId ?? "";
    const counts = terminalOutputChunkCountsRef.current;
    const newCount = (counts.get(retainedKey) ?? 0) + 1;

    if (newCount <= MAX_TERMINAL_OUTPUT_CHUNKS) {
      counts.set(retainedKey, newCount);
      return;
    }

    // Over the limit by exactly one (the invariant is restored after every
    // call), so evict only the single oldest chunk for this terminal.
    for (let index = 0; index < chunks.length; index++) {
      if ((chunks[index].terminalId ?? "") === retainedKey) {
        chunks.splice(index, 1);
        break;
      }
    }
    counts.set(retainedKey, MAX_TERMINAL_OUTPUT_CHUNKS);
  }, []);

  const getOutputChunksForTerminalId = useCallback((terminalId?: string) => {
    if (!terminalId) {
      return [];
    }

    return terminalOutputChunksRef.current.filter(
      (chunk) => chunk.terminalId === terminalId,
    );
  }, []);

  const restoreTerminalBuffer = useCallback((term: Terminal, terminalId?: string) => {
    const chunks = getOutputChunksForTerminalId(terminalId);
    if (chunks.length === 0) {
      return false;
    }

    term.write(chunks.map((chunk) => chunk.text).join(""));
    return true;
  }, [getOutputChunksForTerminalId]);

  const restoreTerminalCwd = useCallback((terminalId?: string) => {
    const cwd =
      (terminalId ? terminalCwdByTerminalIdRef.current.get(terminalId) : undefined) ??
      workingDirRef.current;

    if (!cwd) {
      return;
    }

    terminalCwdRef.current = cwd;
    setCurrentDir(cwd);
  }, []);

  const updateTerminalCwdFromOutput = useCallback((
    outputChunk: string,
    terminalId?: string,
    sessionKey?: string,
  ) => {
    const previousBuffer = terminalId
      ? terminalCwdSignalBufferByTerminalIdRef.current.get(terminalId) ?? ""
      : terminalCwdSignalBufferRef.current;
    const result = parseCwdSignalFromTerminalOutput({
      cwdSignalBuffer: previousBuffer,
      terminalOutputChunk: outputChunk,
    });
    if (terminalId) {
      terminalCwdSignalBufferByTerminalIdRef.current.set(
        terminalId,
        result.cwdSignalBuffer,
      );
    } else {
      terminalCwdSignalBufferRef.current = result.cwdSignalBuffer;
    }

    if (result.cwd) {
      if (terminalId) {
        terminalCwdByTerminalIdRef.current.set(terminalId, result.cwd);
      }

      if (!sessionKey || sessionKey === activeSessionKeyRef.current) {
        terminalCwdRef.current = result.cwd;
        terminalCwdSignalBufferRef.current = result.cwdSignalBuffer;
        setCurrentDir(result.cwd);
      }
    }
  }, []);

  const updateLastCommandFromOutput = useCallback((
    outputChunk: string,
    terminalId?: string,
  ) => {
    if (!terminalId) {
      return;
    }

    const result = parseCommandLineSignalFromTerminalOutput({
      commandLineSignalBuffer:
        terminalCommandLineSignalBufferByTerminalIdRef.current.get(terminalId) ?? "",
      terminalOutputChunk: outputChunk,
    });
    terminalCommandLineSignalBufferByTerminalIdRef.current.set(
      terminalId,
      result.commandLineSignalBuffer,
    );
    if (result.command) {
      lastExecutedCommandByTerminalIdRef.current.set(terminalId, result.command);
    }
  }, []);

  /**
   * Terminal commands mutate the workspace without going through the agent
   * tool pipeline, so the file tree has no other way to learn about `rm`,
   * `mv`, `mkdir`, `git checkout`, etc. We cannot know which paths changed,
   * so we signal a recursive re-scan.
   *
   * This deliberately signals the workspace root rather than the terminal's
   * live CWD. The shell hooks print the OSC 633;D completion sequence before
   * the `P;Cwd=` update, and the two can arrive in separate PTY chunks, so at
   * completion time `terminalCwdRef` may still hold the pre-`cd` directory.
   * For `cd ../other && touch new.ts` that would refresh the wrong subtree.
   * The signal is recursive and the explorer only re-reads already-loaded
   * folders, so rooting it at the workspace covers every CWD a command may
   * have ended in without depending on chunk ordering.
   */
  const emitWorkspaceChangeSignal = useCallback(() => {
    const workspaceRoot = workingDirRef.current || terminalCwdRef.current;
    if (!workspaceRoot) {
      return;
    }

    eventBus.emit(Events.WORKSPACE_FILES_CHANGED, {
      path: workspaceRoot,
      tool: "terminalCommand",
      recursive: true,
    });
  }, []);

  /**
   * Decides when a submitted command has finished mutating the workspace.
   *
   * With shell integration we wait for the OSC 633;D completion signal, which
   * is the only reliable indicator - a command like `sleep 1; touch new.ts` is
   * quiet for far longer than any idle threshold.
   *
   * Without shell integration we fall back to output idleness, but stay armed
   * afterwards so late output from a slow command still triggers another
   * refresh instead of being silently dropped.
   */
  const handleWorkspaceSignalForOutput = useCallback((chunk: string) => {
    const decision = decideWorkspaceSignalForOutput({
      completionSignalBuffer: workspaceSignalCompletionBufferRef.current,
      terminalOutputChunk: chunk,
      pendingCount: pendingWorkspaceSignalRef.current,
      shellIntegrationDetected: shellIntegrationDetectedRef.current,
    });

    workspaceSignalCompletionBufferRef.current = decision.completionSignalBuffer;
    shellIntegrationDetectedRef.current = decision.shellIntegrationDetected;
    pendingWorkspaceSignalRef.current = decision.pendingCount;

    if (decision.action === "none") {
      return;
    }

    if (workspaceSignalTimerRef.current !== null) {
      window.clearTimeout(workspaceSignalTimerRef.current);
      workspaceSignalTimerRef.current = null;
    }

    if (decision.action === "emit") {
      emitWorkspaceChangeSignal();
      return;
    }

    if (decision.action === "cancelFallback") {
      // Timer already cleared above; integration will report completion.
      return;
    }

    workspaceSignalTimerRef.current = window.setTimeout(() => {
      workspaceSignalTimerRef.current = null;
      emitWorkspaceChangeSignal();
    }, TERMINAL_WORKSPACE_SIGNAL_IDLE_MS);
  }, [emitWorkspaceChangeSignal]);

  useEffect(() => {
    return () => {
      if (workspaceSignalTimerRef.current !== null) {
        window.clearTimeout(workspaceSignalTimerRef.current);
        workspaceSignalTimerRef.current = null;
      }
    };
  }, []);

  // Guard fit() calls to prevent ResizeObserver loops when the terminal
  // container is detached or has zero dimensions (e.g. during workspace switch).
  const safeFit = useCallback(() => {
    try {
      const container = terminalRef.current;
      if (!fitAddonRef.current || !container || !container.isConnected) return;
      if (container.clientWidth === 0 || container.clientHeight === 0) return;
      fitAddonRef.current.fit();
    } catch (_) {
      /* terminal may already be disposed */
    }
  }, []);

  const applyViewportColorScheme = useCallback((backgroundColor: string) => {
    const viewport = terminalRef.current?.querySelector(
      ".xterm-viewport",
    ) as HTMLElement | null;

    if (!viewport) {
      return;
    }

    viewport.style.colorScheme = isColorDark(backgroundColor)
      ? "dark"
      : "light";
  }, []);

  const applyTerminalTypography = useCallback(() => {
    if (!xtermRef.current) {
      return;
    }

    xtermRef.current.options.fontFamily = getTerminalFontFamily();
    xtermRef.current.options.fontSize = getTerminalFontSize(uiZoom);
    safeFit();
  }, [uiZoom, safeFit]);

  const addOutput = useCallback((content: string, type = "output") => {
    setHistory((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        content,
        type,
        timestamp: new Date(),
      },
    ]);
  }, [setHistory]);



  const validateAndSetPath = useCallback(
    async (path: string, requestId?: number) => {
      const isStaleRequest = () =>
        typeof requestId === "number" &&
        requestId !== workspacePathRequestIdRef.current;

      if (isStaleRequest()) {
        return false;
      }

      const normalizedPath = normalizeWorkspacePath(path);

      // Basic type validation
      if (typeof normalizedPath !== "string" || normalizedPath.length === 0) {
        console.error("❌ Invalid working directory path:", path);
        setWorkspaceError("Invalid workspace directory path");
        addOutput("Error: Invalid workspace directory", "error");
        return false;
      }

      // Check if path is absolute using Tauri's cross-platform path API
      // Handles Unix paths (/path), Windows drive letters (C:\path), and UNC paths (\\server\share)
      let pathIsAbsolute = false;
      try {
        pathIsAbsolute = await isAbsolute(normalizedPath);
      } catch (err) {
        console.warn(
          "⚠️ Could not verify absolute path via Tauri API, using fallback heuristic:",
          err,
        );
        pathIsAbsolute = isLikelyAbsolutePath(normalizedPath);
      }

      if (!pathIsAbsolute) {
        console.error(
          "❌ Working directory must be an absolute path:",
          normalizedPath,
        );
        setWorkspaceError("Working directory must be an absolute path");
        addOutput("Error: Working directory must be an absolute path", "error");
        return false;
      }

      if (isStaleRequest()) {
        return false;
      }

      // Verify directory exists using Tauri fs API
      try {
        const exists = await fileSystem.exists(normalizedPath);

        if (isStaleRequest()) {
          return false;
        }

        if (!exists) {
          console.error("❌ Working directory does not exist:", normalizedPath);
          setWorkspaceError(`Directory not found: ${normalizedPath}`);
          addOutput(`Error: Directory not found: ${normalizedPath}`, "error");
          return false;
        }
      } catch (err) {
        // If we can't check existence, log warning but proceed
        // The backend will do final validation
        console.warn("⚠️ Could not verify directory existence:", err);
      }

      // All validations passed
      setWorkingDir(normalizedPath);
      workingDirRef.current = normalizedPath;
      terminalCwdRef.current = normalizedPath;
      terminalCwdSignalBufferRef.current = "";
      setCurrentDir(normalizedPath);
      setWorkspaceError(null);
      return true;
    },
    [addOutput],
  );

  // Dismiss security warning helper
  const dismissSecurityWarning = useCallback(() => {
    setSecurityWarningDismissed(true);
    localStorage.setItem("terminalSecurityWarningDismissed", "true");
  }, []);

  const getActiveTerminalSession = useCallback(() => {
    const workspaceSessionKey = getWorkspaceSessionKey(
      workingDirRef.current || workingDir || "default",
      activeTerminalTabId,
    );
    const sessionKey = getScopedSessionKey(workspaceSessionKey);
    return globalTerminalSessions.get(sessionKey);
  }, [activeTerminalTabId, getScopedSessionKey, getWorkspaceSessionKey, workingDir]);

  // Expose method to execute commands in terminal via ref
  useImperativeHandle(
    ref,
    (): TerminalBridgeHandle => ({
      executeInTerminal: async (
        command: string,
        options?: { signal?: AbortSignal; chatSessionId?: string },
      ): Promise<ExecuteInTerminalResult> => {
        console.log("📡 executeInTerminal called with command:", command);
        console.log("📡 useRealTerminal:", useRealTerminal, "isOpen:", isOpen);

        if (!useRealTerminal || !isOpen) {
          console.warn("❌ Terminal not available for command execution");
          return { success: false, error: "Terminal not available" };
        }

        const commandWorkspaceRoot = workingDirRef.current;
        let session = getActiveTerminalSession();
        if (options?.chatSessionId) {
          const workspaceRoot = workingDirRef.current;
          if (!workspaceRoot) {
            return { success: false, error: "No workspace for the chat terminal" };
          }
          try {
            const owned = await ownedTerminals.ensure(workspaceRoot, options.chatSessionId,
              (terminal, output) => {
                const key = getScopedSessionKey(getWorkspaceSessionKey(terminal.workspaceRoot, `chat-${terminal.chatSessionId}`));
                appendTerminalOutputChunk(output, "terminal", terminal.terminalId);
                updateTerminalCwdFromOutput(output, terminal.terminalId, key);
                updateLastCommandFromOutput(output, terminal.terminalId);
              }, terminalInstanceKey);
            if (options.signal?.aborted || workingDirRef.current !== workspaceRoot) {
              if (!ownedTerminals.lifecycle.isBusy(owned.terminalId)) {
                await ownedTerminals.close(owned.terminalId);
              }
              return { success: false, error: "Chat terminal launch was cancelled" };
            }
            const tabId = `chat-${options.chatSessionId}`;
            const sessionKey = getScopedSessionKey(getWorkspaceSessionKey(workspaceRoot, tabId));
            session = globalTerminalSessions.get(sessionKey);
            if (session?.terminalId !== owned.terminalId) {
              const replacedTerminalId = session?.terminalId ?? null;
              session?.unlisten?.();
              session?.pendingUnlisten?.();
              session?.onDataDisposable?.dispose();
              session?.term?.dispose();

              if (replacedTerminalId && replacedTerminalId !== owned.terminalId) {
                discardTerminalBuffer(replacedTerminalId);
                try {
                  if (ownedTerminals.owns(replacedTerminalId)) {
                    await ownedTerminals.close(replacedTerminalId);
                  } else {
                    await invoke("close_terminal", { terminalId: replacedTerminalId });
                  }
                } catch (closeError) {
                  console.warn("Failed to close replaced chat terminal session:", closeError);
                }
              }

              globalTerminalSessions.set(sessionKey, {
                terminalId: owned.terminalId, reuseTerminalId: owned.terminalId,
                term: null, fitAddon: null, currentContainer: null,
                onDataDisposable: null, unlisten: null,
              });
              session = globalTerminalSessions.get(sessionKey);
              setTerminalSessionRevision((revision) => revision + 1);
            }
            if (!terminalTabsRef.current.some((tab) => tab.id === tabId)) {
              const tabs = [...terminalTabsRef.current, { id: tabId, chatSessionId: options.chatSessionId }];
              terminalTabsRef.current = tabs;
              setTerminalTabs(tabs);
            }
            setActiveTerminalTabId(tabId);
          } catch (error) {
            console.error("Failed to create chat terminal:", error);
            return { success: false, error: error instanceof Error ? error.message : String(error) };
          }
        }
        console.log(
          "📡 Session found:",
          !!session,
          "terminalId:",
          session?.terminalId,
        );

        if (!session || !session.terminalId) {
          console.warn("❌ No active terminal session");
          return { success: false, error: "No active terminal session" };
        }

        const terminalId = session.terminalId;
        const taskId = `cmd-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        let commandMarkerId: number | undefined;
        let taskStartedAt: number | undefined;
        try {
          const terminalInput = `${command}\n`;
          const submittedLineCount = countSubmittedTerminalLines(terminalInput);

          const launchResult = await runSerializedTerminalOperation(
            terminalWriteQueueByTerminalIdRef.current,
            terminalId,
            async () => {
              if (options?.signal?.aborted) {
                const abortError = new Error("Terminal command launch was cancelled");
                abortError.name = "AbortError";
                throw abortError;
              }
              if (options?.chatSessionId && workingDirRef.current !== commandWorkspaceRoot) {
                throw new Error("Workspace changed before the chat command could be launched");
              }
              if (
                !(await ownedTerminals.lifecycle.waitUntilAvailable(terminalId))
              ) {
                throw new Error("A command is still running on this chat terminal; stop it or close the terminal first");
              }

              // The output marker, synthetic command chunk, ownership claim,
              // task registration, and PTY write must be ordered together.
              // Otherwise an already-queued manual command can execute first
              // while its output is still captured after this task's marker.
              const markerId = nextTerminalOutputChunkIdRef.current;
              appendTerminalOutputChunk(`${command}\n`, "synthetic", terminalId);
              lastExecutedCommandByTerminalIdRef.current.set(terminalId, command);
              const startedAt = Date.now();
              const inputGeneration = claimTerminalForNewInput(terminalId);
              if (!ownedTerminals.owns(terminalId)) {
                pendingWorkspaceSignalRef.current += submittedLineCount;
              }
              const task = upsertCommandTask(taskId, {}, {
                command,
                commandMarkerId: markerId,
                terminalId,
                status: "running",
                startedAt,
                inputGeneration,
                chatSessionId: options?.chatSessionId,
                workspaceRoot: commandWorkspaceRoot ?? undefined,
                panelScope: terminalInstanceKey,
              });
              if (ownedTerminals.owns(terminalId)) {
                ownedTerminals.lifecycle.start(task, (updated) => {
                  upsertCommandTask(taskId, updated);
                  setCommandTaskRevision((revision) => revision + 1);
                  if (updated.exitCode !== undefined && updated.workspaceRoot) {
                    eventBus.emit(Events.WORKSPACE_FILES_CHANGED, {
                      path: updated.workspaceRoot, tool: "terminalCommand", recursive: true,
                    });
                  }
                });
                setCommandTaskRevision((revision) => revision + 1);
              }

              try {
                await invoke("write_to_terminal", {
                  terminalId,
                  data: terminalInput,
                });
              } catch (writeError) {
                ownedTerminals.lifecycle.launchFailed(taskId,
                  writeError instanceof Error ? writeError.message : String(writeError));
                if (!ownedTerminals.owns(terminalId)) {
                  pendingWorkspaceSignalRef.current = Math.max(
                    0,
                    pendingWorkspaceSignalRef.current - submittedLineCount,
                  );
                }
                upsertCommandTask(taskId, {
                  status: "failed",
                  finishedAt: Date.now(),
                });
                throw writeError;
              }

              if (
                terminalInputGenerationByTerminalIdRef.current.get(terminalId) ===
                inputGeneration
              ) {
                terminalActiveTaskIdByTerminalIdRef.current.set(terminalId, taskId);
              }

              return { markerId, startedAt };
            },
          );
          commandMarkerId = launchResult.markerId;
          taskStartedAt = launchResult.startedAt;
          console.log("✅ Command successfully sent to terminal");
          return { success: true, commandMarkerId, taskId };
        } catch (error) {
          console.error("❌ Failed to execute command in terminal:", error);
          if (terminalCommandTasksRef.current.has(taskId)) {
            if (commandMarkerId !== undefined) {
              upsertCommandTask(taskId, {}, {
                command,
                commandMarkerId,
                terminalId,
                status: "failed",
                startedAt: taskStartedAt ?? Date.now(),
                finishedAt: Date.now(),
              });
            } else {
              upsertCommandTask(taskId, {
                status: "failed",
                finishedAt: Date.now(),
              });
            }
          }
          return {
            success: false,
            error: (error instanceof Error ? error.message : String(error)),
            ...(taskId ? { taskId } : {}),
          };
        }
      },
      waitForCommandOutput: async ({
        sinceChunkId,
        taskId,
        timeoutMs = 25000,
        pollIntervalMs = 180,
        signal,
      }: WaitForCommandOutputParams): Promise<WaitForCommandOutputResult> => {
        const startTime = Date.now();
        const trackedTask = taskId
          ? terminalCommandTasksRef.current.get(taskId)
          : undefined;
        if (taskId && ownedTerminals.lifecycle.getTask(taskId)) {
          const result = await ownedTerminals.lifecycle.wait(taskId, { timeoutMs, signal });
          return { ...result, output: sanitizeTerminalOutputForDisplay(result.output).trim() };
        }
        const hasTrackedTask = Boolean(taskId && trackedTask);
        const resolvedTerminalId = trackedTask?.terminalId;

        let completed = false;
        let superseded = false;
        let aborted = false;
        let completionExitCode: number | undefined;
        let completionSignalBuffer = "";
        let commandLineSignalBuffer = "";
        let matchingCommandObserved = false;
        let lastBufferedTerminalChunkId = 0;
        const expectedCommand = trackedTask?.command;
        const requireMatchingCommand =
          typeof expectedCommand === "string" && expectedCommand.trim().length > 0;

        if (hasTrackedTask && taskId && trackedTask?.finishedAt === undefined) {
          upsertCommandTask(taskId, { status: "running" });
        }

        const matchesTaskTerminal = (chunk: {
          terminalId?: string;
        }): boolean => {
          if (!resolvedTerminalId) {
            return true;
          }

          // Be tolerant of older chunks that were captured without terminalId.
          return chunk.terminalId === undefined || chunk.terminalId === resolvedTerminalId;
        };

        const stillOwnsTerminal = (): boolean => {
          if (!taskId || !trackedTask?.terminalId) {
            return true;
          }
          return isCommandTaskOwnershipCurrent({
            taskId,
            task: terminalCommandTasksRef.current.get(taskId),
            activeTaskId: terminalActiveTaskIdByTerminalIdRef.current.get(
              trackedTask.terminalId,
            ),
            inputGeneration: terminalInputGenerationByTerminalIdRef.current.get(
              trackedTask.terminalId,
            ),
          });
        };

        const consumeAvailableCompletionSignals = (): void => {
          const terminalChunks = terminalOutputChunksRef.current.filter(
            (chunk) =>
              chunk.id >= sinceChunkId &&
              chunk.source === "terminal" &&
              matchesTaskTerminal(chunk),
          );
          const newTerminalChunks = terminalChunks.filter(
            (chunk) => chunk.id > lastBufferedTerminalChunkId,
          );
          if (newTerminalChunks.length === 0) {
            return;
          }

          const commandLineResult = parseCommandLineSignalFromTerminalOutput({
            commandLineSignalBuffer,
            terminalOutputChunk: newTerminalChunks.map((chunk) => chunk.text).join(""),
          });
          commandLineSignalBuffer = commandLineResult.commandLineSignalBuffer;
          if (commandLineResult.command) {
            const isMatch = Boolean(
              expectedCommand &&
                commandsMatchForTerminalCompletion(
                  expectedCommand,
                  commandLineResult.command,
                ),
            );
            console.log("🔎 [terminal-wait] observed E signal", {
              taskId,
              expectedCommand,
              observedCommand: commandLineResult.command,
              isMatch,
            });
            if (isMatch) {
              matchingCommandObserved = true;
            }
          }

          const completionResult = parseCompletionSignalFromTerminalChunks({
            completionSignalBuffer,
            lastBufferedTerminalChunkId,
            terminalChunks,
          });
          completionSignalBuffer = completionResult.completionSignalBuffer;
          lastBufferedTerminalChunkId =
            completionResult.lastBufferedTerminalChunkId;

          if (completionResult.completed) {
            const accepted = shouldAcceptTerminalCompletion({
              completionObserved: completionResult.completed,
              requireMatchingCommand,
              matchingCommandObserved,
            });
            console.log("🔎 [terminal-wait] observed D signal", {
              taskId,
              expectedCommand,
              requireMatchingCommand,
              matchingCommandObserved,
              accepted,
              exitCode: completionResult.exitCode,
            });
            if (accepted) {
              completionExitCode = completionResult.exitCode;
              completed = true;
            }
          }
        };

        while (Date.now() - startTime < timeoutMs) {
          if (signal?.aborted) {
            aborted = true;
            break;
          }
          if (!stillOwnsTerminal()) {
            superseded = true;
            break;
          }
          consumeAvailableCompletionSignals();
          if (completed) {
            break;
          }

          await sleepUnlessAborted(pollIntervalMs, signal);
        }

        // A completion signal can arrive during the final polling sleep. Read
        // and parse that last snapshot before reporting a timeout/abort;
        // otherwise the caller may send Ctrl+C to a command that already
        // completed. This check runs even if the signal fired, so an abort
        // racing with genuine completion still reports the real outcome -
        // clearing `aborted` below if this read establishes completion,
        // since the mutual-exclusion contract on the returned result means
        // the real outcome must win over the earlier abort observation.
        if (!completed && !superseded) {
          if (stillOwnsTerminal()) {
            consumeAvailableCompletionSignals();
            if (completed) {
              aborted = false;
            }
          } else if (!aborted) {
            superseded = true;
          }
        }

        // Derive a single terminal reason once, rather than letting
        // `aborted` and a wall-clock-recomputed `timedOut` disagree: the
        // while loop above only exits without setting completed/superseded/
        // aborted when its time-bound condition itself became false, so
        // "none of the above" is the only case that's a genuine timeout.
        // Recomputing timedOut from Date.now() again down here could
        // otherwise report both aborted and timedOut as true if the final
        // chunk-parsing work below happened to cross timeoutMs after an
        // early abort.
        const timedOut = !completed && !superseded && !aborted;

        const matchedChunks = terminalOutputChunksRef.current.filter(
          (chunk) =>
            chunk.id >= sinceChunkId &&
            matchesTaskTerminal(chunk) &&
            (!superseded ||
              chunk.source !== "terminal" ||
              chunk.id <= lastBufferedTerminalChunkId),
        );
        const combined = sanitizeTerminalOutputForDisplay(
          matchedChunks.map((chunk) => chunk.text).join(""),
        );

        const trimmed = combined.trim();
        const output =
          trimmed.length > MAX_TERMINAL_CAPTURE_CHARS
            ? `${trimmed.slice(0, MAX_TERMINAL_CAPTURE_CHARS)}\n…[truncated]`
            : trimmed;

        if (hasTrackedTask && taskId) {
          if (completed) {
            upsertCommandTask(taskId, {
              status: getCommandTaskStatusForCompletion(completionExitCode),
              finishedAt: Date.now(),
              exitCode: completionExitCode,
            });
          } else if (superseded) {
            upsertCommandTask(taskId, {
              status: "failed",
              finishedAt: Date.now(),
            });
          }
        }

        // The command may have created/removed files. We don't emit here
        // directly: pendingWorkspaceSignalRef was incremented when the
        // command was sent (see executeInTerminal), so the terminal-output
        // listener's handleWorkspaceSignalForOutput has already emitted (or,
        // if we timed out and the command is still running, will still emit
        // once its real completion signal eventually arrives). Emitting here
        // unconditionally would double-refresh on normal completion and,
        // worse, would be the *only* refresh on timeout - one that fires
        // before the command (and its filesystem changes) actually finished.

        return {
          success: completed ? completionExitCode === 0 : true,
          output,
          chunkCount: matchedChunks.length,
          completed,
          exitCode: completionExitCode,
          timedOut,
          superseded,
          // Mutually exclusive with completed/superseded/timedOut by
          // construction of `timedOut` above.
          aborted,
        };
      },
      interruptCommand: async (
        taskId?: string,
      ): Promise<{ success: boolean; error?: string }> => {
        // A caller-supplied taskId identifies a *specific* command's PTY. A
        // long-running task can be evicted from the bounded task map (by
        // other commands) or the panel can be recreated while that PTY is
        // still alive, so if the task was supplied but isn't tracked, we
        // must not guess by falling back to whatever terminal happens to be
        // active right now — that could send Ctrl+C to an unrelated,
        // unapproved command in another tab. Only fall back to the active
        // session when no taskId was supplied at all (caller has no
        // specific target in mind).
        if (taskId) {
          const trackedTask = terminalCommandTasksRef.current.get(taskId);
          if (!trackedTask?.terminalId) {
            return {
              success: false,
              error: `No tracked terminal session for task ${taskId}; refusing to interrupt an unrelated terminal`,
            };
          }
          const terminalId = trackedTask.terminalId;

          // A tracked task entry alone doesn't prove this command still
          // owns its PTY's foreground process: the map retains completed
          // tasks until evicted, and the same terminalId can be reused by a
          // later, unrelated command. Refuse unless the task is still
          // actually running AND is still the most recently started command
          // on that terminalId — otherwise sending Ctrl+C could interrupt
          // whatever unrelated work has since taken over that terminal.
          try {
            return await runSerializedTerminalOperation(
              terminalWriteQueueByTerminalIdRef.current,
              terminalId,
              async () => {
                const currentTask = terminalCommandTasksRef.current.get(taskId);
                const isTaskFinished =
                  currentTask?.status === "completed" ||
                  currentTask?.status === "failed";
                const stillOwnsTerminal =
                  currentTask?.terminalId === terminalId &&
                  terminalActiveTaskIdByTerminalIdRef.current.get(terminalId) === taskId;
                if (isTaskFinished || !stillOwnsTerminal) {
                  return {
                    success: false,
                    error: `Task ${taskId} is no longer the active command on its terminal; refusing to interrupt an unrelated terminal`,
                  };
                }

                await invoke("write_to_terminal", {
                  terminalId,
                  data: "\x03",
                });
                ownedTerminals.lifecycle.cancelling(taskId);
                return { success: true };
              },
            );
          } catch (error) {
            console.error("❌ Failed to interrupt terminal command:", error);
            return {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            };
          }
        }

        const terminalId = getActiveTerminalSession()?.terminalId;

        if (!terminalId) {
          return {
            success: false,
            error: "No terminal session available to interrupt",
          };
        }

        try {
          // Write Ctrl+C (SIGINT) directly to the PTY — the same signal a
          // user pressing Ctrl+C in the terminal would send — so an
          // approved-but-cancelled command is actually asked to stop
          // running instead of merely being abandoned by the JS-side wait.
          await runSerializedTerminalOperation(
            terminalWriteQueueByTerminalIdRef.current,
            terminalId,
            () => invoke("write_to_terminal", { terminalId, data: "\x03" }),
          );
          return { success: true };
        } catch (error) {
          console.error("❌ Failed to interrupt terminal command:", error);
          return {
            success: false,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      },
      getCommandTaskStatus: (taskId: string): CommandTaskInfo | null => {
        if (!taskId) {
          return null;
        }
        const task = terminalCommandTasksRef.current.get(taskId);
        return task ? { ...task } : null;
      },
      markCommandTaskFailed: (taskId: string): void => {
        if (!terminalCommandTasksRef.current.has(taskId)) {
          return;
        }
        upsertCommandTask(taskId, {
          status: "failed",
          finishedAt: Date.now(),
        });
      },
      listCommandTasks: (): CommandTaskInfo[] => {
        return Array.from(terminalCommandTasksRef.current.values()).sort(
          (a, b) => b.updatedAt - a.updatedAt,
        );
      },
      getOutput: ({
        sinceChunkId,
        maxChars = MAX_TERMINAL_CAPTURE_CHARS,
        taskId,
      }: GetTerminalOutputParams = {}): GetTerminalOutputResult => {
        const activeTerminalId = (taskId
          ? terminalCommandTasksRef.current.get(taskId)?.terminalId
          : getActiveTerminalSession()?.terminalId) as
          | string
          | undefined;
        if (!activeTerminalId) {
          return { output: "", chunkCount: 0 };
        }

        const matchedChunks =
          typeof sinceChunkId === "number"
            ? terminalOutputChunksRef.current.filter(
                (chunk) =>
                  chunk.id >= sinceChunkId &&
                  chunk.terminalId === activeTerminalId,
              )
            : terminalOutputChunksRef.current.filter(
                (chunk) => chunk.terminalId === activeTerminalId,
              );
        const combined = sanitizeTerminalOutputForDisplay(
          matchedChunks.map((chunk) => chunk.text).join(""),
        );
        const trimmed = combined.trim();
        const output =
          trimmed.length > maxChars
            ? `${trimmed.slice(0, maxChars)}\n…[truncated]`
            : trimmed;
        return { output, chunkCount: matchedChunks.length };
      },
      getTerminalContext: (): TerminalContext => {
        const term = xtermRef.current;
        let selectedText = "";

        if (term && typeof term.getSelection === "function") {
          try {
            selectedText = sanitizeTerminalOutput(term.getSelection());
          } catch (_) {
            selectedText = "";
          }
        }

        const activeTerminalId = getActiveTerminalSession()?.terminalId as
          | string
          | undefined;
        if (!activeTerminalId) {
          return {
            workingDirectory:
              terminalCwdRef.current || workingDirRef.current || undefined,
            selectedText: selectedText || undefined,
          };
        }

        const lastCommand = activeTerminalId
          ? lastExecutedCommandByTerminalIdRef.current.get(activeTerminalId)
          : undefined;
        const lastCommandOutput = lastCommand
          ? (() => {
              const chunks = getOutputChunksForTerminalId(activeTerminalId);
              const combined = sanitizeTerminalOutputForDisplay(
                chunks.map((chunk) => chunk.text).join(""),
              );
              const trimmed = combined.trim();
              if (trimmed.length === 0) {
                return undefined;
              }
              return trimmed.length > MAX_TERMINAL_CAPTURE_CHARS
                ? `…[${trimmed.length - MAX_TERMINAL_CAPTURE_CHARS} earlier characters omitted; showing the most recent output]\n${trimmed.slice(-MAX_TERMINAL_CAPTURE_CHARS)}`
                : trimmed;
            })()
          : undefined;

        return {
          workingDirectory:
            terminalCwdRef.current || workingDirRef.current || undefined,
          lastCommand,
          lastCommandOutput,
          selectedText: selectedText || undefined,
        };
      },
      isTerminalReady: () => {
        const session = getActiveTerminalSession();
        const isReady = Boolean(
          useRealTerminal && isOpen && session?.terminalId,
        );
        console.log("🔍 isTerminalReady check:", {
          useRealTerminal,
          isOpen,
          hasSession: !!session,
          terminalId: session?.terminalId,
          isReady,
        });
        return isReady;
      },
    }),
    [
      cleanupTrackedTasks,
      getActiveTerminalSession,
      getOutputChunksForTerminalId,
      getScopedSessionKey,
      getWorkspaceSessionKey,
      isOpen,
      upsertCommandTask,
      useRealTerminal,
      workingDir,
      appendTerminalOutputChunk,
      updateTerminalCwdFromOutput,
      updateLastCommandFromOutput,
      terminalInstanceKey,
    ],
  );

  // Security warning modal ref for focus trapping
  const securityModalRef = useRef<HTMLDivElement | null>(null);

  // Handle ESC key to dismiss security warning
  useEffect(() => {
    if (securityWarningDismissed || !useRealTerminal || !isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        dismissSecurityWarning();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    securityWarningDismissed,
    useRealTerminal,
    isOpen,
    dismissSecurityWarning,
  ]);

  // Focus trap for security warning modal
  useEffect(() => {
    if (securityWarningDismissed || !useRealTerminal || !isOpen) return;

    const modal = securityModalRef.current;
    if (!modal) return;

    // Get all focusable elements within the modal
    const focusableElements = modal.querySelectorAll<HTMLElement>(
      "button, [href], input, select, textarea, [tabindex]:not([tabindex=\"-1\"])",
    );
    const firstFocusable = focusableElements[0];
    const lastFocusable = focusableElements[focusableElements.length - 1];

    // Store previously focused element to restore later
    const previouslyFocused = document.activeElement;

    // Focus the first focusable element in the modal
    firstFocusable?.focus();

    // Trap focus within modal
    const handleTabKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;

      if (e.shiftKey) {
        // Shift+Tab: if on first element, move to last
        if (document.activeElement === firstFocusable) {
          e.preventDefault();
          lastFocusable?.focus();
        }
      } else {
        // Tab: if on last element, move to first
        if (document.activeElement === lastFocusable) {
          e.preventDefault();
          firstFocusable?.focus();
        }
      }
    };

    modal.addEventListener("keydown", handleTabKey);

    // Cleanup: restore focus when modal is dismissed
    return () => {
      modal.removeEventListener("keydown", handleTabKey);
      if (previouslyFocused && previouslyFocused instanceof HTMLElement) {
        previouslyFocused.focus();
      }
    };
  }, [securityWarningDismissed, useRealTerminal, isOpen]);

  // Initialize terminal with Tauri backend - memoized to prevent closure issues
  const initializeTerminal = useCallback(
    async (
      term: Terminal,
      isCancelled: () => boolean,
      preserveCancelledTerminal: (terminalId: string) => Promise<void>,
    ) => {
      let id: string | null = null;
      let unlisten = null;
      let onDataDisposable = null;

      try {
        // Use ref for guaranteed fresh working directory value
        const currentWorkingDir = workingDirRef.current;

        // Validate working directory before creating terminal
        if (
          !currentWorkingDir ||
          typeof currentWorkingDir !== "string" ||
          currentWorkingDir.trim().length === 0
        ) {
          throw new Error("Invalid or missing working directory");
        }

        console.log(
          "🚀 Initializing terminal with workingDir:",
          currentWorkingDir,
        );

        // Check if we should reuse an existing backend terminal session
        const workspaceSessionKey = getWorkspaceSessionKey(
          currentWorkingDir,
          activeTerminalTabId,
        );
        const sessionKey = getScopedSessionKey(workspaceSessionKey);
        const existingSession = globalTerminalSessions.get(sessionKey);
        const reuseId = existingSession?.reuseTerminalId;

        if (reuseId) {
          // Reconnect to existing backend session
          console.log("🔌 Reconnecting to existing backend terminal:", reuseId);
          id = reuseId;

          // Clear the reuse flag immediately after consuming it to prevent reuse on subsequent reconnections
          // This ensures the flag is cleared even if resume_terminal_output fails or is never called
          delete existingSession.reuseTerminalId;

          restoreTerminalBuffer(term, id ?? undefined);
        } else {
          // Create new terminal session via Tauri with workspace path
          id = await invoke<string>("create_terminal", {
            workingDir: currentWorkingDir,
          });
        }

        if (id && isCancelled()) {
          await preserveCancelledTerminal(id);
          return id;
        }

        if (!reuseId) {
          term.writeln("✓ Terminal ready");
        }

        if (id) {
          if (!terminalCwdByTerminalIdRef.current.has(id)) {
            terminalCwdByTerminalIdRef.current.set(id, currentWorkingDir);
          }
          // A tab can be switched away from while create_terminal is
          // pending; only restore the global cwd/currentDir if this
          // initialization is still for the active tab, otherwise we'd
          // overwrite them with a now-inactive session's directory.
          if (sessionKey === activeSessionKeyRef.current) {
            restoreTerminalCwd(id);
          }
        }

        setConnected(true);

        // Listen for terminal output from Rust
        unlisten = await listen<string>(`terminal-output-${id}`, (event) => {
          if (isCancelled()) {
            return;
          }
          const isOwned = id ? ownedTerminals.owns(id) : false;
          if (!isOwned) {
            updateTerminalCwdFromOutput(event.payload, id ?? undefined, sessionKey);
            updateLastCommandFromOutput(event.payload, id ?? undefined);
            appendTerminalOutputChunk(event.payload, "terminal", id ?? undefined);
            handleWorkspaceSignalForOutput(event.payload);
          }
          term.write(event.payload);
        });

        if (id && isCancelled()) {
          unlisten();
          unlisten = null;
          await preserveCancelledTerminal(id);
          return id;
        }

        // Create onData handler for user input
        onDataDisposable = term.onData(async (data: string) => {
          if (isCancelled()) {
            return;
          }
          if (id && ownedTerminals.owns(id) && !ownedTerminals.lifecycle.isBusy(id)) {
            term.writeln("\r\nThis terminal is owned by chat. Open a manual terminal to run commands.");
            return;
          }
          // Count line endings rather than setting a flag: a paste can submit
          // multiple lines in one event, and each submitted line needs its
          // own slot in pendingWorkspaceSignalRef so its eventual completion
          // signal isn't swallowed by an earlier command's completion.
          const submittedLineCount = countSubmittedTerminalLines(data);
          if (submittedLineCount > 0 && (!id || !ownedTerminals.owns(id))) {
            pendingWorkspaceSignalRef.current += submittedLineCount;
          }
          if (id) {
            const terminalId = id;
            try {
              await runSerializedTerminalOperation(
                terminalWriteQueueByTerminalIdRef.current,
                terminalId,
                async () => {
                if (submittedLineCount > 0 && !ownedTerminals.owns(terminalId)) {
                  claimTerminalForNewInput(terminalId);
                  terminalActiveTaskIdByTerminalIdRef.current.set(
                    terminalId,
                    MANUAL_TERMINAL_INPUT_TASK_MARKER,
                  );
                }
                await invoke("write_to_terminal", {
                  terminalId,
                  data,
                });
              },
              );
            } catch (writeError) {
              pendingWorkspaceSignalRef.current = Math.max(
                0,
                pendingWorkspaceSignalRef.current - submittedLineCount,
              );
              throw writeError;
            }
          }
        });

        // Handle user input - store disposable for cleanup
        const session = globalTerminalSessions.get(sessionKey);
        if (session) {
          // Clean up old handlers if they exist
          if (session.unlisten) {
            session.unlisten();
          }
          if (session.onDataDisposable) {
            session.onDataDisposable.dispose();
          }

          // Register new handlers
          session.unlisten = unlisten;
          session.onDataDisposable = onDataDisposable;

          // Now that the new listener is attached, clean up the old pending listener
          // This ensures no events are lost during reconnection
          if (session.pendingUnlisten) {
            session.pendingUnlisten();
            delete session.pendingUnlisten;
          }

          // Resume backend output now that new listener is attached
          // This flushes any buffered output during reconnection
          if (reuseId) {
            try {
              const bufferedCount = await invoke<number>(
                "resume_terminal_output",
                {
                  terminalId: id,
                },
              );
              if (bufferedCount > 0) {
                console.log(
                  `▶️ Resumed terminal output, flushed ${bufferedCount} buffered chunks`,
                );
              }
            } catch (err) {
              console.warn("Failed to resume terminal output:", err);
            }
          }

          if (id && isCancelled()) {
            if (unlisten) {
              unlisten();
              unlisten = null;
            }
            if (onDataDisposable) {
              onDataDisposable.dispose();
              onDataDisposable = null;
            }
            await preserveCancelledTerminal(id);
            return id;
          }

          // Note: reuseTerminalId flag was already cleared when consumed
        } else {
          // Session doesn't exist (shouldn't happen, but handle gracefully)
          // Clean up the handlers we just created since we can't store them
          console.warn("⚠️ Terminal session not found, cleaning up handlers");
          if (unlisten) {
            unlisten();
            unlisten = null;
          }
          if (onDataDisposable) {
            onDataDisposable.dispose();
            onDataDisposable = null;
          }
          throw new Error("Terminal session not found");
        }

        setConnected(true);
        return id;
      } catch (error) {
        // Clean up any listeners that were created before the error
        if (unlisten) {
          unlisten();
          unlisten = null;
        }
        if (onDataDisposable) {
          onDataDisposable.dispose();
          onDataDisposable = null;
        }

        if (isCancelled()) {
          if (id) {
            await preserveCancelledTerminal(id);
          }
          return id;
        }

        console.error("Failed to initialize terminal:", error);

        // term may already be disposed if cleanupTerminalSession ran concurrently
        try {
          term.writeln(`\r\n✗ Error: ${error}`);
        } catch (_) {
          /* disposed */
        }
        setConnected(false);

        const workspaceSessionKey = getWorkspaceSessionKey(
          workingDirRef.current || "default",
          activeTerminalTabId,
        );
        const sessionKey = getScopedSessionKey(workspaceSessionKey);

        // Wrap disposal in try-catch to ensure we always return (allowing outer catch to release lock)
        try {
          const session = globalTerminalSessions.get(sessionKey);
          if (session) {
            // Session still exists — unexpected error, fall back to simulated mode
            if (session.pendingUnlisten) session.pendingUnlisten();
            globalTerminalSessions.delete(sessionKey);
            try {
              term.dispose();
            } catch (_) {
              /* already disposed */
            }
            xtermRef.current = null;
            fitAddonRef.current = null;
            // Fall back to simulated terminal only when the error is unexpected
            setUseRealTerminal(false);
            addOutput(
              "Real terminal unavailable, using simulated mode",
              "system",
            );
          } else {
            // Session already removed externally — don't override user's intent
            try {
              term.dispose();
            } catch (_) {
              /* already disposed */
            }
            xtermRef.current = null;
            fitAddonRef.current = null;
          }

          // If a backend terminal was already created, close it to prevent resource leaks.
          // This handles the race where create_terminal succeeded but the session was
          // cleaned up before we could store the terminalId.
          if (id) {
            (ownedTerminals.owns(id) ? ownedTerminals.close(id) : invoke("close_terminal", { terminalId: id })).catch((closeErr) =>
              console.error("Failed to close leaked terminal:", closeErr),
            );
          }
        } catch (disposeError) {
          console.error("Error during terminal disposal:", disposeError);
          // Continue regardless
        }

        return null;
      }
    },
    [
      addOutput,
      appendTerminalOutputChunk,
      activeTerminalTabId,
      getScopedSessionKey,
      getWorkspaceSessionKey,
      handleWorkspaceSignalForOutput,
      restoreTerminalCwd,
      restoreTerminalBuffer,
      updateTerminalCwdFromOutput,
    ],
  ); // workingDirRef.current is accessed directly, no need in deps

  // Helper function to cleanup terminal session
  const cleanupTerminalSession = useCallback(async (workspaceSessionKey: string) => {
    const sessionKey = getScopedSessionKey(workspaceSessionKey);
    const session = globalTerminalSessions.get(sessionKey);

    // Invalidate any in-flight initialization before allowing this session
    // key to be created again. A late create_terminal result will then close
    // its backend PTY instead of attaching it to a replacement session.
    globalTerminalInitializationGenerations.set(
      sessionKey,
      (globalTerminalInitializationGenerations.get(sessionKey) ?? 0) + 1,
    );
    globalTerminalCreationLocks.delete(sessionKey);

    if (session) {
      // Remove the captured entry before awaiting backend cleanup so a rapid
      // workspace switch back cannot reuse its disposed xterm. A replacement
      // session may be registered under the same key while close_terminal is
      // pending, so all later deletion must remain identity-checked.
      if (globalTerminalSessions.get(sessionKey) === session) {
        globalTerminalSessions.delete(sessionKey);
      }

      // Clean up event handlers first
      if (session.unlisten) session.unlisten();
      if (session.onDataDisposable) session.onDataDisposable.dispose();
      if (session.pendingUnlisten) session.pendingUnlisten();

      // Dispose xterm.js resources to prevent memory leaks
      if (session.term) {
        try {
          session.term.dispose();
        } catch (_) {
          /* already disposed */
        }
        // Clear refs immediately so no stale pointer remains
        if (xtermRef.current === session.term) xtermRef.current = null;
        if (fitAddonRef.current === session.fitAddon)
          fitAddonRef.current = null;
      }

      // Close backend terminal and wait for completion
      if (session.terminalId) {
        try {
          if (ownedTerminals.owns(session.terminalId)) {
            await ownedTerminals.close(session.terminalId);
          } else {
            await invoke("close_terminal", { terminalId: session.terminalId });
          }
          console.log("✓ Backend terminal closed:", session.terminalId);
        } catch (error) {
          console.error("Failed to close backend terminal:", error);
        }
      }

      discardTerminalBuffer(session.terminalId);

      if (globalTerminalSessions.get(sessionKey) === session) {
        globalTerminalSessions.delete(sessionKey);
      }
      console.log("🧹 Cleaned up terminal session:", {
        instance: terminalInstanceKey,
        workspaceSessionKey,
      });
    }
  }, [discardTerminalBuffer, getScopedSessionKey, terminalInstanceKey]);

  const detachTerminalSession = useCallback(
    (workspaceSessionKey: string) => {
      const sessionKey = getScopedSessionKey(workspaceSessionKey);
      const session = globalTerminalSessions.get(sessionKey);

      if (!session) {
        return;
      }

      if (session.terminalId && !ownedTerminals.owns(session.terminalId)) {
        invoke("pause_terminal_output", { terminalId: session.terminalId }).catch((err) => {
          console.warn("Failed to pause terminal output:", err);
        });
      }

      const pendingUnlisten = session.unlisten;
      if (session.onDataDisposable) {
        session.onDataDisposable.dispose();
      }

      if (session.term) {
        try {
          session.term.dispose();
        } catch (_) {
          /* already disposed */
        }
      }

      if (xtermRef.current === session.term) {
        xtermRef.current = null;
      }
      if (fitAddonRef.current === session.fitAddon) {
        fitAddonRef.current = null;
      }

      globalTerminalSessions.set(sessionKey, {
        ...session,
        term: null,
        fitAddon: null,
        currentContainer: null,
        onDataDisposable: null,
        unlisten: null,
        reuseTerminalId: session.terminalId,
        pendingUnlisten,
      });
      setConnected(false);
    },
    [getScopedSessionKey],
  );

  const cleanupTerminalSessionsForWorkspace = useCallback(
    async (workspaceSessionKey: string) => {
      await Promise.all(
        terminalTabsRef.current.map((tab) =>
          cleanupTerminalSession(getWorkspaceSessionKey(workspaceSessionKey, tab.id)),
        ),
      );
    },
    [cleanupTerminalSession, getWorkspaceSessionKey],
  );

  // Get workspace path on mount and when it changes
  useEffect(() => {
    const path = getWorkspaceRoot();
    console.log("📂 Terminal workingDir from desktop workspace state:", path);
    if (path) {
      workspacePathRequestIdRef.current += 1;
      void validateAndSetPath(path, workspacePathRequestIdRef.current);
    } else {
      console.warn("⚠️ No workspace directory set");
      setWorkspaceError(
        "No workspace directory selected. Please open a folder to use the terminal.",
      );
    }
  }, [isOpen, validateAndSetPath]);

  // Initialize xterm.js when using real terminal
  useEffect(() => {
    if (!isOpen || !useRealTerminal || !terminalRef.current) return;

    // Track if component is mounted to prevent setState on unmounted component
    let isMounted = true;
    let initializationCancelled = false;

    // Wait for workingDir to be loaded before initializing terminal
    if (workingDir === null) {
      console.log("⏳ Waiting for workingDir to be loaded...");
      return;
    }

    // Check if we have an existing session for this workspace
    const workspaceRootSessionKey = workingDir || "default";
    const workspaceSessionKey = getWorkspaceSessionKey(
      workspaceRootSessionKey,
      activeTerminalTabId,
    );
    const sessionKey = getScopedSessionKey(workspaceSessionKey);
    const existingSession = globalTerminalSessions.get(sessionKey);

    if (existingSession) {
      // Check if terminal is already attached to current container
      if (existingSession.currentContainer === terminalRef.current && existingSession.term) {
        // Terminal already attached to this container - just reuse it
        const { term, fitAddon } = existingSession;

        xtermRef.current = term;
        fitAddonRef.current = fitAddon;
        safeFit();
        setConnected(true);

        // Cleanup — mirrors the full-init cleanup below so that a later tab
        // switch still detaches this xterm instance instead of leaving it
        // (and its listeners) attached while another tab opens a new xterm
        // in the same container.
        return () => {
          isMounted = false;

          if (isOpenRef.current) {
            if ((workingDirRef.current || "default") !== workspaceRootSessionKey) {
              cleanupTerminalSessionsForWorkspace(workspaceRootSessionKey).catch((err) =>
                console.error("Cleanup error during workspace change:", err),
              );
            } else {
              detachTerminalSession(workspaceSessionKey);
            }
          }
        };
      }

      const { term, onDataDisposable, terminalId } = existingSession;

      // If the session has a live xterm instance on a different container,
      // dispose it and prepare to reconnect to the same backend PTY.
      if (term) {
        // Pause backend output before disposing frontend listener
        if (terminalId && !ownedTerminals.owns(terminalId)) {
          invoke("pause_terminal_output", { terminalId }).catch((err) => {
            console.warn("Failed to pause terminal output:", err);
          });
        }

        const pendingUnlisten = existingSession.unlisten;

        if (onDataDisposable) onDataDisposable.dispose();
        term.dispose();

        console.log(
          "🔄 Creating new xterm instance for existing backend session",
        );

        globalTerminalSessions.set(sessionKey, {
          ...existingSession,
          term: null,
          fitAddon: null,
          currentContainer: null,
          onDataDisposable: null,
          unlisten: null,
          reuseTerminalId: terminalId,
          pendingUnlisten: pendingUnlisten,
        });
      } else if (terminalId) {
        // Session exists but xterm was already disposed (e.g. from cleanup).
        // Mark the backend terminal for reconnection so we don't create a
        // duplicate PTY.
        existingSession.reuseTerminalId = terminalId;
      }
      // If term is null and no terminalId, session is stale — fall through
      // to create a completely new terminal below.
    }

    // Prevent race condition - check if creation is in progress
    if (globalTerminalCreationLocks.get(sessionKey)) {
      console.log("⏳ Terminal creation in progress:", sessionKey);
      return;
    }
    globalTerminalCreationLocks.set(sessionKey, true);
    const initializationGeneration =
      (globalTerminalInitializationGenerations.get(sessionKey) ?? 0) + 1;
    globalTerminalInitializationGenerations.set(
      sessionKey,
      initializationGeneration,
    );

    const isInitializationCancelled = () =>
      initializationCancelled ||
      globalTerminalInitializationGenerations.get(sessionKey) !==
        initializationGeneration;

    const releaseInitializationLock = () => {
      if (
        globalTerminalInitializationGenerations.get(sessionKey) ===
        initializationGeneration
      ) {
        globalTerminalCreationLocks.delete(sessionKey);
      }
    };

    const closeCancelledTerminal = async (terminalId: string) => {
      try {
        if (ownedTerminals.owns(terminalId)) {
          await ownedTerminals.close(terminalId);
        } else {
          await invoke("close_terminal", { terminalId });
        }
      } catch (error) {
        console.error("Failed to close cancelled terminal initialization:", error);
      }
    };

    const preserveCancelledTerminal = async (terminalId: string) => {
      if (
        globalTerminalInitializationGenerations.get(sessionKey) !==
        initializationGeneration
      ) {
        await closeCancelledTerminal(terminalId);
        return;
      }

      const detachedSession = globalTerminalSessions.get(sessionKey);
      if (!detachedSession) {
        await closeCancelledTerminal(terminalId);
        return;
      }

      try {
        if (!ownedTerminals.owns(terminalId)) {
          await invoke("pause_terminal_output", { terminalId });
        }
      } catch (error) {
        console.warn("Failed to pause cancelled terminal initialization:", error);
        if (globalTerminalSessions.get(sessionKey) === detachedSession) {
          globalTerminalSessions.delete(sessionKey);
        }
        await closeCancelledTerminal(terminalId);
        return;
      }

      if (
        globalTerminalInitializationGenerations.get(sessionKey) !==
          initializationGeneration ||
        globalTerminalSessions.get(sessionKey) !== detachedSession
      ) {
        await closeCancelledTerminal(terminalId);
        return;
      }

      detachedSession.terminalId = terminalId;
      detachedSession.reuseTerminalId = terminalId;
    };

    // Initialize xterm.js — read theme synchronously from DOM to avoid flash.
    const xtermTheme = getXtermTheme(themeMode);

    // Pre-paint guard: set terminal container background before xterm mounts,
    // so there is no white first frame during desktop startup.
    if (terminalRef.current) {
      terminalRef.current.style.color = xtermTheme.foreground;
    }

    const term = new Terminal({
      cursorBlink: TERMINAL_CURSOR_BLINK_ENABLED,
      fontSize: getTerminalFontSize(uiZoom),
      fontFamily: getTerminalFontFamily(),
      theme: xtermTheme,
      allowProposedApi: true,
    });

    // Add addons
    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon(); // For HTTP/HTTPS links

    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);

    // Register link provider for file paths (VS Code approach).
    // Some test/runtime environments mock xterm without registerLinkProvider.
    if (typeof (term as any).registerLinkProvider === "function") {
      (term as any).registerLinkProvider({
        provideLinks: (lineNumber: number, callback: (links: any[]) => void) => {
          const line = term.buffer.active.getLine(lineNumber - 1);
          if (!line) {
            callback([]);
            return;
          }

          const lineText = line.translateToString(true);
          const links: any[] = [];

          // Match file paths with optional line:column
          const filePathRegex = /((?:^|\s)(?:[a-zA-Z]:[\\/]|\/|\.{1,2}[\\/])?[^\s:]+\.[A-Za-z0-9]+)(?::(\d+)(?::(\d+))?)?/g;
          let match;

          while ((match = filePathRegex.exec(lineText)) !== null) {
            const matchedText = match[0];
            const fullPath = match[1].trim();
            const lineNum = match[2] ? parseInt(match[2], 10) : undefined;
            const colNum = match[3] ? parseInt(match[3], 10) : undefined;

            const leadingWhitespace = matchedText.length - matchedText.trimStart().length;
            const startIndex = match.index + leadingWhitespace;
            const linkText = matchedText.trim();
            // xterm link ranges are 1-based for both x and y positions.
            const startX = startIndex + 1;
            const endX = startX + linkText.length;

            links.push({
              range: {
                start: { x: startX, y: lineNumber },
                end: { x: endX, y: lineNumber }
              },
              text: fullPath,
              activate: (event: MouseEvent) => {
                if (!shouldActivateTerminalLink(event)) {
                  return;
                }

                const absolutePath = resolvePathAgainstCwd(
                  terminalCwdRef.current || workingDirRef.current,
                  fullPath,
                );
                eventBus.emit(Events.OPEN_FILE_BY_PATH, {
                  path: absolutePath,
                  allowOutsideWorkspace: allowOutsideWorkspaceLinks,
                });
                recordValidationEvidence(
                  {
                    kind: "file_link_opened",
                    source: "terminal",
                    entityType: "file",
                    entityId: absolutePath,
                    metadata: {
                      path: absolutePath,
                      cwd: terminalCwdRef.current || workingDirRef.current,
                      line: lineNum,
                      column: colNum,
                    },
                  },
                  { workspaceRoot: workingDirRef.current || undefined },
                );

                if (lineNum && lineNum > 0) {
                  window.setTimeout(() => {
                    eventBus.emit(Events.EDITOR_SCROLL_TO_LINE, {
                      filePath: absolutePath,
                      line: lineNum,
                      column: colNum,
                    });
                  }, 50);
                }
              }
            });
          }

          callback(links);
        }
      });
    }

    fitAddonRef.current = fitAddon;
    xtermRef.current = term;

    // Store session globally with all fields explicitly initialized
    // This prevents partially initialized state if initializeTerminal fails
    const priorSession = globalTerminalSessions.get(sessionKey);
    globalTerminalSessions.set(sessionKey, {
      ...(priorSession || {}),
      term,
      fitAddon,
      currentContainer: terminalRef.current,
      onDataDisposable: null,
      unlisten: null,
      terminalId: priorSession?.terminalId || null,
    });

    // Open terminal
    term.open(terminalRef.current);

    // Re-apply theme immediately after open to ensure xterm internal layers
    // (canvas/viewport) inherit the correct colors on first render.
    term.options.theme = xtermTheme;
    applyViewportColorScheme(xtermTheme.background);

    // Some desktop WebView builds apply native scrollbar palette one frame later.
    requestAnimationFrame(() => {
      applyViewportColorScheme(xtermTheme.background);
    });

    // Defer the initial fit to the next animation frame so the browser has
    // completed layout and the container has non-zero dimensions.
    // Without this, safeFit() bails because clientHeight is still 0,
    // which leaves the PTY at 0 cols/rows and the shell prompt never renders.
    requestAnimationFrame(() => {
      safeFit();
      // After fit, tell the backend about the real dimensions
      const currentSession = globalTerminalSessions.get(sessionKey);
      if (currentSession?.terminalId && term.cols > 0 && term.rows > 0) {
        invoke("resize_terminal", {
          terminalId: currentSession.terminalId,
          rows: term.rows,
          cols: term.cols,
        }).catch(console.error);
      }
    });

    // Initialize Tauri terminal with timeout protection
    let initTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<null>((_, reject) => {
      initTimeoutHandle = setTimeout(
        () =>
          reject(
            new Error(
              `Terminal initialization timed out after ${Math.round(TERMINAL_INIT_TIMEOUT_MS / 1000)}s`,
            ),
          ),
        TERMINAL_INIT_TIMEOUT_MS,
      );
    });

    const initializationPromise = initializeTerminal(
      term,
      isInitializationCancelled,
      preserveCancelledTerminal,
    );

    Promise.race([initializationPromise, timeoutPromise])
      .then((id) => {
        if (initTimeoutHandle) {
          clearTimeout(initTimeoutHandle);
          initTimeoutHandle = null;
        }

        if (
          globalTerminalInitializationGenerations.get(sessionKey) !==
          initializationGeneration
        ) {
          console.log(
            "⚠️ Ignoring terminal result from stale initialization:",
            sessionKey,
          );
          return;
        }

        // Check if component is still mounted before updating state
        if (!isMounted) {
          const session = globalTerminalSessions.get(sessionKey);
          if (session && id) {
            session.terminalId = id;
          } else if (id) {
            invoke("close_terminal", { terminalId: id }).catch((closeErr) =>
              console.error("Failed to close hidden terminal session:", closeErr),
            );
          }

          console.log("⚠️ Terminal initialized after unmount, ignoring result");
          // Still release the creation lock so next open isn't blocked
          releaseInitializationLock();
          return;
        }

        console.log("✅ Terminal initialized with ID:", id);
        const session = globalTerminalSessions.get(sessionKey);
        if (session) {
          session.terminalId = id;
          console.log("✅ Session updated with terminalId:", id);

          // Now that the backend session exists, fit the terminal and
          // send the real dimensions so the shell prompt renders correctly.
          requestAnimationFrame(() => {
            safeFit();
            if (id && term.cols > 0 && term.rows > 0) {
              invoke("resize_terminal", {
                terminalId: id,
                rows: term.rows,
                cols: term.cols,
              }).catch(console.error);
            }
          });
        } else {
          console.error("❌ No session found for key:", sessionKey);
        }
      })
      .catch((error) => {
        initializationCancelled = true;
        if (initTimeoutHandle) {
          clearTimeout(initTimeoutHandle);
          initTimeoutHandle = null;
        }

        // Check if component is still mounted before updating state
        if (!isMounted) {
          console.log("⚠️ Terminal error after unmount, ignoring");
          // Still release the creation lock so next open isn't blocked
          releaseInitializationLock();
          return;
        }

        console.error("Terminal initialization failed, cleaning up:", error);

        // Clean up the orphaned xterm instance and session
        // Keep creation lock held during cleanup to prevent concurrent access
        const session = globalTerminalSessions.get(sessionKey);
        if (session) {
          // Clean up event handlers
          if (session.unlisten) session.unlisten();
          if (session.onDataDisposable) session.onDataDisposable.dispose();
          if (session.pendingUnlisten) session.pendingUnlisten();

          // Dispose the xterm instance
          if (session.term) {
            session.term.dispose();
          }

          // Remove the session to prevent orphaned entries
          globalTerminalSessions.delete(sessionKey);
        }

        // Clear refs since terminal is disposed
        xtermRef.current = null;
        fitAddonRef.current = null;

        if (isTerminalInitTimeoutError(error)) {
          setUseRealTerminal(false);
          addOutput(
            "Real terminal startup timed out. Switched to simulated mode. Reopen terminal to retry.",
            "warning",
          );
        }

        // Release creation lock after cleanup is complete
        releaseInitializationLock();
      })
      .finally(() => {
        releaseInitializationLock();
        if (
          !isMounted &&
          isOpenRef.current &&
          sessionKey === activeSessionKeyRef.current &&
          globalTerminalSessions.get(sessionKey)?.terminalId
        ) {
          setTerminalSessionRevision((revision) => revision + 1);
        }
      });

    // Fit once after resize activity settles so xterm avoids repainting while
    // the user drags window edges.
    let resizeFrameId: number | null = null;
    let resizeIdleHandle: ReturnType<typeof setTimeout> | null = null;
    let resizeInProgress = false;
    let cursorBlinkPausedForResize = false;
    let lastMeasuredWidth = -1;
    let lastMeasuredHeight = -1;
    let lastSyncedRows = -1;
    let lastSyncedCols = -1;

    const RESIZE_IDLE_MS = 140;

    const setTerminalCursorBlink = (enabled: boolean) => {
      try {
        if (xtermRef.current) {
          xtermRef.current.options.cursorBlink =
            TERMINAL_CURSOR_BLINK_ENABLED ? enabled : false;
        }
      } catch (_) {
        /* terminal may already be disposed */
      }
    };

    const flushResize = () => {
      resizeFrameId = null;

      const container = terminalRef.current;
      if (!container || !container.isConnected) {
        return;
      }

      const nextWidth = container.clientWidth;
      const nextHeight = container.clientHeight;
      if (nextWidth <= 0 || nextHeight <= 0) {
        return;
      }

      if (nextWidth === lastMeasuredWidth && nextHeight === lastMeasuredHeight) {
        return;
      }

      lastMeasuredWidth = nextWidth;
      lastMeasuredHeight = nextHeight;

      safeFit();

      const session = globalTerminalSessions.get(sessionKey);
      if (!session || !session.terminalId || !container.isConnected) {
        return;
      }

      if (term.cols <= 0 || term.rows <= 0) {
        return;
      }

      if (term.cols === lastSyncedCols && term.rows === lastSyncedRows) {
        return;
      }

      lastSyncedCols = term.cols;
      lastSyncedRows = term.rows;

      invoke("resize_terminal", {
        terminalId: session.terminalId,
        rows: term.rows,
        cols: term.cols,
      }).catch(console.error);
    };

    const scheduleResize = () => {
      if (resizeFrameId !== null) {
        return;
      }
      resizeFrameId = window.requestAnimationFrame(flushResize);
    };

    const beginResizeCycle = () => {
      if (!resizeInProgress) {
        resizeInProgress = true;
        if (TERMINAL_CURSOR_BLINK_ENABLED) {
          setTerminalCursorBlink(false);
          cursorBlinkPausedForResize = true;
        }
      }

      if (resizeIdleHandle !== null) {
        clearTimeout(resizeIdleHandle);
      }

      resizeIdleHandle = setTimeout(() => {
        resizeIdleHandle = null;
        resizeInProgress = false;
        scheduleResize();
        if (cursorBlinkPausedForResize) {
          setTerminalCursorBlink(true);
          cursorBlinkPausedForResize = false;
        }
      }, RESIZE_IDLE_MS);
    };

    // Use a ResizeObserver on the container so that when the terminal
    // transitions from 0-height to visible (workspace switch, panel expand),
    // we fit xterm and notify the PTY of the real dimensions.
    let resizeObserver: ResizeObserver | null = null;
    let usingWindowResizeFallback = false;
    if (typeof ResizeObserver !== "undefined" && terminalRef.current) {
      resizeObserver = new ResizeObserver(() => {
        // Treat container geometry changes the same as viewport drags:
        // wait for idle before fitting to keep render stable.
        beginResizeCycle();
      });
      resizeObserver.observe(terminalRef.current);
    } else {
      usingWindowResizeFallback = true;
      window.addEventListener("resize", beginResizeCycle);
    }

    // Ensure we sync once after listeners are attached.
    scheduleResize();

    // Cleanup — runs when isOpen, workingDir, etc. change or component unmounts.
    return () => {
      // Mark component as unmounted to prevent async operations from updating state
      isMounted = false;

      if (usingWindowResizeFallback) {
        window.removeEventListener("resize", beginResizeCycle);
      }
      if (resizeFrameId !== null) {
        window.cancelAnimationFrame(resizeFrameId);
        resizeFrameId = null;
      }
      if (resizeIdleHandle !== null) {
        clearTimeout(resizeIdleHandle);
        resizeIdleHandle = null;
      }
      if (cursorBlinkPausedForResize) {
        setTerminalCursorBlink(true);
        cursorBlinkPausedForResize = false;
      }
      resizeInProgress = false;
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      const session = globalTerminalSessions.get(sessionKey);
      if (!session) return;

      if (isOpenRef.current) {
        initializationCancelled = true;
        // Effect re-running while panel is still open can mean either a
        // workspace change (close old PTYs) or a tab switch (keep PTY alive).
        if ((workingDirRef.current || "default") !== workspaceRootSessionKey) {
          cleanupTerminalSessionsForWorkspace(workspaceRootSessionKey).catch((err) =>
            console.error("Cleanup error during workspace change:", err),
          );
        } else {
          detachTerminalSession(workspaceSessionKey);
        }
      }
    };
    // Note: addOutput and initializeTerminal are memoized with useCallback and stable
  }, [
    isOpen,
    useRealTerminal,
    workingDir,
    addOutput,
    getScopedSessionKey,
    getWorkspaceSessionKey,
    initializeTerminal,
    safeFit,
    activeTerminalTabId,
    terminalSessionRevision,
    cleanupTerminalSessionsForWorkspace,
    detachTerminalSession,
  ]);

  useEffect(() => {
    return () => {
      const workspaceRootSessionKey = workingDirRef.current || "default";
      Promise.all(
        terminalTabsRef.current.map((tab) =>
          cleanupTerminalSession(`${workspaceRootSessionKey}::${tab.id}`),
        ),
      ).catch((err) =>
        console.error("Cleanup error while unmounting terminal panel:", err),
      );
    };
  }, [cleanupTerminalSession]);

  // Update working dir when workspace changes
  useEffect(() => {
    const handleWorkspaceChange = (event?: Event) => {
      const customEvent = event as CustomEvent<{ path?: string }> | undefined;
      const eventPath =
        typeof customEvent?.detail?.path === "string"
          ? normalizeWorkspacePath(customEvent.detail.path)
          : null;
      const persistedPath = normalizeWorkspacePath(
        getWorkspaceRoot() || "",
      );
      const path =
        eventPath && isLikelyAbsolutePath(eventPath)
          ? eventPath
          : isLikelyAbsolutePath(persistedPath)
            ? persistedPath
            : null;
      const currentWorkingDir = workingDirRef.current;

      if (!path || path === currentWorkingDir) {
        return;
      }

      console.log("🔄 Workspace changed to:", path);
      const oldWorkingDir = currentWorkingDir;
      workspacePathRequestIdRef.current += 1;
      const requestId = workspacePathRequestIdRef.current;

      void (async () => {
        const isValidPath = await validateAndSetPath(path, requestId);
        if (requestId !== workspacePathRequestIdRef.current) {
          return;
        }

        if (!isValidPath) {
          return;
        }

        const oldWorkspaceSessionKey = oldWorkingDir || "default";
        const newWorkspaceSessionKey = workingDirRef.current || "default";
        if (oldWorkspaceSessionKey === newWorkspaceSessionKey) {
          return;
        }

        cleanupTerminalSessionsForWorkspace(oldWorkspaceSessionKey).catch((err) =>
          console.error("Cleanup error during workspace change:", err),
        );
      })();
    };

    // Listen for same-tab workspace changes via custom event (efficient, immediate response)
    window.addEventListener("workspaceChanged", handleWorkspaceChange);

    return () => {
      window.removeEventListener("workspaceChanged", handleWorkspaceChange);
    };
  }, [cleanupTerminalSessionsForWorkspace, validateAndSetPath]);

  // Simulated terminal functions (fallback)
  useEffect(() => {
    if (!useRealTerminal && history.length === 0) {
      addOutput("Welcome to AIRIS Terminal", "system");
      addOutput("Type 'help' for available commands", "system");
    }
  }, [useRealTerminal, addOutput, history.length]);

  useEffect(() => {
    if (!useRealTerminal && terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [history, useRealTerminal]);

  useEffect(() => {
    if (!useRealTerminal && isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen, useRealTerminal]);

  // Update xterm theme when the user switches themes while the terminal is open.
  useEffect(() => {
    if (xtermRef.current) {
      const xtermTheme = getXtermTheme(themeMode);
      xtermRef.current.options.theme = xtermTheme;
      applyViewportColorScheme(xtermTheme.background);
      requestAnimationFrame(() => {
        if (!xtermRef.current) {
          return;
        }

        applyViewportColorScheme(xtermTheme.background);
        xtermRef.current.refresh(0, Math.max(0, xtermRef.current.rows - 1));
      });
    }
  }, [themeMode, applyViewportColorScheme]);

  // Keep xterm font metrics aligned with app/editor zoom CSS variables.
  useEffect(() => {
    applyTerminalTypography();

    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      applyTerminalTypography();
    });

    observer.observe(root, {
      attributes: true,
      attributeFilter: ["style"],
    });

    return () => {
      observer.disconnect();
    };
  }, [applyTerminalTypography]);

  const executeCommand = (command: string) => {
    if (!command.trim()) return;

    addOutput(`${currentDir} $ ${command}`, "command");
    setCommandHistory((prev) => [...prev, command]);
    setHistoryIndex(-1);

    const [cmd, ...args] = command.trim().split(" ");

    switch (cmd.toLowerCase()) {
      case "help":
        addOutput("Available commands:", "output");
        addOutput("  clear    - Clear terminal", "output");
        addOutput("  help     - Show this help", "output");
        addOutput("  npm      - Run npm commands", "output");
        addOutput("  make     - Run make commands", "output");
        addOutput("  ls       - List files", "output");
        addOutput("  pwd      - Print working directory", "output");
        addOutput("  echo     - Echo text", "output");
        addOutput("  real     - Switch to real terminal", "output");
        break;

      case "real":
        if (isTauri()) {
          setUseRealTerminal(true);
        } else {
          addOutput(
            "Real terminal is only available in the desktop app. Staying in simulated mode.",
            "system",
          );
        }
        break;

      case "clear":
        setHistory([]);
        break;

      case "pwd":
        addOutput(currentDir, "output");
        break;

      case "ls":
        addOutput(
          "src/  public/  node_modules/  package.json  README.md",
          "output",
        );
        break;

      case "echo":
        addOutput(args.join(" "), "output");
        break;

      case "npm":
        if (args[0] === "start") {
          addOutput("Starting development server...", "output");
          addOutput("Compiled successfully!", "success");
          addOutput("Local: http://localhost:3000", "output");
        } else if (args[0] === "build") {
          addOutput("Creating optimized production build...", "output");
          addOutput("Build complete!", "success");
        } else if (args[0] === "test") {
          addOutput("Running tests...", "output");
          addOutput("All tests passed!", "success");
        } else {
          addOutput(`npm ${args.join(" ")}`, "output");
          addOutput("Command executed", "output");
        }
        break;

      case "make":
        if (args[0] === "build") {
          addOutput("npm install", "output");
          addOutput("Installing dependencies...", "output");
        } else if (args[0] === "run") {
          addOutput("npm run local", "output");
          addOutput("Starting local server...", "output");
        } else if (args[0] === "test") {
          addOutput("npm run test", "output");
          addOutput("Running tests...", "output");
        } else {
          addOutput(`Running make ${args[0]}...`, "output");
        }
        break;

      case "git":
        addOutput(`git ${args.join(" ")}`, "output");
        addOutput("Git command executed", "output");
        break;

      default:
        addOutput(`Command not found: ${cmd}`, "error");
        addOutput("Type 'help' for available commands", "system");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      executeCommand(currentInput);
      setCurrentInput("");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (commandHistory.length > 0) {
        const newIndex =
          historyIndex === -1
            ? commandHistory.length - 1
            : Math.max(0, historyIndex - 1);
        setHistoryIndex(newIndex);
        setCurrentInput(commandHistory[newIndex]);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIndex !== -1) {
        const newIndex = historyIndex + 1;
        if (newIndex >= commandHistory.length) {
          setHistoryIndex(-1);
          setCurrentInput("");
        } else {
          setHistoryIndex(newIndex);
          setCurrentInput(commandHistory[newIndex]);
        }
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setHistory([]);
    } else if (e.key === "c" && e.ctrlKey) {
      e.preventDefault();
      addOutput("^C", "output");
      setCurrentInput("");
    }
  };

  const getOutputClass = (type: string): string => {
    switch (type) {
      case "command":
        return "terminal-command";
      case "error":
        return "terminal-error";
      case "success":
        return "terminal-success";
      case "system":
        return "terminal-system";
      default:
        return "terminal-output";
    }
  };

  const handleClear = async () => {
    if (useRealTerminal) {
      const workspaceSessionKey = getWorkspaceSessionKey(
        workingDirRef.current || workingDir || "default",
        activeTerminalTabId,
      );
      const sessionKey = getScopedSessionKey(workspaceSessionKey);
      const session = globalTerminalSessions.get(sessionKey);

      // Clear xterm viewport + scrollback immediately for responsive UX.
      if (xtermRef.current) {
        xtermRef.current.write("\u001b[3J\u001b[H\u001b[2J");
      }

      if (session?.terminalId) {
        if (ownedTerminals.owns(session.terminalId)) {
          xtermRef.current?.clear();
          return;
        }
        try {
          await runSerializedTerminalOperation(
            terminalWriteQueueByTerminalIdRef.current,
            session.terminalId,
            async () => {
              claimTerminalForNewInput(session.terminalId);
              terminalActiveTaskIdByTerminalIdRef.current.set(
                session.terminalId,
                MANUAL_TERMINAL_INPUT_TASK_MARKER,
              );
              await invoke("write_to_terminal", {
                terminalId: session.terminalId,
                data: "\u0015\fpwd\n",
              });
            },
          );
          return;
        } catch (error) {
          console.warn("Failed to clear backend terminal:", error);
        }
      }

      if (xtermRef.current) {
        xtermRef.current.clear();
        return;
      }
    }

    setHistory([]);
  };

  const handleNewTerminalTab = () => {
    const nextTab = createTerminalTab();
    setTerminalTabs((prev) => [...prev, nextTab]);
    setSimulatedTerminalStates((prev) => ({
      ...prev,
      [nextTab.id]: createSimulatedTerminalState(),
    }));
    setActiveTerminalTabId(nextTab.id);
  };

  const handleCloseTerminalTab = (tabId: string) => {
    const closingTab = terminalTabs.find((tab) => tab.id === tabId);
    if (!closingTab || (terminalTabs.length <= 1 && !closingTab.chatSessionId)) {
      return;
    }

    const tabIndex = terminalTabs.findIndex((tab) => tab.id === tabId);
    const replacementTab = createTerminalTab();
    const nextTabs = getTerminalTabsAfterClose(
      terminalTabs,
      tabId,
      replacementTab,
    );
    const retainedReplacement =
      nextTabs.length === 1 && nextTabs[0].id === replacementTab.id
        ? replacementTab
        : undefined;
    const workspaceSessionKey = getWorkspaceSessionKey(
      workingDirRef.current || workingDir || "default",
      tabId,
    );

    cleanupTerminalSession(workspaceSessionKey).catch((err) =>
      console.error("Cleanup error while closing terminal tab:", err),
    );

    setTerminalTabs(nextTabs);
    setSimulatedTerminalStates((prev) => {
      const next = { ...prev };
      delete next[tabId];
      if (retainedReplacement) {
        next[retainedReplacement.id] = createSimulatedTerminalState();
      }
      return next;
    });

    if (tabId === activeTerminalTabId) {
      const fallbackTab =
        retainedReplacement ??
        terminalTabs[tabIndex + 1] ??
        terminalTabs[tabIndex - 1] ??
        terminalTabs.find((tab) => tab.id !== tabId);
      if (fallbackTab) {
        setActiveTerminalTabId(fallbackTab.id);
      }
    }
  };

  return (
    <div
      className={`terminal-panel ${isOpen ? "is-open" : "is-closed"}`}
      aria-hidden={!isOpen}
    >
      <div className="terminal-header tab-base-root">
        <div className="terminal-tabs tab-base-strip" role="tablist">
          {terminalTabs.map((tab, index) => {
            const isActive = tab.id === activeTerminalTab?.id;
            const tabName = tab.chatSessionId
              ? `Chat ${tab.chatSessionId.slice(-8)}`
              : `Terminal ${index + 1}`;
            const ownedTask = tab.chatSessionId
              ? findLatestCommandTask(terminalCommandTasksRef.current, {
                  chatSessionId: tab.chatSessionId,
                  workspaceRoot: workingDir,
                  panelScope: terminalInstanceKey,
                })
              : undefined;
            const taskLabel = ownedTask?.status === "cancelling" ? "stopping"
              : ownedTask?.status === "running" ? "running" : undefined;

            return (
              <div
                className="terminal-tab-wrapper"
                key={tab.id}
                ref={(element) => {
                  if (element) {
                    terminalTabWrapperRefs.current.set(tab.id, element);
                  } else {
                    terminalTabWrapperRefs.current.delete(tab.id);
                  }
                }}
              >
                <div
                  className={`terminal-tab tab-base-item${isActive ? " active" : ""}`}
                  onClick={() => setActiveTerminalTabId(tab.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setActiveTerminalTabId(tab.id);
                    }
                  }}
                  aria-selected={isActive}
                  title={tab.chatSessionId ? `Chat session ${tab.chatSessionId}${taskLabel ? ` (${taskLabel})` : ""}` : tabName}
                  role="tab"
                  tabIndex={0}
                >
                  <span className="terminal-icon">$</span>
                  <span className="terminal-tab-name">
                    {useRealTerminal ? tabName : `${tabName} (Simulated)`}
                    {taskLabel ? ` (${taskLabel})` : ""}
                  </span>
                </div>
                {(terminalTabs.length > 1 || tab.chatSessionId) && (
                  <button
                    type="button"
                    className="terminal-tab-close"
                    title={`Close ${tabName}`}
                    aria-label={`Close ${tabName}`}
                    onClick={() => handleCloseTerminalTab(tab.id)}
                  >
                    <Close width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="terminal-controls">
          <button
            className="terminal-control-btn"
            title="New Terminal"
            aria-label="New terminal tab"
            onClick={handleNewTerminalTab}
          >
            <PlusCircle width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
          </button>
          {!useRealTerminal && isTauri() && (
            <button
              className="terminal-control-btn"
              title="Switch to Real Terminal"
              aria-label="Switch to Real Terminal"
              onClick={() => setUseRealTerminal(true)}
            >
              <Zap width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          )}
          {useRealTerminal && !isTauri() && (
            <button
              className="terminal-control-btn"
              title="Switch to Simulated Terminal"
              aria-label="Switch to Simulated Terminal"
              onClick={async () => {
                // Cleanup real terminal session before switching to simulated mode
                await cleanupTerminalSessionsForWorkspace(workingDir || "default");
                setUseRealTerminal(false);
              }}
            >
              <Edit width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          )}
          <button
            className="terminal-control-btn"
            title="Clear"
            aria-label="Clear terminal output"
            onClick={handleClear}
          >
            <Refresh width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
          </button>
          <button
            className="terminal-control-btn"
            title="Minimize"
            aria-label="Minimize terminal"
            onClick={onToggle}
          >
            <Minimize width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
          </button>
          <button
            className="terminal-control-btn"
            title="Close"
            aria-label="Close terminal"
            onClick={onClose}
          >
            <Close width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
          </button>
        </div>
      </div>

      <div className={`terminal-content ${useRealTerminal ? "real-terminal" : ""}`}>
        {!securityWarningDismissed && useRealTerminal && (
          <div
            ref={securityModalRef}
            className="terminal-security-warning"
            role="dialog"
            aria-labelledby="security-warning-title"
            aria-describedby="security-warning-description"
            aria-modal="true"
          >
            <div className="security-warning-header">
              <span className="security-warning-icon" aria-hidden="true">
                <Warning width={ICON_SIZE.dialog} height={ICON_SIZE.dialog} color="#f59e0b" />
              </span>
              <strong id="security-warning-title">Security Notice</strong>
            </div>
            <p id="security-warning-description">
              This terminal provides full shell access with your user
              permissions. Only execute commands from trusted sources.
            </p>
            <div className="security-warning-actions">
              <span
                className="security-warning-hint"
                aria-label="Keyboard shortcut: Press Escape key to dismiss"
              >
                Press ESC to dismiss
              </span>
              <button
                className="security-warning-btn primary"
                onClick={dismissSecurityWarning}
                aria-label="I understand the security risks and want to proceed"
              >
                I Understand
              </button>
            </div>
          </div>
        )}
        {useRealTerminal ? (
          workspaceError ? (
            <div className="terminal-workspace-error">
              <div className="workspace-error-icon">
                <Folder
                  width={ICON_SIZE.workspaceError}
                  height={ICON_SIZE.workspaceError}
                />
              </div>
              <div className="workspace-error-message">{workspaceError}</div>
              <div className="workspace-error-hint">
                Use File → Open Folder to select a workspace directory.
              </div>
            </div>
          ) : (
            <div ref={terminalRef} className="terminal-xterm" />
          )
        ) : (
          <>
            <div className="terminal-output">
              {history.length === 0 && (
                <div className="terminal-empty-hint">
                  Try commands like <code>pwd</code>, <code>ls</code>, or <code>git status</code>
                </div>
              )}
              {history.map((entry) => (
                <div key={entry.id} className={getOutputClass(entry.type)}>
                  {entry.content}
                </div>
              ))}
              <div ref={terminalEndRef} />
            </div>

            <div className="terminal-input-line">
              <span className="terminal-prompt">{currentDir} $</span>
              <input
                ref={inputRef}
                type="text"
                className="terminal-input"
                value={currentInput}
                onChange={(e) => setCurrentInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type a command..."
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
  },
);

export default TerminalPanel;
export { getTerminalFontSize };
