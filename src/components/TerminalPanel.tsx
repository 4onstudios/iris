import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useImperativeHandle,
  forwardRef,
} from "react";
import { Terminal } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import { WebLinksAddon } from "xterm-addon-web-links";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isAbsolute } from "@tauri-apps/api/path";
import { useTheme } from "../contexts/ThemeContext";
import { getTheme, normalizeThemeMode } from "../library/theme";
import { fileSystem, isTauri } from "../library/tauri";
import { getWorkspaceRoot } from "../library/workspaceIdentity";
import { uiZoomLevelToScale } from "../library/appZoom";
import { escapeRegExp } from "../library/regexEscape";
import { ICON_SIZE } from "../library/iconSizes";
import { eventBus, Events } from "../library/eventBus";
import { Folder, Warning, Zap, Edit, Refresh, Close, Minimize } from "./icons";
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
} from "../types/terminalBridge";
import "../styles/Xterm.css";
import "../styles/TerminalPanel.css";
import "../styles/TerminalSecurity.css";

// Shared registries are namespaced by instance key to avoid cross-instance collisions.
const globalTerminalSessions = new Map();
const globalTerminalCreationLocks = new Map();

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

const getTerminalFontFamily = () => {
  const rootStyles = window.getComputedStyle(document.documentElement);
  const fontFamily = rootStyles.getPropertyValue("--app-mono-font-family").trim();
  return (
    fontFamily ||
    "\"SF Mono\", Monaco, \"Cascadia Code\", \"Roboto Mono\", Consolas, \"Courier New\", monospace"
  );
};

const DEFAULT_TERMINAL_FONT_SIZE_BASE_PX = 10;
const TERMINAL_INIT_TIMEOUT_MS = 90000;
const MAX_TERMINAL_OUTPUT_CHUNKS = 1200;
const MAX_TERMINAL_CAPTURE_CHARS = 12000;
const MAX_TRACKED_COMMAND_TASKS = 200;

type TerminalCommandTask = CommandTaskInfo;

const isWindowsRuntime = (): boolean => {
  if (typeof navigator === "undefined") {
    return false;
  }

  const platform =
    // userAgentData is preferred when available.
    (navigator as Navigator & {
      userAgentData?: {
        platform?: string;
      };
    }).userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent;

  const normalized = String(platform || "").trim().toLowerCase();

  if (!normalized) {
    return false;
  }

  if (normalized.includes("darwin")) {
    return false;
  }

  // Match only explicit Windows identifiers (navigator.platform / UA strings).
  return /^(win32|win64|windows|wince)$/i.test(normalized) ||
    /\bwindows(?:\s+nt)?\b/i.test(normalized) ||
    /\bwin(?:32|64)\b/i.test(normalized);
};

// Bounded rolling buffer size for completion marker scanning. Keeping only the
// tail avoids O(n^2) re-joins as output grows while preserving boundary safety.
const COMPLETION_SCAN_BUFFER_MAX_CHARS = 4096;
// Unique sentinel prefix shared by every internal completion marker. The
// per-command suffix is random/time-based, so the full token is long enough
// that it never appears in ordinary terminal output or user input.
const INTERNAL_COMPLETION_MARKER_SENTINEL = "__IRIS_CMD_DONE_";
const INTERNAL_COMPLETION_MARKER_CORE = "IRIS_CMD_DONE_";
const UNIX_COMPLETION_MARKER_COMMAND_PREFIX = `printf "\\n${INTERNAL_COMPLETION_MARKER_SENTINEL}`;
// Match the marker segment bounded by line breaks. Uses `[^\r\n]` rather than
// `.` so a bare carriage return (emitted by shell prompt redraws before the
// echoed marker command, e.g. `<stuff>\r(prompt) % printf "…__IRIS_CMD_DONE_…"`)
// cannot orphan the sentinel from its line start and defeat the strip. A bare
// `\r` is treated as a valid line terminator alongside `\r\n` and `\n`.
const INTERNAL_COMPLETION_MARKER_LINE_REGEX = /[^\r\n]*__IRIS_CMD_DONE_[A-Za-z0-9_]+__[^\r\n]*(?:\r\n|\r|\n|$)/g;
// Shortest trailing partial-sentinel match that will hold a line back once the
// surrounding text looks like a real marker context.
const MIN_PARTIAL_SENTINEL_MATCH = 4;
// When the partial sentinel is immediately after the injected marker command's
// newline escape (`\\n` / `` `n``), allow shorter matches so chunk splits at
// `...\\n__` don't leak the marker echo before completion.
const MIN_CONTEXTUAL_PARTIAL_SENTINEL_MATCH = 1;
const MIN_PARTIAL_MARKER_COMMAND_PREFIX_MATCH = 7;
// Safety bound so a pathological never-terminating line can't pin real output
// in the carryover buffer indefinitely.
const MAX_DISPLAY_CARRYOVER_CHARS = 4096;
const COMPLETION_MARKER_ECHO_PREFIXES = ["\\n", "`n"];

export const stripCompletionMarkerLinesForDisplay = (value: string): string => {
  if (!value.includes(INTERNAL_COMPLETION_MARKER_SENTINEL)) {
    return value;
  }

  return value.replace(INTERNAL_COMPLETION_MARKER_LINE_REGEX, "");
};

// Whether an incomplete trailing line could still become an internal completion
// marker line once its terminating newline arrives. Detection keys off the
// unique sentinel only, so ordinary user input (e.g. typing `printf`) is never
// held back.
const trailingFragmentLooksLikeMarker = (trailingFragment: string): boolean => {
  if (!trailingFragment) {
    return false;
  }

  if (trailingFragment.includes(INTERNAL_COMPLETION_MARKER_CORE)) {
    return true;
  }

  const maxPrefixMatch = Math.min(
    UNIX_COMPLETION_MARKER_COMMAND_PREFIX.length,
    trailingFragment.length,
  );
  for (
    let length = maxPrefixMatch;
    length >= MIN_PARTIAL_MARKER_COMMAND_PREFIX_MATCH;
    length -= 1
  ) {
    if (
      trailingFragment.endsWith(
        UNIX_COMPLETION_MARKER_COMMAND_PREFIX.slice(0, length),
      )
    ) {
      return true;
    }
  }

  if (trailingFragment.includes(INTERNAL_COMPLETION_MARKER_SENTINEL)) {
    return true;
  }

  const maxMatch = Math.min(
    INTERNAL_COMPLETION_MARKER_SENTINEL.length - 1,
    trailingFragment.length,
  );
  for (let length = maxMatch; length >= MIN_CONTEXTUAL_PARTIAL_SENTINEL_MATCH; length -= 1) {
    const partialSentinel = INTERNAL_COMPLETION_MARKER_SENTINEL.slice(0, length);
    if (!trailingFragment.endsWith(partialSentinel)) {
      continue;
    }

    const partialStartIndex = trailingFragment.length - length;
    if (partialStartIndex === 0 && length >= MIN_PARTIAL_SENTINEL_MATCH) {
      return true;
    }

    const prefixBeforeMatch = trailingFragment.slice(0, partialStartIndex);
    if (
      length >= MIN_CONTEXTUAL_PARTIAL_SENTINEL_MATCH &&
      COMPLETION_MARKER_ECHO_PREFIXES.some((prefix) =>
        prefixBeforeMatch.endsWith(prefix),
      )
    ) {
      return true;
    }
  }

  return false;
};

export const filterTerminalDisplayChunk = (
  value: string,
  carryover: string,
): { display: string; carryover: string } => {
  const combined = `${carryover}${value}`;

  if (!combined) {
    return { display: "", carryover: "" };
  }

  const lastLineBreakIndex = combined.lastIndexOf("\n");
  const completePortion =
    lastLineBreakIndex >= 0 ? combined.slice(0, lastLineBreakIndex + 1) : "";
  const trailingFragment =
    lastLineBreakIndex >= 0 ? combined.slice(lastLineBreakIndex + 1) : combined;
  const strippedCompletePortion = stripCompletionMarkerLinesForDisplay(
    completePortion,
  );

  // Hold the incomplete trailing line back only when it could be part of an
  // internal completion marker that spans multiple PTY chunks. The whole line
  // is held (matching the full-line strip behavior) so the marker and its
  // command echo never flicker into view before the terminating newline.
  if (
    trailingFragment.length <= MAX_DISPLAY_CARRYOVER_CHARS &&
    trailingFragmentLooksLikeMarker(trailingFragment)
  ) {
    return { display: strippedCompletePortion, carryover: trailingFragment };
  }

  return {
    display:
      strippedCompletePortion +
      stripCompletionMarkerLinesForDisplay(trailingFragment),
    carryover: "",
  };
};

export const buildCompletionMarkerCommand = (completionToken: string): string => {
  if (isWindowsRuntime()) {
    // Check $? first: $LASTEXITCODE is only set by native/external programs and
    // persists across later cmdlet calls, so a successful cmdlet would otherwise
    // report a stale exit code from an earlier native command. Fall back to
    // $LASTEXITCODE only when the command actually failed.
    return (
      "$__irisExit = if ($?) { 0 } " +
      "elseif ($null -ne $LASTEXITCODE) { [int]$LASTEXITCODE } else { 1 }; " +
      `Write-Output "\`n${completionToken}:$__irisExit"\n`
    );
  }

  return `printf "\\n${completionToken}:%s\\n" "$?"\n`;
};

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
  const fontSize = Math.round(getTerminalFontSizeBasePx() * uiZoomLevelToScale(uiZoom));
  return Number.isFinite(fontSize) ? fontSize : DEFAULT_TERMINAL_FONT_SIZE_BASE_PX;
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
  const sanitized = sanitizeTerminalOutput(value);
  const { display } = filterTerminalDisplayChunk(sanitized, "");
  return display;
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
  const [history, setHistory] = useState<{ id: number; content: string; type: string; timestamp: Date }[]>([]);
  const [currentInput, setCurrentInput] = useState("");
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [currentDir, setCurrentDir] = useState("");
  const [connected, setConnected] = useState(false);
  const [useRealTerminal, setUseRealTerminal] = useState(() => isTauri());
  const [workingDir, setWorkingDir] = useState<string | null>(null);
  const workingDirRef = useRef<string | null>(workingDir);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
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

  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const terminalRef = useRef<HTMLDivElement | null>(null);
  const xtermRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const terminalOutputChunksRef = useRef<
    Array<{ id: number; text: string; timestamp: number; source: "terminal" | "synthetic"; terminalId?: string }>
  >([]);
  const nextTerminalOutputChunkIdRef = useRef(1);
  const lastExecutedCommandRef = useRef<string | null>(null);
  const terminalCommandTasksRef = useRef<Map<string, TerminalCommandTask>>(new Map());
  const terminalDisplayMarkerCarryoverRef = useRef("");

  const cleanupTrackedTasks = useCallback(() => {
    const tasks = terminalCommandTasksRef.current;
    if (tasks.size <= MAX_TRACKED_COMMAND_TASKS) {
      return;
    }

    const sorted = Array.from(tasks.values()).sort(
      (a, b) => a.updatedAt - b.updatedAt,
    );
    const overflow = sorted.length - MAX_TRACKED_COMMAND_TASKS;
    for (let i = 0; i < overflow; i++) {
      const task = sorted[i];
      if (task) {
        tasks.delete(task.taskId);
      }
    }
  }, []);

  const upsertCommandTask = useCallback(
    (
      taskId: string,
      patch: Partial<TerminalCommandTask>,
      base?: Omit<TerminalCommandTask, "taskId" | "updatedAt">,
    ) => {
      const now = Date.now();
      const current = terminalCommandTasksRef.current.get(taskId);

      const next: TerminalCommandTask = {
        taskId,
        command: current?.command ?? base?.command ?? "",
        commandMarkerId: current?.commandMarkerId ?? base?.commandMarkerId ?? 0,
        terminalId: patch.terminalId ?? current?.terminalId ?? base?.terminalId,
        completionToken: patch.completionToken ?? current?.completionToken ?? base?.completionToken,
        status: (patch.status as CommandTaskStatus) ?? current?.status ?? base?.status ?? "started",
        startedAt: current?.startedAt ?? base?.startedAt ?? now,
        updatedAt: now,
        finishedAt: patch.finishedAt ?? current?.finishedAt ?? base?.finishedAt,
        exitCode: patch.exitCode ?? current?.exitCode ?? base?.exitCode,
      };

      terminalCommandTasksRef.current.set(taskId, next);
      cleanupTrackedTasks();
      return next;
    },
    [cleanupTrackedTasks],
  );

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

    if (chunks.length > MAX_TERMINAL_OUTPUT_CHUNKS) {
      const overflow = chunks.length - MAX_TERMINAL_OUTPUT_CHUNKS;
      chunks.splice(0, overflow);
    }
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
  }, []);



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

  // Expose method to execute commands in terminal via ref
  useImperativeHandle(
    ref,
    (): TerminalBridgeHandle => ({
      executeInTerminal: async (command: string): Promise<ExecuteInTerminalResult> => {
        console.log("📡 executeInTerminal called with command:", command);
        console.log("📡 useRealTerminal:", useRealTerminal, "isOpen:", isOpen);

        if (!useRealTerminal || !isOpen) {
          console.warn("❌ Terminal not available for command execution");
          return { success: false, error: "Terminal not available" };
        }

        const workspaceSessionKey = workingDir || "default";
        const sessionKey = getScopedSessionKey(workspaceSessionKey);
        console.log("📡 Looking for session with key:", sessionKey);
        const session = globalTerminalSessions.get(sessionKey);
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

        let taskId: string | undefined;
        let commandMarkerId: number | undefined;
        let completionToken: string | undefined;
        let terminalId: string | undefined;
        let taskStartedAt: number | undefined;
        try {
          terminalId = session.terminalId as string;

          // Capture the marker *before* appending the command line so the
          // output returned to the agent includes the command itself, matching
          // VS Code's getTerminalOutput behavior. appendTerminalOutputChunk
          // assigns the current ref value to the new chunk then increments it,
          // so reading the ref afterwards would point past the command line and
          // exclude it from the captured output.
          commandMarkerId = nextTerminalOutputChunkIdRef.current;
          appendTerminalOutputChunk(`${command}\n`, "synthetic", terminalId);
          lastExecutedCommandRef.current = command;
          completionToken = `__IRIS_CMD_DONE_${Date.now()}_${Math.random().toString(36).slice(2, 8)}__`;
          taskId = `cmd-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          taskStartedAt = Date.now();
          // Write the command to the terminal with newline to execute it
          await invoke("write_to_terminal", {
            terminalId,
            data:
              `${command}\n` +
              buildCompletionMarkerCommand(completionToken),
          });
          upsertCommandTask(taskId, {}, {
            command,
            commandMarkerId,
            terminalId,
            completionToken,
            status: "running",
            startedAt: taskStartedAt,
          });
          console.log("✅ Command successfully sent to terminal");
          return { success: true, commandMarkerId, completionToken, taskId };
        } catch (error) {
          console.error("❌ Failed to execute command in terminal:", error);
          if (taskId) {
            if (terminalId && completionToken !== undefined && commandMarkerId !== undefined) {
              upsertCommandTask(taskId, {}, {
                command,
                commandMarkerId,
                terminalId,
                completionToken,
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
        completionToken,
        timeoutMs = 25000,
        pollIntervalMs = 180,
        idleThresholdMs = 900,
        noOutputSettleMs = 1200,
      }: WaitForCommandOutputParams): Promise<WaitForCommandOutputResult> => {
        const startTime = Date.now();
        const trackedTask = taskId
          ? terminalCommandTasksRef.current.get(taskId)
          : undefined;
        const hasTrackedTask = Boolean(taskId && trackedTask);
        const resolvedTerminalId = trackedTask?.terminalId;
        const resolvedCompletionToken = completionToken ?? trackedTask?.completionToken;

        let lastObservedTerminalChunkId = 0;
        let lastBufferedTerminalChunkId = 0;
        let lastOutputAt = 0;
        let completionExitCode: number | undefined;
        let completed = false;
        let completionScanBuffer = "";

        const completionRegex = resolvedCompletionToken
          ? new RegExp(`${escapeRegExp(resolvedCompletionToken)}:(-?\\d+)`)
          : null;

        if (hasTrackedTask && taskId) {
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

        while (Date.now() - startTime < timeoutMs) {
          const chunks = terminalOutputChunksRef.current.filter(
            (chunk) =>
              chunk.id >= sinceChunkId &&
              matchesTaskTerminal(chunk),
          );
          const terminalChunks = chunks.filter((chunk) => chunk.source === "terminal");
          const latestTerminalChunkId =
            terminalChunks.length > 0
              ? terminalChunks[terminalChunks.length - 1].id
              : 0;
          const hasTerminalOutput = terminalChunks.length > 0;
          const hasAnyOutput = chunks.length > 0;

          if (completionRegex && latestTerminalChunkId > lastBufferedTerminalChunkId) {
            const newOutput = terminalChunks
              .filter((chunk) => chunk.id > lastBufferedTerminalChunkId)
              .map((chunk) => chunk.text)
              .join("");
            lastBufferedTerminalChunkId = latestTerminalChunkId;

            if (newOutput) {
              completionScanBuffer += newOutput;
              if (completionScanBuffer.length > COMPLETION_SCAN_BUFFER_MAX_CHARS) {
                completionScanBuffer = completionScanBuffer.slice(-COMPLETION_SCAN_BUFFER_MAX_CHARS);
              }
            }

            const completionMatch = completionScanBuffer.match(completionRegex);
            if (completionMatch) {
              const parsedExitCode = Number.parseInt(completionMatch[1], 10);
              completionExitCode = Number.isFinite(parsedExitCode)
                ? parsedExitCode
                : undefined;
              completed = true;
              break;
            }
          }

          if (latestTerminalChunkId !== lastObservedTerminalChunkId) {
            lastObservedTerminalChunkId = latestTerminalChunkId;
            lastOutputAt = Date.now();
          }

          const elapsed = Date.now() - startTime;
          const idleFor = lastOutputAt > 0 ? Date.now() - lastOutputAt : 0;

          // Only real terminal chunks should be considered for command
          // completion; synthetic chunks (the injected command line) would
          // otherwise cause early completion for long-running silent commands.
          if (!resolvedCompletionToken && hasTerminalOutput && idleFor >= idleThresholdMs) {
            break;
          }

          // Fallback: if no output at all ever arrives, settle early.
          if (!resolvedCompletionToken && !hasAnyOutput && elapsed >= noOutputSettleMs) {
            break;
          }

          await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
        }

        const matchedChunks = terminalOutputChunksRef.current.filter(
          (chunk) =>
            chunk.id >= sinceChunkId &&
            matchesTaskTerminal(chunk),
        );
        let combined = sanitizeTerminalOutputForDisplay(
          matchedChunks.map((chunk) => chunk.text).join(""),
        );

        if (resolvedCompletionToken) {
          // Remove every line that mentions the completion token: both the
          // injected `printf` marker command echoed back by the PTY and its
          // result line. The token is randomly generated per command, so this
          // never strips genuine command output.
          const markerLineRegex = new RegExp(
            `^.*${escapeRegExp(resolvedCompletionToken)}.*$\\n?`,
            "gm",
          );
          combined = combined.replace(markerLineRegex, "").replace(/\n{3,}/g, "\n\n");
        }

        const trimmed = combined.trim();
        const output =
          trimmed.length > MAX_TERMINAL_CAPTURE_CHARS
            ? `${trimmed.slice(0, MAX_TERMINAL_CAPTURE_CHARS)}\n…[truncated]`
            : trimmed;

        if (hasTrackedTask && taskId) {
          if (completed) {
            upsertCommandTask(taskId, {
              status: completionExitCode === 0 || completionExitCode === undefined ? "completed" : "failed",
              finishedAt: Date.now(),
              exitCode: completionExitCode,
            });
          } else if (Date.now() - startTime >= timeoutMs) {
            upsertCommandTask(taskId, {
              status: "timed_out",
              finishedAt: Date.now(),
            });
          }
        }

        return {
          success: true,
          output,
          chunkCount: matchedChunks.length,
          completed,
          exitCode: completionExitCode,
          timedOut: !completed && Date.now() - startTime >= timeoutMs,
        };
      },
      getCommandTaskStatus: (taskId: string): CommandTaskInfo | null => {
        if (!taskId) {
          return null;
        }
        const task = terminalCommandTasksRef.current.get(taskId);
        return task ? { ...task } : null;
      },
      listCommandTasks: (): CommandTaskInfo[] => {
        return Array.from(terminalCommandTasksRef.current.values()).sort(
          (a, b) => b.updatedAt - a.updatedAt,
        );
      },
      getOutput: ({
        sinceChunkId,
        maxChars = MAX_TERMINAL_CAPTURE_CHARS,
      }: GetTerminalOutputParams = {}): GetTerminalOutputResult => {
        const matchedChunks =
          typeof sinceChunkId === "number"
            ? terminalOutputChunksRef.current.filter(
                (chunk) => chunk.id >= sinceChunkId,
              )
            : terminalOutputChunksRef.current.slice();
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

        const lastCommand = lastExecutedCommandRef.current || undefined;
        const lastCommandOutput = lastCommand
          ? (() => {
              const combined = sanitizeTerminalOutputForDisplay(
                terminalOutputChunksRef.current.map((chunk) => chunk.text).join(""),
              );
              const trimmed = combined.trim();
              if (trimmed.length === 0) {
                return undefined;
              }
              return trimmed.length > MAX_TERMINAL_CAPTURE_CHARS
                ? `${trimmed.slice(0, MAX_TERMINAL_CAPTURE_CHARS)}\n…[truncated]`
                : trimmed;
            })()
          : undefined;

        return {
          lastCommand,
          lastCommandOutput,
          selectedText: selectedText || undefined,
        };
      },
      isTerminalReady: () => {
        const workspaceSessionKey = workingDir || "default";
        const sessionKey = getScopedSessionKey(workspaceSessionKey);
        const session = globalTerminalSessions.get(sessionKey);
        const isReady =
          useRealTerminal && isOpen && session && session.terminalId;
        console.log("🔍 isTerminalReady check:", {
          useRealTerminal,
          isOpen,
          sessionKey,
          hasSession: !!session,
          terminalId: session?.terminalId,
          isReady,
        });
        return isReady;
      },
    }),
    [cleanupTrackedTasks, getScopedSessionKey, isOpen, upsertCommandTask, useRealTerminal, workingDir],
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
    async (term: Terminal) => {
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
        const workspaceSessionKey = currentWorkingDir;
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

          term.writeln("✓ Terminal reconnected");
        } else {
          // Create new terminal session via Tauri with workspace path
          id = await invoke<string>("create_terminal", {
            workingDir: currentWorkingDir,
          });
          term.writeln("✓ Terminal ready");
        }

        setConnected(true);
        terminalDisplayMarkerCarryoverRef.current = "";

        // Listen for terminal output from Rust
        unlisten = await listen<string>(`terminal-output-${id}`, (event) => {
          appendTerminalOutputChunk(event.payload, "terminal", id ?? undefined);
          const { display, carryover } = filterTerminalDisplayChunk(
            event.payload,
            terminalDisplayMarkerCarryoverRef.current,
          );
          terminalDisplayMarkerCarryoverRef.current = carryover;
          const displayPayload = display;
          if (displayPayload) {
            term.write(displayPayload);
          }
        });

        // Create onData handler for user input
      onDataDisposable = term.onData(async (data: string) => {
          if (id) {
            await invoke("write_to_terminal", {
              terminalId: id,
              data: data,
            });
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

              // Reconnected terminals keep the backend PTY alive, but the old
              // xterm screen buffer is gone after we dispose the previous
              // frontend instance. Ask the shell to redraw its prompt so the
              // current path and cursor become visible again.
              await invoke("write_to_terminal", {
                terminalId: id,
                data: "\f",
              });
            } catch (err) {
              console.warn("Failed to resume terminal output:", err);
            }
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

        return id;
      } catch (error) {
        console.error("Failed to initialize terminal:", error);

        // Clean up any listeners that were created before the error
        if (unlisten) {
          unlisten();
          unlisten = null;
        }
        if (onDataDisposable) {
          onDataDisposable.dispose();
          onDataDisposable = null;
        }

        // term may already be disposed if cleanupTerminalSession ran concurrently
        try {
          term.writeln(`\r\n✗ Error: ${error}`);
        } catch (_) {
          /* disposed */
        }
        setConnected(false);

        const workspaceSessionKey = workingDirRef.current || "default";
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
            invoke("close_terminal", { terminalId: id }).catch((closeErr) =>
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
    [addOutput, appendTerminalOutputChunk, getScopedSessionKey],
  ); // workingDirRef.current is accessed directly, no need in deps

  // Helper function to cleanup terminal session
  const cleanupTerminalSession = useCallback(async (workspaceSessionKey: string) => {
    const sessionKey = getScopedSessionKey(workspaceSessionKey);
    const session = globalTerminalSessions.get(sessionKey);

    // Always clear the creation lock so the next init attempt isn't blocked
    globalTerminalCreationLocks.delete(sessionKey);

    if (session) {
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
          await invoke("close_terminal", {
            terminalId: session.terminalId,
          });
          console.log("✓ Backend terminal closed:", session.terminalId);
        } catch (error) {
          console.error("Failed to close backend terminal:", error);
        }
      }

      // Remove session from map after backend cleanup completes
      globalTerminalSessions.delete(sessionKey);
      console.log("🧹 Cleaned up terminal session:", {
        instance: terminalInstanceKey,
        workspaceSessionKey,
      });
    }
  }, [getScopedSessionKey, terminalInstanceKey]);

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

    // Wait for workingDir to be loaded before initializing terminal
    if (workingDir === null) {
      console.log("⏳ Waiting for workingDir to be loaded...");
      return;
    }

    // Check if we have an existing session for this workspace
    const workspaceSessionKey = workingDir || "default";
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
        return;
      }

      const { term, onDataDisposable, terminalId } = existingSession;

      // If the session has a live xterm instance on a different container,
      // dispose it and prepare to reconnect to the same backend PTY.
      if (term) {
        // Pause backend output before disposing frontend listener
        if (terminalId) {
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

    // Initialize xterm.js — read theme synchronously from DOM to avoid flash.
    const xtermTheme = getXtermTheme(themeMode);

    // Pre-paint guard: set terminal container background before xterm mounts,
    // so there is no white first frame during desktop startup.
    if (terminalRef.current) {
      terminalRef.current.style.backgroundColor = xtermTheme.background;
      terminalRef.current.style.color = xtermTheme.foreground;
    }

    const term = new Terminal({
      cursorBlink: true,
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
              activate: () => {
                const absolutePath = toAbsolutePath(workingDirRef.current, fullPath);
                eventBus.emit(Events.OPEN_FILE_BY_PATH, { path: absolutePath });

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

    Promise.race([initializeTerminal(term), timeoutPromise])
      .then((id) => {
        if (initTimeoutHandle) {
          clearTimeout(initTimeoutHandle);
          initTimeoutHandle = null;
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
          globalTerminalCreationLocks.delete(sessionKey);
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
        if (initTimeoutHandle) {
          clearTimeout(initTimeoutHandle);
          initTimeoutHandle = null;
        }

        // Check if component is still mounted before updating state
        if (!isMounted) {
          console.log("⚠️ Terminal error after unmount, ignoring");
          // Still release the creation lock so next open isn't blocked
          globalTerminalCreationLocks.delete(sessionKey);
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
        globalTerminalCreationLocks.delete(sessionKey);
      })
      .then((result) => {
        // Release creation lock on success
        globalTerminalCreationLocks.delete(sessionKey);
        return result;
      });

    // Handle resize — use safeFit to avoid ResizeObserver loops
    // when the terminal container is detached during workspace switches.
    const handleResize = () => {
      safeFit();
      const session = globalTerminalSessions.get(sessionKey);
      if (session && session.terminalId && terminalRef.current?.isConnected) {
        invoke("resize_terminal", {
          terminalId: session.terminalId,
          rows: term.rows,
          cols: term.cols,
        }).catch(console.error);
      }
    };

    window.addEventListener("resize", handleResize);

    // Use a ResizeObserver on the container so that when the terminal
    // transitions from 0-height to visible (workspace switch, panel expand),
    // we fit xterm and notify the PTY of the real dimensions.
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && terminalRef.current) {
      resizeObserver = new ResizeObserver(() => {
        handleResize();
      });
      resizeObserver.observe(terminalRef.current);
    }

    // Cleanup — runs when isOpen, workingDir, etc. change or component unmounts.
    return () => {
      // Mark component as unmounted to prevent async operations from updating state
      isMounted = false;

      window.removeEventListener("resize", handleResize);
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      // Release the creation lock so the next init isn't blocked.
      globalTerminalCreationLocks.delete(sessionKey);

      const session = globalTerminalSessions.get(sessionKey);
      if (!session) return;

      if (isOpenRef.current) {
        // Effect re-running while panel is still open (e.g. workingDir changed).
        // Fully tear down the old backend session so the new effect iteration
        // starts fresh for the new workspace directory.
        cleanupTerminalSession(workspaceSessionKey).catch((err) =>
          console.error("Cleanup error during workspace change:", err),
        );
      } else {
        // Panel is closing — keep the backend session alive for fast reopen,
        // but mark the container as detached.
        session.currentContainer = null;
      }
    };
    // Note: addOutput and initializeTerminal are memoized with useCallback and stable
  }, [
    isOpen,
    useRealTerminal,
    workingDir,
    addOutput,
    getScopedSessionKey,
    initializeTerminal,
    safeFit,
  ]);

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

        const oldSessionKey = oldWorkingDir || "default";
        const newSessionKey = workingDirRef.current || "default";
        if (oldSessionKey === newSessionKey) {
          return;
        }

        cleanupTerminalSession(oldSessionKey).catch((err) =>
          console.error("Cleanup error during workspace change:", err),
        );
      })();
    };

    // Listen for same-tab workspace changes via custom event (efficient, immediate response)
    window.addEventListener("workspaceChanged", handleWorkspaceChange);

    return () => {
      window.removeEventListener("workspaceChanged", handleWorkspaceChange);
    };
  }, [cleanupTerminalSession, validateAndSetPath]);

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
          addOutput("npm i --legacy-peer-deps", "output");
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
      const workspaceSessionKey = workingDirRef.current || workingDir || "default";
      const sessionKey = getScopedSessionKey(workspaceSessionKey);
      const session = globalTerminalSessions.get(sessionKey);

      // Clear xterm viewport + scrollback immediately for responsive UX.
      if (xtermRef.current) {
        xtermRef.current.write("\u001b[3J\u001b[H\u001b[2J");
      }

      if (session?.terminalId) {
        try {
          await invoke("write_to_terminal", {
            terminalId: session.terminalId,
            data: "\u0015\fpwd\n",
          });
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

  if (!isOpen) return null;

  return (
    <div className="terminal-panel">
      <div className="terminal-header">
        <div className="terminal-tabs">
          <div className="terminal-tab active">
            <span className="terminal-icon">$</span>
            <span className="terminal-tab-name">
              {useRealTerminal ? "Terminal" : "Simulated"}
            </span>
          </div>
        </div>
        <div className="terminal-controls">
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
                const workspaceSessionKey = workingDir || "default";
                await cleanupTerminalSession(workspaceSessionKey);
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
