import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import RegexSearchResults from "../components/RegexSearchResults";
import {
  AgentTimeline,
  AgentTimelineFromTools,
  type TimelineEvent,
} from "../components/AgentTimeline";
import CodeReference, { CodeReferenceGroup } from "../components/CodeReference";
import FileChangesSummary from "../components/FileChangesSummary";
import { CommandConfirmationMessage } from "../components/CommandConfirmation";
import LazySyntaxHighlighter from "../components/LazySyntaxHighlighter";
import { eventBus, Events } from "../library/eventBus";
import { clipboard } from "../library/tauri";
import { ICON_SIZE } from "../library/iconSizes";

import { Refresh, Files, Warning } from "../components/icons";
import {
  linkifyAssistantMarkdown,
  parseWorkspaceFileLinkHref,
} from "./utils/chatLinkification";

import "../styles/ChatMessage.css";
import "../styles/CodeReference.css";

type CommandConfirmationPayload = {
  type: "command_confirmation";
  command: string;
  onApprove: () => void;
  onSkip: () => void;
};

type ToolArgs = {
  filePath?: string;
  startLine?: number;
  endLine?: number;
  [key: string]: unknown;
};

type ToolResultValue = {
  success?: boolean;
  status?: string;
  diff?: string;
  oldContent?: string;
  newContent?: string;
  content?: string;
  filePath?: string;
  fileExisted?: boolean;
  linesAdded?: number;
  linesRemoved?: number;
  results?: unknown;
  description?: string;
  pattern?: string;
  suggestedActions?: unknown;
  files?: Array<{
    path?: string;
    content?: string;
    newContent?: string;
    diff?: string;
    linesAdded?: number;
    linesRemoved?: number;
  }>;
  codeReferences?: unknown[];
  summary?: string;
  [key: string]: unknown;
};

type WrappedToolResult = {
  type?: string;
  value?: ToolResultValue;
};

type ToolResultItem = {
  name?: string;
  tool?: string;
  status?: string;
  args?: ToolArgs;
  result?: ToolResultValue | WrappedToolResult | null;
};

type FileChangeSummary = {
  filePath: string;
  diff: string;
  linesAdded: number;
  linesRemoved: number;
  oldContent?: string;
  newContent: string;
  fileExisted: boolean;
};

export type ChatTurnId = string;

export type ChatTurnState = "pending" | "streaming" | "complete" | "failed" | "aborted";

export type ChatTimelineEvent = TimelineEvent;

export type ChatTimeline = {
  events: ChatTimelineEvent[];
  thinking?: string[];
};

export type ChatTurn = {
  id: ChatTurnId;
  role: "user" | "assistant" | "system";
  state: ChatTurnState;
  request?: {
    message?: string;
    files?: unknown[];
  };
  response?: {
    raw?: string;
    stream?: string;
    final?: string;
  };
  timeline?: ChatTimeline;
  startedAt?: number;
  completedAt?: number;
};

type ChatMessageProps = {
  isLoading?: boolean;
  children?: React.ReactNode | CommandConfirmationPayload;
  isUserSubmitted?: boolean;
  isComplete?: boolean;
  isLastMessage?: boolean;
  thoughtSteps?: string[];
  turn?: ChatTurn;
  autoFixAttempted?: boolean;
  autoFixFailureCount?: number;
  reflectionAttemptCount?: number;
  gitSafety?: {
    enabled?: boolean;
    gitDetected?: boolean;
    policyMode?: "off" | "suggest" | "enforce";
    undoHint?: string;
    checkpointHint?: string;
  };
  onRegenerateResponse?: (() => void) | undefined;
  toolResults?: ToolResultItem[];
  codeReferences?: unknown[];
  // eslint-disable-next-line no-unused-vars
  onContinueAction?: ((...args: [string, unknown?]) => void) | undefined;
  onFileClick?:
    // eslint-disable-next-line no-unused-vars
    | ((...args: [string, (number | string | null)?]) => void)
    | undefined;
  suppressDiffAutoOpen?: boolean;
  [key: string]: unknown;
};

const getToolResultValue = (
  rawResult?: ToolResultValue | WrappedToolResult | null,
): ToolResultValue => {
  if (!rawResult) {
    return {};
  }

  const wrapped = rawResult as WrappedToolResult;
  return wrapped.value ? wrapped.value : (rawResult as ToolResultValue);
};

const isCommandConfirmationPayload = (
  value: unknown,
): value is CommandConfirmationPayload => {
  if (!value || typeof value !== "object") {
    return false;
  }

  return (value as CommandConfirmationPayload).type === "command_confirmation";
};

// Hash function to generate stable keys from content
const hashString = (str: string): string => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36);
};

const isDiffPayloadResult = (
  result: ToolResultValue,
): result is ToolResultValue & { diff: string } => {
  if (!result || typeof result !== "object") {
    return false;
  }

  if (result.success === false || result.is_error === true) {
    return false;
  }

  if (typeof result.error === "string" && result.error.trim().length > 0) {
    return false;
  }

  return (
    typeof result.diff === "string" &&
    result.diff.length > 0
  );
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

const getFallbackEditFromArgs = (
  toolResult: ToolResultItem,
): {
  filePath: string;
  oldContent: string;
  newContent: string;
  diff: string;
  fileExisted: boolean;
} | null => {
  const args = (toolResult.args || {}) as Record<string, unknown>;
  const filePath =
    (typeof args.filePath === "string" && args.filePath) ||
    (typeof args.path === "string" && args.path) ||
    "";

  if (!filePath) {
    return null;
  }

  const oldContent = normalizeText(args.old_string ?? args.oldContent);
  const newContent = normalizeText(args.new_string ?? args.newContent);

  if (!oldContent && !newContent) {
    return null;
  }

  if (oldContent === newContent) {
    return null;
  }

  return {
    filePath,
    oldContent,
    newContent,
    diff: buildSyntheticDiff(filePath, oldContent, newContent),
    fileExisted: true,
  };
};

type LanguageInferencePreference = "typescript" | "javascript";

const getLanguageInferencePreference = (): LanguageInferencePreference => {
  try {
    const storedValue =
      localStorage.getItem("settings.codeLanguagePreference") ||
      localStorage.getItem("settings.codeBlockLanguagePreference") ||
      localStorage.getItem("settings.preferTypescriptInCodeBlocks");

    if (!storedValue) {
      return "typescript";
    }

    const normalized = storedValue.trim().toLowerCase();
    if (normalized === "javascript" || normalized === "js" || normalized === "false") {
      return "javascript";
    }

    return "typescript";
  } catch {
    return "typescript";
  }
};

const normalizeLanguage = (language?: string): string | null => {
  if (!language) {
    return null;
  }

  const normalized = language.trim().toLowerCase();
  const aliases: Record<string, string> = {
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    jsx: "jsx",
    ts: "typescript",
    mts: "typescript",
    cts: "typescript",
    tsx: "tsx",
    py: "python",
    pyw: "python",
    sh: "bash",
    bash: "bash",
    shell: "bash",
    zsh: "bash",
    fish: "bash",
    yml: "yaml",
    mdx: "markdown",
    md: "markdown",
    csharp: "csharp",
    cs: "csharp",
    "c++": "cpp",
    cxx: "cpp",
    hxx: "cpp",
    "objective-c": "objective-c",
    objc: "objective-c",
    kt: "kotlin",
    kts: "kotlin",
    rb: "ruby",
    rs: "rust",
    ps1: "powershell",
    docker: "dockerfile",
  };

  return aliases[normalized] || normalized;
};

const getLanguageFromClassName = (className?: string): string | null => {
  if (!className) {
    return null;
  }

  const match = /language-([^\s]+)/.exec(className);
  return normalizeLanguage(match?.[1]);
};

const inferLanguageFromPath = (filePath?: string | null): string | null => {
  if (!filePath) {
    return null;
  }

  const normalizedPath = filePath.trim().toLowerCase();
  if (normalizedPath.endsWith("dockerfile") || normalizedPath.includes("dockerfile.")) {
    return "dockerfile";
  }

  const ext = normalizedPath.split(".").pop();
  const byExt: Record<string, string> = {
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    jsx: "jsx",
    ts: "typescript",
    mts: "typescript",
    cts: "typescript",
    tsx: "tsx",
    py: "python",
    pyw: "python",
    java: "java",
    go: "go",
    rs: "rust",
    swift: "swift",
    kt: "kotlin",
    kts: "kotlin",
    rb: "ruby",
    php: "php",
    cs: "csharp",
    c: "c",
    h: "c",
    cpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    hpp: "cpp",
    hxx: "cpp",
    html: "html",
    xml: "xml",
    css: "css",
    scss: "scss",
    less: "css",
    json: "json",
    jsonc: "json",
    yaml: "yaml",
    yml: "yaml",
    md: "markdown",
    mdx: "markdown",
    sql: "sql",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    toml: "toml",
    ini: "ini",
    conf: "ini",
    env: "bash",
    ps1: "powershell",
  };

  return ext ? byExt[ext] || null : null;
};

const inferLanguageFromCode = (
  code: string,
  preference: LanguageInferencePreference = "typescript",
): string | null => {
  const src = code || "";
  const trimmed = src.trim();

  if (!trimmed) {
    return null;
  }

  if (/^\s*[\[{]/.test(trimmed) && /[\]}]\s*$/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      // Not valid JSON, continue with other heuristics.
    }
  }

  if (/^\s*---\s*$/m.test(src) || /^\s*[\w.-]+\s*:\s*[^\n]+$/m.test(src)) {
    return "yaml";
  }

  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH)\b/im.test(src)) {
    return "sql";
  }

  if (/^\s*(#!\/(usr\/bin\/env\s+)?(bash|sh|zsh)|echo\s+|export\s+\w+=|\w+=\$?\w+)/m.test(src)) {
    return "bash";
  }

  if (/^\s*#include\s*[<"]/m.test(src)) {
    return "cpp";
  }

  if (/^\s*(using\s+System;|namespace\s+\w+|public\s+(class|interface|record)\s+\w+)/m.test(src)) {
    return "csharp";
  }

  if (/^\s*(package\s+[\w.]+;|import\s+java\.|public\s+class\s+\w+)/m.test(src)) {
    return "java";
  }

  if (/^\s*(package\s+\w+|func\s+\w+\s*\(|import\s*\()/m.test(src)) {
    return "go";
  }

  if (/^\s*(fn\s+\w+\s*\(|let\s+mut\s+|impl\s+\w+|use\s+\w+::)/m.test(src)) {
    return "rust";
  }

  if (/^\s*class\s+\w+\s*:\s*$/m.test(src) || /^\s*def\s+\w+\s*\(/m.test(src)) {
    return "python";
  }

  const looksTypeScript =
    /^\s*interface\s+\w+/m.test(src) ||
    /:\s*(string|number|boolean|unknown|any|never)\b/m.test(src) ||
    /\b(type|enum)\s+\w+\b/m.test(src);

  const looksJavaScript =
    /^\s*function\s+\w+\s*\(/m.test(src) ||
    /=>/.test(src) ||
    /^\s*const\s+\w+\s*=\s*/m.test(src);

  if (looksTypeScript && looksJavaScript) {
    return preference;
  }

  if (looksTypeScript) {
    return "typescript";
  }

  if (looksJavaScript) {
    return "javascript";
  }

  if (/^\s*<\/?[a-z][\w:-]*/im.test(src)) {
    return "html";
  }

  return null;
};

// Global set to track opened diffs across all ChatMessage instances
// We don't persist across sessions - cleared on app reload
// diffKeys are content-based hashes, so same diff = same key
const getGlobalOpenedDiffs = (): Set<string> => {
  if (!window._globalOpenedDiffs) {
    window._globalOpenedDiffs = new Set();
  }
  return window._globalOpenedDiffs;
};

// Export for use in App.js
export const globalOpenedDiffs = getGlobalOpenedDiffs();

const COPY_BUTTON_LABEL = "Copy";
const COPY_BUTTON_SUCCESS_LABEL = "Copied!";
const COPY_BUTTON_ERROR_LABEL = "Copy failed";

const ChatMessage = ({
  isLoading = false,
  children,
  isUserSubmitted = false,
  isComplete = false,
  isLastMessage = false,
  thoughtSteps = [],
  turn,
  autoFixAttempted = false,
  autoFixFailureCount = 0,
  reflectionAttemptCount = 0,
  gitSafety,
  onRegenerateResponse = undefined,
  toolResults = [],
  codeReferences = [],
  onContinueAction = undefined,
  onFileClick = undefined,
  suppressDiffAutoOpen = false,
}: ChatMessageProps) => {
  const languageInferencePreference = getLanguageInferencePreference();

  const [responseCopyStatus, setResponseCopyStatus] = useState<
    "idle" | "success" | "error"
  >("idle");
  const [streamingA11yText, setStreamingA11yText] = useState("");
  const [codeBlockCopyStatus, setCodeBlockCopyStatus] = useState<
    Record<string, "success" | "error">
  >({});
  const [isFreshChunk, setIsFreshChunk] = useState(false);
  // Track processed toolResults to avoid re-processing on re-renders
  const processedResultsRef = useRef<string | null>(null);
  const streamedSignatureRef = useRef<string>("");
  const copyButtonTimeoutsRef = useRef<Map<string, number>>(new Map());
  const copyResponseTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const copyButtonTimeouts = copyButtonTimeoutsRef.current;

    return () => {
      copyButtonTimeouts.forEach((timeoutId: number) => {
        window.clearTimeout(timeoutId);
      });
      copyButtonTimeouts.clear();

      if (copyResponseTimeoutRef.current) {
        window.clearTimeout(copyResponseTimeoutRef.current);
        copyResponseTimeoutRef.current = null;
      }
    };
  }, []);

  const stableToolResults = useMemo(() => toolResults || [], [toolResults]);

  useEffect(() => {
    if (isUserSubmitted || !isLoading) {
      return;
    }

    const content = typeof children === "string" ? children : "";
    const thoughts = Array.isArray(thoughtSteps) ? thoughtSteps.join("||") : "";
    const nextSignature = `${content}__${thoughts}`;

    if (nextSignature === streamedSignatureRef.current) {
      return;
    }

    streamedSignatureRef.current = nextSignature;
    setIsFreshChunk(true);

    const timeoutId = window.setTimeout(() => {
      setIsFreshChunk(false);
    }, 220);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [children, thoughtSteps, isLoading, isUserSubmitted]);

  useEffect(() => {
    if (isUserSubmitted || !isLoading) {
      if (!isLoading && streamingA11yText !== "") {
        setStreamingA11yText("");
      }
      return;
    }

    const timer = window.setTimeout(() => {
      const raw = typeof children === "string" ? children : "";
      const normalized = raw.replace(/\s+/g, " ").trim();
      if (normalized && normalized !== streamingA11yText) {
        setStreamingA11yText(normalized);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [children, isLoading, isUserSubmitted, streamingA11yText]);

  // Auto-open diff tab for agent file edits
  useEffect(() => {
    if (suppressDiffAutoOpen) {
      return;
    }

    if (!stableToolResults || stableToolResults.length === 0) return;

    // Create a signature for the current toolResults to detect actual changes
    const currentSignature = JSON.stringify(
      stableToolResults.map((t: ToolResultItem) => ({
        name: t.name || t.tool,
        filePath: t.args?.filePath,
        hasDiff: !!getToolResultValue(t.result).diff,
        diffHash: (() => {
          const diff = getToolResultValue(t.result).diff;
          return typeof diff === "string" && diff.length > 0
            ? hashString(diff)
            : null;
        })(),
      })),
    );

    // Skip if we've already processed these exact results
    if (processedResultsRef.current === currentSignature) {
      return;
    }
    processedResultsRef.current = currentSignature;

    const globalOpenedDiffs = getGlobalOpenedDiffs();
    const perFileChanges = new Map<string, FileChangeSummary>();

    stableToolResults.forEach((toolResult: ToolResultItem) => {
      const rawResult = toolResult.result;
      const name = toolResult.name || toolResult.tool;

      // Handle wrapped result format: {type: "json", value: {...}}
      const result = getToolResultValue(rawResult);

      if (isDiffPayloadResult(result)) {
        const diffContent = result.diff;
        const filePath =
          result.filePath || toolResult.args?.filePath || "unknown";

        const existing = perFileChanges.get(filePath);
        perFileChanges.set(filePath, {
          filePath,
          // Preserve the earliest known baseline so undo restores the true
          // pre-change state even after multiple edits in one response.
          oldContent:
            existing?.oldContent !== undefined
              ? existing.oldContent
              : result.oldContent ?? "",
          newContent: result.newContent ?? result.content ?? "",
          diff: diffContent,
          linesAdded: (diffContent.match(/^\+(?!\+)/gm) || []).length,
          linesRemoved: (diffContent.match(/^-(?!-)/gm) || []).length,
          // If any step indicates a newly created file, keep that flag.
          fileExisted:
            existing?.fileExisted === false
              ? false
              : result.fileExisted !== false,
        });
      } else {
        const fallback = getFallbackEditFromArgs(toolResult);
        if (!fallback) {
          return;
        }

        const existing = perFileChanges.get(fallback.filePath);
        perFileChanges.set(fallback.filePath, {
          filePath: fallback.filePath,
          oldContent:
            existing?.oldContent !== undefined
              ? existing.oldContent
              : fallback.oldContent,
          newContent: fallback.newContent,
          diff: fallback.diff,
          linesAdded: (fallback.diff.match(/^\+(?!\+)/gm) || []).length,
          linesRemoved: (fallback.diff.match(/^-(?!-)/gm) || []).length,
          fileExisted:
            existing?.fileExisted === false ? false : fallback.fileExisted,
        });
      }
    });

    // Emit one diff tab per file with correct baseline/new content pairing.
    perFileChanges.forEach((change) => {
      const {
        filePath,
        oldContent,
        newContent,
        diff,
        linesAdded,
        linesRemoved,
        fileExisted,
      } = change;

      const diffKey = `${filePath}-${hashString(diff)}`;

      // Only emit once per unique diff (within current session)
      if (!globalOpenedDiffs.has(diffKey)) {
        eventBus.emit(Events.OPEN_DIFF_TAB, {
          filePath,
          diffContent: diff,
          linesAdded,
          linesRemoved,
          originalContent: oldContent ?? "",
          modifiedContent: newContent ?? "",
          fileExisted,
          diffKey,
          onAccept: () => {
            console.log("Changes accepted for:", filePath);
            eventBus.emit(Events.CLOSE_DIFF_TAB, {
              filePath,
              accept: true,
              newContent: newContent ?? "",
            });
          },
          onReject: () => {
            console.log("Changes rejected for:", filePath);
            eventBus.emit(Events.CLOSE_DIFF_TAB, {
              filePath,
              revert: true,
              oldContent,
              fileExisted,
            });
          },
        });
      }
    });
  }, [stableToolResults, suppressDiffAutoOpen]);

  /* Utilities */

  // Helper to detect and extract file path from code block header comment
  const extractFilePathFromCode = (
    code: string,
  ): string | { path: string; startLine: number | null; endLine: number | null } | null => {
    // Match patterns like: // file: path/to/file.js or # file: path/to/file.py
    const fileMatch = code.match(
      /^(?:\/\/|#|--|\/\*)\s*(?:file|File|FILE):\s*([^\n*]+)/m,
    );
    if (fileMatch) {
      return fileMatch[1].trim();
    }
    // Match patterns like: // path/to/file.js:L10-L20
    const pathMatch = code.match(
      /^(?:\/\/|#|--|\/\*)\s*([\w\-./]+\.[a-z]+)(?::L?(\d+)(?:-L?(\d+))?)?/m,
    );
    if (pathMatch) {
      return {
        path: pathMatch[1],
        startLine: pathMatch[2] ? parseInt(pathMatch[2]) : null,
        endLine: pathMatch[3] ? parseInt(pathMatch[3]) : null,
      };
    }
    return null;
  };

  const handleCopyCodeBlock = useCallback(async (blockId: string, text: string) => {
    const copyButtonTimeouts = copyButtonTimeoutsRef.current;
    const existingTimeoutId = copyButtonTimeouts.get(blockId);

    if (existingTimeoutId) {
      window.clearTimeout(existingTimeoutId);
    }

    try {
      const didCopy = await clipboard.writeText(text);

      if (!didCopy) {
        throw new Error("Clipboard copy did not complete");
      }

      setCodeBlockCopyStatus((prev) => ({
        ...prev,
        [blockId]: "success",
      }));
    } catch (error) {
      console.error("Failed to copy code block:", error);

      setCodeBlockCopyStatus((prev) => ({
        ...prev,
        [blockId]: "error",
      }));
    }

    const timeoutId = window.setTimeout(() => {
      setCodeBlockCopyStatus((prev) => {
        if (!prev[blockId]) {
          return prev;
        }

        const next = { ...prev };
        delete next[blockId];
        return next;
      });
      copyButtonTimeouts.delete(blockId);
    }, 1200);

    copyButtonTimeouts.set(blockId, timeoutId);
  }, []);

  const renderMessage = () => {
    // Handle command confirmation messages
    if (isCommandConfirmationPayload(children)) {
      const { command, onApprove, onSkip } = children;
      return (
        <div className="messageContent">
          <CommandConfirmationMessage
            command={command}
            onApprove={onApprove}
            onSkip={onSkip}
          />
        </div>
      );
    }

    const visibleThoughtSteps = getVisibleThoughtSteps();

    const rawMessageContent = typeof children === "string" ? children : "";
    const hasMessageContent = rawMessageContent.trim().length > 0;
    const shouldShowWarningBanner =
      !isUserSubmitted && /^(\s*⚠️|\s*Error:)/i.test(rawMessageContent);
    const renderedMessageContent = shouldShowWarningBanner
      ? rawMessageContent.replace(/^\s*⚠️\s*/i, "")
      : rawMessageContent;
    const linkifiedMessageContent = !isUserSubmitted
      ? linkifyAssistantMarkdown(renderedMessageContent)
      : renderedMessageContent;
    const shouldShowAutoFixMeta =
      !isUserSubmitted && (autoFixAttempted || autoFixFailureCount > 0);
    const shouldShowReflectionMeta =
      !isUserSubmitted && reflectionAttemptCount > 0;
    const shouldShowGitSafetyMeta =
      !isUserSubmitted &&
      Boolean(gitSafety?.enabled && gitSafety?.gitDetected && gitSafety?.policyMode !== "off");
    const gitSafetyHints = [gitSafety?.checkpointHint, gitSafety?.undoHint]
      .filter((hint): hint is string => typeof hint === "string" && hint.trim().length > 0)
      .map((hint) => hint.trim());
    const autoFixLabel = autoFixAttempted
      ? `Auto-fix attempted${
          autoFixFailureCount > 0
            ? ` (${autoFixFailureCount} issue${autoFixFailureCount === 1 ? "" : "s"})`
            : ""
        }`
      : `Validation issues detected (${autoFixFailureCount})`;

    // Show the generic thinking state only when there is no streamed content yet.
    if (isLoading && !hasMessageContent && visibleThoughtSteps.length === 0) {
      return (
        <div className="thinking-indicator">
          <span className="thinking-text">Thinking</span>
          <span className="thinking-dots">
            <span className="dot">.</span>
            <span className="dot">.</span>
            <span className="dot">.</span>
          </span>
        </div>
      );
    }

    return (
      <div
        className={`messageContent ${isLoading ? "streaming" : ""} ${
          isFreshChunk ? "chunk-ease-in" : ""
        }`.trim()}
      >
        {shouldShowAutoFixMeta && (
          <div className="assistant-autofix-meta" role="status" aria-live="polite">
            {autoFixLabel}
          </div>
        )}
        {shouldShowReflectionMeta && (
          <div className="assistant-autofix-meta assistant-reliability-meta" role="status" aria-live="polite">
            Reflection passes: {reflectionAttemptCount}
          </div>
        )}
        {shouldShowGitSafetyMeta && (
          <details className="assistant-gitsafety">
            <summary
              className="assistant-autofix-meta assistant-reliability-meta assistant-gitsafety-summary"
              role="status"
              aria-live="polite"
            >
              Git safety: {gitSafety?.policyMode || "suggest"}
            </summary>
            {gitSafetyHints.length > 0 && (
              <ul className="assistant-gitsafety-list">
                {gitSafetyHints.map((hint, index) => (
                  <li key={`git-safety-hint-${index}`} className="assistant-gitsafety-item">
                    {hint}
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}
        {shouldShowWarningBanner && (
          <div className="chat-warning-banner" role="status" aria-live="polite">
            <span className="chat-warning-icon" aria-hidden="true">
              <Warning width={14} height={14} />
            </span>
            <span className="chat-warning-label">Warning</span>
          </div>
        )}
        <div className="markdown-body">
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkBreaks]}
            components={{
            // Enhanced code block with file path detection
            code({ inline, className, children, ...props }: any) {
              const declaredLanguage = getLanguageFromClassName(className);
              const codeString = String(children).replace(/\n$/, "");

              if (!inline) {
                // Try to extract file path from code
                const fileInfo = extractFilePathFromCode(codeString);
                const filePath =
                  typeof fileInfo === "string" ? fileInfo : fileInfo?.path;
                const startLine =
                  typeof fileInfo === "object" ? fileInfo?.startLine : null;

                // Clean code (remove file path comment if present)
                const cleanCode = codeString.replace(
                  /^(?:\/\/|#|--|\/\*)\s*(?:file|File|FILE):\s*[^\n]+\n?/m,
                  "",
                );

                const inferredLanguage =
                  declaredLanguage ||
                  inferLanguageFromPath(filePath) ||
                  inferLanguageFromCode(cleanCode, languageInferencePreference) ||
                  "text";

                const blockId = [
                  inferredLanguage,
                  filePath || "inline",
                  startLine || 0,
                  hashString(codeString),
                ].join(":");
                const copyStatus = codeBlockCopyStatus[blockId];
                const copyLabel =
                  copyStatus === "success"
                    ? COPY_BUTTON_SUCCESS_LABEL
                    : copyStatus === "error"
                    ? COPY_BUTTON_ERROR_LABEL
                    : COPY_BUTTON_LABEL;
                const copyButtonTooltip = !copyStatus ? "Copy code" : copyLabel;

                return (
                  <div className="code-block-container">
                    <div className="code-block-header">
                      {filePath ? (
                        <span
                          className="code-file-path"
                          onClick={() =>
                            onFileClick && onFileClick(filePath, startLine)
                          }
                          title={`Open ${filePath}`}
                        >
                          <Files
                            width={14}
                            height={14}
                            style={{ verticalAlign: "middle", marginRight: 4 }}
                          />{" "}
                          {filePath}
                          {startLine ? `:${startLine}` : ""}
                        </span>
                      ) : (
                        <span className="code-language">{inferredLanguage}</span>
                      )}
                      <button
                        className={`copy-code-btn ${
                          copyStatus === "success"
                            ? "active"
                            : copyStatus === "error"
                            ? "error"
                            : ""
                        }`.trim()}
                        onClick={() =>
                          handleCopyCodeBlock(blockId, cleanCode || codeString)
                        }
                        title={copyButtonTooltip}
                        aria-label={copyButtonTooltip}
                      >
                        {copyLabel}
                      </button>
                    </div>
                    <LazySyntaxHighlighter
                      language={inferredLanguage}
                      sourceFilePath={filePath || undefined}
                      className="codeBlock"
                      showLineNumbers={startLine != null}
                      startingLineNumber={startLine || 1}
                      {...props}
                    >
                      {cleanCode || codeString}
                    </LazySyntaxHighlighter>
                  </div>
                );
              }

              // Inline code - check if it looks like a file path
              const inlineCode = String(children);
              const filePathPattern =
                /^[\w\-./]+\.(js|jsx|ts|tsx|py|java|swift|kt|go|rs|c|cpp|cs|rb|php|html|css|scss|json|yaml|yml|md|sql|sh)(?::L?\d+(?:-L?\d+)?)?$/;

              if (inline && filePathPattern.test(inlineCode)) {
                const [path, lineRange] = inlineCode.split(":");
                return (
                  <span
                    className="file-reference-badge"
                    onClick={() => onFileClick && onFileClick(path, lineRange)}
                    title={`Open ${path}`}
                  >
                    <Files className="file-icon" width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                    {inlineCode}
                  </span>
                );
              }

              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            },
            // Enhanced paragraph to detect file references
            p({ children, ...props }: any) {
              return <p {...props}>{children}</p>;
            },
            a({ href, children, ...props }: any) {
              const parsed = parseWorkspaceFileLinkHref(
                typeof href === "string" ? href : undefined,
              );

              if (parsed && onFileClick) {
                return (
                  <button
                    type="button"
                    className="file-reference-badge markdown-file-link"
                    onClick={() => onFileClick(parsed.path, parsed.line)}
                    title={`Open ${parsed.path}${
                      parsed.line ? `:${parsed.line}` : ""
                    }`}
                  >
                    <Files className="file-icon" width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                    {children}
                  </button>
                );
              }

              return (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  {...props}
                >
                  {children}
                </a>
              );
            },
            }}
          >
            {linkifiedMessageContent}
          </ReactMarkdown>
        </div>
      </div>
    );
  };

  const handleCopyResponse = useCallback(async () => {
    if (!children || typeof children !== "string") {
      return;
    }

    if (copyResponseTimeoutRef.current) {
      window.clearTimeout(copyResponseTimeoutRef.current);
    }

    try {
      const didCopy = await clipboard.writeText(children);

      if (!didCopy) {
        throw new Error("Clipboard copy did not complete");
      }

      setResponseCopyStatus("success");
    } catch (error) {
      console.error("Failed to copy response:", error);
      setResponseCopyStatus("error");
    }

    copyResponseTimeoutRef.current = window.setTimeout(() => {
      setResponseCopyStatus("idle");
      copyResponseTimeoutRef.current = null;
    }, 1200);
  }, [children]);

  const renderMessageActions = () => {
    const copyButtonLabel =
      responseCopyStatus === "success"
        ? "Copied"
        : responseCopyStatus === "error"
        ? COPY_BUTTON_ERROR_LABEL
        : "Copy";
    const canRetry = typeof onRegenerateResponse === "function";
    const canCopyResponse = typeof children === "string" && children.length > 0;

    if (
      !isUserSubmitted &&
      isComplete &&
      isLastMessage &&
      (canRetry || canCopyResponse)
    ) {
      return (
        <div className="chat-message-actions">
          {canRetry ? (
            <button
              className="chat-message-action-button"
              type="button"
              onClick={onRegenerateResponse}
              title="Retry"
              aria-label="Retry"
            >
              <Refresh width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          ) : null}
          {canCopyResponse ? (
            <button
              className={`chat-message-action-button ${
                responseCopyStatus === "success"
                  ? "active"
                  : responseCopyStatus === "error"
                  ? "error"
                  : ""
              }`.trim()}
              type="button"
              onClick={handleCopyResponse}
              title={copyButtonLabel}
              aria-label={copyButtonLabel}
            >
              <Files width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          ) : null}
        </div>
      );
    }

    return null;
  };

  const getVisibleThoughtSteps = (): string[] =>
    !isUserSubmitted
      ? thoughtSteps
          .map((step) => (typeof step === "string" ? step.trim() : ""))
          .filter((step) => step.length > 0)
      : [];

  const memoizedTurn = useMemo(() => turn ?? null, [turn]);

  const renderLegacyTimeline = () => {
    const visibleThoughtSteps = getVisibleThoughtSteps();

    const toolResultList = toolResults || [];

    // Filter out tools that have completed and have results to show (diff, regex, etc.)
    // Only show status for in-progress tools or completed simple tools
    const toolsToShow = toolResultList.filter((toolResult: ToolResultItem) => {
      const result = getToolResultValue(toolResult.result);
      const name = toolResult.name || toolResult.tool;

      // Don't show status for tools that have rich UI components
      if (name === "regexSearch" && result?.success && result.results) {
        return false; // Will be shown by renderToolResults
      }
      if (isDiffPayloadResult(result)) {
        return false; // Will be shown by renderToolResults
      }
      if (result?.files && Array.isArray(result.files)) {
        return false; // Will be shown by renderToolResults
      }

      return true; // Show status for this tool
    });

    // Render the timeline whenever there are tools to show OR agent reasoning
    // to surface (thinking shows before the output, VS Code-style).
    if (toolsToShow.length === 0 && visibleThoughtSteps.length === 0) {
      return null;
    }

    // Show executing tools with status indicators
    const executingTools = toolsToShow.map((toolResult) => {
      const normalizedResult = getToolResultValue(toolResult.result);
      const resultStatus = normalizedResult?.status;
      const normalizedStatus =
        typeof toolResult.status === "string"
          ? toolResult.status.toLowerCase()
          : typeof resultStatus === "string"
            ? resultStatus.toLowerCase()
            : null;
      const statusImpliesExecuting =
        normalizedStatus === "pending" ||
        normalizedStatus === "in_progress" ||
        normalizedStatus === "running" ||
        normalizedStatus === "queued";

      return {
        name: toolResult.name || toolResult.tool,
        status: normalizedStatus || undefined,
        args: toolResult.args,
        isExecuting:
          normalizedStatus !== null
            ? statusImpliesExecuting ||
              (isLoading && normalizedStatus !== "failed")
            : !toolResult.result || isLoading,
        result: {
          success: normalizedResult?.success,
          is_error: normalizedResult?.is_error,
          linesAdded: normalizedResult?.linesAdded,
          linesRemoved: normalizedResult?.linesRemoved,
        },
      };
    });

    return (
      <AgentTimelineFromTools
        tools={executingTools}
        isStreaming={isLoading}
        thinking={visibleThoughtSteps}
      />
    );
  };

  const renderTimeline = () => {
    if (memoizedTurn?.timeline) {
      const events = memoizedTurn.timeline.events;
      const hasThinking = (memoizedTurn.timeline.thinking || []).length > 0;
      if (events.length === 0 && !hasThinking) {
        return null;
      }

      const timelineProps: React.ComponentProps<typeof AgentTimeline> = {
        events,
        isStreaming: memoizedTurn.state === "streaming",
        thinking: memoizedTurn.timeline.thinking,
      };

      return <AgentTimeline {...timelineProps} />;
    }

    return renderLegacyTimeline();
  };

  const renderToolResults = () => {
    if (!toolResults || toolResults.length === 0) return null;

    // Keep streaming progress and finalized rich results separate.
    // While streaming, only render explicit finalized payloads (diff/files/regex/code refs).
    // This avoids reflow churn from repeatedly rendering transient simple tool outputs.
    const finalizedToolResults = toolResults.filter((toolResult: ToolResultItem) => {
      const result = getToolResultValue(toolResult.result);
      if (!result || typeof result !== "object") {
        return false;
      }

      const hasFinalizedStatus =
        typeof toolResult.status === "string" &&
        ["completed", "done", "success", "failed", "error"].includes(
          toolResult.status.toLowerCase(),
        );

      const hasRichPayload =
        isDiffPayloadResult(result) ||
        (Array.isArray(result.files) && result.files.length > 0) ||
        (toolResult.name === "regexSearch" && Boolean(result.results)) ||
        (Array.isArray(result.codeReferences) && result.codeReferences.length > 0) ||
        ((toolResult.name === "readFile" || toolResult.tool === "readFile") &&
          Boolean(result.content));

      if (!isLoading) {
        return true;
      }

      return hasFinalizedStatus || hasRichPayload;
    });

    if (finalizedToolResults.length === 0) {
      return null;
    }

    // Collect all file edits for the FileChangesSummary component.
    // For files edited multiple times, keep the earliest oldContent baseline
    // and latest newContent so Undo truly restores the pre-change file.
    const fileChangesMap = new Map<string, FileChangeSummary>();
    const otherResults: Array<{
      toolResult: ToolResultItem;
      result: ToolResultValue;
      index: number;
    }> = [];

    finalizedToolResults.forEach((toolResult: ToolResultItem, index: number) => {
      const rawResult = toolResult.result;
      // Handle wrapped result format: {type: "json", value: {...}}
      const result = getToolResultValue(rawResult);
      // Check for file edit/write results with diff information
      if (isDiffPayloadResult(result)) {
        const diffContent = result.diff;
        // Use linesAdded/linesRemoved from result if available, otherwise calculate from diff
        const linesAdded =
          result.linesAdded ?? (diffContent.match(/^\+[^+]/gm) || []).length;
        const linesRemoved =
          result.linesRemoved ?? (diffContent.match(/^-[^-]/gm) || []).length;
        const filePath =
          result.filePath || toolResult.args?.filePath || "unknown";

        const existing = fileChangesMap.get(filePath);
        fileChangesMap.set(filePath, {
          filePath,
          diff: diffContent,
          linesAdded,
          linesRemoved,
          oldContent:
            existing?.oldContent !== undefined
              ? existing.oldContent
              : result.oldContent ?? "",
          newContent: result.newContent ?? result.content ?? "",
          fileExisted:
            existing?.fileExisted === false
              ? false
              : result.fileExisted !== false,
        });
      } else {
        // Non-file-edit results - collect for separate rendering
        otherResults.push({ toolResult, result, index });
      }
    });

    // Convert map to array - one entry per file with preserved baseline
    const fileChanges = Array.from(fileChangesMap.values());

    return (
      <>
        {/* Render FileChangesSummary if there are any file edits */}
        {fileChanges.length > 0 && (
          <FileChangesSummary
            fileChanges={fileChanges}
            showActions={false}
            onKeepAll={() => {
              for (const file of fileChanges) {
                eventBus.emit(Events.OPEN_DIFF_TAB, {
                  filePath: file.filePath,
                  originalContent: file.oldContent || "",
                  modifiedContent: file.newContent || "",
                  diffContent: file.diff,
                  linesAdded: file.linesAdded,
                  linesRemoved: file.linesRemoved,
                  fileExisted: file.fileExisted !== false,
                });
              }

              eventBus.emit(Events.EDITOR_ALERT, {
                message: "Review the opened diff tabs and accept or reject each hunk.",
              });
            }}
            onUndoAll={async () => {
              for (const file of fileChanges) {
                eventBus.emit(Events.OPEN_DIFF_TAB, {
                  filePath: file.filePath,
                  originalContent: file.oldContent || "",
                  modifiedContent: file.newContent || "",
                  diffContent: file.diff,
                  linesAdded: file.linesAdded,
                  linesRemoved: file.linesRemoved,
                  fileExisted: file.fileExisted !== false,
                });
              }

              eventBus.emit(Events.EDITOR_ALERT, {
                message: "Use the diff tabs to reject hunks instead of bulk undo.",
              });
            }}
          />
        )}

        {/* Render other tool results */}
        {otherResults.map(({ toolResult, result, index }) => {
          // Check for regex search results
          if (
            toolResult.name === "regexSearch" &&
            result?.success &&
            result.results
          ) {
            return (
              <RegexSearchResults
                key={index}
                results={result.results}
                description={result.description}
                pattern={result.pattern}
                suggestedActions={result.suggestedActions as any}
                onContinue={(action: string) => {
                  if (onContinueAction) {
                    onContinueAction(`Continue with: ${action}`, result);
                  }
                }}
                onSkip={() => {
                  if (onContinueAction) {
                    onContinueAction("Skip this suggestion", result);
                  }
                }}
              />
            );
          }

          // Check for multiple file edits - use integrated CodeReferenceGroup
          if (result?.files && Array.isArray(result.files)) {
            const references = result.files.map((file: any) => ({
              filePath: file.path,
              code: file.newContent || file.content,
              diffContent: file.diff,
              linesAdded: file.linesAdded || 0,
              linesRemoved: file.linesRemoved || 0,
              onAccept: (diff: unknown) => {
                if (onContinueAction) {
                  onContinueAction("Accept changes", diff);
                }
              },
              onReject: (diff: unknown) => {
                if (onContinueAction) {
                  onContinueAction("Revert changes", diff);
                }
              },
            }));

            return (
              <CodeReferenceGroup
                key={index}
                references={references}
                title="Changes Summary"
                onFileClick={onFileClick}
                onAcceptAll={(refs) => {
                  if (onContinueAction) {
                    onContinueAction("Accept all changes", refs);
                  }
                }}
                onRejectAll={(refs) => {
                  if (onContinueAction) {
                    onContinueAction("Revert all changes", refs);
                  }
                }}
              />
            );
          }

          // Check for code context results (getCodeContext tool)
          if (
            (toolResult.name === "getCodeContext" ||
              toolResult.tool === "getCodeContext") &&
            result?.success &&
            Array.isArray(result.codeReferences) &&
            result.codeReferences.length > 0
          ) {
            return (
              <CodeReferenceGroup
                key={index}
                references={result.codeReferences as any}
                title={result.summary}
                onFileClick={onFileClick}
              />
            );
          }

          // Check for readFile results - show as code reference
          if (
            (toolResult.name === "readFile" ||
              toolResult.tool === "readFile") &&
            result?.success &&
            result.content
          ) {
            return (
              <CodeReference
                key={index}
                filePath={
                  toolResult.args?.filePath || result.filePath || "unknown"
                }
                code={result.content}
                startLine={toolResult.args?.startLine}
                endLine={toolResult.args?.endLine}
                isCollapsed={true}
                onFileClick={onFileClick}
              />
            );
          }

          return null;
        })}
      </>
    );
  };

  // Render code references passed directly to the message
  const renderCodeReferences = () => {
    if (!codeReferences || codeReferences.length === 0) return null;

    return (
      <CodeReferenceGroup
        references={codeReferences as any}
        title="Referenced Code"
        onFileClick={onFileClick}
      />
    );
  };

  /* Lifecycle Methods */

  return (
    <div className={`chatMessage ${!isUserSubmitted ? "aiResponse" : ""}`}>
      <div className="messageContainer">
        {!isUserSubmitted && isLoading ? (
          <span className="chat-streaming-a11y" role="status" aria-live="polite" aria-atomic="true">
            {streamingA11yText ? `Assistant is responding: ${streamingA11yText}` : "Assistant is responding"}
          </span>
        ) : null}
        {renderTimeline()}
        {renderMessage()}
        {renderCodeReferences()}
        {renderToolResults()}
        {renderMessageActions()}
      </div>
    </div>
  );
};

export default ChatMessage;
