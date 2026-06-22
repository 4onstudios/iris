/**
 * ChatBlockRenderer — renders a single ChatBlock.
 *
 * Inspired by VS Code's chatListRenderer.ts which dispatches to content part
 * renderers based on item.kind. Each block kind maps to a render function,
 * keeping the renderer a trivial switch statement.
 *
 * The actual rendering delegates to existing components (AgentTimeline,
 * ReactMarkdown, RegexSearchResults, CodeReference, etc.) so this is a
 * thin dispatch layer, not a reimplementation.
 */

import React, { useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import {
  AgentTimeline,
  type TimelineEvent,
} from "../components/AgentTimeline";
import CodeReference, { CodeReferenceGroup } from "../components/CodeReference";
import { CommandConfirmationMessage } from "../components/CommandConfirmation";
import RegexSearchResults from "../components/RegexSearchResults";
import LazySyntaxHighlighter from "../components/LazySyntaxHighlighter";
import { Refresh, Files, Warning } from "../components/icons";
import {
  linkifyAssistantMarkdown,
  parseWorkspaceFileLinkHref,
} from "../containers/utils/chatLinkification";
import {
  WorkingMessagePool,
  pickWorkingLabelWithDwell,
  type WorkingMessageCategory,
} from "../library/chatWorkingPhrases";
import type {
  ChatBlock,
  CommandConfirmationPayload,
  FileChangeSummary,
} from "../library/chatBlocks";

// ── Shared working-label state (per-renderer instance) ─────────────────────

function useWorkingLabel(active: boolean, category: WorkingMessageCategory) {
  const [label, setLabel] = React.useState<string | undefined>(undefined);
  const poolRef = React.useRef<WorkingMessagePool | null>(null);
  const stateRef = React.useRef<{ label: string; pickedAt: number } | undefined>(undefined);

  React.useEffect(() => {
    if (!active) {
      setLabel(undefined);
      stateRef.current = undefined;
      return;
    }
    if (!poolRef.current) {
      poolRef.current = new WorkingMessagePool();
    }
    const pick = () => {
      const next = pickWorkingLabelWithDwell(poolRef.current!, category, stateRef.current);
      stateRef.current = next;
      setLabel(next.label);
    };
    pick();
    const id = window.setInterval(pick, 2200);
    return () => window.clearInterval(id);
  }, [active, category]);

  return label;
}

// ── Per-kind renderers ─────────────────────────────────────────────────────

function ThinkingBlock({
  steps,
  active,
  events,
  isStreaming,
}: {
  steps: string[];
  active: boolean;
  events: TimelineEvent[];
  isStreaming: boolean;
}) {
  const category: WorkingMessageCategory = useMemo(() => {
    const hasTerminal = events.some((e) => e.kind === "command");
    if (hasTerminal) return "terminal";
    const hasActiveTool = events.some((e) => e.status === "pending" || e.status === "running");
    return hasActiveTool ? "tool" : "thinking";
  }, [events]);

  const funLabel = useWorkingLabel(active && steps.length === 0, category);

  // If we have events or steps, delegate to AgentTimeline
  if (events.length > 0 || steps.length > 0) {
    return (
      <AgentTimeline
        events={events}
        thinking={steps}
        isStreaming={isStreaming}
      />
    );
  }

  // Pure thinking indicator (no content yet)
  return (
    <div className="thinking-indicator">
      <span className="thinking-text shimmer-progress">
        {funLabel ? `Thinking · ${funLabel}` : "Thinking"}
      </span>
      <span className="thinking-dots">
        <span className="dot">.</span>
        <span className="dot">.</span>
        <span className="dot">.</span>
      </span>
    </div>
  );
}

function MarkdownBlock({
  content,
  streaming,
  isUser,
  onFileClick,
}: {
  content: string;
  streaming: boolean;
  isUser: boolean;
  onFileClick?: (path: string, line?: number | string | null) => void;
}) {
  const processed = useMemo(
    () => (isUser ? content : linkifyAssistantMarkdown(content)),
    [content, isUser],
  );

  return (
    <div className={`messageContent ${streaming ? "streaming" : ""}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>
        {processed}
      </ReactMarkdown>
    </div>
  );
}

function CommandConfirmationBlock({ payload }: { payload: CommandConfirmationPayload }) {
  return (
    <CommandConfirmationMessage
      command={payload.command}
      onApprove={payload.onApprove}
      onSkip={payload.onSkip}
      mode={payload.mode}
    />
  );
}

function RegexSearchBlock({
  data,
}: {
  data: {
    pattern?: string;
    description?: string;
    results?: unknown;
    suggestedActions?: unknown;
    onContinueAction?: (action: string, data?: unknown) => void;
  };
}) {
  return (
    <RegexSearchResults
      pattern={data.pattern}
      description={data.description}
      results={data.results as any}
      suggestedActions={data.suggestedActions as any}
      onContinue={(action: string) => {
        data.onContinueAction?.(`Continue with: ${action}`, data.results);
      }}
      onSkip={() => {
        data.onContinueAction?.("Skip this suggestion", data.results);
      }}
    />
  );
}

function FileChangesBlock({
  title,
  files,
  onFileClick,
}: {
  title: string;
  files: FileChangeSummary[];
  onFileClick?: (path: string, line?: number | string | null) => void;
}) {
  const references = files
    .filter((file) => Boolean(file.filePath))
    .map((file) => ({
      filePath: file.filePath,
      code: file.newContent,
      diffContent: file.diff,
      linesAdded: file.linesAdded,
      linesRemoved: file.linesRemoved,
    }));

  return (
    <CodeReferenceGroup
      references={references}
      title={title}
      onFileClick={(path, line) => onFileClick?.(path, line)}
    />
  );
}

function CodeReferenceBlock({
  data,
}: {
  data: { filePath?: string; content?: string; startLine?: number; endLine?: number };
}) {
  if (!data.filePath) {
    return null;
  }

  return (
    <CodeReference
      filePath={data.filePath}
      code={data.content}
      startLine={data.startLine}
      endLine={data.endLine}
    />
  );
}

function CodeReferenceGroupBlock({
  data,
}: {
  data: { title?: string; references: Array<{ filePath?: string; content?: string; startLine?: number; endLine?: number }> };
}) {
  const references = data.references
    .filter((ref) => Boolean(ref.filePath))
    .map((ref) => ({
      filePath: ref.filePath as string,
      code: ref.content,
      startLine: ref.startLine,
      endLine: ref.endLine,
    }));

  return (
    <CodeReferenceGroup references={references} title={data.title} />
  );
}

function MetadataBlock({
  autoFixAttempted,
  autoFixFailureCount,
  reflectionAttemptCount,
  gitSafety,
}: {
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
}) {
  const issueCount = autoFixFailureCount ?? 0;

  return (
    <>
      {autoFixAttempted && (
        <div className="assistant-autofix-meta" role="status" aria-live="polite">
          {issueCount > 0
            ? `Auto-fix attempted (${issueCount} issue${issueCount === 1 ? "" : "s"})`
            : "Auto-fix attempted"}
        </div>
      )}
      {reflectionAttemptCount && reflectionAttemptCount > 0 && (
        <div className="assistant-reflection-meta" role="status">
          Reflection pass {reflectionAttemptCount}
        </div>
      )}
      {gitSafety?.enabled && gitSafety?.gitDetected && gitSafety?.policyMode !== "off" && (
        <details className="git-safety-meta">
          <summary>Git safety: {gitSafety.policyMode}</summary>
          {gitSafety.checkpointHint && <p>{gitSafety.checkpointHint}</p>}
          {gitSafety.undoHint && <p>{gitSafety.undoHint}</p>}
        </details>
      )}
    </>
  );
}

function WarningBlock({ message }: { message: string }) {
  return (
    <div className="chat-warning-banner">
      <span className="chat-warning-icon">
        <Warning width={14} height={14} />
      </span>
      <span className="chat-warning-label">{message}</span>
    </div>
  );
}

function ActionsBlock({
  canRetry,
  canCopy,
  onRetry,
  onCopy,
}: {
  canRetry: boolean;
  canCopy: boolean;
  onRetry?: () => void;
  onCopy?: () => void;
}) {
  return (
    <div className="message-actions">
      {canRetry && onRetry && (
        <button className="message-action-btn retry" onClick={onRetry} title="Retry">
          <Refresh width={14} height={14} />
        </button>
      )}
      {canCopy && (
        <button className="message-action-btn copy" onClick={onCopy} title="Copy">
          <Files width={14} height={14} />
        </button>
      )}
    </div>
  );
}

// ── Main dispatcher ────────────────────────────────────────────────────────

export type ChatBlockRendererProps = {
  block: ChatBlock;
  isUser: boolean;
  onFileClick?: (path: string, line?: number | string | null) => void;
};

/**
 * Render a single ChatBlock. This is the equivalent of VS Code's
 * ChatListRenderer.renderElement() switch statement — a trivial dispatch
 * to the appropriate content part renderer.
 */
export function ChatBlockRenderer({
  block,
  isUser,
  onFileClick,
}: ChatBlockRendererProps) {
  switch (block.kind) {
    case "thinking":
      return (
        <ThinkingBlock
          steps={block.steps}
          active={block.active}
          events={block.events}
          isStreaming={block.isStreaming}
        />
      );

    case "markdown":
      return (
        <MarkdownBlock
          content={block.content}
          streaming={block.streaming}
          isUser={isUser}
          onFileClick={onFileClick}
        />
      );

    case "command_confirmation":
      return <CommandConfirmationBlock payload={block.payload} />;

    case "regex_search":
      return <RegexSearchBlock data={block.data} />;

    case "file_changes":
      return <FileChangesBlock title={block.title} files={block.files} onFileClick={onFileClick} />;

    case "code_reference":
      return <CodeReferenceBlock data={block.data} />;

    case "code_reference_group":
      return <CodeReferenceGroupBlock data={block.data} />;

    case "metadata":
      return (
        <MetadataBlock
          autoFixAttempted={block.autoFixAttempted}
          autoFixFailureCount={block.autoFixFailureCount}
          reflectionAttemptCount={block.reflectionAttemptCount}
          gitSafety={block.gitSafety}
        />
      );

    case "warning":
      return <WarningBlock message={block.message} />;

    case "actions":
      return (
        <ActionsBlock
          canRetry={block.canRetry}
          canCopy={block.canCopy}
          onRetry={block.onRetry}
          onCopy={block.onCopy}
        />
      );

    default:
      return null;
  }
}

/**
 * Render an ordered list of ChatBlocks. This is the equivalent of VS Code's
 * ChatListRenderer rendering all content parts for a single message.
 *
 * Usage:
 *   const blocks = buildChatBlocks(input);
 *   <ChatBlockList blocks={blocks} isUser={false} onFileClick={...} />
 */
export function ChatBlockList({
  blocks,
  isUser,
  onFileClick,
}: {
  blocks: ChatBlock[];
  isUser: boolean;
  onFileClick?: (path: string, line?: number | string | null) => void;
}) {
  return (
    <>
      {blocks.map((block, index) => (
        <ChatBlockRenderer
          key={`${block.kind}-${index}`}
          block={block}
          isUser={isUser}
          onFileClick={onFileClick}
        />
      ))}
    </>
  );
}
