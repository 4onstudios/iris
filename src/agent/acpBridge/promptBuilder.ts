/**
 * Composes a single prompt string for an ACP `session/prompt` call from the
 * same request fields the REST `/api/agent/chat` handler accepts
 * (`iris-agent`'s `api/agent.ts`, `AgentChatRequestBody`).
 *
 * ACP prompt turns (`acpServer.ts`) do not receive conversation history —
 * each call is a fresh, stateless turn — so, to preserve multi-turn context,
 * this rebuilds a compact transcript of prior turns plus any relevant
 * workspace context into one prompt per request. This mirrors the shape of
 * the REST handler's own prompt composition, simplified: no token-budget
 * accounting (character-based caps are used instead of a tokenizer), and no
 * observational-memory retrieval.
 */
import { promises as fs } from "fs";
import path from "path";

export type ChatConversationMessage = {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  continuationType?: "tool_results" | "final_synthesis";
};

export type ChatFileInContext = {
  name?: string;
  path?: string;
  content?: string;
  skippedReason?: string;
  error?: string;
};

export type ChatWorkspaceTreeNode = {
  name: string;
  type: "file" | "directory";
  children?: ChatWorkspaceTreeNode[];
};

export type ChatContextSummaryEntry = { id: string; preview: string };

export type BuildChatPromptOptions = {
  message: string;
  workspaceRoot: string;
  conversationHistory?: ChatConversationMessage[];
  toolResults?: Array<Record<string, unknown>>;
  filesInContext?: ChatFileInContext[];
  workspaceStructure?: ChatWorkspaceTreeNode;
  contextSummary?: ChatContextSummaryEntry[];
};

const MAX_HISTORY_MESSAGES = 20;
const MAX_HISTORY_CHARS = 12_000;
const MAX_CONTEXT_FILES = 12;
const MAX_INLINE_FILE_CONTENT_CHARS = 6_000;
const MAX_TREE_DEPTH = 3;
const MAX_TREE_ENTRIES = 200;

const truncateText = (text: string, maxChars: number): string =>
  text.length > maxChars
    ? `${text.slice(0, maxChars)}\n... [truncated]`
    : text;

const renderConversationHistory = (
  history: ChatConversationMessage[] | undefined,
): string => {
  if (!history || history.length === 0) return "";

  const recent = history.slice(-MAX_HISTORY_MESSAGES);
  const lines = recent.map((entry) => {
    const speaker =
      entry.role === "assistant"
        ? "Assistant"
        : entry.role === "system"
          ? "System"
          : entry.role === "tool"
            ? "Tool"
            : "User";
    return `${speaker}: ${entry.content}`;
  });

  const rendered = truncateText(lines.join("\n\n"), MAX_HISTORY_CHARS);
  return `## Conversation so far\n\n${rendered}\n`;
};

const renderContextSummary = (
  contextSummary: ChatContextSummaryEntry[] | undefined,
): string => {
  if (!contextSummary || contextSummary.length === 0) return "";
  const lines = contextSummary
    .slice(-10)
    .map((entry) => `- ${entry.id}: ${entry.preview}`);
  return `## Prior context summary\n\n${lines.join("\n")}\n\nUse this accumulated knowledge to build upon previous work.\n`;
};

const renderWorkspaceStructure = (
  root: ChatWorkspaceTreeNode | undefined,
): string => {
  if (!root) return "";
  const lines: string[] = [];
  const walk = (node: ChatWorkspaceTreeNode, depth: number): void => {
    if (lines.length >= MAX_TREE_ENTRIES || depth > MAX_TREE_DEPTH) return;
    lines.push(`${"  ".repeat(depth)}${node.type === "directory" ? `${node.name}/` : node.name}`);
    if (node.children) {
      for (const child of node.children) {
        walk(child, depth + 1);
      }
    }
  };
  walk(root, 0);
  if (lines.length === 0) return "";
  return `## Workspace structure\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`;
};

const renderFilesInContext = async (
  files: ChatFileInContext[] | undefined,
  workspaceRoot: string,
): Promise<string> => {
  if (!files || files.length === 0) return "";

  const safeFiles = files.slice(0, MAX_CONTEXT_FILES);
  const overflowNote =
    files.length > MAX_CONTEXT_FILES
      ? `\n_Only the first ${MAX_CONTEXT_FILES} files in context are included for prompt budget safety._\n`
      : "";

  const sections = await Promise.all(
    safeFiles.map(async (file) => {
      const label = file.name || file.path || "unknown file";
      const header = `### File: ${label}${file.path ? `\n**Path:** \`${file.path}\`` : ""}`;

      if (file.content !== undefined) {
        return `${header}\n\`\`\`\n${truncateText(file.content, MAX_INLINE_FILE_CONTENT_CHARS)}\n\`\`\``;
      }
      if (file.skippedReason) {
        return `${header}\n*Skipped inline file: ${file.skippedReason}*`;
      }
      if (file.error) {
        return `${header}\n*Error reading file: ${file.error}*`;
      }
      if (!file.path) {
        return `${header}\n*Content not available*`;
      }

      try {
        const resolvedPath = path.isAbsolute(file.path)
          ? file.path
          : path.join(workspaceRoot, file.path);
        const content = await fs.readFile(resolvedPath, "utf8");
        return `${header}\n\`\`\`\n${truncateText(content, MAX_INLINE_FILE_CONTENT_CHARS)}\n\`\`\``;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return `${header}\n*Error reading file: ${message}*`;
      }
    }),
  );

  return `## Files in context\n${overflowNote}\n${sections.join("\n\n")}\n`;
};

const renderToolResults = (
  toolResults: Array<Record<string, unknown>> | undefined,
): string => {
  if (!toolResults || toolResults.length === 0) return "";
  const serialized = toolResults
    .map((tr) => {
      const toolName = (tr.tool as string) || (tr.name as string) || "unknown_tool";
      return `Tool: ${toolName}\nResult: ${JSON.stringify(tr.result ?? {}, null, 2)}`;
    })
    .join("\n\n");
  return `## Tool execution results\n\n${serialized}\n`;
};

/**
 * Builds the full prompt text to send via `IrisClient.prompt()`.
 */
export const buildChatPrompt = async (
  options: BuildChatPromptOptions,
): Promise<string> => {
  const sections = [
    renderConversationHistory(options.conversationHistory),
    renderContextSummary(options.contextSummary),
    renderWorkspaceStructure(options.workspaceStructure),
    await renderFilesInContext(options.filesInContext, options.workspaceRoot),
    renderToolResults(options.toolResults),
  ].filter((section) => section.trim().length > 0);

  const contextBlock = sections.join("\n");
  return contextBlock
    ? `${contextBlock}\n## Current request\n\n${options.message}`
    : options.message;
};
