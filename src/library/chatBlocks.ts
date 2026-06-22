/**
 * Block-based chat message model, inspired by VS Code's chat content part
 * architecture (chatContentParts/). Each message is an ordered list of typed
 * blocks that the renderer maps over, replacing the fixed render pipeline
 * (renderTimeline → renderMessage → renderCodeReferences → renderToolResults).
 *
 * Block kinds mirror VS Code's IChatProgress discriminated union:
 *   markdownContent, progressMessage, thinking, toolInvocation, textEdit, etc.
 */

import type { TimelineEvent } from "../components/AgentTimeline";

// ── Re-exported shared types (avoid duplicating across files) ──────────────

export type FileChangeSummary = {
  filePath: string;
  diff: string;
  linesAdded: number;
  linesRemoved: number;
  oldContent?: string;
  newContent: string;
  fileExisted: boolean;
};

export type CommandConfirmationPayload = {
  type: "command_confirmation";
  command: string;
  onApprove: () => void;
  onSkip: () => void;
  mode?: "command" | "question";
};

export type GitSafetyMeta = {
  enabled?: boolean;
  gitDetected?: boolean;
  policyMode?: "off" | "suggest" | "enforce";
  undoHint?: string;
  checkpointHint?: string;
};

export type RegexSearchData = {
  pattern?: string;
  description?: string;
  results?: unknown;
  suggestedActions?: unknown;
  onContinueAction?: (action: string, data?: unknown) => void;
};

export type CodeReferenceData = {
  filePath?: string;
  content?: string;
  startLine?: number;
  endLine?: number;
};

export type CodeReferenceGroupData = {
  title?: string;
  references: CodeReferenceData[];
};

// ── Block discriminated union ──────────────────────────────────────────────

export type ChatBlock =
  | { kind: "thinking"; steps: string[]; active: boolean; events: TimelineEvent[]; isStreaming: boolean }
  | { kind: "markdown"; content: string; streaming: boolean }
  | { kind: "command_confirmation"; payload: CommandConfirmationPayload }
  | { kind: "regex_search"; data: RegexSearchData }
  | { kind: "file_changes"; title: string; files: FileChangeSummary[] }
  | { kind: "code_reference"; data: CodeReferenceData }
  | { kind: "code_reference_group"; data: CodeReferenceGroupData }
  | {
      kind: "metadata";
      autoFixAttempted?: boolean;
      autoFixFailureCount?: number;
      reflectionAttemptCount?: number;
      gitSafety?: GitSafetyMeta;
    }
  | {
      kind: "actions";
      canRetry: boolean;
      canCopy: boolean;
      onRetry?: () => void;
      onCopy?: () => void;
    }
  | { kind: "warning"; message: string };

// ── Builder: convert flat message props → ordered ChatBlock[] ──────────────

type BlockBuilderInput = {
  isUserSubmitted?: boolean;
  isLoading?: boolean;
  isComplete?: boolean;
  isLastMessage?: boolean;
  messageContent?: string;
  thoughtSteps?: string[];
  turn?: {
    state?: string;
    timeline?: { events: TimelineEvent[]; thinking?: string[] };
  };
  toolResults?: Array<{
    name?: string;
    tool?: string;
    status?: string;
    args?: Record<string, unknown>;
    result?: unknown;
  }>;
  codeReferences?: unknown[];
  commandConfirmation?: CommandConfirmationPayload;
  autoFixAttempted?: boolean;
  autoFixFailureCount?: number;
  reflectionAttemptCount?: number;
  gitSafety?: GitSafetyMeta;
  onRegenerateResponse?: () => void;
  onContinueAction?: (action: string, data?: unknown) => void;
  suppressDiffAutoOpen?: boolean;
};

/**
 * Build an ordered list of ChatBlocks from the flat message props.
 * The order matches the original render pipeline:
 *   1. Metadata banners (autoFix, reflection, gitSafety, warning)
 *   2. Thinking + timeline events
 *   3. Markdown body (or command confirmation, or thinking indicator)
 *   4. Code references
 *   5. Tool results (regex search, file changes, code references)
 *   6. Actions (copy/retry)
 */
export function buildChatBlocks(input: BlockBuilderInput): ChatBlock[] {
  const blocks: ChatBlock[] = [];
  const isUser = Boolean(input.isUserSubmitted);

  // ── 1. Metadata banners ──
  if (
    !isUser &&
    (input.autoFixAttempted ||
      input.reflectionAttemptCount ||
      input.gitSafety?.enabled)
  ) {
    blocks.push({
      kind: "metadata",
      autoFixAttempted: input.autoFixAttempted,
      autoFixFailureCount: input.autoFixFailureCount,
      reflectionAttemptCount: input.reflectionAttemptCount,
      gitSafety: input.gitSafety,
    });
  }

  // ── 2. Warning banner ──
  const content = input.messageContent ?? "";
  const warningMatch = content.match(/^[\s]*(⚠️|Error:)\s*(.+)/);
  if (warningMatch && !isUser) {
    blocks.push({ kind: "warning", message: warningMatch[2].trim() });
  }

  // ── 3. Thinking + timeline ──
  const turnState = input.turn?.state;
  const isStreaming = turnState === "streaming";
  const events = input.turn?.timeline?.events ?? [];
  const thinking = input.thoughtSteps ?? input.turn?.timeline?.thinking ?? [];
  const hasThinking = thinking.length > 0 || events.length > 0;

  if (hasThinking || (input.isLoading && !isUser)) {
    blocks.push({
      kind: "thinking",
      steps: thinking,
      active: isStreaming,
      events,
      isStreaming,
    });
  }

  // ── 4. Markdown body / command confirmation / thinking indicator ──
  if (input.commandConfirmation) {
    blocks.push({
      kind: "command_confirmation",
      payload: input.commandConfirmation,
    });
  } else if (content && content.trim()) {
    // Strip leading warning prefix if already emitted as warning block
    const cleanContent = warningMatch
      ? content.slice(warningMatch[0].length).trim()
      : content;
    if (cleanContent) {
      blocks.push({
        kind: "markdown",
        content: cleanContent,
        streaming: isStreaming,
      });
    }
  }

  // ── 5. Code references (from prop) ──
  if (input.codeReferences && input.codeReferences.length > 0) {
    blocks.push({
      kind: "code_reference_group",
      data: {
        title: "Referenced Code",
        references: (input.codeReferences as CodeReferenceData[]).map((ref) => ({
          filePath: ref?.filePath,
          content: ref?.content,
          startLine: ref?.startLine,
          endLine: ref?.endLine,
        })),
      },
    });
  }

  // ── 6. Tool results ──
  if (input.toolResults && input.toolResults.length > 0) {
    for (const result of input.toolResults) {
      const toolName = result.name || result.tool || "";
      const status = (result.status || "").toLowerCase();
      const isFinalized =
        ["completed", "done", "success", "failed", "error"].includes(status) ||
        Boolean(result.result);

      if (!isFinalized) continue;

      // Regex search results
      if (toolName === "regexSearch" || toolName === "regex_search") {
        const value = unwrapToolResult(result.result);
        blocks.push({
          kind: "regex_search",
          data: {
            pattern: value?.pattern,
            description: value?.description,
            results: value?.results,
            suggestedActions: value?.suggestedActions,
            onContinueAction: input.onContinueAction,
          },
        });
        continue;
      }

      // File changes (multi-file)
      const value = unwrapToolResult(result.result);
      if (Array.isArray(value?.files) && value.files.length > 0) {
        blocks.push({
          kind: "file_changes",
          title: "Changes Summary",
          files: value.files.map((f: any) => ({
            filePath: f.path || f.filePath || "",
            diff: f.diff || "",
            linesAdded: f.linesAdded || 0,
            linesRemoved: f.linesRemoved || 0,
            newContent: f.newContent || f.content || "",
            fileExisted: true,
          })),
        });
        continue;
      }

      // Read file → code reference
      if (toolName === "readFile" || toolName === "read_file") {
        const readValue = unwrapToolResult(result.result);
        if (readValue?.content || readValue?.filePath) {
          blocks.push({
            kind: "code_reference",
            data: {
              filePath: readValue.filePath || result.args?.filePath,
              content: readValue.content,
              startLine: result.args?.startLine as number | undefined,
              endLine: result.args?.endLine as number | undefined,
            },
          });
        }
        continue;
      }
    }
  }

  // ── 7. Actions ──
  if (!isUser && input.isComplete && input.isLastMessage) {
    blocks.push({
      kind: "actions",
      canRetry: Boolean(input.onRegenerateResponse),
      canCopy: true,
      onRetry: input.onRegenerateResponse,
    });
  }

  return blocks;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function unwrapToolResult(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw !== "object") return null;
  const obj = raw as Record<string, any>;
  // Handle { type: "json", value: {...} } envelope
  if (obj.type && obj.value && typeof obj.value === "object") {
    return obj.value as Record<string, any>;
  }
  return obj;
}
