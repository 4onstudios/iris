import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from "react";
import {
  MessagePrimitive,
} from "@assistant-ui/react";
import { useAui, useAuiState } from "@assistant-ui/store";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import {
  AgentTimeline,
  type TimelineEvent,
} from "../components/AgentTimeline";
import { CommandConfirmationMessage } from "../components/CommandConfirmation";
import LazySyntaxHighlighter from "../components/LazySyntaxHighlighter";
import { openDiffTab, closeDiffTab } from "../library/diff";
import {
  createAcceptCloseDiffPayload,
  createUndoCloseDiffPayload,
} from "../library/diff";
import { clipboard } from "../library/tauri";
import { ICON_SIZE } from "../library/iconSizes";
import {
  WorkingMessagePool,
  pickWorkingLabelWithDwell,
  type WorkingMessageCategory,
} from "../library/chatWorkingPhrases";

import {
  Refresh,
  Files,
  Warning,
  Copy as CopyIcon,
  CheckMark,
  Close,
} from "../components/icons";
import {
  linkifyAssistantMarkdown,
  parseWorkspaceFileLinkHref,
} from "./utils/chatLinkification";

import "../styles/ChatMessage.css";

type CommandConfirmationPayload = {
  type: "command_confirmation";
  command: string;
  onApprove: () => void;
  onSkip: () => void;
  onAlwaysAllow?: () => void;
  description?: string;
  pendingCount?: number;
  mode?: "command" | "question";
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
  isStreaming?: boolean;
  children?: React.ReactNode | CommandConfirmationPayload;
  isUserSubmitted?: boolean;
  modelId?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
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
  streamRecovery?: "timeout-recovered" | "partial-recovered";
  onFileClick?:
  // eslint-disable-next-line no-unused-vars
  | ((...args: [string, (number | string | null)?]) => void)
  | undefined;
  suppressDiffAutoOpen?: boolean;
  [key: string]: unknown;
};

type StreamingSentenceChunk = {
  text: string;
  settled: boolean;
};

const splitStreamingSentenceChunks = (raw: string): StreamingSentenceChunk[] => {
  if (typeof raw !== "string" || raw.length === 0) {
    return [];
  }

  const chunks: StreamingSentenceChunk[] = [];
  let buffer = "";

  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    buffer += char;

    const isSentenceBoundary = char === "\n" || /[.!?]/.test(char);
    const isSoftBoundary = buffer.length >= 140 && /\s/.test(char);

    if (isSentenceBoundary || isSoftBoundary) {
      chunks.push({ text: buffer, settled: true });
      buffer = "";
    }
  }

  if (buffer.length > 0) {
    chunks.push({ text: buffer, settled: false });
  }

  return chunks;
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
const CHAIN_OF_THOUGHT_STORAGE_KEY = "chat.reasoning.collapsed";

// Passes isActivelyStreaming into AssistantChainOfThought without prop-drilling through assistant-ui.
const ThoughtStreamingContext = React.createContext(false);

// Number of thought rows visible in the streaming viewport before fade-and-scroll kicks in.
const THOUGHT_STREAMING_ROWS = 5;

const formatThoughtToolLabel = (toolName?: string): string => {
  if (!toolName) {
    return "Tool step";
  }

  return toolName
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (char) => char.toUpperCase());
};

const HiddenMessagePart = () => null;

const AssistantChainOfThought = () => {
  const aui = useAui();
  const isCollapsed = useAuiState((s) => s.chainOfThought.collapsed);
  const thoughtParts = useAuiState((s) => s.chainOfThought.parts);
  const isStreaming = React.useContext(ThoughtStreamingContext);
  const [isManuallyExpanded, setIsManuallyExpanded] = React.useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const didInitializeCollapsedRef = useRef(false);
  const hasRestoredPreferenceRef = useRef(false);

  // Scroll to bottom of the streaming viewport on every new thought.
  useEffect(() => {
    if (!isStreaming || isManuallyExpanded || isCollapsed) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  });

  // Reset manual-expand when streaming finishes.
  useEffect(() => {
    if (!isStreaming) setIsManuallyExpanded(false);
  }, [isStreaming]);

  const showViewport = isStreaming && !isManuallyExpanded && !isCollapsed;
  const hasOverflow = showViewport && thoughtParts.length > THOUGHT_STREAMING_ROWS;

  useEffect(() => {
    if (didInitializeCollapsedRef.current) {
      return;
    }

    didInitializeCollapsedRef.current = true;

    let preferredCollapsed = true;

    try {
      const storedPreference = window.localStorage.getItem(CHAIN_OF_THOUGHT_STORAGE_KEY);
      if (storedPreference === "false") {
        preferredCollapsed = false;
      }
    } catch {
      // Ignore storage access failures and fall back to collapsed by default.
    }

    hasRestoredPreferenceRef.current = true;

    if (isCollapsed !== preferredCollapsed) {
      aui.chainOfThought().setCollapsed(preferredCollapsed);
    }
  }, [aui, isCollapsed]);

  useEffect(() => {
    if (!hasRestoredPreferenceRef.current) {
      return;
    }

    try {
      window.localStorage.setItem(CHAIN_OF_THOUGHT_STORAGE_KEY, String(isCollapsed));
    } catch {
      // Ignore storage access failures and keep the current in-memory preference.
    }
  }, [isCollapsed]);

  const handleToggle = useCallback(() => {
    if (isStreaming && !isCollapsed) {
      // During streaming: toggle between the bounded viewport and the full list.
      setIsManuallyExpanded((prev) => !prev);
    } else {
      aui.chainOfThought().setCollapsed(!isCollapsed);
    }
  }, [aui, isCollapsed, isStreaming]);

  return (
    <div className="assistant-thoughts">
      <button
        type="button"
        className="assistant-thoughts-summary"
        data-collapsed={isCollapsed ? "true" : "false"}
        aria-expanded={!isCollapsed}
        onClick={handleToggle}
      >
        <span>Reasoning</span>
        {isStreaming && !isCollapsed && (
          <span className="assistant-thoughts-expand-hint">
            {isManuallyExpanded ? "Show less" : `${thoughtParts.length} steps`}
          </span>
        )}
      </button>
      <div
        ref={listRef}
        className={[
          "assistant-thoughts-list",
          showViewport ? "assistant-thoughts-list--viewport" : "",
        ].filter(Boolean).join(" ")}
        hidden={isCollapsed}
        data-overflow={hasOverflow ? "true" : undefined}
      >
        {thoughtParts.map((part, index) => {
            if (part.type === "reasoning") {
              return <div key={`thought-${index}`} className="assistant-thoughts-item">{part.text}</div>;
            }

            if (part.type === "tool-call") {
              const toolStatus = part.status?.type === "running" ? "Running" : "Done";

              return (
                <div key={`thought-${index}`} className="assistant-thoughts-item assistant-thoughts-item--tool">
                  <span className="assistant-thoughts-tool-name">
                    {formatThoughtToolLabel(part.toolName)}
                  </span>
                  <span className="assistant-thoughts-tool-status">{toolStatus}</span>
                </div>
              );
            }

            return <div key={`thought-${index}`} className="assistant-thoughts-item">Step</div>;
          })}
      </div>
    </div>
  );
};

const AssistantNativeReasoning = () => {
  return (
    <MessagePrimitive.Parts
      components={{
        ChainOfThought: AssistantChainOfThought,
        Text: HiddenMessagePart,
        Source: HiddenMessagePart,
        File: HiddenMessagePart,
        Image: HiddenMessagePart,
        Unstable_Audio: HiddenMessagePart,
        Empty: HiddenMessagePart,
      }}
    />
  );
};

const formatModelIdLabel = (
  modelId?: string,
): { model: string; provider?: string } | null => {
  if (typeof modelId !== "string" || modelId.trim().length === 0) {
    return null;
  }

  const normalized = modelId.trim();

  if (normalized.startsWith("openrouter/")) {
    const slug = normalized.slice("openrouter/".length);
    return { model: slug, provider: "OpenRouter" };
  }

  if (normalized.startsWith("huggingface/")) {
    const slug = normalized.slice("huggingface/".length);
    return { model: slug, provider: "HuggingFace" };
  }

  if (/^claude/i.test(normalized)) {
    return { model: normalized, provider: "Anthropic" };
  }

  if (/^gemini/i.test(normalized)) {
    return { model: normalized, provider: "Google" };
  }

  if (/^gpt/i.test(normalized)) {
    return { model: normalized, provider: "OpenAI" };
  }

  return { model: normalized };
};

const formatCompactTokenCount = (value: number): string => {
  if (value < 1000) {
    return `${value}`;
  }

  if (value < 10000) {
    return `${(value / 1000).toFixed(1)}K`;
  }

  if (value < 1000000) {
    return `${Math.round(value / 1000)}K`;
  }

  return `${(value / 1000000).toFixed(value < 10000000 ? 1 : 0)}M`;
};

const formatUsageLabel = (
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  },
): { label: string; title: string } | null => {
  if (!usage) {
    return null;
  }

  const isValid = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;

  const inputTokens = isValid(usage.inputTokens) ? Math.round(usage.inputTokens) : undefined;
  const outputTokens = isValid(usage.outputTokens) ? Math.round(usage.outputTokens) : undefined;
  const totalTokens = isValid(usage.totalTokens)
    ? Math.round(usage.totalTokens)
    : inputTokens !== undefined && outputTokens !== undefined
      ? inputTokens + outputTokens
      : undefined;

  if (totalTokens === undefined && inputTokens === undefined && outputTokens === undefined) {
    return null;
  }

  const titleParts: string[] = [];
  if (inputTokens !== undefined) {
    titleParts.push(`${inputTokens.toLocaleString()} input`);
  }
  if (outputTokens !== undefined) {
    titleParts.push(`${outputTokens.toLocaleString()} output`);
  }
  if (totalTokens !== undefined) {
    titleParts.push(`${totalTokens.toLocaleString()} total`);
  }

  if (totalTokens !== undefined) {
    return {
      label: `${formatCompactTokenCount(totalTokens)} tok`,
      title: `Tokens used: ${titleParts.join(" • ")}`,
    };
  }

  if (outputTokens !== undefined) {
    return {
      label: `${formatCompactTokenCount(outputTokens)} out`,
      title: `Tokens used: ${titleParts.join(" • ")}`,
    };
  }

  return {
    label: `${formatCompactTokenCount(inputTokens || 0)} in`,
    title: `Tokens used: ${titleParts.join(" • ")}`,
  };
};

// Custom comparison for React.memo to skip re-renders when content hasn't
// meaningfully changed. Streaming updates to individual messages shouldn't
// cascade re-renders to sibling messages or parent components.
const isChatMessagePropsEqual = (prevProps: ChatMessageProps, nextProps: ChatMessageProps): boolean => {
  // Shallow-compare all props. This keeps sibling messages from re-rendering
  // during streaming (their prop references stay stable), while guaranteeing
  // that ANY changed prop (children, turn, toolResults, thoughtSteps, usage,
  // isComplete, isLastMessage, ...) triggers a re-render. An allow-list
  // comparator previously swallowed final-message updates and broke chat
  // completion rendering.
  const prevKeys = Object.keys(prevProps);
  const nextKeys = Object.keys(nextProps);
  if (prevKeys.length !== nextKeys.length) {
    return false;
  }
  for (const key of prevKeys) {
    if (!Object.is(prevProps[key], nextProps[key])) {
      return false;
    }
  }
  return true;
};

const ChatMessageContent = ({
  isLoading = false,
  isStreaming,
  children,
  isUserSubmitted = false,
  modelId,
  usage,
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
  streamRecovery,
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
  const [useRichMarkdownRender, setUseRichMarkdownRender] = useState(
    () => !(!isUserSubmitted && isLoading && isStreaming !== false && !isComplete),
  );
  const [workingFunLabel, setWorkingFunLabel] = useState<string | undefined>(undefined);
  const workingPoolRef = useRef<WorkingMessagePool | null>(null);
  const workingLabelStateRef = useRef<{ label: string; pickedAt: number } | undefined>(undefined);
  const stableToolResults = useMemo<ToolResultItem[]>(
    () => (Array.isArray(toolResults) ? toolResults : []),
    [toolResults],
  );

  // Determine the working message category based on active tool results.
  // Terminal tools (executeCommand) get terminal labels; other tools get tool
  // labels; pure reasoning gets thinking labels.
  const workingCategory: WorkingMessageCategory = useMemo(() => {
    if (!stableToolResults || stableToolResults.length === 0) {
      return "thinking";
    }
    const hasTerminal = stableToolResults.some(
      (r) => r?.tool === "executeCommand" || r?.name === "executeCommand",
    );
    if (hasTerminal) {
      return "terminal";
    }
    const hasActiveTool = stableToolResults.some(
      (r) => r?.status === "pending" || r?.status === "running",
    );
    return hasActiveTool ? "tool" : "thinking";
  }, [stableToolResults]);
  const content = typeof children === "string" ? children : "";
  const thoughts = !isUserSubmitted ? thoughtSteps.join("\n") : "";
  const isActivelyStreaming = isLoading && isStreaming !== false && !isComplete;
  const hasNativeReasoning = !isUserSubmitted && thoughtSteps.some(
    (step) => typeof step === "string" && step.trim().length > 0,
  );

  useEffect(() => {
    const copyButtonTimeouts = copyButtonTimeoutsRef.current;

    return () => {
      copyButtonTimeouts.forEach((timeoutId) => {
        window.clearTimeout(timeoutId);
      });
      copyButtonTimeouts.clear();

      if (copyResponseTimeoutRef.current) {
        window.clearTimeout(copyResponseTimeoutRef.current);
        copyResponseTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (isUserSubmitted) {
      if (!useRichMarkdownRender) {
        setUseRichMarkdownRender(true);
      }
      return;
    }

    if (isActivelyStreaming) {
      if (useRichMarkdownRender) {
        setUseRichMarkdownRender(false);
      }
      return;
    }

    if (!content.trim()) {
      return;
    }

    if (!useRichMarkdownRender) {
      setUseRichMarkdownRender(true);
    }
  }, [content, isActivelyStreaming, isUserSubmitted, useRichMarkdownRender]);

  useEffect(() => {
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
    if (!isLoading || isUserSubmitted) {
      setWorkingFunLabel(undefined);
      workingLabelStateRef.current = undefined;
      return;
    }

    // Lazily create the pool (per-component instance).
    if (!workingPoolRef.current) {
      workingPoolRef.current = new WorkingMessagePool();
    }

    const pickLabel = () => {
      const next = pickWorkingLabelWithDwell(
        workingPoolRef.current!,
        workingCategory,
        workingLabelStateRef.current,
      );
      workingLabelStateRef.current = next;
      setWorkingFunLabel(next.label);
    };

    pickLabel();

    const intervalId = window.setInterval(pickLabel, 2200);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isLoading, isUserSubmitted, workingCategory]);

  useEffect(() => {
    if (!isActivelyStreaming || isUserSubmitted) {
      if (!isActivelyStreaming && streamingA11yText !== "") {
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
  }, [children, isActivelyStreaming, isUserSubmitted, streamingA11yText]);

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
        openDiffTab({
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
            closeDiffTab(
              createAcceptCloseDiffPayload(
                {
                  filePath,
                  newContent: newContent ?? "",
                },
                () => { },
              ),
            );
          },
          onReject: () => {
            console.log("Changes rejected for:", filePath);
            closeDiffTab(
              createUndoCloseDiffPayload(
                {
                  filePath,
                  oldContent,
                  fileExisted,
                },
                () => { },
              ),
            );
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
      const { command, onApprove, onSkip, onAlwaysAllow, description, pendingCount, mode } = children;
      return (
        <div className="messageContent messageContent--confirmation">
          <CommandConfirmationMessage
            command={command}
            onApprove={onApprove}
            onSkip={onSkip}
            onAlwaysAllow={onAlwaysAllow}
            description={description}
            pendingCount={pendingCount}
            mode={mode}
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
    const shouldUsePlainStreamingRender =
      !useRichMarkdownRender &&
      !isUserSubmitted &&
      hasMessageContent;
    const sentenceChunks = shouldUsePlainStreamingRender
      ? splitStreamingSentenceChunks(renderedMessageContent)
      : [];
    const linkifiedMessageContent = !isUserSubmitted && !shouldUsePlainStreamingRender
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
      ? `Auto-fix attempted${autoFixFailureCount > 0
        ? ` (${autoFixFailureCount} issue${autoFixFailureCount === 1 ? "" : "s"})`
        : ""
      }`
      : `Validation issues detected (${autoFixFailureCount})`;
    const funThinkingLabel = workingFunLabel;
    // Show the generic thinking state only when there is no streamed content yet.
    if (isActivelyStreaming && !hasMessageContent && visibleThoughtSteps.length === 0) {
      return (
        <div className="thinking-indicator">
          <span className={`thinking-text shimmer-progress`}>
            {funThinkingLabel ? `${funThinkingLabel}` : "Thinking"}
          </span>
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
        className={`messageContent ${isActivelyStreaming ? "streaming" : ""} ${isFreshChunk ? "chunk-ease-in" : ""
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
        {!isUserSubmitted &&
        (streamRecovery === "timeout-recovered" ||
          streamRecovery === "partial-recovered") ? (
          <div className="chat-completion-safety-badge" role="status" aria-live="polite">
            <span className="chat-completion-safety-dot" aria-hidden="true" />
            {streamRecovery === "timeout-recovered"
              ? "Recovered from stream timeout"
              : "Recovered from partial stream completion"}
          </div>
        ) : null}
        <div className="markdown-body">
          {isUserSubmitted ? (
            <p className="chat-user-message-text">{renderedMessageContent}</p>
          ) : shouldUsePlainStreamingRender ? (
            <pre className="chat-streaming-plain-text">
              <span className="chat-streaming-sentence-list" aria-hidden="true">
                {sentenceChunks.map((chunk, index) => (
                  <span
                    key={`stream-sentence-${index}-${chunk.text.length}`}
                    className={`chat-streaming-sentence ${chunk.settled ? "settled" : "tail"}`.trim()}
                  >
                    {chunk.text}
                  </span>
                ))}
              </span>
              <span className="chat-streaming-a11y chat-streaming-plain-text-a11y" aria-live="off">
                {renderedMessageContent}
              </span>
            </pre>
          ) : (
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
                        <header className="code-block-header" aria-label="Code block header">
                          <div className="code-block-header-section">
                            {filePath ? (
                              <button
                                type="button"
                                className="code-file-path"
                                onClick={() =>
                                  onFileClick && onFileClick(filePath, startLine)
                                }
                                title={`Open ${filePath}`}
                                aria-label={`Open ${filePath}${startLine ? `:${startLine}` : ""}`}
                              >
                                <Files width={14} height={14} aria-hidden="true" />
                                <span className="code-file-path-text">
                                  {filePath}
                                </span>
                                {startLine ? (
                                  <span className="code-file-line">:{startLine}</span>
                                ) : null}
                              </button>
                            ) : (
                              <span className="code-language">{inferredLanguage}</span>
                            )}
                            {filePath ? (
                              <>
                                <span className="code-block-header-separator" aria-hidden="true" />
                                <span className="code-block-header-detail">
                                  {inferredLanguage}
                                </span>
                              </>
                            ) : null}
                          </div>
                          <div className="code-block-header-section code-block-header-actions">
                            <button
                              type="button"
                              className={`copy-code-btn ${copyStatus === "success"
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
                              <span className="copy-code-icon" aria-hidden="true">
                                {copyStatus === "success"
                                  ? <CheckMark width={12} height={12} />
                                  : copyStatus === "error"
                                    ? <Close width={10} height={10} />
                                    : <CopyIcon width={12} height={12} />}
                              </span>
                              <span className="copy-code-sr-only">{copyLabel}</span>
                            </button>
                          </div>
                        </header>
                        <LazySyntaxHighlighter
                          language={inferredLanguage}
                          sourceFilePath={filePath || undefined}
                          className="codeBlock"
                          showLineNumbers={startLine != null}
                          startingLineNumber={startLine || 1}
                          wrapLongLines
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
                        title={`Open ${parsed.path}${parsed.line ? `:${parsed.line}` : ""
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
          )}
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
    const hasResponseText = typeof children === "string" && children.trim().length > 0;
    const modelDisplay = formatModelIdLabel(modelId);
    const usageDisplay = formatUsageLabel(usage);

    const isFinalizedAssistantTurn =
      !isUserSubmitted &&
      (isComplete || (!isActivelyStreaming && !isLoading && hasResponseText));

    if (
      isFinalizedAssistantTurn &&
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
              className={`chat-message-action-button ${responseCopyStatus === "success"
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
          {modelDisplay ? (
            <span
              className="chat-message-model-used"
              title={
                modelDisplay.provider
                  ? `${modelDisplay.model} · ${modelDisplay.provider}`
                  : modelDisplay.model
              }
            >
              <span className="chat-message-model-used-id">{modelDisplay.model}</span>
              {modelDisplay.provider ? (
                <span className="chat-message-model-provider">{modelDisplay.provider}</span>
              ) : null}
              {usageDisplay ? (
                <span className="chat-message-model-usage" title={usageDisplay.title}>
                  {usageDisplay.label}
                </span>
              ) : null}
            </span>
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

  const renderTimeline = () => {
    if (memoizedTurn?.timeline) {
      const events = memoizedTurn.timeline.events;
      if (events.length === 0) {
        return null;
      }

      const timelineProps: React.ComponentProps<typeof AgentTimeline> = {
        events,
        isStreaming: memoizedTurn.state === "streaming",
        isComplete: memoizedTurn.state === "complete" || memoizedTurn.state === "failed" || memoizedTurn.state === "aborted",
      };

      return <AgentTimeline {...timelineProps} />;
    }

    return null;
  };

  /* Lifecycle Methods */

  return (
    <div className={`chatMessage ${!isUserSubmitted ? "aiResponse" : ""}`}>
      <div className={`messageContainer${!isUserSubmitted ? " assistant-response-shell" : ""}`}>
        {!isUserSubmitted && isActivelyStreaming ? (
          <span className="chat-streaming-a11y" role="status" aria-live="polite" aria-atomic="true">
            {streamingA11yText ? `Assistant is responding: ${streamingA11yText}` : "Assistant is responding"}
          </span>
        ) : null}
        {renderTimeline()}
        <MessagePrimitive.Root className="assistant-ui-message-root">
          <div className={`assistant-response-body${isActivelyStreaming ? " is-streaming" : ""}`}>
            {hasNativeReasoning ? (
              <ThoughtStreamingContext.Provider value={isActivelyStreaming}>
                <AssistantNativeReasoning />
              </ThoughtStreamingContext.Provider>
            ) : null}
            {renderMessage()}
            {renderMessageActions()}
          </div>
        </MessagePrimitive.Root>
      </div>
    </div>
  );
};

export default React.memo(ChatMessageContent, isChatMessagePropsEqual);
