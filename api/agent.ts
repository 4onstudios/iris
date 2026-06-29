import express from "express";
import type { Request, Response, NextFunction } from "express";
import os from "os";
import { createCodingAgent, buildSkillsBlock, getSkillsList } from "../src/agent/index";
import fs from "fs/promises";
import path from "path";
import { truncateEnvironmentResponse } from "../src/agent/utils/agentUtils";
import {
  getEnvironmentSnapshot,
  formatSnapshotAsMarkdown,
} from "../src/agent/utils/environmentSnapshot";
import { coreLsp } from "../src/library/lsp/coreLsp";
import {
  sanitizeMcpServers,
  toStableMcpFingerprint,
  type McpServerConfig,
} from "../src/library/mcpSettings";
import { executeMcpToolByKey, listMcpServerTools } from "../src/agent/tools/mcpTools";
import { 
  initializeLanguageModelTools,
  getAvailableTools,
} from "../src/agent/tools/languageModelToolsIntegration";
import { executeCommand } from "../src/agent/tools/executeCommand";
import {
  normalizeToolLifecycle,
  type PendingToolCall,
} from "../src/agent/utils/toolLifecycle";
import { serializeToolResultsForContinuation } from "../src/containers/chatbot/toolResultSerialization";
import { AgentRegistry, type AgentDescriptor } from "../src/agent/host";

const router = express.Router();

type ChatRole = "user" | "assistant" | "system" | "tool";

type ConversationMessage = {
  role: ChatRole;
  content: string;
  continuationType?: "tool_results";
};

type ContextSummaryItem = {
  id: string;
  preview: string;
};

type ContextFile = {
  id?: string;
  name: string;
  path: string;
  content?: string;
  skippedReason?: string;
  error?: string;
};

type WorkspaceTreeNode = {
  name: string;
  type: "directory" | "folder" | "file";
  path?: string;
  children?: WorkspaceTreeNode[];
};

type AgentChatRequestBody = {
  message?: string;
  conversationHistory?: ConversationMessage[];
  toolResults?: Array<{
    name?: string;
    tool?: string;
    args?: Record<string, unknown>;
    result?: unknown;
    status?: string;
  }>;
  modelId?: string;
  filesInContext?: ContextFile[];
  workspaceRoot?: string;
  workspaceStructure?: WorkspaceTreeNode;
  isTauri?: boolean;
  contextSummary?: ContextSummaryItem[];
  maxSteps?: number;
  maxOutputTokens?: number;
  enabledSkills?: string[];
  enableSlashCommands?: boolean;
  approvalMode?: "Default Approvals" | "Bypass Approvals" | "Autopilot (Preview)";
  preferredAgentId?: string;
  mcpServers?: unknown;
  stream?: boolean;
};

type CommandConfirmationRequestBody = {
  confirmationId?: string;
  approved?: boolean;
  toolArgs?: Record<string, unknown>;
  workspaceRoot?: string;
};

type McpCallRequestBody = {
  toolName?: string;
  args?: Record<string, unknown>;
  workspaceRoot?: string;
  mcpServers?: unknown;
};

type ReadFileRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
};

type SemanticTokensRequestBody = {
  code?: string;
  language?: string;
  filePath?: string;
  workspaceRoot?: string;
  previousResultId?: string;
};

type LspDocumentRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  text?: string;
};

type LspDiagnosticsRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  languageId?: string;
};

type LspCodeActionsRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  startLine?: number;
  startCharacter?: number;
  endLine?: number;
  endCharacter?: number;
  context?: {
    diagnostics?: unknown[];
    only?: string[];
    triggerKind?: number;
  };
};

type LspRenameRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  line?: number;
  character?: number;
  newName?: string;
};

type LspFormatRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  options?: {
    tabSize?: number;
    insertSpaces?: boolean;
    trimTrailingWhitespace?: boolean;
    insertFinalNewline?: boolean;
    trimFinalNewlines?: boolean;
  };
};

type LspRangeFormatRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  startLine?: number;
  startCharacter?: number;
  endLine?: number;
  endCharacter?: number;
  options?: {
    tabSize?: number;
    insertSpaces?: boolean;
    trimTrailingWhitespace?: boolean;
    insertFinalNewline?: boolean;
    trimFinalNewlines?: boolean;
  };
};

type LspOnTypeFormatRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  line?: number;
  character?: number;
  ch?: string;
  options?: {
    tabSize?: number;
    insertSpaces?: boolean;
    trimTrailingWhitespace?: boolean;
    insertFinalNewline?: boolean;
    trimFinalNewlines?: boolean;
  };
};

type LspWorkspaceSymbolsRequestBody = {
  workspaceRoot?: string;
  query?: string;
  languageId?: string;
};

type LspSignatureHelpRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  line?: number;
  character?: number;
};

type LspConfigRequestBody = {
  workspaceRoot?: string;
  settings?: Record<string, unknown>;
};

type LspWatchedFilesRequestBody = {
  workspaceRoot?: string;
  changes?: Array<{
    filePath?: string;
    type?: 1 | 2 | 3;
  }>;
};

type LspFileCreateDeleteRequestBody = {
  workspaceRoot?: string;
  filePaths?: string[];
};

type LspFileRenameRequestBody = {
  workspaceRoot?: string;
  files?: Array<{
    oldFilePath?: string;
    newFilePath?: string;
  }>;
};

type LspRangeRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  startLine?: number;
  startCharacter?: number;
  endLine?: number;
  endCharacter?: number;
};

type LspInlineValuesRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  startLine?: number;
  startCharacter?: number;
  endLine?: number;
  endCharacter?: number;
  frameId?: number;
  stoppedStartLine?: number;
  stoppedStartCharacter?: number;
  stoppedEndLine?: number;
  stoppedEndCharacter?: number;
};

type LspCallHierarchyItemRequestBody = {
  workspaceRoot?: string;
  item?: Record<string, unknown>;
};

type LspExecuteCommandRequestBody = {
  workspaceRoot?: string;
  command?: string;
  args?: unknown[];
  languageId?: string;
  filePath?: string;
};

type LspColorPresentationRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  color?: unknown;
  startLine?: number;
  startCharacter?: number;
  endLine?: number;
  endCharacter?: number;
};

type LspResolveRequestBody = {
  workspaceRoot?: string;
  languageId?: string;
  filePath?: string;
  item?: Record<string, unknown>;
};

type LspInlineCompletionRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  line?: number;
  character?: number;
  context?: Record<string, unknown>;
};

type LspWorkspaceFoldersRequestBody = {
  workspaceRoot?: string;
  added?: Array<{ uri?: string; name?: string }>;
  removed?: Array<{ uri?: string; name?: string }>;
};

type LspWillSaveRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  reason?: number;
};

type LspWillSaveWaitUntilRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  reason?: number;
};

type LspSemanticTokensFullRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  previousResultId?: string;
};

type AgentStepContentItem = {
  type?: string;
  toolName?: string;
  toolCallId?: string;
  args?: Record<string, unknown>;
  input?: Record<string, unknown>;
  suspendPayload?: Record<string, unknown>;
  result?: unknown;
  output?: unknown;
  content?: unknown;
  data?: unknown;
};

type AgentToolCall = {
  toolName?: string;
  args?: Record<string, unknown>;
  result?: unknown;
};

type AgentStep = {
  content?: AgentStepContentItem[];
  toolCalls?: AgentToolCall[];
};

type AgentGenerateResult = {
  text?: string;
  steps?: AgentStep[];
  toolCalls?: AgentToolCall[];
};

type GeneratedAgent = {
  // eslint-disable-next-line no-unused-vars
  generate: (...args: [string, (Record<string, unknown> | undefined)?]) => Promise<AgentGenerateResult>;
};

type ExecutedToolResult = {
  name: string;
  args: Record<string, unknown>;
  result: any;
  toolCallId?: string;
};

type SuspendedToolCall = {
  name: string;
  toolCallId?: string;
  suspendPayload?: Record<string, unknown>;
};

type ToolExecutionStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"
  | "pending_confirmation"
  | "unknown";

type ValidationFailure = {
  phase: "lint" | "test";
  command?: string;
  error?: string;
  stdout?: string;
  stderr?: string;
};

type ToolExecutionFailure = {
  toolName: string;
  args?: Record<string, unknown>;
  error?: string;
  status: ToolExecutionStatus;
};

type ModelExecutionProfile = {
  generateRetryAttempts: number;
  reflectionMaxAttempts: number;
  reflectionRetryAttempts: number;
  reflectionMaxSteps: number;
  maxStepsCapDesktop: number;
  maxStepsCapWeb: number;
  // Upper bound on completion tokens per model call. Leaving this unset makes
  // providers (e.g. OpenRouter) default to the model's maximum context, which
  // can exceed a low credit budget and trigger 402 errors.
  maxOutputTokens: number;
};

type GitSafetyMetadata = {
  enabled: boolean;
  gitDetected: boolean;
  policyMode: "off" | "suggest" | "enforce";
  undoHint?: string;
  checkpointHint?: string;
};

type McpDiscoverySummary = {
  name: string;
  command: string;
  toolNames: string[];
  error?: string;
};

type RemoteChatSessionBody = {
  id?: string;
  title?: string;
  createdAt?: number;
  updatedAt?: number;
  messages?: Record<string, unknown>[];
};

// Cache environment snapshots per workspace to avoid regenerating
const envSnapshotCache = new Map<string, Awaited<ReturnType<typeof getEnvironmentSnapshot>>>();

// Cache agent instances keyed by "modelId:workspacePath" to avoid repeating
// workspace.init on every request.  Keyed by "modelId:workspacePath" only —
// enabled-skill filtering is applied per-request (injected into contextInfo)
// so it never inflates the key space.
//
// ── Cache contract ────────────────────────────────────────────────────────────
// A cached agent MUST be safe to reuse across distinct requests that share the
// same (modelId, workspacePath) tuple.  This means:
//
//  SAFE to capture at construction time (part of the key or truly static):
//    • modelId          – part of the cache key
//    • workspacePath    – part of the cache key; baked into tool path-resolvers
//    • Mastra Workspace instance (LocalFilesystem + BM25 index)
//    • Wrapped tool implementations (path already resolved via closure)
//    • Static system-prompt instructions
//
//  MUST NOT be captured at construction time (varies per-request/per-user):
//    • Enabled-skills list  → inject via contextInfo prefix
//    • Auth tokens / API keys → read from env at request time, not constructor
//    • Per-session or per-user identity
//    • Anything derived from the HTTP request (headers, body, caller context)
//
// If future code needs to vary any of the "MUST NOT" items, inject it through
// the `contextInfo` argument of agent.generate() rather than expanding the
// constructor or the cache key.
// ─────────────────────────────────────────────────────────────────────────────
const AGENT_CACHE_MAX_SIZE = 50;
const MAX_INLINE_FILE_CONTENT_CHARS = 12000;
const MAX_CONTEXT_INFO_CHARS = 140000;
const MAX_PROMPT_CHARS = 220000;
const MAX_CONVERSATION_MESSAGES = 24;
const MAX_CONVERSATION_MESSAGE_CHARS = 12000;
const agentCache = new Map<string, GeneratedAgent>();

const IRIS_DEFAULT_AGENT_DESCRIPTOR: AgentDescriptor = {
  id: "iris",
  name: "Iris",
  version: "1.0.0",
  source: "builtin",
  description: "Default built-in Iris coding agent runtime",
  capabilities: {
    tool_calling: true,
    streaming: true,
    approval_flow: true,
    workspace_search: true,
    filesystem: true,
    lsp: true,
    mcp: true,
  },
};

const isTruthy = (value: string | undefined): boolean => {
  if (!value) {
    return false;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
};

const getExternalAgentDescriptor = (): AgentDescriptor => {
  const configuredId = process.env.IRIS_AGENT_EXTERNAL_AGENT_ID?.trim();
  const configuredName = process.env.IRIS_AGENT_EXTERNAL_AGENT_NAME?.trim();
  const id = configuredId && configuredId.length > 0 ? configuredId : "external-agent";

  return {
    id,
    name: configuredName && configuredName.length > 0 ? configuredName : "External Agent (Shim)",
    version: "0.1.0",
    source: "external",
    description: "Feature-flagged external agent registration hook for non-ACP startup path.",
    capabilities: {
      tool_calling: true,
      streaming: true,
      approval_flow: true,
      workspace_search: true,
      filesystem: true,
      lsp: true,
      mcp: true,
    },
    tags: ["feature-flag", "external", "shim"],
  };
};
const REMOTE_CHAT_SESSIONS_DIR = path.join(os.homedir(), ".iris", "chat-sessions");

const EDIT_TOOL_NAMES = new Set(["writeFile", "editFile", "applyDiff"]);

const isSafeSessionId = (sessionId: string) =>
  /^[A-Za-z0-9._:-]+$/.test(sessionId);

const getRemoteChatSessionPath = (sessionId: string) =>
  path.join(REMOTE_CHAT_SESSIONS_DIR, `${sessionId}.json`);

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const truncateText = (value: string, maxChars: number): string => {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(0, maxChars - 31))}\n\n[truncated: prompt budget exceeded]`;
};

const truncateMiddle = (value: string, maxChars: number): string => {
  if (value.length <= maxChars) return value;
  const marker = "\n\n[truncated middle content for prompt budget]\n\n";
  if (maxChars <= marker.length + 2) {
    return truncateText(value, maxChars);
  }

  const remaining = maxChars - marker.length;
  const head = Math.floor(remaining * 0.7);
  const tail = remaining - head;
  return `${value.slice(0, head)}${marker}${value.slice(Math.max(0, value.length - tail))}`;
};

const budgetConversationHistory = (
  history?: ConversationMessage[],
): ConversationMessage[] => {
  if (!history || history.length === 0) return [];

  return history
    .slice(-MAX_CONVERSATION_MESSAGES)
    .map((message) => ({
      ...message,
      content: truncateText(message.content || "", MAX_CONVERSATION_MESSAGE_CHARS),
    }));
};

const isToolResultsContinuationMessage = (
  message: ConversationMessage | undefined,
): boolean => {
  if (!message || message.role !== "user") {
    return false;
  }

  return message.continuationType === "tool_results";
};

const isRetryableModelError = (error: unknown): boolean => {
  const err = error as {
    isRetryable?: boolean;
    statusCode?: number;
    data?: { error?: { code?: string; type?: string } };
  };

  if (err?.isRetryable) return true;

  const statusCode = err?.statusCode;
  const code = err?.data?.error?.code;
  const type = err?.data?.error?.type;

  return Boolean(
    (typeof statusCode === "number" && statusCode >= 500) ||
      code === "server_error" ||
      type === "server_error",
  );
};

type ParsedSlashCommand = {
  name: string;
  shellCommand: string;
};

type SlashCommandMetadata = {
  name: string;
  description: string;
  executeImmediately: boolean;
  kind: "builtin" | "shell";
  aliases?: string[];
};

const REGISTERED_SLASH_COMMANDS: SlashCommandMetadata[] = [
  {
    name: "help",
    description: "Show available slash commands.",
    executeImmediately: true,
    kind: "builtin",
  },
  {
    name: "compact",
    description:
      "Summarize recent conversation context into a compact digest.",
    executeImmediately: true,
    kind: "builtin",
  },
  {
    name: "run",
    description: "Run a shell command. Example: /run npm test",
    executeImmediately: false,
    kind: "shell",
    aliases: ["sh", "shell"],
  },
];

type SlashCommandDescriptor = {
  name: string;
  description: string;
  executeImmediately: boolean;
  kind: "builtin" | "shell";
  aliases: string[];
};

const getSlashCommandDescriptors = (): SlashCommandDescriptor[] =>
  REGISTERED_SLASH_COMMANDS.map((command) => ({
    name: command.name,
    description: command.description,
    executeImmediately: command.executeImmediately,
    kind: command.kind,
    aliases: command.aliases || [],
  }));

const parseSlashCommandRequest = (input?: string): ParsedSlashCommand | null => {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return null;
  if (trimmed.startsWith("//")) return null;

  const rawCommand = trimmed.slice(1).trim();
  if (!rawCommand) return null;

  const [commandName, ...argParts] = rawCommand.split(/\s+/);
  const name = (commandName || "").trim().toLowerCase();
  const args = argParts.join(" ").trim();

  if (!name) return null;

  const resolvedCommand = getRegisteredSlashCommand(name);
  const shellCommand = resolvedCommand?.kind === "shell" ? args : rawCommand;
  return {
    name,
    shellCommand,
  };
};

const getRegisteredSlashCommand = (name: string) =>
  REGISTERED_SLASH_COMMANDS.find(
    (command) =>
      command.name === name ||
      Boolean(command.aliases?.includes(name)),
  );

const isSlashCommandsFeatureEnabled = (): boolean => {
  const raw = process.env.IRIS_ENABLE_SLASH_COMMANDS;
  return raw === undefined
    ? true
    : !["0", "false", "off", "no"].includes(raw.trim().toLowerCase());
};

const formatSlashCommandsHelp = () => {
  const lines = ["Available slash commands:"];
  for (const command of REGISTERED_SLASH_COMMANDS) {
    const aliasSuffix =
      command.aliases && command.aliases.length > 0
        ? ` (aliases: ${command.aliases.map((alias) => `/${alias}`).join(", ")})`
        : "";
    lines.push(`- /${command.name}${aliasSuffix}: ${command.description}`);
  }
  return lines.join("\n");
};

const buildCompactDigest = (
  conversationHistory?: ConversationMessage[],
  contextSummary?: ContextSummaryItem[],
) => {
  const recentMessages = (conversationHistory || [])
    .filter((message) => message?.content)
    .slice(-8);
  const recentUserMessages = recentMessages
    .filter((message) => message.role === "user")
    .slice(-3)
    .map((message) => message.content.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((text) => (text.length > 140 ? `${text.slice(0, 137)}...` : text));
  const contextItems = (contextSummary || [])
    .slice(-5)
    .map((item) => item.preview.trim())
    .filter(Boolean)
    .map((text) => (text.length > 120 ? `${text.slice(0, 117)}...` : text));

  const lines = [
    "Conversation compact digest:",
    `- Recent messages: ${recentMessages.length}`,
    `- Context snippets: ${contextItems.length}`,
  ];

  if (recentUserMessages.length > 0) {
    lines.push("- Recent user intents:");
    for (const message of recentUserMessages) {
      lines.push(`  - ${message}`);
    }
  }

  if (contextItems.length > 0) {
    lines.push("- Context summary excerpts:");
    for (const item of contextItems) {
      lines.push(`  - ${item}`);
    }
  }

  if (recentUserMessages.length === 0 && contextItems.length === 0) {
    lines.push("- No prior conversation context is available yet.");
  }

  return lines.join("\n");
};

const serializeToolResultsForConversation = (
  toolResults?: AgentChatRequestBody["toolResults"],
): string | null => {
  if (!Array.isArray(toolResults) || toolResults.length === 0) {
    return null;
  }

  const body = serializeToolResultsForContinuation(toolResults, "unknown_tool");

  return `Tool execution results:\n\n${body}`;
};

const executeRegisteredSlashCommand = ({
  parsedCommand,
  conversationHistory,
  contextSummary,
}: {
  parsedCommand: ParsedSlashCommand;
  conversationHistory?: ConversationMessage[];
  contextSummary?: ContextSummaryItem[];
}) => {
  const command = getRegisteredSlashCommand(parsedCommand.name);
  if (!command || command.kind !== "builtin") {
    return null;
  }

  if (command.name === "help") {
    return {
      success: true,
      response: formatSlashCommandsHelp(),
      toolCalls: [],
      executedToolResults: [],
    };
  }

  if (command.name === "compact") {
    return {
      success: true,
      response: buildCompactDigest(conversationHistory, contextSummary),
      toolCalls: [],
      executedToolResults: [],
    };
  }

  return null;
};

const isSlashCommandExecutionAllowed = (
  req: Request,
  isTauri: boolean | undefined,
  enableSlashCommands: boolean,
): boolean => {
  if (!enableSlashCommands) return false;
  if (!isSlashCommandsFeatureEnabled()) return false;
  return Boolean(isTauri && hasDesktopAuth(req));
};

router.get("/slash-commands", (req: Request, res: Response) => {
  const enableSlashCommandsRaw = String(req.query.enableSlashCommands || "true");
  const clientEnabled = !["0", "false", "off", "no"].includes(
    enableSlashCommandsRaw.trim().toLowerCase(),
  );

  if (!clientEnabled || !isSlashCommandsFeatureEnabled()) {
    return res.json({
      success: true,
      enabled: false,
      commands: [],
    });
  }

  return res.json({
    success: true,
    enabled: true,
    commands: getSlashCommandDescriptors(),
  });
});

const generateWithRetry = async (
  agent: GeneratedAgent,
  prompt: string,
  generateOptions: Record<string, unknown>,
  maxAttempts = 3,
): Promise<AgentGenerateResult> => {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await agent.generate(prompt, generateOptions);
    } catch (error) {
      lastError = error;
      const shouldRetry = isRetryableModelError(error) && attempt < maxAttempts;

      if (!shouldRetry) {
        throw error;
      }

      const backoffMs = 600 * 2 ** (attempt - 1);
      console.warn(
        `[agent] transient model error (attempt ${attempt}/${maxAttempts}); retrying in ${backoffMs}ms`,
      );
      await sleep(backoffMs);
    }
  }

  throw lastError;
};

async function getOrCreateAgent(
  modelId: string,
  workspacePath: string,
  mcpServers: McpServerConfig[] = [],
  preferredAgentId?: string,
) {
  // Initialize Language Model Tools system with MCP servers
  try {
    await initializeLanguageModelTools(mcpServers, workspacePath);
    console.log("✅ Language Model Tools initialized");
  } catch (error) {
    console.warn("⚠️ Failed to initialize Language Model Tools:", error);
  }

  if (mcpServers.length > 0) {
    return (await createCodingAgent(modelId, workspacePath, {
      mcpServers,
    })) as GeneratedAgent;
  }

  const mcpFingerprint = toStableMcpFingerprint(mcpServers);
  const normalizedPreferredAgentId = preferredAgentId?.trim() || "";
  const key = `${modelId}:${workspacePath}:${mcpFingerprint}:${normalizedPreferredAgentId}`;
  if (agentCache.has(key)) {
    // Move to end to mark as recently used (LRU semantics via Map insertion order).
    const existing = agentCache.get(key)!;
    agentCache.delete(key);
    agentCache.set(key, existing);
    return existing;
  }
  const registry = new AgentRegistry<GeneratedAgent>();
  registry.registerBuiltin(
    IRIS_DEFAULT_AGENT_DESCRIPTOR,
    () =>
      createCodingAgent(modelId, workspacePath, {
        mcpServers,
      }) as Promise<GeneratedAgent>,
    { asDefault: true },
  );

  if (isTruthy(process.env.IRIS_AGENT_ENABLE_EXTERNAL_AGENT_SHIM)) {
    const externalDescriptor = getExternalAgentDescriptor();
    registry.registerExternal(
      externalDescriptor,
      () =>
        createCodingAgent(modelId, workspacePath, {
          mcpServers,
        }) as Promise<GeneratedAgent>,
    );
  }

  const agent = await registry.createRuntime(normalizedPreferredAgentId || undefined);
  if (agentCache.size >= AGENT_CACHE_MAX_SIZE) {
    // Evict the least-recently-used entry (first key in insertion order).
    const firstKey = agentCache.keys().next().value;
    if (firstKey !== undefined) {
      agentCache.delete(firstKey);
    }
  }
  agentCache.set(key, agent);
  return agent;
}

const inspectMcpServersForChat = async (
  servers: McpServerConfig[],
  workspacePath: string,
): Promise<McpDiscoverySummary[]> => {
  const summaries: McpDiscoverySummary[] = [];

  for (const server of servers) {
    try {
      const tools = await listMcpServerTools(server, workspacePath);
      summaries.push({
        name: server.name,
        command: server.command,
        toolNames: tools.map((tool) => tool.name),
      });
    } catch (error) {
      const err = error as Error;
      summaries.push({
        name: server.name,
        command: server.command,
        toolNames: [],
        error: err.message || "Failed to inspect MCP server",
      });
    }
  }

  return summaries;
};

const formatMcpContext = (summaries: McpDiscoverySummary[]): string => {
  if (summaries.length === 0) return "";

  const lines = ["", "**MCP SERVER STATUS:**"];

  for (const summary of summaries) {
    if (summary.error) {
      lines.push(
        `- **${summary.name}** (${summary.command}): unavailable - ${summary.error}`,
      );
      continue;
    }

    if (summary.toolNames.length === 0) {
      lines.push(`- **${summary.name}** (${summary.command}): connected but exposed no tools`);
      continue;
    }

    lines.push(
      `- **${summary.name}** (${summary.command}): ${summary.toolNames.length} tool(s) available - ${summary.toolNames.join(", ")}`,
    );
  }

  lines.push(
    "- If the user asks why an MCP action failed, explain using the status above before suggesting a retry.",
  );

  return lines.join("\n");
};

const resolveToolExecutionStatus = (result: unknown): ToolExecutionStatus => {
  if (!result || typeof result !== "object") {
    return "unknown";
  }

  const directStatus = (result as { status?: unknown }).status;
  const nestedStatus = (result as { value?: { status?: unknown } }).value?.status;
  const rawStatus =
    typeof directStatus === "string"
      ? directStatus.toLowerCase()
      : typeof nestedStatus === "string"
        ? nestedStatus.toLowerCase()
        : null;

  if (rawStatus === "pending_confirmation") {
    return "pending_confirmation";
  }
  if (rawStatus && ["pending", "queued", "started"].includes(rawStatus)) {
    return "pending";
  }
  if (rawStatus && ["in_progress", "running"].includes(rawStatus)) {
    return "in_progress";
  }
  if (rawStatus && ["completed", "success"].includes(rawStatus)) {
    return "completed";
  }
  if (rawStatus && ["failed", "error", "rejected"].includes(rawStatus)) {
    return "failed";
  }

  const nestedValue = (result as { value?: unknown }).value;
  const hasErrorFlag =
    (result as { is_error?: unknown }).is_error === true ||
    (nestedValue &&
      typeof nestedValue === "object" &&
      (nestedValue as { is_error?: unknown }).is_error === true);
  if (hasErrorFlag) return "failed";

  const successFlag =
    (result as { success?: unknown }).success ??
    (nestedValue &&
      typeof nestedValue === "object" &&
      (nestedValue as { success?: unknown }).success);
  if (successFlag === true) return "completed";
  if (successFlag === false) return "failed";

  const hasErrorMessage = Boolean(
    (result as { error?: unknown }).error ||
      (nestedValue &&
        typeof nestedValue === "object" &&
        (nestedValue as { error?: unknown }).error),
  );
  if (hasErrorMessage) return "failed";

  return "completed";
};

const getToolResultPayload = (result: unknown): Record<string, unknown> | null => {
  if (!result || typeof result !== "object") {
    return null;
  }

  const direct = result as Record<string, unknown>;
  const nestedValue = direct.value;
  if (nestedValue && typeof nestedValue === "object") {
    return nestedValue as Record<string, unknown>;
  }

  return direct;
};

const extractValidationFailures = (
  executedToolResults: Array<{ result: unknown }>,
): ValidationFailure[] => {
  const failures: ValidationFailure[] = [];

  for (const toolResult of executedToolResults) {
    const payload = getToolResultPayload(toolResult.result);
    if (!payload) continue;

    const validation = payload.validation;
    if (!validation || typeof validation !== "object") continue;

    for (const phase of ["lint", "test"] as const) {
      const phaseResult = (validation as Record<string, unknown>)[phase];
      if (!phaseResult || typeof phaseResult !== "object") continue;

      const record = phaseResult as Record<string, unknown>;
      if (record.enabled !== true || record.success !== false) continue;

      failures.push({
        phase,
        command: typeof record.command === "string" ? record.command : undefined,
        error: typeof record.error === "string" ? record.error : undefined,
        stdout: typeof record.stdout === "string" ? record.stdout : undefined,
        stderr: typeof record.stderr === "string" ? record.stderr : undefined,
      });
    }
  }

  return failures;
};

const isAutoFixValidationEnabled = (): boolean => {
  const raw = process.env.IRIS_AGENT_AUTO_FIX_VALIDATION;
  if (!raw) return true;

  const normalized = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return true;
};

const asPositiveInt = (
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number => {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
};

const getModelExecutionProfile = (modelId: string): ModelExecutionProfile => {
  const normalized = modelId.toLowerCase();

  const baseProfile: ModelExecutionProfile = {
    generateRetryAttempts: 3,
    reflectionMaxAttempts: 2,
    reflectionRetryAttempts: 2,
    reflectionMaxSteps: 8,
    maxStepsCapDesktop: 25,
    maxStepsCapWeb: 3,
    maxOutputTokens: 8192,
  };

  if (normalized.includes("gpt-5") || normalized.includes("o3") || normalized.includes("o4")) {
    baseProfile.reflectionMaxAttempts = 3;
    baseProfile.reflectionMaxSteps = 10;
  } else if (normalized.includes("claude")) {
    baseProfile.reflectionMaxAttempts = 2;
    baseProfile.reflectionMaxSteps = 8;
  } else if (normalized.includes("gemini")) {
    baseProfile.reflectionMaxAttempts = 2;
    baseProfile.reflectionMaxSteps = 7;
  }

  baseProfile.generateRetryAttempts = asPositiveInt(
    process.env.IRIS_AGENT_MODEL_RETRY_ATTEMPTS,
    baseProfile.generateRetryAttempts,
    1,
    5,
  );
  baseProfile.reflectionMaxAttempts = asPositiveInt(
    process.env.IRIS_AGENT_REFLECTION_MAX,
    baseProfile.reflectionMaxAttempts,
    1,
    4,
  );
  baseProfile.reflectionRetryAttempts = asPositiveInt(
    process.env.IRIS_AGENT_REFLECTION_RETRY_ATTEMPTS,
    baseProfile.reflectionRetryAttempts,
    1,
    4,
  );
  baseProfile.reflectionMaxSteps = asPositiveInt(
    process.env.IRIS_AGENT_REFLECTION_MAX_STEPS,
    baseProfile.reflectionMaxSteps,
    1,
    20,
  );
  baseProfile.maxOutputTokens = asPositiveInt(
    process.env.IRIS_AGENT_MAX_OUTPUT_TOKENS,
    baseProfile.maxOutputTokens,
    256,
    65536,
  );

  return baseProfile;
};

const extractToolExecutionFailures = (
  executedToolResults: Array<{ name: string; args: Record<string, unknown>; result: unknown; status: ToolExecutionStatus }>,
): ToolExecutionFailure[] => {
  const failures: ToolExecutionFailure[] = [];

  for (const toolResult of executedToolResults) {
    if (toolResult.status !== "failed") continue;

    const payload = getToolResultPayload(toolResult.result) || {};
    const error =
      typeof payload.error === "string"
        ? payload.error
        : typeof (toolResult.result as { error?: unknown })?.error === "string"
          ? ((toolResult.result as { error?: string }).error || "")
          : undefined;

    failures.push({
      toolName: toolResult.name,
      args: toolResult.args,
      error,
      status: toolResult.status,
    });
  }

  return failures;
};

const resolveGitSafetyMode = (): "off" | "suggest" | "enforce" => {
  const raw = (process.env.IRIS_AGENT_GIT_SAFETY_MODE || "suggest").trim().toLowerCase();
  if (raw === "off") return "off";
  if (raw === "enforce") return "enforce";
  return "suggest";
};

const detectGitRepo = async (workspacePath: string): Promise<boolean> => {
  try {
    await fs.access(path.join(workspacePath, ".git"));
    return true;
  } catch {
    return false;
  }
};

const hasSuccessfulEditExecution = (
  executedToolResults: Array<{ name: string; status: ToolExecutionStatus }>,
): boolean => executedToolResults.some((result) => EDIT_TOOL_NAMES.has(result.name) && result.status === "completed");

/**
 * Format directory tree for display
 */
function formatDirectoryTree(
  tree: WorkspaceTreeNode | undefined,
  prefix = "",
  isLast = true,
): string {
  if (!tree) return "";

  let result = "";
  const connector = isLast ? "└── " : "├── ";
  const extension = isLast ? "    " : "│   ";

  result += prefix + connector + tree.name;
  if (tree.type === "directory") {
    result += "/";
  }
  result += "\n";

  if (tree.children && tree.children.length > 0) {
    // Sort: directories first, then files
    const sorted = [...tree.children].sort((a, b) => {
      if (a.type === b.type) return a.name.localeCompare(b.name);
      return a.type === "directory" ? -1 : 1;
    });

    sorted.forEach((child, index) => {
      const childIsLast = index === sorted.length - 1;
      result += formatDirectoryTree(child, prefix + extension, childIsLast);
    });
  }

  return result;
}

// POST /api/agent/chat - Send a message to the agent
router.post("/chat", async (req: Request<{}, {}, AgentChatRequestBody>, res: Response) => {
  console.log("🔍 === REQUEST RECEIVED ===");
  console.log("Body keys:", Object.keys(req.body));
  console.log("Message:", req.body.message?.substring(0, 100));
  console.log("FilesInContext:", req.body.filesInContext);

  // Set longer timeout for this specific route (5 minutes)
  req.setTimeout(5 * 60 * 1000);
  res.setTimeout(5 * 60 * 1000);

  try {
    const {
      message,
      conversationHistory,
      toolResults,
      modelId = "gpt-4o",
      filesInContext,
      workspaceRoot,
      workspaceStructure,
      isTauri,
      contextSummary, // Accumulated context from previous interactions
      enabledSkills,
      enableSlashCommands = true,
      approvalMode,
      preferredAgentId,
      mcpServers: rawMcpServers,
    } = req.body;

    if (isTauri && approvalMode && approvalMode !== "Default Approvals") {
      return res.status(400).json({
        success: false,
        error:
          "Invalid approval mode for Tauri: only 'Default Approvals' is allowed",
        toolCalls: [],
        executedToolResults: [],
      });
    }

    const requestedMcpServers = sanitizeMcpServers(rawMcpServers);
    const allowMcp = Boolean(isTauri && hasDesktopAuth(req));
    const mcpServers = allowMcp ? requestedMcpServers : [];

    if (!allowMcp && requestedMcpServers.length > 0) {
      console.warn("[mcp] Ignoring MCP servers without desktop auth");
    }

    console.log("📨 Request:", {
      messageLength: message?.length,
      hasHistory: !!conversationHistory,
      historyLength: conversationHistory?.length || 0,
      hasToolResults: Array.isArray(toolResults) && toolResults.length > 0,
      isTauri,
    });

    // Build messages array with optional structured tool-result continuation.
    let messages = Array.isArray(conversationHistory) ? [...conversationHistory] : [];

    if (messages.length === 0 && typeof message === "string" && message.length > 0) {
      messages.push({ role: "user", content: message });
    }

    const toolResultsContinuationMessage =
      serializeToolResultsForConversation(toolResults);
    if (toolResultsContinuationMessage) {
      messages.push({
        role: "user",
        content: toolResultsContinuationMessage,
        continuationType: "tool_results",
      });
    }

    // If Tauri mode, add note about tool execution
    if (isTauri) {
      console.log("🖥️ Tauri mode - tools will be executed in frontend");
    }

    if (messages.length === 0) {
      return res.status(400).json({ error: "Message is required" });
    }

    const effectiveMessage =
      typeof message === "string" && message.length > 0
        ? message
        : messages[messages.length - 1]?.content || "";

    // Use provided workspace root or default to current directory
    const workspacePath = workspaceRoot || process.cwd();
    const modelProfile = getModelExecutionProfile(modelId);
    const gitSafetyMode = resolveGitSafetyMode();
    const gitDetected = await detectGitRepo(workspacePath);

    const parsedSlashCommand = parseSlashCommandRequest(effectiveMessage);
    if (parsedSlashCommand) {
      if (!enableSlashCommands) {
        // User disabled slash command execution in settings; treat this as normal chat input.
      } else if (!isSlashCommandExecutionAllowed(req, isTauri, enableSlashCommands)) {
        return res.status(403).json({
          success: false,
          error:
            "Slash command execution is disabled or not allowed in this context",
          toolCalls: [],
          executedToolResults: [],
        });
      } else {
        const builtInSlashResult = executeRegisteredSlashCommand({
          parsedCommand: parsedSlashCommand,
          conversationHistory,
          contextSummary,
        });

        if (builtInSlashResult) {
          return res.json(builtInSlashResult);
        }

        const slashCommand = parsedSlashCommand.shellCommand;
        if (!slashCommand) {
          return res.status(400).json({
            success: false,
            error:
              `Slash command '/${parsedSlashCommand.name}' requires a shell command argument`,
            toolCalls: [],
            executedToolResults: [],
          });
        }

        const toolArgs = {
          command: slashCommand,
          cwd: workspacePath,
          description: `Slash command: ${slashCommand}`,
        };

        const commandResult = await executeCommand({
          ...toolArgs,
          workspaceRoot: workspacePath,
        });
        const status = resolveToolExecutionStatus(commandResult);

        if (status === "pending_confirmation") {
          const confirmationId =
            (commandResult as { confirmationId?: string }).confirmationId || "";

          if (!confirmationId) {
            return res.status(500).json({
              success: false,
              error:
                "Command entered pending confirmation state without confirmationId",
              toolCalls: [],
              executedToolResults: [
                {
                  name: "executeCommand",
                  args: toolArgs,
                  result: commandResult,
                  status,
                },
              ],
            });
          }

          return res.json({
            success: true,
            response: `Pending approval for command: ${slashCommand}`,
            requiresConfirmation: true,
            pendingConfirmations: [
              {
                confirmationId,
                command: (commandResult as { command?: string }).command || slashCommand,
                action: (commandResult as { action?: string }).action,
                target: (commandResult as { target?: string }).target,
                toolName: "executeCommand",
                toolArgs,
              },
            ],
            toolCalls: [],
            executedToolResults: [
              {
                name: "executeCommand",
                args: toolArgs,
                result: commandResult,
                status,
              },
            ],
          });
        }

        if (status === "pending" || status === "in_progress") {
          return res.json({
            success: false,
            response:
              status === "in_progress"
                ? "Command is still running"
                : "Command is pending",
            status,
            taskId:
              typeof (commandResult as { taskId?: unknown }).taskId === "string"
                ? (commandResult as { taskId?: string }).taskId
                : undefined,
            toolCalls: [],
            executedToolResults: [
              {
                name: "executeCommand",
                args: toolArgs,
                result: commandResult,
                status,
              },
            ],
          });
        }

        const commandSucceeded = status === "completed";
        const commandError =
          (commandResult as { error?: unknown }).error &&
          typeof (commandResult as { error?: unknown }).error === "string"
            ? ((commandResult as { error?: string }).error || "Command failed")
            : "Command failed";
        const stdoutText =
          typeof (commandResult as { stdout?: unknown }).stdout === "string"
            ? ((commandResult as { stdout?: string }).stdout || "")
            : "";
        const stderrText =
          typeof (commandResult as { stderr?: unknown }).stderr === "string"
            ? ((commandResult as { stderr?: string }).stderr || "")
            : "";
        const responseText = commandSucceeded
          ? stdoutText || "Command executed"
          : stderrText || commandError;

        return res.json({
          success: commandSucceeded,
          response: responseText,
          ...(commandSucceeded ? {} : { error: commandError }),
          toolCalls: [],
          executedToolResults: [
            {
              name: "executeCommand",
              args: toolArgs,
              result: commandResult,
              status,
            },
          ],
        });
      }
    }

    const mcpDiscovery = allowMcp
      ? await inspectMcpServersForChat(mcpServers, workspacePath)
      : [];

    // Detect if this is a web-based workspace (virtual path)
    const isWebWorkspace = workspacePath.startsWith("/workspace/");

    // Generate environment snapshot for first message (non-web workspaces only)
    let envSnapshotMarkdown = "";
    const isFirstMessage =
      !conversationHistory || conversationHistory.length <= 1;

    if (!isWebWorkspace && isFirstMessage) {
      console.log("📸 Generating environment snapshot for first message...");
      try {
        // Check cache first
        const cacheKey = workspacePath;
        let snapshot = envSnapshotCache.get(cacheKey);

        if (!snapshot) {
          snapshot = await getEnvironmentSnapshot(workspacePath);
          // Cache for 5 minutes
          envSnapshotCache.set(cacheKey, snapshot);
          setTimeout(() => envSnapshotCache.delete(cacheKey), 5 * 60 * 1000);
        }

        envSnapshotMarkdown = formatSnapshotAsMarkdown(snapshot);
        console.log("✅ Environment snapshot generated");
      } catch (error) {
        const err = error as Error;
        console.warn(
          "⚠️ Failed to generate environment snapshot:",
          err.message,
        );
        // Continue without snapshot
      }
    }

    // Get or create agent for this model/workspace combination
    const effectivePreferredAgentId =
      preferredAgentId || process.env.IRIS_AGENT_PREFERRED_AGENT_ID || undefined;
    const agent = await getOrCreateAgent(
      modelId,
      workspacePath,
      mcpServers,
      effectivePreferredAgentId,
    );

    // Build context from files
    let contextInfo = `

**WORKSPACE INFORMATION:**`;

    // Inject per-request active-skills block (virtual workspaces have no skills).
    if (!isWebWorkspace) {
      const skillsBlock = await buildSkillsBlock(enabledSkills);
      if (skillsBlock) {
        contextInfo = `\n${skillsBlock}\n` + contextInfo;
      }
    }

    if (isWebWorkspace) {
      contextInfo += `
- **Environment:** Web Browser (File System Access API)
- **Workspace Name:** ${workspacePath.split("/").pop()}`;

      // Include workspace structure if provided
      if (workspaceStructure) {
        contextInfo += `
- **Project Structure:**\n\`\`\`
${formatDirectoryTree(workspaceStructure)}
\`\`\``;
      }

      contextInfo += `
- **IMPORTANT:** 
  1. The project structure is shown above - you can see all files and folders
  2. To read file contents, ask the user or use the context provided
  3. File paths are relative to the workspace root (e.g., 'src/index.js')
  4. After analyzing available information, ANSWER the user's question directly
  5. DO NOT ask "What would you like to do next?" - provide useful information`;
    } else {
      contextInfo += `
- **Root Path:** ${workspacePath}
- **CRITICAL:** When using getWorkspaceInfo tool, you MUST use workspacePath: "${workspacePath}"
- **Instructions:**
  1. When calling getWorkspaceInfo, use: { "workspacePath": "${workspacePath}", "includeTree": true }
  2. All file paths should be relative to: ${workspacePath}
  3. Use relative paths (e.g., 'src/index.js') with file tools`;

      if (gitDetected && gitSafetyMode !== "off") {
        contextInfo += `
- **Git Safety:** repository detected.
  - Before broad edits, create a checkpoint commit: \`git add -A && git commit -m "checkpoint: before agent changes"\`
  - Prefer reversible edits and avoid destructive git commands.
  - If edits fail, provide undo guidance and a minimal recovery plan.`;
      }

      // Add environment snapshot if this is the first message
      if (envSnapshotMarkdown) {
        contextInfo += `

${envSnapshotMarkdown}`;
      }
    }

    if (mcpDiscovery.length > 0) {
      contextInfo += `
${formatMcpContext(mcpDiscovery)}`;
    }

    // Add accumulated context summary if available
    if (contextSummary && contextSummary.length > 0) {
      contextInfo += `

**ACCUMULATED KNOWLEDGE (from previous interactions):**
_You have discovered the following in earlier interactions. Use this to avoid repeating searches._

`;
      for (const ctx of contextSummary.slice(-10)) {
        // Last 10 contexts only
        contextInfo += `- ${ctx.id}: ${ctx.preview}...\n`;
      }
      contextInfo +=
        "\n_Use this accumulated knowledge to build upon previous work._\n";
    }

    // Add safety check for filesInContext
    const safeFilesInContext = filesInContext || [];

    if (safeFilesInContext.length > 0) {
      contextInfo += "\n\n**Files in Context:**";

      // Check if files already have content (from web workspace)
      const filesHaveContent = safeFilesInContext.some(
        (f) => f.content !== undefined,
      );

      if (filesHaveContent) {
        // Files from web workspace with content already provided
        for (const file of safeFilesInContext) {
          contextInfo += `\n\n### File: ${file.name}`;
          contextInfo += `\n**Path:** \`${file.path}\`\n`;

          if (file.content) {
            const inlineContent = truncateText(
              file.content,
              MAX_INLINE_FILE_CONTENT_CHARS,
            );
            contextInfo += `\`\`\`\n${inlineContent}\n\`\`\`\n`;
          } else if (file.skippedReason) {
            contextInfo += `*Skipped inline file: ${file.skippedReason}*\n`;
          } else if (file.error) {
            contextInfo += `*Error reading file: ${file.error}*\n`;
          } else {
            contextInfo += "*Content not available*\n";
          }
        }
      } else if (!isWebWorkspace) {
        // For non-web workspaces, read actual file contents from filesystem
        for (const file of safeFilesInContext) {
          contextInfo += `\n\n### File: ${file.name}`;
          contextInfo += `\n**Path:** \`${file.path}\`\n`;

          try {
            // Resolve file path relative to workspace
            const filePath = path.isAbsolute(file.path)
              ? file.path
              : path.join(workspacePath, file.path);

            const content = await fs.readFile(filePath, "utf8");
            const inlineContent = truncateText(content, MAX_INLINE_FILE_CONTENT_CHARS);
            contextInfo += `\`\`\`\n${inlineContent}\n\`\`\`\n`;
          } catch (err) {
            contextInfo += `*Error reading file: ${(err as Error).message}*\n`;
          }
        }
      } else {
        // For web workspaces without content
        contextInfo += `\n${safeFilesInContext
          .map((f) => `- ${f.name}: ${f.path}`)
          .join("\n")}`;
        contextInfo +=
          "\n\n**Note:** File contents should be provided by the user or requested through the interface.";
      }
    }

    const budgetedContextInfo = truncateMiddle(contextInfo, MAX_CONTEXT_INFO_CHARS);
    const budgetedConversationHistory = budgetConversationHistory(messages);

    // Construct prompt from history if available to maintain context
    let prompt: string;
    if (budgetedConversationHistory.length > 0) {
      // Check if the last message contains tool results
      const lastMessage =
        budgetedConversationHistory[budgetedConversationHistory.length - 1];
      const hasToolResults = isToolResultsContinuationMessage(lastMessage);

      // Format history as a transcript
      prompt = budgetedConversationHistory
        .map((m) => {
          const roleLabel = m.role === "user" ? "User" : "Assistant";
          return `**${roleLabel}:** ${m.content}`;
        })
        .join("\n\n");
      prompt += `\n\n${budgetedContextInfo}`;

      // If tool results were just provided, explicitly ask for a response
      if (hasToolResults) {
        prompt +=
          "\n\n**IMPORTANT:** The tool results above contain the information needed to answer the user's question. Please analyze these results and provide a clear, detailed response that directly answers what the user asked. Do not request more tools unless absolutely necessary.";
      }
    } else {
      prompt = `${truncateText(effectiveMessage, MAX_CONVERSATION_MESSAGE_CHARS)}${budgetedContextInfo}`;
    }

    prompt = truncateMiddle(prompt, MAX_PROMPT_CHARS);

    // Generate response with agent
    // When tools are executed on frontend (web or Tauri), we need to handle continuation
    // - If conversation history contains tool results, we want a TEXT RESPONSE, not more tools
    // - Otherwise, get tool calls and return them to frontend

    // Check if last message contains tool results (indicates continuation after tool execution)
    const lastMessage = messages[messages.length - 1];
    const hasToolResults = isToolResultsContinuationMessage(lastMessage);

    // Extract any relevant options from the request body
    // Note: isWebWorkspace already declared at line 89

    // Get maxSteps from request body or model profile defaults, then clamp.
    const requestedMaxSteps = req.body.maxSteps;
    const defaultMaxSteps = isWebWorkspace ? 1 : modelProfile.maxStepsCapDesktop;
    const hardCap = isWebWorkspace
      ? modelProfile.maxStepsCapWeb
      : modelProfile.maxStepsCapDesktop;
    let maxSteps = Math.max(
      1,
      Math.min(hardCap, typeof requestedMaxSteps === "number" ? requestedMaxSteps : defaultMaxSteps),
    );

    // Cap completion tokens so providers don't bill for the model's full max
    // context window. Honors a per-request override, clamped to a safe range.
    const requestedMaxOutputTokens = req.body.maxOutputTokens;
    const maxOutputTokens = Math.max(
      256,
      Math.min(
        65536,
        typeof requestedMaxOutputTokens === "number" && Number.isFinite(requestedMaxOutputTokens)
          ? requestedMaxOutputTokens
          : modelProfile.maxOutputTokens,
      ),
    );

    const generateOptions = {
      maxSteps: maxSteps,
      maxOutputTokens,
    };

    // If we have tool results, we want final text response without more tool calls
    // Set maxSteps to 1 and disable tool usage to force text response
    if (hasToolResults) {
      generateOptions.maxSteps = 1;
      // Mastra doesn't have a direct "no tools" option, but with maxSteps: 1
      // and tool results in history, it should provide text response
    }

    if (req.body.stream) {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");

      const writeEvent = (event: string, data: unknown) => {
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      try {
        const streamResult = await (agent as unknown as {
          stream: (...args: [string, Record<string, unknown>]) => Promise<{
            fullStream: ReadableStream<any>;
            text: Promise<string>;
            toolCalls: Promise<Array<{ toolName?: string; args?: Record<string, unknown> }>>;
          }>;
        }).stream(prompt, generateOptions);

        const reader = streamResult.fullStream.getReader();
        const thoughtBuffer: string[] = [];
        const streamedPendingToolCalls: PendingToolCall[] = [];
        const streamedExecutedToolResults: ExecutedToolResult[] = [];
        const streamedSuspendedTools: SuspendedToolCall[] = [];
        const emittedPendingKeys = new Set<string>();

        const getPendingKey = (call: PendingToolCall): string => {
          if (call.toolCallId) return `id:${call.toolCallId}`;
          return `sig:${call.name}:${JSON.stringify(call.args || {})}`;
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          const chunk = value as { type?: string; payload?: Record<string, unknown> };
          if (!chunk?.type) continue;

          if (chunk.type === "reasoning-delta") {
            const delta = String(chunk.payload?.text || "");
            if (delta) {
              thoughtBuffer.push(delta);
              writeEvent("thought_delta", { text: delta });
            }
            continue;
          }

          if (chunk.type === "text-delta") {
            const delta = String(chunk.payload?.text || "");
            if (delta) {
              writeEvent("text_delta", { text: delta });
            }
            continue;
          }

          if (chunk.type === "tool-call") {
            const toolName = chunk.payload?.toolName;
            if (typeof toolName !== "string" || toolName.length === 0) {
              continue;
            }

            const pendingCall: PendingToolCall = {
              name: toolName,
              args: (chunk.payload?.args as Record<string, unknown>) || {},
              toolCallId:
                typeof chunk.payload?.toolCallId === "string"
                  ? (chunk.payload.toolCallId as string)
                  : undefined,
            };

            streamedPendingToolCalls.push(pendingCall);

            const normalized = normalizeToolLifecycle(
              streamedPendingToolCalls,
              streamedExecutedToolResults,
            );

            for (const call of normalized.pendingToolCalls) {
              const key = getPendingKey(call);
              if (emittedPendingKeys.has(key)) continue;
              emittedPendingKeys.add(key);
              writeEvent("tool_call", {
                name: call.name,
                args: call.args,
                status: "pending",
              });
            }
            continue;
          }

          if (chunk.type === "tool-result") {
            const toolName = chunk.payload?.toolName;
            if (typeof toolName !== "string" || toolName.length === 0) {
              continue;
            }

            const toolResult =
              chunk.payload?.result ??
              chunk.payload?.output ??
              chunk.payload?.content ??
              chunk.payload?.data;

            streamedExecutedToolResults.push({
              name: toolName,
              args: (chunk.payload?.args as Record<string, unknown>) || {},
              result: toolResult,
              toolCallId:
                typeof chunk.payload?.toolCallId === "string"
                  ? (chunk.payload.toolCallId as string)
                  : undefined,
            });

            writeEvent("tool_result", {
              name: toolName,
              args: (chunk.payload?.args as Record<string, unknown>) || {},
              result: toolResult,
              toolCallId:
                typeof chunk.payload?.toolCallId === "string"
                  ? (chunk.payload.toolCallId as string)
                  : undefined,
              status: resolveToolExecutionStatus(toolResult),
            });

            continue;
          }

          if (chunk.type === "tool-suspended" || chunk.type === "tool_suspended") {
            const toolName = chunk.payload?.toolName;
            if (typeof toolName !== "string" || toolName.length === 0) {
              continue;
            }

            const suspended: SuspendedToolCall = {
              name: toolName,
              toolCallId:
                typeof chunk.payload?.toolCallId === "string"
                  ? (chunk.payload.toolCallId as string)
                  : undefined,
              suspendPayload:
                chunk.payload?.suspendPayload &&
                typeof chunk.payload.suspendPayload === "object"
                  ? (chunk.payload.suspendPayload as Record<string, unknown>)
                  : undefined,
            };

            streamedSuspendedTools.push(suspended);

            writeEvent("tool_suspended", {
              name: suspended.name,
              toolCallId: suspended.toolCallId,
              suspendPayload: suspended.suspendPayload,
            });
          }
        }

        const finalText = await streamResult.text;
        const streamedToolCalls = await streamResult.toolCalls;
        const mappedToolCalls: PendingToolCall[] = (streamedToolCalls || []).reduce<
          PendingToolCall[]
        >((calls, call) => {
          const toolName = call?.toolName;
          if (typeof toolName !== "string" || toolName.length === 0) {
            return calls;
          }

          calls.push({
            name: toolName,
            args: call.args || {},
          });

          return calls;
        }, []);

        const normalizedStreamLifecycle = normalizeToolLifecycle(
          [...streamedPendingToolCalls, ...mappedToolCalls],
          streamedExecutedToolResults,
        );
        const normalizedStreamToolCalls =
          normalizedStreamLifecycle.pendingToolCalls.map((call) => ({
            name: call.name,
            args: call.args,
            status: "pending" as ToolExecutionStatus,
          }));
        const normalizedStreamExecutedResults =
          normalizedStreamLifecycle.executedToolResults.map((toolResult) => ({
            name: toolResult.name,
            args: toolResult.args,
            result: toolResult.result,
            status: resolveToolExecutionStatus(toolResult.result),
          }));

        writeEvent("done", {
          success: true,
          response: finalText,
          toolCalls: normalizedStreamToolCalls,
          executedToolResults: normalizedStreamExecutedResults,
          suspendedTools: streamedSuspendedTools,
          thoughtSteps: thoughtBuffer.length > 0 ? [thoughtBuffer.join("")] : [],
          model: modelId,
          autoFixAttempted: false,
          autoFixFailureCount: 0,
          maxStepsReached: false,
          stepsUsed: 0,
          maxSteps: maxSteps,
        });
        res.end();
        return;
      } catch (streamError) {
        const err = streamError as Error;
        writeEvent("error", {
          success: false,
          error: err.message || "Streaming failed",
        });
        res.end();
        return;
      }
    }

    const result = await generateWithRetry(
      agent,
      prompt,
      generateOptions,
      modelProfile.generateRetryAttempts,
    );

    console.log("=== AGENT RESULT ===");
    console.log("Text:", result.text);
    console.log("Steps:", result.steps?.length || 0);
    console.log("Tool calls:", result.toolCalls?.length || 0);

    // Truncate response if it's too long to prevent context overflow
    let responseText = result.text || "";
    if (responseText.length > 12000) {
      console.log(
        `⚠️ Truncating long response: ${responseText.length} chars -> 12000 chars`,
      );
      responseText = truncateEnvironmentResponse(responseText);
    }

    const toolCalls: PendingToolCall[] = [];
    const executedToolResults: ExecutedToolResult[] = []; // Track all tools that were executed
    const suspendedTools: SuspendedToolCall[] = [];
    const toolCallArgs = new Map<string, Record<string, unknown>>(); // Map to store tool call args by toolCallId
    const thoughtSteps: string[] = []; // Intermediate agent text steps for UI display

    // Check steps for tool execution details
    if (result.steps && result.steps.length > 0) {
      // Log all steps for debugging
      result.steps.forEach((step, index) => {
        console.log(`Step ${index}:`, JSON.stringify(step, null, 2));

        // Collect ALL executed tools from all steps (not just last step)
        if (step.content && Array.isArray(step.content)) {
          // Capture intermediate text/thought content emitted in step stream
          step.content.forEach((item) => {
            const maybeText = (item as { text?: unknown }).text;
            if (item.type === "text" && typeof maybeText === "string") {
              const text = maybeText.trim();
              if (text.length > 0) {
                thoughtSteps.push(text);
              }
            }
          });

          // First pass: collect tool-call args
          step.content.forEach((item) => {
            if (item.type === "tool-call" && item.toolName && item.toolCallId) {
              toolCallArgs.set(item.toolCallId, item.args || item.input || {});
            }
          });

          // Second pass: collect tool results with their args
          step.content.forEach((item) => {
            // Capture tool results (tools that were already executed)
            if (item.type === "tool-result" && item.toolName) {
              // Get args from the corresponding tool-call
              const args = item.toolCallId
                ? toolCallArgs.get(item.toolCallId) || {}
                : item.args || {};
              // Result can be in different properties depending on AI SDK version
              // Use 'in' operator to check property existence, not truthiness
              // Priority: result > output > content > data
              let toolResult: unknown;
              if ("result" in item) {
                toolResult = item.result;
              } else if ("output" in item) {
                toolResult = item.output;
              } else if ("content" in item && item.type === "tool-result") {
                // Only use content if it's not the type discriminator
                toolResult = item.content;
              } else if ("data" in item) {
                toolResult = item.data;
              } else {
                toolResult = undefined;
              }
              console.log(`  Tool result name: ${item.toolName}`);
              console.log(
                "  Tool result raw item:",
                JSON.stringify(item, null, 2),
              );
              console.log("  Tool result value:", toolResult);
              console.log("  Tool args:", args);
              executedToolResults.push({
                name: item.toolName,
                args: args,
                result: toolResult,
                toolCallId: item.toolCallId,
              });
            }

            if (
              (item.type === "tool-suspended" || item.type === "tool_suspended") &&
              item.toolName
            ) {
              let suspendPayload: Record<string, unknown> | undefined;
              if ("suspendPayload" in item && item.suspendPayload && typeof item.suspendPayload === "object") {
                suspendPayload = item.suspendPayload as Record<string, unknown>;
              } else if ("result" in item && item.result && typeof item.result === "object") {
                suspendPayload = item.result as Record<string, unknown>;
              } else if ("output" in item && item.output && typeof item.output === "object") {
                suspendPayload = item.output as Record<string, unknown>;
              } else if ("data" in item && item.data && typeof item.data === "object") {
                suspendPayload = item.data as Record<string, unknown>;
              }

              suspendedTools.push({
                name: item.toolName,
                toolCallId: item.toolCallId,
                suspendPayload,
              });
            }
          });
        }
      });

      // Only collect PENDING tool calls from the LAST step
      // If the agent executed tools in previous steps, we don't want to send them back to the client
      const lastStep = result.steps[result.steps.length - 1];

      // Tool calls are in the content array
      if (lastStep.content && Array.isArray(lastStep.content)) {
        lastStep.content.forEach((item) => {
          if (item.type === "tool-call" && item.toolName) {
            console.log(
              `  Tool call: ${item.toolName}`,
              item.input || item.args,
            );

            // Sanitize args for web workspace to prevent path hallucinations
            let args: Record<string, unknown> = item.input || item.args || {};
            if (isWebWorkspace && item.toolName === "getWorkspaceInfo") {
              // Remove workspacePath so client uses its default (root)
              // The agent often hallucinates paths like "social-bot"
              const rest = { ...args };
              delete (rest as Record<string, unknown>).workspacePath;
              args = rest;
            }

            toolCalls.push({
              name: item.toolName,
              args: args,
              toolCallId: item.toolCallId,
            });
          }
        });
      }

      // Fallback: Check toolCalls property
      if (lastStep.toolCalls && lastStep.toolCalls.length > 0) {
        lastStep.toolCalls.forEach((call) => {
          // Only add if it has a valid toolName
          if (call && call.toolName) {
            console.log("  Tool call (fallback):", call.toolName, call.args);

            // Sanitize args for web workspace
            let args: Record<string, unknown> = call.args || {};
            if (isWebWorkspace && call.toolName === "getWorkspaceInfo") {
              const rest = { ...args };
              delete (rest as Record<string, unknown>).workspacePath;
              args = rest;
            }

            toolCalls.push({
              name: call.toolName,
              args: args,
            });
          }
        });
      }
    }

    // Fallback to top-level toolCalls if no steps
    if (
      toolCalls.length === 0 &&
      result.toolCalls &&
      result.toolCalls.length > 0
    ) {
      result.toolCalls.forEach((call) => {
        // Only add if it has a valid toolName
        if (call && call.toolName) {
          console.log("Direct tool call:", call.toolName, call.args);

          // Sanitize args for web workspace
          let args: Record<string, unknown> = call.args || {};
          if (isWebWorkspace && call.toolName === "getWorkspaceInfo") {
            const rest = { ...args };
            delete (rest as Record<string, unknown>).workspacePath;
            args = rest;
          }

          toolCalls.push({
            name: call.toolName,
            args: args,
          });
        }
      });
    }

    const normalizedLifecycle = normalizeToolLifecycle(
      toolCalls,
      executedToolResults,
    );
    const normalizedToolCalls = normalizedLifecycle.pendingToolCalls.map((call) => ({
      name: call.name,
      args: call.args,
      status: "pending" as ToolExecutionStatus,
    }));
    const normalizedExecutedToolResults = normalizedLifecycle.executedToolResults.map(
      (toolResult) => ({
        name: toolResult.name,
        args: toolResult.args,
        result: toolResult.result,
        status: resolveToolExecutionStatus(toolResult.result),
      }),
    );

    const uniqueThoughtSteps = Array.from(
      new Set(
        thoughtSteps
          .map((t) => t.trim())
          .filter((t) => t.length > 0 && t !== responseText.trim()),
      ),
    );

    console.log("Final tool calls count:", normalizedToolCalls.length);
    console.log(
      "Executed tool results count:",
      normalizedExecutedToolResults.length,
    );
    console.log("Thought steps count:", uniqueThoughtSteps.length);

    // Check if any tool results are pending user confirmation
    let pendingConfirmations = normalizedExecutedToolResults.filter(
      (toolResult) => resolveToolExecutionStatus(toolResult.result) === "pending_confirmation",
    );
    let stepsCount = result.steps?.length || 0;
    let effectiveMaxSteps = maxSteps;
    let autoFixAttempted = false;
    let autoFixFailureCount = 0;
    let reflectionAttemptCount = 0;

    // Bounded reflection loop: target failed validation/tool execution with explicit retry context.
    if (
      isAutoFixValidationEnabled() &&
      pendingConfirmations.length === 0 &&
      normalizedToolCalls.length === 0
    ) {
      let reflectionAttempt = 0;
      const reflectionCap = modelProfile.reflectionMaxAttempts;

      while (reflectionAttempt < reflectionCap) {
        const validationFailures = extractValidationFailures(normalizedExecutedToolResults);
        const toolFailures = extractToolExecutionFailures(normalizedExecutedToolResults);
        const detectedFailureCount = validationFailures.length + toolFailures.length;
        autoFixFailureCount = Math.max(autoFixFailureCount, detectedFailureCount);

        if (detectedFailureCount === 0) {
          break;
        }

        reflectionAttempt += 1;
        reflectionAttemptCount = reflectionAttempt;
        autoFixAttempted = true;

        const validationFailureReport = validationFailures
          .map((failure, index) => {
            const chunks = [
              `${index + 1}. ${failure.phase.toUpperCase()} failed`,
              failure.command ? `Command: ${failure.command}` : undefined,
              failure.error ? `Error: ${failure.error}` : undefined,
              failure.stderr ? `stderr:\n${failure.stderr}` : undefined,
              failure.stdout ? `stdout:\n${failure.stdout}` : undefined,
            ].filter(Boolean);

            return chunks.join("\n");
          })
          .join("\n\n");

        const toolFailureReport = toolFailures
          .map((failure, index) => {
            const chunks = [
              `${index + 1}. Tool \`${failure.toolName}\` failed`,
              `Status: ${failure.status}`,
              failure.error ? `Error: ${failure.error}` : undefined,
              failure.args ? `Args: ${JSON.stringify(failure.args)}` : undefined,
            ].filter(Boolean);
            return chunks.join("\n");
          })
          .join("\n\n");

        const autoFixPrompt = `${prompt}\n\nA prior attempt produced failures. Perform a targeted repair pass for attempt ${reflectionAttempt}/${reflectionCap}.\n\n${
          validationFailureReport
            ? `Validation failures:\n${validationFailureReport}\n\n`
            : ""
        }${
          toolFailureReport
            ? `Tool execution failures:\n${toolFailureReport}\n\n`
            : ""
        }Requirements:\n- Focus only on the listed failures.\n- If patch/tool matching failed, retry with tighter file targeting and explicit paths.\n- Keep edits minimal and reversible.\n- Stop after this repair pass.`;

        const autoFixOptions = {
          maxSteps: Math.max(1, Math.min(modelProfile.reflectionMaxSteps, maxSteps)),
          maxOutputTokens,
        };

        const autoFixResult = await generateWithRetry(
          agent,
          autoFixPrompt,
          autoFixOptions,
          modelProfile.reflectionRetryAttempts,
        );

        let autoFixResponseText = autoFixResult.text || "";
        if (autoFixResponseText.length > 12000) {
          autoFixResponseText = truncateEnvironmentResponse(autoFixResponseText);
        }

        responseText = autoFixResponseText;

        const autoFixToolCalls: PendingToolCall[] = [];
        const autoFixExecutedToolResults: ExecutedToolResult[] = [];
        const autoFixToolCallArgs = new Map<string, Record<string, unknown>>();
        const autoFixThoughtSteps: string[] = [];

        if (autoFixResult.steps && autoFixResult.steps.length > 0) {
          const lastStep = autoFixResult.steps[autoFixResult.steps.length - 1];

          autoFixResult.steps.forEach((step) => {
            if (!step.content || !Array.isArray(step.content)) return;

            step.content.forEach((item) => {
              const maybeText = (item as { text?: unknown }).text;
              if (item.type === "text" && typeof maybeText === "string") {
                const text = maybeText.trim();
                if (text.length > 0) {
                  autoFixThoughtSteps.push(text);
                }
              }
            });

            step.content.forEach((item) => {
              if (item.type === "tool-call" && item.toolName && item.toolCallId) {
                autoFixToolCallArgs.set(item.toolCallId, item.args || item.input || {});
              }
            });

            step.content.forEach((item) => {
              if (item.type === "tool-result" && item.toolName) {
                const args = item.toolCallId
                  ? autoFixToolCallArgs.get(item.toolCallId) || {}
                  : item.args || {};
                let toolResult: unknown;
                if ("result" in item) {
                  toolResult = item.result;
                } else if ("output" in item) {
                  toolResult = item.output;
                } else if ("content" in item && item.type === "tool-result") {
                  toolResult = item.content;
                } else if ("data" in item) {
                  toolResult = item.data;
                }

                autoFixExecutedToolResults.push({
                  name: item.toolName,
                  args,
                  result: toolResult,
                  toolCallId: item.toolCallId,
                });
              }
            });
          });

          if (lastStep.content && Array.isArray(lastStep.content)) {
            lastStep.content.forEach((item) => {
              if (item.type === "tool-call" && item.toolName) {
                let args: Record<string, unknown> = item.input || item.args || {};
                if (isWebWorkspace && item.toolName === "getWorkspaceInfo") {
                  const rest = { ...args };
                  delete (rest as Record<string, unknown>).workspacePath;
                  args = rest;
                }

                autoFixToolCalls.push({
                  name: item.toolName,
                  args,
                  toolCallId: item.toolCallId,
                });
              }
            });
          }
        }

        if (
          autoFixToolCalls.length === 0 &&
          autoFixResult.toolCalls &&
          autoFixResult.toolCalls.length > 0
        ) {
          autoFixResult.toolCalls.forEach((call) => {
            if (!call || !call.toolName) return;

            let args: Record<string, unknown> = call.args || {};
            if (isWebWorkspace && call.toolName === "getWorkspaceInfo") {
              const rest = { ...args };
              delete (rest as Record<string, unknown>).workspacePath;
              args = rest;
            }

            autoFixToolCalls.push({
              name: call.toolName,
              args,
            });
          });
        }

        const autoFixNormalizedLifecycle = normalizeToolLifecycle(
          autoFixToolCalls,
          autoFixExecutedToolResults,
        );

        const autoFixNormalizedToolCalls = autoFixNormalizedLifecycle.pendingToolCalls.map(
          (call) => ({
            name: call.name,
            args: call.args,
            status: "pending" as ToolExecutionStatus,
          }),
        );

        const autoFixNormalizedExecutedResults =
          autoFixNormalizedLifecycle.executedToolResults.map((toolResult) => ({
            name: toolResult.name,
            args: toolResult.args,
            result: toolResult.result,
            status: resolveToolExecutionStatus(toolResult.result),
          }));

        const uniqueAutoFixThoughtSteps = Array.from(
          new Set(
            autoFixThoughtSteps
              .map((t) => t.trim())
              .filter((t) => t.length > 0 && t !== responseText.trim()),
          ),
        );

        normalizedToolCalls.length = 0;
        normalizedToolCalls.push(...autoFixNormalizedToolCalls);
        normalizedExecutedToolResults.length = 0;
        normalizedExecutedToolResults.push(...autoFixNormalizedExecutedResults);
        uniqueThoughtSteps.length = 0;
        uniqueThoughtSteps.push(...uniqueAutoFixThoughtSteps);

        pendingConfirmations = normalizedExecutedToolResults.filter(
          (toolResult) =>
            resolveToolExecutionStatus(toolResult.result) === "pending_confirmation",
        );
        stepsCount = autoFixResult.steps?.length || 0;
        effectiveMaxSteps = autoFixOptions.maxSteps;

        if (pendingConfirmations.length > 0 || normalizedToolCalls.length > 0) {
          break;
        }
      }
    }

    const gitSafety: GitSafetyMetadata = {
      enabled: gitSafetyMode !== "off",
      gitDetected,
      policyMode: gitSafetyMode,
    };

    if (
      gitDetected &&
      gitSafetyMode !== "off" &&
      hasSuccessfulEditExecution(normalizedExecutedToolResults)
    ) {
      gitSafety.checkpointHint =
        "Create a checkpoint commit: git add -A && git commit -m \"checkpoint: agent changes\"";
      gitSafety.undoHint =
        "Undo unstaged edits safely: git restore -- <file>; inspect with git diff first.";
    }

    if (pendingConfirmations.length > 0) {
      // Return special response for command confirmation
      return res.json({
        success: true,
        requiresConfirmation: true,
        autoFixAttempted,
        autoFixFailureCount,
        reflectionAttemptCount,
        gitSafety,
        pendingConfirmations: pendingConfirmations.map((tool) => {
          const resultPayload = getToolResultPayload(tool.result) || {};
          return {
            confirmationId:
              typeof resultPayload.confirmationId === "string"
                ? resultPayload.confirmationId
                : undefined,
            command:
              typeof resultPayload.command === "string"
                ? resultPayload.command
                : undefined,
            action:
              typeof resultPayload.action === "string"
                ? resultPayload.action
                : undefined,
            target:
              typeof resultPayload.target === "string"
                ? resultPayload.target
                : undefined,
            toolName: tool.name,
            toolArgs: tool.args,
          };
        }),
        response:
          "The following commands require your approval before execution:",
      });
    }

    if (suspendedTools.length > 0) {
      const primarySuspension = suspendedTools[0];
      const payload = primarySuspension.suspendPayload || {};
      const question =
        typeof payload.question === "string" && payload.question.trim().length > 0
          ? payload.question
          : typeof payload.prompt === "string" && payload.prompt.trim().length > 0
            ? payload.prompt
            : primarySuspension.name === "submit_plan"
              ? "A plan requires your review. Please approve, reject, or provide feedback."
              : "Additional input is required to continue. Please provide your response.";

      return res.json({
        success: true,
        response: question,
        waitingForUserInput: true,
        suspendedTools,
        toolCalls: [],
        executedToolResults: normalizedExecutedToolResults,
        thoughtSteps: uniqueThoughtSteps,
        model: modelId,
        autoFixAttempted,
        autoFixFailureCount,
        reflectionAttemptCount,
        gitSafety,
        maxStepsReached: false,
        stepsUsed: stepsCount,
        maxSteps: effectiveMaxSteps,
      });
    }

    // Check if max steps was reached
    const maxStepsReached =
      stepsCount >= effectiveMaxSteps && normalizedToolCalls.length > 0;

    console.log(
      `📊 Steps used: ${stepsCount}/${effectiveMaxSteps} - Max reached: ${maxStepsReached}`,
    );

    // ✅ FIX: Return the correct response object
    res.json({
      success: true,
      response: responseText, // Use result.text, not aiResponse.content
      toolCalls: normalizedToolCalls, // Pending tool calls that need client execution
      executedToolResults: normalizedExecutedToolResults, // Tools that were already executed with results
      suspendedTools,
      thoughtSteps: uniqueThoughtSteps,
      model: modelId,
      autoFixAttempted,
      autoFixFailureCount,
      reflectionAttemptCount,
      gitSafety,
      maxStepsReached: maxStepsReached, // Indicate if max steps was reached
      stepsUsed: stepsCount,
      maxSteps: effectiveMaxSteps,
    });
  } catch (error) {
    const err = error as Error;
    console.error("❌ === AGENT ERROR ===");
    console.error("Error name:", err.name);
    console.error("Error message:", err.message);
    console.error("Error stack:", err.stack);
    console.error("Error details:", error);

    const errorRecord = error as Record<string, unknown>;
    const providerError = (errorRecord?.data as Record<string, unknown>)
      ?.error as
      | { code?: string; type?: string; message?: string }
      | undefined;
    const code = providerError?.code || providerError?.type;
    const message = (providerError?.message || err.message || "").toLowerCase();
    const isInsufficientQuota =
      code === "insufficient_quota" || message.includes("insufficient_quota");

    if (isInsufficientQuota) {
      return res.status(429).json({
        success: false,
        error: "API quota exceeded. Please check your plan and billing details.",
        errorCode: "insufficient_quota",
      });
    }

    res.status(500).json({
      success: false,
      error: err.message || "Failed to generate response",
      errorDetails:
        process.env.NODE_ENV === "development" ? err.stack : undefined,
    });
  }
});

// POST /api/agent/command-confirmation - Handle user approval/skip for command execution
router.post(
  "/command-confirmation",
  async (req: Request<{}, {}, CommandConfirmationRequestBody>, res: Response) => {
    try {
      const { confirmationId, approved, toolArgs, workspaceRoot } = req.body;

      if (!confirmationId || typeof approved !== "boolean") {
        return res.status(400).json({
          error: "confirmationId and approved (boolean) are required",
        });
      }

      console.log(
        `📋 Command confirmation ${confirmationId}: ${
          approved ? "✅ Approved" : "❌ Skipped"
        }`,
      );

      if (!approved) {
        return res.json({
          success: true,
          skipped: true,
          output: "Command execution skipped by user",
        });
      }

      // User approved - execute the command
      // Import executeCommand function
      const { executeCommand } = await import(
        "../src/agent/tools/executeCommand.js"
      );

      // Execute with approval bypass (since user already approved)
      const result = await executeCommand({
        ...toolArgs,
        workspaceRoot:
          typeof workspaceRoot === "string" && workspaceRoot.trim().length > 0
            ? workspaceRoot
            : typeof toolArgs?.cwd === "string" && toolArgs.cwd.trim().length > 0
              ? toolArgs.cwd
              : process.cwd(),
        skipConfirmation: true, // Flag to bypass confirmation check
      });

      res.json({
        success: true,
        approved: true,
        result,
      });
    } catch (error) {
      const err = error as Error;
      console.error("❌ Command execution error:", error);
      res.status(500).json({
        success: false,
        error: err.message || "Failed to execute command",
      });
    }
  },
);

// POST /api/agent/write-file - Write file content (for revert/undo operations)
router.post("/write-file", requireDesktopAuth, async (req: Request, res: Response) => {
  try {
    const { filePath, content, workspaceRoot } = req.body as {
      filePath?: string;
      content?: string;
      workspaceRoot?: string;
    };

    if (!filePath) {
      return res.status(400).json({ error: "File path is required" });
    }
    if (content === undefined || content === null) {
      return res.status(400).json({ error: "Content is required" });
    }

    const workspacePath = workspaceRoot || process.cwd();

    // Resolve path and guard against traversal outside workspace
    const absolutePath = path.isAbsolute(filePath)
      ? filePath
      : path.join(workspacePath, filePath);

    const resolvedWorkspace = path.resolve(workspacePath);
    const resolvedTarget = path.resolve(absolutePath);
    if (
      !resolvedTarget.startsWith(resolvedWorkspace + path.sep) &&
      resolvedTarget !== resolvedWorkspace
    ) {
      return res.status(400).json({ error: "Path outside workspace" });
    }

    await fs.writeFile(resolvedTarget, content, "utf8");

    res.json({ success: true, path: filePath });
  } catch (error) {
    const err = error as Error;
    console.error("Write file error:", error);
    res
      .status(500)
      .json({ success: false, error: err.message || "Failed to write file" });
  }
});

// POST /api/agent/delete-file - Delete file (for undoing newly created files)
router.post("/delete-file", requireDesktopAuth, async (req: Request, res: Response) => {
  try {
    const { filePath, workspaceRoot } = req.body as {
      filePath?: string;
      workspaceRoot?: string;
    };

    if (!filePath) {
      return res.status(400).json({ error: "File path is required" });
    }

    const workspacePath = workspaceRoot || process.cwd();

    // Resolve path and guard against traversal outside workspace
    const absolutePath = path.isAbsolute(filePath)
      ? filePath
      : path.join(workspacePath, filePath);

    const resolvedWorkspace = path.resolve(workspacePath);
    const resolvedTarget = path.resolve(absolutePath);
    if (
      !resolvedTarget.startsWith(resolvedWorkspace + path.sep) &&
      resolvedTarget !== resolvedWorkspace
    ) {
      return res.status(400).json({ error: "Path outside workspace" });
    }

    try {
      await fs.unlink(resolvedTarget);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      // If already missing, treat as success for idempotent undo behavior.
      if (err.code !== "ENOENT") {
        throw error;
      }
    }

    res.json({ success: true, path: filePath });
  } catch (error) {
    const err = error as Error;
    console.error("Delete file error:", error);
    res
      .status(500)
      .json({ success: false, error: err.message || "Failed to delete file" });
  }
});

// POST /api/agent/read-file - Read file content (for web workspace)
router.post(
  "/read-file",
  async (req: Request<{}, {}, ReadFileRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;

      if (!filePath) {
        return res.status(400).json({ error: "File path is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const isWebWorkspace = workspacePath.startsWith("/workspace/");

      if (isWebWorkspace) {
        return res.status(400).json({
          error:
            "Cannot read files from web workspace. File content must be provided by the client.",
        });
      }

      // Resolve file path relative to workspace
      const absolutePath = path.isAbsolute(filePath)
        ? filePath
        : path.join(workspacePath, filePath);

      const content = await fs.readFile(absolutePath, "utf8");

      res.json({
        success: true,
        content,
        path: filePath,
      });
    } catch (error) {
      const err = error as Error;
      console.error("Read file error:", error);
      res.status(500).json({
        success: false,
        error: err.message || "Failed to read file",
      });
    }
  },
);

// POST /api/agent/semantic-tokens - Get semantic tokens for supported LSP snippets
router.post(
  "/semantic-tokens",
  async (req: Request<{}, {}, SemanticTokensRequestBody>, res: Response) => {
    try {
      const { code, language, filePath, workspaceRoot } = req.body;

      if (typeof code !== "string") {
        return res.status(400).json({ success: false, error: "Code is required" });
      }

      if (typeof language !== "string" || language.length === 0) {
        return res.status(400).json({ success: false, error: "Language is required" });
      }

      const normalizedLanguage = language.toLowerCase();
      const languageIdMap: Record<string, string> = {
        ts: "typescript",
        tsx: "typescriptreact",
        typescript: "typescript",
        typescriptreact: "typescriptreact",
        js: "javascript",
        jsx: "javascriptreact",
        javascript: "javascript",
        javascriptreact: "javascriptreact",
        py: "python",
        python: "python",
      };

      const languageId = languageIdMap[normalizedLanguage];
      if (!languageId) {
        return res.status(400).json({
          success: false,
          error: `Semantic tokens are not supported for language: ${language}`,
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const semanticFilePath = filePath
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : path.join(
            workspacePath,
            `.iris-semantic-preview.${
              languageId.startsWith("typescript")
                ? "ts"
                : languageId === "python"
                  ? "py"
                  : "js"
            }`,
          );

      coreLsp.setRootPath(workspacePath);
      const semanticTokens = await coreLsp.getSemanticTokensForCode(
        semanticFilePath,
        languageId,
        code,
      );

      if (!semanticTokens) {
        return res.json({
          success: false,
          error: "No semantic tokens available",
        });
      }

      return res.json({
        success: true,
        data: semanticTokens.data,
        legend: semanticTokens.legend,
        languageId: semanticTokens.languageId,
      });
    } catch (error) {
      const err = error as Error;
      console.error("Semantic tokens error:", error);
      return res.status(500).json({
        success: false,
        error: err.message || "Failed to fetch semantic tokens",
      });
    }
  },
);

// POST /api/agent/semantic-tokens-delta - Get semantic token deltas for supported LSP snippets
router.post(
  "/semantic-tokens-delta",
  async (req: Request<{}, {}, SemanticTokensRequestBody>, res: Response) => {
    try {
      const { code, language, filePath, workspaceRoot, previousResultId } = req.body;

      if (typeof code !== "string") {
        return res.status(400).json({ success: false, error: "Code is required" });
      }

      if (typeof language !== "string" || language.length === 0) {
        return res.status(400).json({ success: false, error: "Language is required" });
      }

      const normalizedLanguage = language.toLowerCase();
      const languageIdMap: Record<string, string> = {
        ts: "typescript",
        tsx: "typescriptreact",
        typescript: "typescript",
        typescriptreact: "typescriptreact",
        js: "javascript",
        jsx: "javascriptreact",
        javascript: "javascript",
        javascriptreact: "javascriptreact",
        py: "python",
        python: "python",
      };

      const languageId = languageIdMap[normalizedLanguage];
      if (!languageId) {
        return res.status(400).json({
          success: false,
          error: `Semantic tokens are not supported for language: ${language}`,
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const semanticFilePath = filePath
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : path.join(
            workspacePath,
            `.iris-semantic-preview.${
              languageId.startsWith("typescript")
                ? "ts"
                : languageId === "python"
                  ? "py"
                  : "js"
            }`,
          );

      coreLsp.setRootPath(workspacePath);
      const semanticTokens = await coreLsp.getSemanticTokensDelta(
        semanticFilePath,
        languageId,
        code,
        typeof previousResultId === "string" ? previousResultId : undefined,
      );

      if (!semanticTokens) {
        return res.json({ success: false, error: "No semantic tokens available" });
      }

      return res.json({
        success: true,
        data: semanticTokens.data,
        edits: semanticTokens.edits,
        resultId: semanticTokens.resultId,
        legend: semanticTokens.legend,
        languageId: semanticTokens.languageId,
      });
    } catch (error) {
      const err = error as Error;
      console.error("Semantic tokens delta error:", error);
      return res.status(500).json({
        success: false,
        error: err.message || "Failed to fetch semantic token delta",
      });
    }
  },
);

router.post(
  "/lsp/document/open",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDocumentRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, text } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const opened = await coreLsp.openDocument(
        absolutePath,
        typeof text === "string" ? text : undefined,
      );

      return res.json({ success: opened });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to open LSP document" });
    }
  },
);

router.post(
  "/lsp/document/change",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDocumentRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, text } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      if (typeof text !== "string") {
        return res.status(400).json({ success: false, error: "text is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const changed = await coreLsp.changeDocument(absolutePath, text);

      return res.json({ success: changed });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to change LSP document" });
    }
  },
);

router.post(
  "/lsp/document/save",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDocumentRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const saved = await coreLsp.saveDocument(absolutePath);

      return res.json({ success: saved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to save LSP document" });
    }
  },
);

router.post(
  "/lsp/document/close",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDocumentRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const closed = await coreLsp.closeDocument(absolutePath);

      return res.json({ success: closed });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to close LSP document" });
    }
  },
);

router.post(
  "/lsp/diagnostics",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const diagnostics = coreLsp.getDiagnosticsForFile(absolutePath);

      return res.json({ success: true, diagnostics });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get diagnostics" });
    }
  },
);

router.post(
  "/lsp/diagnostic",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const report = await coreLsp.getPullDiagnosticsForFile(absolutePath);

      if (!report) {
        return res.json({ success: false, error: "No diagnostic report available" });
      }

      return res.json({ success: true, report });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get diagnostic report" });
    }
  },
);

router.post(
  "/lsp/workspace-diagnostic",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId } = req.body;

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);

      const report = await coreLsp.getWorkspacePullDiagnostics(languageId);

      if (!report) {
        return res.json({ success: false, error: "No workspace diagnostic report available" });
      }

      return res.json({ success: true, report });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get workspace diagnostic report" });
    }
  },
);

router.post(
  "/lsp/code-actions",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspCodeActionsRequestBody>, res: Response) => {
    try {
      const {
        filePath,
        workspaceRoot,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
        context,
      } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      if (
        typeof startLine !== "number" ||
        typeof startCharacter !== "number" ||
        typeof endLine !== "number" ||
        typeof endCharacter !== "number"
      ) {
        return res.status(400).json({
          success: false,
          error: "startLine, startCharacter, endLine, and endCharacter are required",
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const actions = await coreLsp.getCodeActions(
        absolutePath,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
        context,
      );

      return res.json({ success: true, actions });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get code actions" });
    }
  },
);

router.post(
  "/lsp/rename",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspRenameRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character, newName } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      if (typeof line !== "number" || typeof character !== "number" || typeof newName !== "string") {
        return res.status(400).json({ success: false, error: "line, character, and newName are required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const result = await coreLsp.renameSymbol(absolutePath, line, character, newName);

      return res.json({ success: true, edit: result });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to rename symbol" });
    }
  },
);

router.post(
  "/lsp/prepare-rename",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);

      coreLsp.setRootPath(workspacePath);
      const result = await coreLsp.prepareRename(absolutePath, line, character);

      return res.json({ success: true, range: result });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to prepare rename" });
    }
  },
);

router.post(
  "/lsp/format",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspFormatRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, options } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      const formatOptions = {
        tabSize: typeof options?.tabSize === "number" ? options.tabSize : 2,
        insertSpaces: typeof options?.insertSpaces === "boolean" ? options.insertSpaces : true,
        trimTrailingWhitespace:
          typeof options?.trimTrailingWhitespace === "boolean" ? options.trimTrailingWhitespace : true,
        insertFinalNewline:
          typeof options?.insertFinalNewline === "boolean" ? options.insertFinalNewline : true,
        trimFinalNewlines:
          typeof options?.trimFinalNewlines === "boolean" ? options.trimFinalNewlines : true,
      };

      coreLsp.setRootPath(workspacePath);
      const edits = await coreLsp.formatDocument(absolutePath, formatOptions);

      return res.json({ success: true, edits });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to format document" });
    }
  },
);

router.post(
  "/lsp/range-format",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspRangeFormatRequestBody>, res: Response) => {
    try {
      const {
        filePath,
        workspaceRoot,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
        options,
      } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      if (
        typeof startLine !== "number" ||
        typeof startCharacter !== "number" ||
        typeof endLine !== "number" ||
        typeof endCharacter !== "number"
      ) {
        return res.status(400).json({
          success: false,
          error: "startLine, startCharacter, endLine, and endCharacter are required",
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      const formatOptions = {
        tabSize: typeof options?.tabSize === "number" ? options.tabSize : 2,
        insertSpaces: typeof options?.insertSpaces === "boolean" ? options.insertSpaces : true,
        trimTrailingWhitespace:
          typeof options?.trimTrailingWhitespace === "boolean" ? options.trimTrailingWhitespace : true,
        insertFinalNewline:
          typeof options?.insertFinalNewline === "boolean" ? options.insertFinalNewline : true,
        trimFinalNewlines:
          typeof options?.trimFinalNewlines === "boolean" ? options.trimFinalNewlines : true,
      };

      coreLsp.setRootPath(workspacePath);
      const edits = await coreLsp.formatRange(
        absolutePath,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
        formatOptions,
      );

      return res.json({ success: true, edits });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to format range" });
    }
  },
);

router.post(
  "/lsp/on-type-format",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspOnTypeFormatRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character, ch, options } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      if (
        typeof line !== "number" ||
        typeof character !== "number" ||
        typeof ch !== "string" ||
        ch.length === 0
      ) {
        return res.status(400).json({ success: false, error: "line, character, and ch are required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      const formatOptions = {
        tabSize: typeof options?.tabSize === "number" ? options.tabSize : 2,
        insertSpaces: typeof options?.insertSpaces === "boolean" ? options.insertSpaces : true,
        trimTrailingWhitespace:
          typeof options?.trimTrailingWhitespace === "boolean" ? options.trimTrailingWhitespace : true,
        insertFinalNewline:
          typeof options?.insertFinalNewline === "boolean" ? options.insertFinalNewline : true,
        trimFinalNewlines:
          typeof options?.trimFinalNewlines === "boolean" ? options.trimFinalNewlines : true,
      };

      coreLsp.setRootPath(workspacePath);
      const edits = await coreLsp.formatOnType(
        absolutePath,
        line,
        character,
        ch,
        formatOptions,
      );

      return res.json({ success: true, edits });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed on type formatting" });
    }
  },
);

router.post(
  "/lsp/workspace-symbols",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspWorkspaceSymbolsRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, query, languageId } = req.body;

      if (typeof query !== "string") {
        return res.status(400).json({ success: false, error: "query is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);

      const symbols = await coreLsp.getWorkspaceSymbols(query, languageId);
      return res.json({ success: true, symbols });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get workspace symbols" });
    }
  },
);

router.post(
  "/lsp/signature-help",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspSignatureHelpRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const signatureHelp = await coreLsp.getSignatureHelp(absolutePath, line, character);
      return res.json({ success: true, signatureHelp });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get signature help" });
    }
  },
);

router.post(
  "/lsp/configuration",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspConfigRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, settings } = req.body;
      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);

      await coreLsp.didChangeConfiguration(settings ?? {});
      return res.json({ success: true });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to update LSP configuration" });
    }
  },
);

router.post(
  "/lsp/watched-files",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspWatchedFilesRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, changes } = req.body;

      if (!Array.isArray(changes)) {
        return res.status(400).json({ success: false, error: "changes array is required" });
      }

      const normalizedChanges = changes
        .filter((change) => typeof change.filePath === "string" && typeof change.type === "number")
        .map((change) => ({
          filePath: String(change.filePath),
          type: change.type as 1 | 2 | 3,
        }));

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);

      await coreLsp.didChangeWatchedFiles(normalizedChanges);
      return res.json({ success: true, count: normalizedChanges.length });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify watched files" });
    }
  },
);

router.post(
  "/lsp/will-save",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspWillSaveRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, reason } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      coreLsp.willSaveDocument(absolutePath, typeof reason === "number" ? reason : 1);
      return res.json({ success: true });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to send willSave" });
    }
  },
);

router.post(
  "/lsp/workspace-folders",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspWorkspaceFoldersRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, added, removed } = req.body;

      const normalizeFolder = (f: { uri?: string; name?: string }) => ({
        uri: typeof f.uri === "string" ? f.uri : "",
        name: typeof f.name === "string" ? f.name : "",
      });

      const addedFolders = Array.isArray(added) ? added.map(normalizeFolder) : [];
      const removedFolders = Array.isArray(removed) ? removed.map(normalizeFolder) : [];

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);

      await coreLsp.didChangeWorkspaceFolders(addedFolders, removedFolders);
      return res.json({ success: true, added: addedFolders.length, removed: removedFolders.length });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify workspace folder changes" });
    }
  },
);

router.post(
  "/lsp/will-create-files",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspFileCreateDeleteRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, filePaths } = req.body;
      if (!Array.isArray(filePaths)) {
        return res.status(400).json({ success: false, error: "filePaths array is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const normalized = filePaths
        .filter((filePath) => typeof filePath === "string" && filePath.trim().length > 0)
        .map((filePath) => (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath)));

      coreLsp.setRootPath(workspacePath);
      const results = await coreLsp.willCreateFiles(normalized);
      return res.json({ success: true, count: normalized.length, results });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify willCreateFiles" });
    }
  },
);

router.post(
  "/lsp/did-create-files",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspFileCreateDeleteRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, filePaths } = req.body;
      if (!Array.isArray(filePaths)) {
        return res.status(400).json({ success: false, error: "filePaths array is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const normalized = filePaths
        .filter((filePath) => typeof filePath === "string" && filePath.trim().length > 0)
        .map((filePath) => (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath)));

      coreLsp.setRootPath(workspacePath);
      await coreLsp.didCreateFiles(normalized);
      return res.json({ success: true, count: normalized.length });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify didCreateFiles" });
    }
  },
);

router.post(
  "/lsp/will-rename-files",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspFileRenameRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, files } = req.body;
      if (!Array.isArray(files)) {
        return res.status(400).json({ success: false, error: "files array is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const normalized = files
        .filter(
          (file) =>
            typeof file.oldFilePath === "string" &&
            file.oldFilePath.trim().length > 0 &&
            typeof file.newFilePath === "string" &&
            file.newFilePath.trim().length > 0,
        )
        .map((file) => ({
          oldFilePath: path.isAbsolute(file.oldFilePath as string)
            ? (file.oldFilePath as string)
            : path.join(workspacePath, String(file.oldFilePath)),
          newFilePath: path.isAbsolute(file.newFilePath as string)
            ? (file.newFilePath as string)
            : path.join(workspacePath, String(file.newFilePath)),
        }));

      coreLsp.setRootPath(workspacePath);
      const results = await coreLsp.willRenameFiles(normalized);
      return res.json({ success: true, count: normalized.length, results });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify willRenameFiles" });
    }
  },
);

router.post(
  "/lsp/did-rename-files",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspFileRenameRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, files } = req.body;
      if (!Array.isArray(files)) {
        return res.status(400).json({ success: false, error: "files array is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const normalized = files
        .filter(
          (file) =>
            typeof file.oldFilePath === "string" &&
            file.oldFilePath.trim().length > 0 &&
            typeof file.newFilePath === "string" &&
            file.newFilePath.trim().length > 0,
        )
        .map((file) => ({
          oldFilePath: path.isAbsolute(file.oldFilePath as string)
            ? (file.oldFilePath as string)
            : path.join(workspacePath, String(file.oldFilePath)),
          newFilePath: path.isAbsolute(file.newFilePath as string)
            ? (file.newFilePath as string)
            : path.join(workspacePath, String(file.newFilePath)),
        }));

      coreLsp.setRootPath(workspacePath);
      await coreLsp.didRenameFiles(normalized);
      return res.json({ success: true, count: normalized.length });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify didRenameFiles" });
    }
  },
);

router.post(
  "/lsp/will-delete-files",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspFileCreateDeleteRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, filePaths } = req.body;
      if (!Array.isArray(filePaths)) {
        return res.status(400).json({ success: false, error: "filePaths array is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const normalized = filePaths
        .filter((filePath) => typeof filePath === "string" && filePath.trim().length > 0)
        .map((filePath) => (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath)));

      coreLsp.setRootPath(workspacePath);
      const results = await coreLsp.willDeleteFiles(normalized);
      return res.json({ success: true, count: normalized.length, results });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify willDeleteFiles" });
    }
  },
);

router.post(
  "/lsp/did-delete-files",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspFileCreateDeleteRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, filePaths } = req.body;
      if (!Array.isArray(filePaths)) {
        return res.status(400).json({ success: false, error: "filePaths array is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const normalized = filePaths
        .filter((filePath) => typeof filePath === "string" && filePath.trim().length > 0)
        .map((filePath) => (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath)));

      coreLsp.setRootPath(workspacePath);
      await coreLsp.didDeleteFiles(normalized);
      return res.json({ success: true, count: normalized.length });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to notify didDeleteFiles" });
    }
  },
);

// ── LSP query routes for editor context-menu actions ────────────────────────

type LspPositionRequestBody = {
  filePath?: string;
  workspaceRoot?: string;
  line?: number;
  character?: number;
  text?: string;
};

type LspRawLocation = {
  uri?: string;
  targetUri?: string;
  range?: { start?: { line?: number; character?: number } };
  targetRange?: { start?: { line?: number; character?: number } };
};

const normalizeLocationResults = (raw: unknown) => {
  const rawLocations = (Array.isArray(raw) ? raw : raw ? [raw] : []) as LspRawLocation[];
  return rawLocations.map((loc) => {
    const uri = loc.uri || loc.targetUri || "";
    const range = loc.range || loc.targetRange;
    return {
      filePath: uri.replace("file://", ""),
      uri,
      line: (range?.start?.line ?? 0) + 1,
      character: (range?.start?.character ?? 0) + 1,
    };
  });
};

router.post(
  "/lsp/hover",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const result = await coreLsp.getHover(absolutePath, line, character);
      return res.json({ success: true, hover: result });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get hover" });
    }
  },
);

router.post(
  "/lsp/definition",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character, text } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const raw = await coreLsp.getDefinition(absolutePath, line, character, text);
      const locations = normalizeLocationResults(raw);

      return res.json({ success: true, locations });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get definition" });
    }
  },
);

router.post(
  "/lsp/declaration",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character, text } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const raw = await coreLsp.getDeclaration(absolutePath, line, character, text);
      const locations = normalizeLocationResults(raw);

      return res.json({ success: true, locations });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get declaration" });
    }
  },
);

router.post(
  "/lsp/type-definition",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const raw = await coreLsp.getTypeDefinition(absolutePath, line, character);
      const locations = normalizeLocationResults(raw);

      return res.json({ success: true, locations });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get type definition" });
    }
  },
);

router.post(
  "/lsp/implementation",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const raw = await coreLsp.getImplementation(absolutePath, line, character);
      const locations = normalizeLocationResults(raw);

      return res.json({ success: true, locations });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get implementation" });
    }
  },
);

router.post(
  "/lsp/references",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const raw = (await coreLsp.getReferences(absolutePath, line, character)) as Array<{
        uri?: string;
        range?: { start?: { line?: number; character?: number } };
      }> | null;
      const references = (raw || []).map((ref) => ({
        filePath: (ref.uri || "").replace("file://", ""),
        uri: ref.uri || "",
        line: (ref.range?.start?.line ?? 0) + 1,
        character: (ref.range?.start?.character ?? 0) + 1,
      }));
      return res.json({ success: true, count: references.length, references });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get references" });
    }
  },
);

router.post(
  "/lsp/document-highlight",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const highlights = await coreLsp.getDocumentHighlight(absolutePath, line, character);
      return res.json({ success: true, highlights: Array.isArray(highlights) ? highlights : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get document highlights" });
    }
  },
);

router.post(
  "/lsp/moniker",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const monikers = await coreLsp.getMoniker(absolutePath, line, character);
      return res.json({ success: true, monikers: Array.isArray(monikers) ? monikers : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get moniker" });
    }
  },
);

router.post(
  "/lsp/completion",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);
      const completion = await coreLsp.getCompletion(absolutePath, line, character);
      return res.json({ success: true, completion });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get completion" });
    }
  },
);

router.post(
  "/lsp/document-symbols",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const symbols = await coreLsp.getDocumentSymbols(absolutePath);
      return res.json({ success: true, symbols: Array.isArray(symbols) ? symbols : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get document symbols" });
    }
  },
);

router.post(
  "/lsp/code-lens",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const codeLens = await coreLsp.getCodeLens(absolutePath);
      return res.json({ success: true, codeLens: Array.isArray(codeLens) ? codeLens : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get code lens" });
    }
  },
);

router.post(
  "/lsp/folding-ranges",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const ranges = await coreLsp.getFoldingRange(absolutePath);
      return res.json({ success: true, ranges: Array.isArray(ranges) ? ranges : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get folding ranges" });
    }
  },
);

router.post(
  "/lsp/selection-range",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const ranges = await coreLsp.getSelectionRange(absolutePath, line, character);
      return res.json({ success: true, ranges: Array.isArray(ranges) ? ranges : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get selection range" });
    }
  },
);

router.post(
  "/lsp/linked-editing-range",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const ranges = await coreLsp.getLinkedEditingRange(absolutePath, line, character);
      return res.json({ success: true, ranges });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get linked editing range" });
    }
  },
);

router.post(
  "/lsp/document-colors",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const colors = await coreLsp.getDocumentColors(absolutePath);
      return res.json({ success: true, colors: Array.isArray(colors) ? colors : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get document colors" });
    }
  },
);

router.post(
  "/lsp/color-presentations",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspColorPresentationRequestBody>, res: Response) => {
    try {
      const {
        filePath,
        workspaceRoot,
        color,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
      } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (
        color == null ||
        typeof startLine !== "number" ||
        typeof startCharacter !== "number" ||
        typeof endLine !== "number" ||
        typeof endCharacter !== "number"
      ) {
        return res.status(400).json({
          success: false,
          error: "color, startLine, startCharacter, endLine, and endCharacter are required",
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const presentations = await coreLsp.getColorPresentations(
        absolutePath,
        color,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
      );
      return res.json({ success: true, presentations: Array.isArray(presentations) ? presentations : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get color presentations" });
    }
  },
);

router.post(
  "/lsp/document-links",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspDiagnosticsRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const links = await coreLsp.getDocumentLinks(absolutePath);
      return res.json({ success: true, links: Array.isArray(links) ? links : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get document links" });
    }
  },
);

router.post(
  "/lsp/semantic-tokens-range",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspRangeRequestBody>, res: Response) => {
    try {
      const {
        filePath,
        workspaceRoot,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
      } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (
        typeof startLine !== "number" ||
        typeof startCharacter !== "number" ||
        typeof endLine !== "number" ||
        typeof endCharacter !== "number"
      ) {
        return res.status(400).json({
          success: false,
          error: "startLine, startCharacter, endLine, and endCharacter are required",
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const semanticTokens = await coreLsp.getSemanticTokensRange(
        absolutePath,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
      );

      if (!semanticTokens) {
        return res.json({ success: false, error: "No semantic tokens available" });
      }

      return res.json({
        success: true,
        data: semanticTokens.data,
        legend: semanticTokens.legend,
        languageId: semanticTokens.languageId,
      });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get semantic tokens" });
    }
  },
);

router.post(
  "/lsp/semantic-tokens-full",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspSemanticTokensFullRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const semanticTokens = await coreLsp.getSemanticTokensFull(absolutePath);

      if (!semanticTokens) {
        return res.json({ success: false, error: "No semantic tokens available" });
      }

      return res.json({
        success: true,
        data: semanticTokens.data,
        resultId: semanticTokens.resultId,
        legend: semanticTokens.legend,
        languageId: semanticTokens.languageId,
      });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get semantic tokens" });
    }
  },
);

router.post(
  "/lsp/semantic-tokens-delta",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspSemanticTokensFullRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, previousResultId } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const semanticTokens = await coreLsp.getSemanticTokensDocumentDelta(
        absolutePath,
        typeof previousResultId === "string" ? previousResultId : undefined,
      );

      if (!semanticTokens) {
        return res.json({ success: false, error: "No semantic token delta available" });
      }

      return res.json({
        success: true,
        data: semanticTokens.data,
        resultId: semanticTokens.resultId,
        edits: semanticTokens.edits,
        legend: semanticTokens.legend,
        languageId: semanticTokens.languageId,
      });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get semantic token delta" });
    }
  },
);

router.post(
  "/lsp/execute-command",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspExecuteCommandRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, command, args, languageId, filePath } = req.body;
      if (typeof command !== "string" || command.trim().length === 0) {
        return res.status(400).json({ success: false, error: "command is required" });
      }

      if (
        typeof languageId !== "string" &&
        (typeof filePath !== "string" || filePath.trim().length === 0)
      ) {
        return res.status(400).json({ success: false, error: "languageId or filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const absolutePath =
        typeof filePath === "string" && filePath.length > 0
          ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
          : undefined;

      const result = await coreLsp.executeWorkspaceCommand(
        command,
        Array.isArray(args) ? args : [],
        typeof languageId === "string" ? languageId : undefined,
        absolutePath,
      );
      return res.json({ success: true, result });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to execute command" });
    }
  },
);

router.post(
  "/lsp/call-hierarchy/prepare",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const items = await coreLsp.prepareCallHierarchy(absolutePath, line, character);
      return res.json({ success: true, items: Array.isArray(items) ? items : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to prepare call hierarchy" });
    }
  },
);

router.post(
  "/lsp/call-hierarchy/incoming",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspCallHierarchyItemRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const calls = await coreLsp.getIncomingCalls(item);
      return res.json({ success: true, calls: Array.isArray(calls) ? calls : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get incoming calls" });
    }
  },
);

router.post(
  "/lsp/call-hierarchy/outgoing",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspCallHierarchyItemRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const calls = await coreLsp.getOutgoingCalls(item);
      return res.json({ success: true, calls: Array.isArray(calls) ? calls : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get outgoing calls" });
    }
  },
);

router.post(
  "/lsp/type-hierarchy/prepare",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspPositionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }
      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const items = await coreLsp.prepareTypeHierarchy(absolutePath, line, character);
      return res.json({ success: true, items: Array.isArray(items) ? items : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to prepare type hierarchy" });
    }
  },
);

router.post(
  "/lsp/type-hierarchy/supertypes",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspCallHierarchyItemRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const items = await coreLsp.getTypeHierarchySupertypes(item);
      return res.json({ success: true, items: Array.isArray(items) ? items : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get type hierarchy supertypes" });
    }
  },
);

router.post(
  "/lsp/type-hierarchy/subtypes",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspCallHierarchyItemRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const items = await coreLsp.getTypeHierarchySubtypes(item);
      return res.json({ success: true, items: Array.isArray(items) ? items : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get type hierarchy subtypes" });
    }
  },
);

router.post(
  "/lsp/inlay-hints",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspRangeRequestBody>, res: Response) => {
    try {
      const {
        filePath,
        workspaceRoot,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
      } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (
        typeof startLine !== "number" ||
        typeof startCharacter !== "number" ||
        typeof endLine !== "number" ||
        typeof endCharacter !== "number"
      ) {
        return res.status(400).json({
          success: false,
          error: "startLine, startCharacter, endLine, and endCharacter are required",
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const hints = await coreLsp.getInlayHints(
        absolutePath,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
      );
      return res.json({ success: true, hints: Array.isArray(hints) ? hints : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get inlay hints" });
    }
  },
);

router.post(
  "/lsp/inline-values",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspInlineValuesRequestBody>, res: Response) => {
    try {
      const {
        filePath,
        workspaceRoot,
        startLine,
        startCharacter,
        endLine,
        endCharacter,
        frameId,
        stoppedStartLine,
        stoppedStartCharacter,
        stoppedEndLine,
        stoppedEndCharacter,
      } = req.body;

      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (
        typeof startLine !== "number" ||
        typeof startCharacter !== "number" ||
        typeof endLine !== "number" ||
        typeof endCharacter !== "number"
      ) {
        return res.status(400).json({
          success: false,
          error: "startLine, startCharacter, endLine, and endCharacter are required",
        });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const inlineValues = await coreLsp.getInlineValues(
        absolutePath,
        {
          start: { line: startLine, character: startCharacter },
          end: { line: endLine, character: endCharacter },
        },
        {
          frameId: typeof frameId === "number" ? frameId : undefined,
          stoppedLocation:
            typeof stoppedStartLine === "number" &&
            typeof stoppedStartCharacter === "number" &&
            typeof stoppedEndLine === "number" &&
            typeof stoppedEndCharacter === "number"
              ? {
                  start: { line: stoppedStartLine, character: stoppedStartCharacter },
                  end: { line: stoppedEndLine, character: stoppedEndCharacter },
                }
              : undefined,
        },
      );

      return res.json({ success: true, inlineValues: Array.isArray(inlineValues) ? inlineValues : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get inline values" });
    }
  },
);

router.post(
  "/lsp/inline-completion",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspInlineCompletionRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, line, character, context } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }
      if (typeof line !== "number" || typeof character !== "number") {
        return res.status(400).json({ success: false, error: "line and character are required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const completion = await coreLsp.getInlineCompletion(
        absolutePath,
        line,
        character,
        context && typeof context === "object" ? context : {},
      );

      return res.json({ success: true, completion });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to get inline completion" });
    }
  },
);

router.post(
  "/lsp/will-save-wait-until",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspWillSaveWaitUntilRequestBody>, res: Response) => {
    try {
      const { filePath, workspaceRoot, reason } = req.body;
      if (typeof filePath !== "string" || filePath.trim().length === 0) {
        return res.status(400).json({ success: false, error: "filePath is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath);
      coreLsp.setRootPath(workspacePath);

      const edits = await coreLsp.willSaveWaitUntil(absolutePath, typeof reason === "number" ? reason : 1);
      return res.json({ success: true, edits: Array.isArray(edits) ? edits : [] });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to run willSaveWaitUntil" });
    }
  },
);

router.post(
  "/lsp/completion/resolve",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspResolveRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId, filePath, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const absolutePath = typeof filePath === "string" && filePath.length > 0
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : undefined;

      const resolved = await coreLsp.resolveCompletionItem(
        item,
        typeof languageId === "string" ? languageId : undefined,
        absolutePath,
      );
      return res.json({ success: true, item: resolved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to resolve completion item" });
    }
  },
);

router.post(
  "/lsp/code-action/resolve",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspResolveRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId, filePath, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const absolutePath = typeof filePath === "string" && filePath.length > 0
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : undefined;

      const resolved = await coreLsp.resolveCodeAction(
        item,
        typeof languageId === "string" ? languageId : undefined,
        absolutePath,
      );
      return res.json({ success: true, item: resolved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to resolve code action" });
    }
  },
);

router.post(
  "/lsp/code-lens/resolve",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspResolveRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId, filePath, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const absolutePath = typeof filePath === "string" && filePath.length > 0
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : undefined;

      const resolved = await coreLsp.resolveCodeLens(
        item,
        typeof languageId === "string" ? languageId : undefined,
        absolutePath,
      );
      return res.json({ success: true, item: resolved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to resolve code lens" });
    }
  },
);

router.post(
  "/lsp/document-link/resolve",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspResolveRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId, filePath, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const absolutePath = typeof filePath === "string" && filePath.length > 0
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : undefined;

      const resolved = await coreLsp.resolveDocumentLink(
        item,
        typeof languageId === "string" ? languageId : undefined,
        absolutePath,
      );
      return res.json({ success: true, item: resolved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to resolve document link" });
    }
  },
);

router.post(
  "/lsp/workspace-symbol/resolve",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspResolveRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);

      const resolved = await coreLsp.resolveWorkspaceSymbol(
        item,
        typeof languageId === "string" ? languageId : undefined,
      );
      return res.json({ success: true, item: resolved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to resolve workspace symbol" });
    }
  },
);

router.post(
  "/lsp/inlay-hint/resolve",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspResolveRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId, filePath, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const absolutePath = typeof filePath === "string" && filePath.length > 0
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : undefined;

      const resolved = await coreLsp.resolveInlayHint(
        item,
        typeof languageId === "string" ? languageId : undefined,
        absolutePath,
      );
      return res.json({ success: true, item: resolved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to resolve inlay hint" });
    }
  },
);

router.post(
  "/lsp/inline-completion/resolve",
  requireDesktopAuth,
  async (req: Request<{}, {}, LspResolveRequestBody>, res: Response) => {
    try {
      const { workspaceRoot, languageId, filePath, item } = req.body;
      if (!item || typeof item !== "object") {
        return res.status(400).json({ success: false, error: "item is required" });
      }

      const workspacePath = workspaceRoot || process.cwd();
      coreLsp.setRootPath(workspacePath);
      const absolutePath = typeof filePath === "string" && filePath.length > 0
        ? (path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath))
        : undefined;

      const resolved = await coreLsp.resolveInlineCompletionItem(
        item,
        typeof languageId === "string" ? languageId : undefined,
        absolutePath,
      );
      return res.json({ success: true, item: resolved });
    } catch (error) {
      const err = error as Error;
      return res.status(500).json({ success: false, error: err.message || "Failed to resolve inline completion item" });
    }
  },
);

// ── Desktop security helpers ────────────────────────────────────────────────

/** True only for IPv4/IPv6 loopback connections. */
function isLoopback(req: Request): boolean {
  const ip = req.socket.remoteAddress ?? "";
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

function hasDesktopAuth(req: Request): boolean {
  const token = process.env.IRIS_DESKTOP_TOKEN;

  if (!process.env.TAURI_BUNDLED || !token) {
    return false;
  }

  if (!isLoopback(req)) {
    return false;
  }

  const raw = req.headers["x-desktop-token"];
  const provided = Array.isArray(raw) ? raw[0] : raw;
  return Boolean(provided && provided === token);
}

/**
 * Reject with 403 unless ALL of:
 *   1. The server was started as a Tauri desktop sidecar (TAURI_BUNDLED=1)
 *   2. The request originates from the loopback interface
 *   3. The X-Desktop-Token header matches the per-launch secret
 *
 * This gates the mutable /keys endpoint so arbitrary web pages or local
 * processes cannot change API keys on behalf of the user.
 */
export function requireDesktopAuth(req: Request, res: Response, next: NextFunction) {
  if (!hasDesktopAuth(req)) {
    return res.status(403).json({ error: "Forbidden" });
  }

  next();
}

// ── API Key management ─────────────────────────────────────────────
// Allowed env vars that the frontend can set via this endpoint.
const ALLOWED_KEY_NAMES = new Set([
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "OLLAMA_BASE_URL",
  "OLLAMA_API_KEY",
  "HF_TOKEN",
]);

// POST /api/agent/keys - Set API keys at runtime (desktop app only)
router.post("/keys", requireDesktopAuth, (req: Request, res: Response) => {
  const keys = req.body?.keys;
  if (!keys || typeof keys !== "object") {
    return res.status(400).json({ success: false, error: "Missing keys object" });
  }

  const applied: string[] = [];

  for (const [name, value] of Object.entries(keys)) {
    if (!ALLOWED_KEY_NAMES.has(name)) continue;

    if (typeof value === "string" && value.length > 0) {
      process.env[name] = value;
      applied.push(name);
    } else if (value === "" || value === null) {
      delete process.env[name];
      applied.push(name);
    }
  }

  // Clear cached agents so they pick up the new keys on next request
  if (applied.length > 0) {
    agentCache.clear();
  }

  res.json({ success: true, applied });
});

// GET /api/agent/keys - Check which keys are configured (never returns values)
router.get("/keys", requireDesktopAuth, (_req: Request, res: Response) => {
  const status: Record<string, boolean> = {};
  for (const name of ALLOWED_KEY_NAMES) {
    status[name] = !!process.env[name];
  }
  res.json({ success: true, keys: status });
});

router.get(
  "/chat-sessions/:sessionId",
  requireDesktopAuth,
  async (req: Request<{ sessionId: string }>, res: Response) => {
    const sessionId = req.params.sessionId?.trim();
    if (!sessionId || !isSafeSessionId(sessionId)) {
      return res.status(400).json({ success: false, error: "Invalid session id" });
    }

    const sessionPath = getRemoteChatSessionPath(sessionId);

    try {
      const raw = await fs.readFile(sessionPath, "utf8");
      const parsed = JSON.parse(raw) as RemoteChatSessionBody;

      if (!Array.isArray(parsed?.messages)) {
        return res.status(404).json({ success: false, error: "Session not found" });
      }

      return res.json({
        id: sessionId,
        title: typeof parsed.title === "string" ? parsed.title : undefined,
        createdAt:
          typeof parsed.createdAt === "number" ? parsed.createdAt : undefined,
        updatedAt:
          typeof parsed.updatedAt === "number" ? parsed.updatedAt : undefined,
        messages: parsed.messages,
      });
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        return res.status(404).json({ success: false, error: "Session not found" });
      }

      return res.status(500).json({ success: false, error: "Failed to read session" });
    }
  },
);

router.put(
  "/chat-sessions/:sessionId",
  requireDesktopAuth,
  async (req: Request<{ sessionId: string }, {}, RemoteChatSessionBody>, res: Response) => {
    const sessionId = req.params.sessionId?.trim();
    if (!sessionId || !isSafeSessionId(sessionId)) {
      return res.status(400).json({ success: false, error: "Invalid session id" });
    }

    if (!Array.isArray(req.body?.messages)) {
      return res.status(400).json({ success: false, error: "messages must be an array" });
    }

    const timestamp = Date.now();
    const payload: RemoteChatSessionBody = {
      id: sessionId,
      title: typeof req.body.title === "string" ? req.body.title : "New Chat",
      createdAt: typeof req.body.createdAt === "number" ? req.body.createdAt : timestamp,
      updatedAt: typeof req.body.updatedAt === "number" ? req.body.updatedAt : timestamp,
      messages: req.body.messages,
    };

    try {
      await fs.mkdir(REMOTE_CHAT_SESSIONS_DIR, { recursive: true });
      await fs.writeFile(
        getRemoteChatSessionPath(sessionId),
        JSON.stringify(payload, null, 2),
        "utf8",
      );

      return res.json({ success: true, syncedAt: timestamp });
    } catch {
      return res.status(500).json({ success: false, error: "Failed to store session" });
    }
  },
);

router.delete(
  "/chat-sessions/:sessionId",
  requireDesktopAuth,
  async (req: Request<{ sessionId: string }>, res: Response) => {
    const sessionId = req.params.sessionId?.trim();
    if (!sessionId || !isSafeSessionId(sessionId)) {
      return res.status(400).json({ success: false, error: "Invalid session id" });
    }

    try {
      await fs.unlink(getRemoteChatSessionPath(sessionId));
      return res.json({ success: true });
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        return res.json({ success: true });
      }

      return res.status(500).json({ success: false, error: "Failed to delete session" });
    }
  },
);

router.post("/mcp/inspect", requireDesktopAuth, async (req: Request, res: Response) => {
  const serverList = sanitizeMcpServers([req.body?.server], 1);
  const server = serverList[0];

  if (!server) {
    return res.status(400).json({ success: false, error: "Invalid MCP server configuration" });
  }

  try {
    const tools = await listMcpServerTools(server, process.cwd());
    return res.json({
      success: true,
      server: {
        id: server.id,
        name: server.name,
        command: server.command,
      },
      tools: tools.map((tool) => ({ name: tool.name, description: tool.description || "" })),
      toolCount: tools.length,
    });
  } catch (error) {
    const err = error as Error;
    return res.status(500).json({
      success: false,
      error: err.message || "Failed to inspect MCP server",
    });
  }
});

router.post("/mcp/call", requireDesktopAuth, async (req: Request<{}, {}, McpCallRequestBody>, res: Response) => {
  console.log("🧩 === MCP TOOL CALL RECEIVED ===");
  console.log("Tool name:", req.body?.toolName);
  console.log("Args keys:", Object.keys(req.body?.args || {}));
  console.log("Workspace root:", req.body?.workspaceRoot);
  console.log("MCP servers:", req.body?.mcpServers);

  const toolName = typeof req.body?.toolName === "string" ? req.body.toolName.trim() : "";
  const args = req.body?.args && typeof req.body.args === "object" && !Array.isArray(req.body.args)
    ? req.body.args
    : {};
  const workspaceRoot = req.body?.workspaceRoot || process.cwd();
  const mcpServers = sanitizeMcpServers(req.body?.mcpServers);

  console.log("Sanitized MCP servers count:", mcpServers.length);

  if (!toolName.startsWith("mcp_")) {
    console.warn("⚠️ Invalid MCP tool name:", toolName);
    return res.status(400).json({ success: false, error: "Invalid MCP tool name" });
  }

  if (mcpServers.length === 0) {
    console.warn("⚠️ No MCP servers configured");
    return res.status(400).json({ success: false, error: "No MCP servers configured" });
  }

  try {
    console.log("🚀 Executing MCP tool:", toolName);
    const result = await executeMcpToolByKey(mcpServers, workspaceRoot, toolName, args);
    console.log("✅ MCP tool execution result:", result);
    return res.json(result);
  } catch (error) {
    const err = error as Error;
    console.error("❌ MCP tool execution error:", err.message);
    console.error("Stack:", err.stack);
    return res.status(500).json({ success: false, error: err.message || "Failed to execute MCP tool" });
  }
});

router.get("/skills", async (_req: Request, res: Response) => {
  try {
    const skills = await getSkillsList();
    res.json({ success: true, skills });
  } catch {
    res.status(500).json({ success: false, error: "Failed to load skills" });
  }
});

// GET /api/agent/tools - List all available Language Model Tools (native + MCP)
router.get("/tools", async (req: Request, res: Response) => {
  try {
    const tools = await getAvailableTools();
    
    res.json({
      success: true,
      count: tools.length,
      tools: tools.map(tool => ({
        name: tool.name,
        description: tool.description,
        tags: tool.tags,
        inputSchema: tool.inputSchema,
      })),
    });
  } catch (error) {
    const err = error as Error;
    console.error("❌ Failed to list tools:", error);
    res.status(500).json({
      success: false,
      error: err.message || "Failed to list tools",
    });
  }
});

export default router;
