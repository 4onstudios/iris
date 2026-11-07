import type { ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { IrisClient } from "@4onstudios/iris-agent";
import {
  getAcpAgentConfig,
  listAcpAgentDescriptors,
  type AgentDescriptor,
} from "./acpAgentConfig";
import { loadDesktopStoredApiKeys, reconcileHydratedDesktopApiKeys, sanitizeApiKeys } from "./acpRuntime";
import { isPathInsideWorkspace } from "./acpWorkspacePath";
export { isPathInsideWorkspace } from "./acpWorkspacePath";
import {
  buildAcpFileChangeArgs,
  buildAcpFileChangeResults,
  extractAcpFileChangeToolCall,
  isAcpFileChangeInsideWorkspace,
  type AcpFileChangeToolCall,
} from "./acpFileChanges";
import { sanitizeMcpServers } from "../library/mcpSettings";

const currentDir = typeof __dirname !== "undefined" ? __dirname : process.cwd();

const BYPASS_APPROVAL_MODES = new Set(["Bypass Approvals", "Autopilot (Preview)", "always", "auto"]);

const CODEX_RUNTIME_ENV_KEYS = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TEMP", "TMP",
  "LANG", "LC_ALL", "LC_CTYPE", "TERM", "COLORTERM",
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
  "CODEX_HOME", "CODEX_PATH", "CODEX_CONFIG", "MODEL_PROVIDER",
  "DEFAULT_AUTH_REQUEST", "OPENAI_BASE_URL", "OPENAI_API_KEY", "CODEX_API_KEY",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy",
  "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS",
  "SystemRoot", "WINDIR", "APPDATA", "LOCALAPPDATA", "USERPROFILE",
  "HOMEDRIVE", "HOMEPATH", "COMSPEC", "PATHEXT",
]);

const codexKeys = (keys: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(keys).filter(([name]) =>
      name === "CODEX_API_KEY" || name === "OPENAI_API_KEY"),
  );

export const isBypassApprovalMode = (approvalMode?: string): boolean =>
  !!approvalMode && BYPASS_APPROVAL_MODES.has(approvalMode);

// Mirrors the ACP SDK's RequestPermissionRequest loosely: the SDK marks these
// optional fields as nullable, so accept null alongside undefined rather than
// forcing callers to narrow at every call site.
type AcpPermissionRequest = {
  sessionId?: string | null;
  toolCall?: {
    toolCallId?: string | null;
    name?: string | null;
    title?: string | null;
    kind?: string | null;
    rawInput?: unknown;
    locations?: ReadonlyArray<{ path?: string | null } | null> | null;
    [key: string]: unknown;
  } | null;
  options: ReadonlyArray<{
    optionId: string;
    name?: string | null;
    kind?: string | null;
  }>;
};

export type AcpPermissionClassification = {
  /**
   * "command" requests can be resolved by the interactive confirmation card,
   * because the client runs the approved command itself. "file_change" and
   * "other" requests cannot: the client has no way to apply a patch or widen a
   * sandbox on the agent's behalf, so routing them to that card would execute
   * their human-readable title (e.g. "Editing files") as a shell command.
   */
  kind: "command" | "file_change" | "other";
  command: string;
  toolName: string;
  rawInput: Record<string, unknown>;
  /** Absolute paths the request would touch, taken from `toolCall.locations`. */
  paths: string[];
};

const readCommandString = (value: unknown): string => {
  if (typeof value === "string") {
    return value.trim();
  }
  if (Array.isArray(value) && value.length > 0 && value.every((part) => typeof part === "string")) {
    if (process.platform === "win32") {
      // The desktop terminal runs PowerShell on Windows.
      return `& ${value.map((part) => `'${part.replace(/'/g, "''")}'`).join(" ")}`;
    }
    return value.map((part) => `'${part.replace(/'/g, "'\\''")}'`).join(" ");
  }
  return "";
};

const TOOL_IDENTIFIER_PATTERN = /^[A-Za-z_][\w.-]*$/;

const isCommandSummary = (name: string, rawInput: Record<string, unknown>): boolean => {
  const command = readCommandString(rawInput.command) || readCommandString(rawInput.cmd);
  const argv = Array.isArray(rawInput.command) ? rawInput.command : rawInput.cmd;
  return name === command ||
    (Array.isArray(argv) && argv.length > 0 && name === argv[0]);
};

export function classifyAcpPermissionRequest(
  request: AcpPermissionRequest,
): AcpPermissionClassification {
  const toolCall = request.toolCall ?? {};
  const rawInput =
    toolCall.rawInput && typeof toolCall.rawInput === "object"
      ? (toolCall.rawInput as Record<string, unknown>)
      : {};
  const paths = (toolCall.locations ?? [])
    .map((location) => (typeof location?.path === "string" ? location.path.trim() : ""))
    .filter((candidate) => candidate.length > 0);

  const command =
    readCommandString(rawInput.command) || readCommandString(rawInput.cmd);

  if (command) {
    // Codex sets `name` to a human-readable command summary (e.g. "touch a.txt"),
    // so only accept it when it actually looks like a tool identifier.
    const name = typeof toolCall.name === "string" ? toolCall.name.trim() : "";
    return {
      kind: "command",
      command,
      toolName: TOOL_IDENTIFIER_PATTERN.test(name) && !isCommandSummary(name, rawInput)
        ? name
        : "runTerminalCommand",
      rawInput,
      paths,
    };
  }

  const title = typeof toolCall.title === "string" ? toolCall.title.trim() : "";
  // The Iris agent titles its permission requests with the bare tool name
  // ("writeFile", "runTerminalCommand"), and maps any tool whose name contains
  // "write"/"edit" to kind "edit". Requiring a prose title keeps those on the
  // explicit-approval path instead of silently auto-approving them as if they
  // were a Codex patch.
  const isFileChange =
    title.length > 0 &&
    !TOOL_IDENTIFIER_PATTERN.test(title) &&
    (toolCall.kind === "edit" || /^edit(?:ing)?\s+files?$/i.test(title));

  return {
    kind: isFileChange ? "file_change" : "other",
    command: "",
    toolName:
      (typeof toolCall.name === "string" && toolCall.name.trim()) ||
      title ||
      "runTerminalCommand",
    rawInput,
    paths,
  };
}

type AcpSessionUpdate = {
  sessionId?: string;
  update?: Record<string, unknown>;
};

type AcpTurnEvent =
  | { type: "thought_delta"; text: string }
  | { type: "text_delta"; text: string }
  | { type: "tool_call"; payload: Record<string, unknown> }
  | { type: "tool_result"; payload: Record<string, unknown> };

type AcpTurnResult = {
  response: string;
  thoughtText?: string;
  thoughtSteps?: string[];
  toolCalls?: Array<Record<string, unknown>>;
  toolResults: Array<Record<string, unknown>>;
  sessionId: string;
  stopReason?: string;
};

type ManagedAcpClient = {
  agentId: string;
  workspace: string;
  chatSessionKey: string;
  acpSessionId: string;
  client: IrisClient;
  process: ChildProcessByStdio<Writable, Readable, null>;
  onSessionUpdate?: (notification: AcpSessionUpdate) => void;
};

/** How long a graceful ACP `close()` may take before we kill the child outright. */
const ACP_CLOSE_TIMEOUT_MS = 2_000;
/** Bound a single ACP turn even when its prompt promise never settles. */
const ACP_PROMPT_TIMEOUT_MS = 10 * 60 * 1_000;
/** Grace period between SIGTERM and SIGKILL for an ACP child that ignores the former. */
const ACP_KILL_GRACE_MS = 2_000;

const isChildRunning = (child: Partial<ChildProcessByStdio<Writable, Readable, null>>): boolean =>
  typeof child.pid === "number" && child.exitCode === null && child.signalCode === null;

/**
 * Closes an ACP client and makes sure its child process actually dies.
 *
 * `IrisClient.close()` only tears down the JSON-RPC transport; it never signals
 * the process. Agents that spawn their own helpers (Codex starts a long-lived
 * `codex app-server`) therefore survive, and every server restart leaks another
 * process tree. Kill the child explicitly, escalating to SIGKILL if it lingers.
 *
 * Takes the client and child on their own rather than a `ManagedAcpClient` so a
 * spawn that fails before it is tracked can be torn down the same way.
 */
const shutdownAcpProcess = async (
  agentId: string,
  client: Pick<IrisClient, "close">,
  process: ChildProcessByStdio<Writable, Readable, null>,
): Promise<void> => {
  const child = process as Partial<ChildProcessByStdio<Writable, Readable, null>>;

  try {
    await Promise.race([
      client.close(),
      new Promise((resolve) => setTimeout(resolve, ACP_CLOSE_TIMEOUT_MS)),
    ]);
  } catch (error) {
    console.warn(`Failed to close ACP client for '${agentId}':`, error);
  }

  if (typeof child.kill !== "function" || !isChildRunning(child)) {
    return;
  }

  try {
    child.kill("SIGTERM");
  } catch (error) {
    console.warn(`Failed to signal ACP child for '${agentId}':`, error);
    return;
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (isChildRunning(child)) {
        try {
          child.kill?.("SIGKILL");
        } catch {
          // The process exited between the check and the signal; nothing to do.
        }
      }
      resolve();
    }, ACP_KILL_GRACE_MS);

    if (typeof child.once === "function") {
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    }
  });
};

const shutdownManagedClient = (managed: ManagedAcpClient): Promise<void> =>
  shutdownAcpProcess(managed.agentId, managed.client, managed.process);

type AcpClientSpawnOptions = {
  agentId: string;
  workspace: string;
  modelId?: string;
  contextWindow?: number;
  apiKeys?: Record<string, string>;
  mcpServers?: Array<Record<string, unknown>>;
  approvalMode?: string;
  terminalAutoApproveRules?: Array<Record<string, unknown>>;
  onSessionUpdate: (notification: AcpSessionUpdate) => void;
};

export const buildEnrichedPrompt = (params: {
  message: string;
  workspaceRoot?: string | null;
  conversationHistory?: Array<{ role?: string; content?: string }>;
  filesInContext?: Array<{
    path?: string;
    name?: string;
    content?: string | null;
    compressedByKnowledgeGraph?: boolean;
    compressedToPreserveContextBudget?: boolean;
  }>;
  contextSummary?: Array<{ id?: string; preview?: string; content?: string }>;
  terminalContext?: string | Record<string, unknown> | null;
  workspaceStructure?: string | null;
  enabledSkills?: Array<string | { id?: string; name?: string; description?: string }>;
}): string => {
  const sections: string[] = [];

  if (typeof params.workspaceRoot === "string" && params.workspaceRoot.trim()) {
    sections.push(
      `## Command Working Directory\n` +
        `Run project commands from this workspace root: \`${params.workspaceRoot.trim()}\`.\n` +
        "Do not infer or substitute another directory unless the request or a discovered project configuration requires it.",
    );
  }

  if (Array.isArray(params.filesInContext) && params.filesInContext.length > 0) {
    const validFiles = params.filesInContext.filter(
      (f) => f && (f.path || f.name) && typeof f.content === "string",
    );
    if (validFiles.length > 0) {
      const formattedFiles = validFiles
        .map((f) => `### File: ${f.path || f.name}\n\`\`\`\n${f.content}\n\`\`\``)
        .join("\n\n");
      sections.push(`## Attached Files in Context\n${formattedFiles}`);
    }

    const referencedFiles = params.filesInContext.filter(
      (file) => file && typeof file.path === "string" &&
        /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(file.path) &&
        typeof file.content !== "string" &&
        !file.compressedByKnowledgeGraph &&
        !file.compressedToPreserveContextBudget,
    );
    if (referencedFiles.length > 0) {
      sections.push(
        "## Attached File References\n" +
        "These files were attached by path, not loaded into the chat. " +
        "Use your file or image tools to inspect them as needed; their contents are not included below.\n" +
        referencedFiles.map((file) => `- ${JSON.stringify(file.path)}`).join("\n"),
      );
    }
  }

  if (params.terminalContext) {
    const termText =
      typeof params.terminalContext === "string"
        ? params.terminalContext
        : JSON.stringify(params.terminalContext, null, 2);
    if (termText.trim()) {
      sections.push(`## Terminal Context\n\`\`\`\n${termText.trim()}\n\`\`\``);
    }
  }

  if (Array.isArray(params.contextSummary) && params.contextSummary.length > 0) {
    const summaryTexts = params.contextSummary
      .map((item) => (item.content || item.preview || "").trim())
      .filter(Boolean);
    if (summaryTexts.length > 0) {
      sections.push(`## Workspace Context & Summary\n${summaryTexts.join("\n\n")}`);
    }
  }

  if (
    typeof params.workspaceStructure === "string" &&
    params.workspaceStructure.trim()
  ) {
    sections.push(`## Workspace Structure\n\`\`\`\n${params.workspaceStructure.trim()}\n\`\`\``);
  }

  if (Array.isArray(params.enabledSkills) && params.enabledSkills.length > 0) {
    const formattedSkills = params.enabledSkills
      .map((skill) => {
        if (typeof skill === "string" && skill.trim()) {
          return `- ${skill.trim()}`;
        }
        if (skill && typeof skill === "object") {
          const name = skill.name || skill.id;
          const desc = skill.description;
          if (name && desc) {
            return `- **${name}**: ${desc}`;
          }
          if (name) {
            return `- **${name}**`;
          }
        }
        return "";
      })
      .filter(Boolean);

    if (formattedSkills.length > 0) {
      sections.push(`## Enabled Skills & Capabilities\n${formattedSkills.join("\n")}`);
    }
  }

  if (Array.isArray(params.conversationHistory) && params.conversationHistory.length > 1) {
    const priorTurns = params.conversationHistory.slice(0, -1);
    if (priorTurns.length > 0) {
      const historyFormatted = priorTurns
        .filter((turn) => turn && typeof turn.content === "string" && turn.content.trim())
        .map((turn) => `**${turn.role === "assistant" ? "Assistant" : "User"}**: ${turn.content}`)
        .join("\n\n");
      if (historyFormatted.trim()) {
        sections.push(`## Prior Conversation History\n${historyFormatted}`);
      }
    }
  }

  if (sections.length === 0) {
    return params.message;
  }

  return `${sections.join("\n\n")}\n\n---\n\n## Current User Request\n${params.message}`;
};

const managedClients = new Map<string, ManagedAcpClient>();
type PendingAcpSpawn = {
  promise: Promise<ManagedAcpClient>;
  cancelled: boolean;
  cancel: () => void;
};
const pendingSpawns = new Map<string, PendingAcpSpawn>();
const promptLocks = new Map<string, Promise<void>>();
let isClosingClients = false;
let closingClients: Promise<void> | null = null;

const withPromptLock = async <T>(
  key: string,
  signal: AbortSignal | undefined,
  run: () => Promise<T>,
): Promise<T> => {
  const previous = promptLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  promptLocks.set(key, queued);
  let handleAbort: (() => void) | undefined;

  try {
    if (signal) {
      await Promise.race([
        previous,
        new Promise<void>((_, reject) => {
          handleAbort = () => reject(new Error("Turn cancelled"));
          signal.addEventListener("abort", handleAbort, { once: true });
          if (signal.aborted) {
            handleAbort();
          }
        }),
      ]);
      if (signal.aborted) {
        throw new Error("Turn cancelled");
      }
    } else {
      await previous;
    }
    return await run();
  } finally {
    if (handleAbort) {
      signal?.removeEventListener("abort", handleAbort);
    }
    release();
    void queued.then(() => {
      if (promptLocks.get(key) === queued) {
        promptLocks.delete(key);
      }
    });
  }
};

export const getMcpServersFingerprint = (
  mcpServers?: Array<Record<string, unknown>>,
): string => {
  if (!mcpServers || mcpServers.length === 0) {
    return "no-mcp";
  }
  const sanitized = sanitizeMcpServers(mcpServers);
  if (!sanitized || sanitized.length === 0) {
    return "no-mcp";
  }
  return sanitized
    .map((s) => {
      const argsFp = Array.isArray(s.args) ? JSON.stringify(s.args) : "";
      const envFp =
        s.env && typeof s.env === "object"
          ? Object.keys(s.env)
              .sort()
              .map((k) => `${k}:${hashSecret(s.env[k] || "")}`)
              .join(";")
          : "";
      const headersFp =
        s.headers && typeof s.headers === "object"
          ? Object.entries(s.headers as Record<string, unknown>)
              .filter((entry): entry is [string, string] => typeof entry[1] === "string")
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, value]) => `${name}:${hashSecret(value)}`)
              .join(";")
          : "";
      return `${s.id || ""}|${s.name || ""}|${s.command || ""}|${s.url || ""}|${s.transport || "streamable-http"}|${argsFp}|${envFp}|${headersFp}|${s.enabled !== false ? "1" : "0"}`;
    })
    .sort()
    .join(",");
};

const hashSecret = (val: string): string => {
  if (!val) return "empty";
  return crypto.createHash("sha256").update(val).digest("hex").slice(0, 16);
};

const makeClientKey = ({
  agentId,
  workspace,
  chatSessionKey,
  modelId,
  contextWindow,
  apiKeys,
  mcpServers,
  approvalMode,
  terminalAutoApproveRules,
}: {
  agentId: string;
  workspace: string;
  chatSessionKey: string;
  modelId?: string;
  contextWindow?: number;
  apiKeys?: Record<string, string>;
  mcpServers?: Array<Record<string, unknown>>;
  approvalMode?: string;
  terminalAutoApproveRules?: Array<Record<string, unknown>>;
}): string => {
  const mcpFp = getMcpServersFingerprint(mcpServers);
  const keysFp = apiKeys
    ? Object.keys(apiKeys)
        .sort()
        .map((k) => `${k}:${hashSecret(apiKeys[k] || "")}`)
        .join(",")
    : "no-keys";
  const rulesFp =
    terminalAutoApproveRules && terminalAutoApproveRules.length > 0
      ? JSON.stringify(terminalAutoApproveRules)
      : "no-rules";
  const contextFp = getAcpAgentConfig(agentId)?.modelSelection === "client"
    ? contextWindow ?? "default"
    : "default";
  return `${agentId}:${workspace}:${chatSessionKey}:${modelId || "default"}:${contextFp}:${approvalMode || "default"}:${keysFp}:${mcpFp}:${rulesFp}`;
};

const MAX_ACP_ERROR_DETAIL_LENGTH = 800;

const getAcpErrorDetail = (data: unknown): string => {
  if (typeof data === "string") {
    return data.trim();
  }
  if (!data || typeof data !== "object") {
    return "";
  }

  const record = data as Record<string, unknown>;
  for (const candidate of [record.details, record.message, record.error]) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
    if (candidate && typeof candidate === "object") {
      const nested = getAcpErrorDetail(candidate);
      if (nested) {
        return nested;
      }
    }
  }

  if (Object.keys(record).length === 0) {
    return "";
  }
  try {
    return JSON.stringify(record);
  } catch {
    return "";
  }
};

/**
 * JSON-RPC errors from ACP agents (e.g. Codex's generic "Internal error") keep
 * the actual cause in `data`; fold it into the message so the chat UI shows it.
 */
export const formatAcpError = (error: unknown): Error => {
  const record = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  const message =
    error instanceof Error
      ? error.message
      : typeof record.message === "string"
        ? record.message
        : String(error);
  let detail = getAcpErrorDetail(record.data);
  if (detail.length > MAX_ACP_ERROR_DETAIL_LENGTH) {
    detail = `${detail.slice(0, MAX_ACP_ERROR_DETAIL_LENGTH)}…`;
  }

  if (/connection got disposed/i.test(`${message} ${detail}`)) {
    const stopped = new Error(
      "The agent runtime stopped while handling this request (for example because the app or its " +
        "server restarted). It will start fresh on your next message; please resend it.",
      { cause: error },
    );
    if (typeof record.code === "number") {
      (stopped as Error & { code?: number }).code = record.code;
    }
    return stopped;
  }

  if (!detail || message.includes(detail)) {
    return error instanceof Error ? error : new Error(message || "ACP request failed");
  }

  const formatted = new Error(message ? `${message}: ${detail}` : detail, { cause: error });
  if (typeof record.code === "number") {
    (formatted as Error & { code?: number }).code = record.code;
  }
  return formatted;
};

export const toAcpMcpServers = (
  mcpServers?: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> | undefined => {
  if (!mcpServers || mcpServers.length === 0) {
    return undefined;
  }
  const sanitized = sanitizeMcpServers(mcpServers);
  if (!sanitized || sanitized.length === 0) {
    return undefined;
  }
  const result: Array<Record<string, unknown>> = [];
  for (const server of sanitized) {
    if (server.enabled === false) {
      continue;
    }
    const name = server.name || server.id || "mcp-server";
    if (typeof server.url === "string" && server.url.trim()) {
      const headers = Object.entries(server.headers || {})
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .map(([headerName, value]) => ({ name: headerName, value }));
      result.push({
        type: server.transport === "sse" ? "sse" : "http",
        name,
        url: server.url,
        headers,
      });
      continue;
    }
    if (typeof server.command === "string" && server.command.trim()) {
      const args = Array.isArray(server.args) ? server.args.map(String) : [];
      const envArr: Array<{ name: string; value: string }> = [];
      if (server.env && typeof server.env === "object") {
        for (const [k, v] of Object.entries(server.env as Record<string, unknown>)) {
          if (typeof v === "string") {
            envArr.push({ name: k, value: v });
          }
        }
      }
      result.push({
        name,
        command: server.command.trim(),
        args,
        env: envArr,
      });
    }
  }
  return result.length > 0 ? result : undefined;
};

const getTextFromContent = (content: unknown): string => {
  if (!content || typeof content !== "object") {
    return "";
  }

  const record = content as Record<string, unknown>;
  return typeof record.text === "string" ? record.text : "";
};

const extractToolOutputText = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(extractToolOutputText).filter(Boolean).join("\n");
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const nestedContent = record.content;
    if (nestedContent !== undefined) {
      const nestedText = extractToolOutputText(nestedContent);
      if (nestedText) {
        return nestedText;
      }
    }

    if (typeof record.text === "string") {
      return record.text;
    }

    try {
      return JSON.stringify(record);
    } catch {
      return String(record);
    }
  }

  return value === undefined || value === null ? "" : String(value);
};

const normalizeToolStatus = (status: unknown): string => {
  const normalized = typeof status === "string" ? status.trim().toLowerCase() : "";
  if (normalized === "failed" || normalized === "error") {
    return "failed";
  }
  if (normalized === "completed" || normalized === "success") {
    return "completed";
  }
  if (
    normalized === "pending_confirmation" ||
    normalized === "waiting_for_confirmation" ||
    normalized === "requires_action"
  ) {
    return "pending_confirmation";
  }
  return "pending";
};

type AcpTurnEventContext = {
  toolNamesById: Map<string, string>;
  toolArgsById: Map<string, unknown>;
  fileChangesById: Map<string, AcpFileChangeToolCall>;
  workspace: string;
};

const resolveAcpToolName = (
  update: Record<string, unknown>,
  rawInput: Record<string, unknown> | undefined,
): string | undefined => {
  const name = typeof update.name === "string" ? update.name.trim() : "";
  if (TOOL_IDENTIFIER_PATTERN.test(name) && !isCommandSummary(name, rawInput || {})) {
    return name;
  }

  // Codex labels terminal tool calls with the command itself (e.g.
  // "rm -f ~/demo.txt"), which the timeline then humanizes into nonsense like
  // "Rm f ~/demo.txt". Map those onto the canonical terminal tool so they get
  // the usual command rendering, with the command surfaced through args.
  const hasCommand =
    typeof rawInput?.command === "string" ||
    Array.isArray(rawInput?.command) ||
    typeof rawInput?.cmd === "string";
  if (hasCommand || update.kind === "execute") {
    return "runTerminalCommand";
  }

  if (name) {
    return name;
  }

  const title = typeof update.title === "string" ? update.title.trim() : "";
  return title || undefined;
};

const toAcpTurnEvents = (
  notification: AcpSessionUpdate,
  context: AcpTurnEventContext,
): AcpTurnEvent[] => {
  const { toolNamesById, toolArgsById, fileChangesById, workspace } = context;
  const update = notification.update;
  if (!update || typeof update !== "object") {
    return [];
  }

  const updateType = typeof update.sessionUpdate === "string" ? update.sessionUpdate : "";

  if (updateType === "agent_message_chunk" || updateType === "agent_thought_chunk") {
    const text = getTextFromContent(update.content);
    if (!text) {
      return [];
    }

    return [
      updateType === "agent_thought_chunk"
        ? { type: "thought_delta", text }
        : { type: "text_delta", text },
    ];
  }

  if (updateType !== "tool_call" && updateType !== "tool_call_update") {
    return [];
  }

  const toolCallId = typeof update.toolCallId === "string" ? update.toolCallId : "";
  const rawInput =
    update.rawInput && typeof update.rawInput === "object" ? update.rawInput : undefined;
  const detectedFileChange = extractAcpFileChangeToolCall(update);
  if (toolCallId && detectedFileChange) {
    const previous = fileChangesById.get(toolCallId);
    // Completion updates usually omit the diff content reported at start.
    if (!previous || detectedFileChange.changes.length > 0) {
      fileChangesById.set(toolCallId, detectedFileChange);
    }
  }
  const fileChange =
    (toolCallId ? fileChangesById.get(toolCallId) : undefined) || detectedFileChange;
  const status = normalizeToolStatus(update.status);
  const rawOutput = update.rawOutput ?? update.content;
  const events: AcpTurnEvent[] = [];
  const fileChangeInsideWorkspace = !fileChange ||
    isAcpFileChangeInsideWorkspace(fileChange, workspace);

  if (updateType === "tool_call") {
    const name = fileChange
      ? fileChange.toolName
      : resolveAcpToolName(update, rawInput as Record<string, unknown> | undefined) || "tool";
    const args = fileChange
      ? fileChangeInsideWorkspace ? buildAcpFileChangeArgs(fileChange, rawInput) : {}
      : rawInput || {};

    if (toolCallId) {
      toolNamesById.set(toolCallId, name);
      toolArgsById.set(toolCallId, args);
    }

    events.push({
      type: "tool_call",
      payload: {
        name,
        toolCallId: toolCallId || undefined,
        args,
        status: "pending",
      },
    });

    if (!fileChange || (status !== "completed" && !(status === "failed" && !fileChangeInsideWorkspace))) {
      return events;
    }
  }

  if (fileChange && (status === "completed" || (!fileChangeInsideWorkspace && status === "failed"))) {
    events.push(
      ...buildAcpFileChangeResults({
        fileChange,
        toolCallId,
        rawInput: rawInput || toolArgsById.get(toolCallId),
        rawOutput,
        workspace,
      }).map((payload) => ({ type: "tool_result" as const, payload })),
    );
    return events;
  }

  const name = fileChange
    ? fileChange.toolName
    : (toolCallId ? toolNamesById.get(toolCallId) : undefined) ||
      resolveAcpToolName(
        update,
        (rawInput as Record<string, unknown> | undefined) ||
          (toolCallId ? toolArgsById.get(toolCallId) : undefined) as
            | Record<string, unknown>
            | undefined,
      ) ||
      "tool";
  const args = fileChange
    ? fileChangeInsideWorkspace
      ? buildAcpFileChangeArgs(fileChange, rawInput || toolArgsById.get(toolCallId))
      : {}
    : rawInput || (toolCallId ? toolArgsById.get(toolCallId) : undefined) || {};

  events.push({
    type: "tool_result",
    payload: {
      name,
      toolCallId: toolCallId || undefined,
      args,
      status,
      result: {
        success: status !== "failed",
        value: rawOutput,
        output: extractToolOutputText(rawOutput),
      },
    },
  });
  return events;
};

const resolveAgentSpawnCommand = (
  rawCommand: string,
  rawArgs: string[]
): { command: string; args: string[] } => {
  if (rawCommand === "iris-agent") {
    const isDev =
      !process.env.TAURI_BUNDLED && process.env.NODE_ENV !== "production";

    if (isDev) {
      const acpTsCandidates = [
        path.resolve(process.cwd(), "src/agent/acp.ts"),
        path.resolve(currentDir, "acp.ts"),
        path.resolve(currentDir, "src/agent/acp.ts"),
        path.resolve(currentDir, "../src/agent/acp.ts"),
      ];

      const tsxCliCandidates = [
        path.resolve(process.cwd(), "node_modules/tsx/dist/cli.mjs"),
        path.resolve(currentDir, "node_modules/tsx/dist/cli.mjs"),
        path.resolve(currentDir, "../node_modules/tsx/dist/cli.mjs"),
        path.resolve(currentDir, "../../node_modules/tsx/dist/cli.mjs"),
      ];

      const acpTs = acpTsCandidates.find((c) => fs.existsSync(c));
      const tsxCli = tsxCliCandidates.find((c) => fs.existsSync(c));

      if (acpTs && tsxCli) {
        return {
          command: process.execPath,
          args: [tsxCli, acpTs, ...rawArgs],
        };
      }
    }

    const candidates = [
      path.resolve(process.cwd(), "node_modules/@4onstudios/iris-agent/dist/cli.js"),
      path.resolve(currentDir, "node_modules/@4onstudios/iris-agent/dist/cli.js"),
      path.resolve(currentDir, "../node_modules/@4onstudios/iris-agent/dist/cli.js"),
      path.resolve(currentDir, "../../node_modules/@4onstudios/iris-agent/dist/cli.js"),
      path.resolve(currentDir, "../../../node_modules/@4onstudios/iris-agent/dist/cli.js"),
    ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return {
          command: process.execPath,
          args: [candidate, ...rawArgs],
        };
      }
    }

    const binCandidates = [
      path.resolve(process.cwd(), "node_modules/.bin/iris-agent"),
      path.resolve(currentDir, "node_modules/.bin/iris-agent"),
      path.resolve(currentDir, "../node_modules/.bin/iris-agent"),
      path.resolve(currentDir, "../../node_modules/.bin/iris-agent"),
    ];

    for (const candidate of binCandidates) {
      if (fs.existsSync(candidate)) {
        return {
          command: candidate,
          args: rawArgs,
        };
      }
    }
  }

  if (rawCommand === "codex-acp") {
    const candidates = [
      path.resolve(process.cwd(), "node_modules/@agentclientprotocol/codex-acp/dist/index.js"),
      path.resolve(currentDir, "node_modules/@agentclientprotocol/codex-acp/dist/index.js"),
      path.resolve(currentDir, "../node_modules/@agentclientprotocol/codex-acp/dist/index.js"),
      path.resolve(currentDir, "../../node_modules/@agentclientprotocol/codex-acp/dist/index.js"),
    ];
    const entrypoint = candidates.find((candidate) => fs.existsSync(candidate));
    if (!entrypoint) {
      throw new Error("Codex ACP is not installed. Run npm install to restore dependencies.");
    }
    return { command: process.execPath, args: [entrypoint, ...rawArgs] };
  }

  return {
    command: rawCommand,
    args: rawArgs,
  };
};

export class AcpClient {
  static listAgents(): AgentDescriptor[] {
    return listAcpAgentDescriptors();
  }

  static async spawn({
    agentId,
    workspace,
    modelId,
    contextWindow,
    apiKeys,
    mcpServers,
    approvalMode,
    terminalAutoApproveRules,
    onSessionUpdate,
  }: AcpClientSpawnOptions): Promise<{
    client: IrisClient;
    process: ChildProcessByStdio<Writable, Readable, null>;
  }> {
    const config = getAcpAgentConfig(agentId);
    if (!config) {
      throw new Error(`Unknown ACP agent '${agentId}'`);
    }

    const storedDesktopKeys = process.env.TAURI_BUNDLED
      ? await loadDesktopStoredApiKeys()
      : null;
    if (process.env.TAURI_BUNDLED) {
      reconcileHydratedDesktopApiKeys(storedDesktopKeys);
    }
    const desktopKeys = sanitizeApiKeys(storedDesktopKeys);
    const validApiKeys = sanitizeApiKeys(apiKeys);
    const localBinPath = path.resolve(process.cwd(), "node_modules/.bin");
    const existingPath = process.env.PATH || "";

    // Sanitize base process environment to never leak desktop sidecar auth tokens
    // or internal Tauri secrets to child agent processes.
    const safeBaseEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (
        typeof v === "string" &&
        k !== "IRIS_DESKTOP_TOKEN" &&
        !k.startsWith("TAURI_PRIVATE_")
      ) {
        safeBaseEnv[k] = v;
      }
    }

    const mergedEnv: Record<string, string> = {
      ...(agentId === "codex"
        ? Object.fromEntries(
            Object.entries(safeBaseEnv).filter(([name]) => CODEX_RUNTIME_ENV_KEYS.has(name)),
          )
        : safeBaseEnv),
      ...(agentId === "codex" ? {} : { IRIS_DESKTOP_TOKEN: "" }),
      PATH: existingPath ? `${localBinPath}${path.delimiter}${existingPath}` : localBinPath,
      ...(agentId === "codex" ? codexKeys(desktopKeys) : desktopKeys),
      ...(agentId === "codex" ? codexKeys(validApiKeys) : validApiKeys),
    };

    if (agentId !== "codex") {
      delete mergedEnv.CODEX_API_KEY;
    }

    if (
      agentId === "codex" &&
      (mergedEnv.CODEX_API_KEY?.trim() || mergedEnv.OPENAI_API_KEY?.trim()) &&
      !mergedEnv.DEFAULT_AUTH_REQUEST
    ) {
      mergedEnv.DEFAULT_AUTH_REQUEST = JSON.stringify({ methodId: "api-key" });
    }

    if (config.modelSelection === "client") {
      const trimmedModelId = modelId?.trim();
      if (trimmedModelId) {
        mergedEnv.AIRIS_ACP_MODEL_ID = trimmedModelId;
        mergedEnv.IRIS_ACP_MODEL_ID = trimmedModelId;
      }
    }

    if (mcpServers !== undefined) {
      const mcpJson = JSON.stringify(mcpServers);
      mergedEnv.AIRIS_MCP_SERVERS = mcpJson;
      mergedEnv.IRIS_MCP_SERVERS = mcpJson;
    }

    if (approvalMode && approvalMode.trim()) {
      mergedEnv.AIRIS_APPROVAL_MODE = approvalMode.trim();
      mergedEnv.IRIS_APPROVAL_MODE = approvalMode.trim();
    }

    // Codex picks its own approval/sandbox preset from INITIAL_AGENT_MODE. Its
    // default ("agent") lets an internal auto-reviewer approve on our behalf, so
    // Default Approvals has to ask for the "workspace-write" preset to get the
    // user-reviewed escalations the confirmation card is built for.
    if (agentId === "codex") {
      mergedEnv.INITIAL_AGENT_MODE = isBypassApprovalMode(approvalMode)
        ? "agent"
        : "workspace-write";
    }

    if (terminalAutoApproveRules && Array.isArray(terminalAutoApproveRules) && terminalAutoApproveRules.length > 0) {
      const rulesJson = JSON.stringify(terminalAutoApproveRules);
      mergedEnv.AIRIS_TERMINAL_AUTO_APPROVE_RULES = rulesJson;
      mergedEnv.IRIS_TERMINAL_AUTO_APPROVE_RULES = rulesJson;
    }

    const rawArgs = config.args(workspace, {
      modelId: config.modelSelection === "client" ? modelId : undefined,
      contextWindow: config.modelSelection === "client" ? contextWindow : undefined,
    });
    const { command, args } = resolveAgentSpawnCommand(config.command, rawArgs);

    return IrisClient.spawn({
      command,
      args,
      cwd: workspace,
      env: mergedEnv,
      clientName: "airis-editor",
      onSessionUpdate: (notification) => {
        onSessionUpdate(notification as AcpSessionUpdate);
      },
      onRequestPermission: async (request) => {
        const isAutoBypass = isBypassApprovalMode(approvalMode);
        const classification = classifyAcpPermissionRequest(request);

        const allow = () => {
          const allowOption =
            request.options.find(
              (opt) =>
                opt.kind === "allow_always" ||
                opt.kind === "allow_once" ||
                /allow|approve|yes/i.test(opt.name || opt.optionId),
            ) || request.options[0];
          return allowOption
            ? ({ outcome: "selected", optionId: allowOption.optionId } as const)
            : null;
        };

        const reject = () => {
          const rejectOption = request.options.find(
            (opt) =>
              opt.kind === "reject_always" ||
              opt.kind === "reject_once" ||
              /reject|deny|cancel|no/i.test(opt.name || opt.optionId),
          );
          return rejectOption
            ? ({ outcome: "selected", optionId: rejectOption.optionId } as const)
            : ({ outcome: "cancelled" } as const);
        };

        if (isAutoBypass && classification.kind !== "file_change") {
          const allowed = allow();
          if (allowed) {
            return allowed;
          }
        }

        // File edits are reviewed after the fact through the Keep/Undo diff flow
        // (the same way the Iris agent's own writes are), so in-workspace edits
        // are approved here instead of being turned into a confirmation card the
        // client could only resolve by running the request title as a shell
        // command.
        //
        // Under `workspace-write` Codex applies in-workspace patches without
        // asking, so a file-change request that reaches us is one it considered
        // out of bounds. Approving those blindly would let the agent edit files
        // anywhere on disk with no card and no diff review, so require every
        // reported path to resolve inside the workspace.
        if (classification.kind === "file_change") {
          const isContained =
            classification.paths.length > 0 &&
            classification.paths.every((candidate) =>
              isPathInsideWorkspace(candidate, workspace),
            );

          if (!isContained) {
            console.warn(
              `[acp] Denied out-of-workspace file change from "${agentId}":`,
              classification.paths.length > 0
                ? classification.paths.join(", ")
                : "(no paths reported)",
            );
            return reject();
          }

          // An always-allow rule would let later edits skip this containment check.
          const allowOnce = request.options.find((opt) => opt.kind === "allow_once");
          if (allowOnce) {
            return { outcome: "selected", optionId: allowOnce.optionId } as const;
          }
          return reject();
        }

        // Anything else that carries no command (e.g. sandbox/permission-profile
        // widening) cannot be carried out by the client, so deny it rather than
        // surface an unexecutable confirmation card.
        if (classification.kind !== "command") {
          return reject();
        }

        // In Default Approvals mode, operations requiring confirmation must NOT
        // automatically execute. Instead, notify the client about the pending confirmation
        // so the interactive CommandConfirmation card is shown in the chat UI.
        const { command, toolName, rawInput } = classification;
        const toolCallId = request.toolCall?.toolCallId || `conf-${Date.now()}`;

        onSessionUpdate({
          sessionId: request.sessionId,
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId,
            name: toolName,
            status: "pending_confirmation",
            rawInput,
            rawOutput: {
              status: "pending_confirmation",
              command,
              action: "run",
              target: "terminal",
              confirmationId: toolCallId,
            },
          },
        });

        // Cancel/reject this ACP step so the backend turn halts cleanly and waits
        // for the user's interactive confirmation response.
        return reject();
      },
    });
  }

  static async getOrCreateManagedClient(
    options: AcpClientSpawnOptions & { chatSessionKey: string },
  ): Promise<ManagedAcpClient> {
    if (isClosingClients) {
      throw new Error("ACP clients are shutting down");
    }
    const config = getAcpAgentConfig(options.agentId);
    if (!config) {
      throw new Error(`Unknown ACP agent '${options.agentId}'`);
    }
    const modelId = config.modelSelection === "client" ? options.modelId : undefined;
    const key = makeClientKey({ ...options, modelId });
    const existing = managedClients.get(key);
    if (existing) {
      existing.onSessionUpdate = options.onSessionUpdate;
      return existing;
    }

    let pending = pendingSpawns.get(key);
    if (!pending) {
      let attempt!: PendingAcpSpawn;
      let spawned: Awaited<ReturnType<typeof AcpClient.spawn>> | undefined;
      let shutdownPromise: Promise<void> | undefined;
      const shutdownSpawned = async (): Promise<void> => {
        if (!spawned) {
          return;
        }
        if (!shutdownPromise) {
          shutdownPromise = shutdownAcpProcess(
            options.agentId,
            spawned.client,
            spawned.process,
          ).catch((error: unknown) => {
            console.warn("Failed to close cancelled ACP client:", error);
          });
        }
        await shutdownPromise;
      };
      const promise = (async () => {
        try {
          let managed: ManagedAcpClient | undefined;
          spawned = await AcpClient.spawn({
            agentId: options.agentId,
            workspace: options.workspace,
            modelId,
            contextWindow: options.contextWindow,
            apiKeys: options.apiKeys,
            mcpServers: options.mcpServers,
            approvalMode: options.approvalMode,
            terminalAutoApproveRules: options.terminalAutoApproveRules,
            onSessionUpdate: (notification) => {
              managed?.onSessionUpdate?.(notification);
            },
          });
          if (attempt.cancelled) {
            await shutdownSpawned();
            throw new Error("Turn cancelled");
          }
          let acpSessionId: string;
          try {
            if (isClosingClients) {
              throw new Error("ACP clients are shutting down");
            }
            const acpMcpServers = toAcpMcpServers(options.mcpServers);
            acpSessionId = await spawned.client.openSession(options.workspace, {
              modelId,
              chatSessionId: options.chatSessionKey,
              mcpServers: acpMcpServers as any,
            });
            if (isClosingClients || attempt.cancelled) {
              throw new Error("ACP clients are shutting down");
            }
          } catch (error) {
            // The child is not tracked yet, so nothing else can clean it up —
            // kill it here or a failed handshake (rejected auth, bad workspace)
            // leaves the agent's process tree running for good.
            await shutdownSpawned();
            throw error;
          }
          if (attempt.cancelled || pendingSpawns.get(key) !== attempt) {
            await shutdownSpawned();
            throw new Error("Turn cancelled");
          }
          managed = {
            agentId: options.agentId,
            workspace: options.workspace,
            chatSessionKey: options.chatSessionKey,
            acpSessionId,
            client: spawned.client,
            process: spawned.process,
            onSessionUpdate: options.onSessionUpdate,
          };
          managedClients.set(key, managed);
          const childProcess = spawned.process as Partial<ChildProcessByStdio<Writable, Readable, null>>;
          if (typeof childProcess.once === "function") {
            childProcess.once("exit", () => {
              AcpClient.discardManagedClient(key, managed);
            });
          }
          return managed;
        } finally {
          if (pendingSpawns.get(key) === attempt) {
            pendingSpawns.delete(key);
          }
        }
      })();
      attempt = {
        promise,
        cancelled: false,
        cancel: () => {
          attempt.cancelled = true;
          if (pendingSpawns.get(key) === attempt) {
            pendingSpawns.delete(key);
          }
          void shutdownSpawned();
        },
      };
      pending = attempt;
      pendingSpawns.set(key, attempt);
    }

    const managed = await pending.promise;
    if (pending.cancelled || managedClients.get(key) !== managed) {
      throw new Error("Turn cancelled");
    }
    managed.onSessionUpdate = options.onSessionUpdate;
    return managed;
  }

  static async prompt({
    agentId,
    workspace,
    modelId,
    contextWindow,
    apiKeys,
    mcpServers,
    approvalMode,
    terminalAutoApproveRules,
    chatSessionKey,
    prompt,
    abortSignal,
    onEvent,
  }: {
    agentId: string;
    workspace: string;
    modelId?: string;
    contextWindow?: number;
    apiKeys?: Record<string, string>;
    mcpServers?: Array<Record<string, unknown>>;
    approvalMode?: string;
    terminalAutoApproveRules?: Array<Record<string, unknown>>;
    chatSessionKey: string;
    prompt: string;
    abortSignal?: AbortSignal;
    onEvent: (event: AcpTurnEvent) => void;
  }): Promise<AcpTurnResult> {
    let response = "";
    let thoughtText = "";
    const toolCalls: Array<Record<string, unknown>> = [];
    const toolResults: Array<Record<string, unknown>> = [];
    const turnEventContext: AcpTurnEventContext = {
      toolNamesById: new Map<string, string>(),
      toolArgsById: new Map<string, unknown>(),
      fileChangesById: new Map<string, AcpFileChangeToolCall>(),
      workspace,
    };

    const clientKey = makeClientKey({
      agentId,
      workspace,
      modelId: getAcpAgentConfig(agentId)?.modelSelection === "client" ? modelId : undefined,
      contextWindow,
      apiKeys,
      mcpServers,
      approvalMode,
      terminalAutoApproveRules,
      chatSessionKey,
    });
    return withPromptLock(clientKey, abortSignal, async () => {
      let managed: ManagedAcpClient | undefined;
      let interrupted = false;
      let rejectInterruption: ((reason: Error) => void) | undefined;
      const interruption = new Promise<never>((_, reject) => {
        rejectInterruption = reject;
      });
      const interrupt = (error: Error) => {
        if (interrupted) {
          return;
        }
        interrupted = true;
        pendingSpawns.get(clientKey)?.cancel();
        if (managed) {
          managed.client.cancel().catch((cancelError) => {
            console.warn("Failed to cancel ACP prompt:", cancelError);
          });
        }
        rejectInterruption?.(error);
      };
      const handleAbort = () => {
        interrupt(new Error("Turn cancelled"));
      };

      abortSignal?.addEventListener("abort", handleAbort, { once: true });
      if (abortSignal?.aborted) {
        handleAbort();
      }
      const promptTimeout = setTimeout(() => {
        interrupt(new Error(
          `ACP prompt exceeded the ${ACP_PROMPT_TIMEOUT_MS / 60_000}-minute timeout.`,
        ));
      }, ACP_PROMPT_TIMEOUT_MS);

      try {
        const managedPromise = AcpClient.getOrCreateManagedClient({
          agentId,
          workspace,
          modelId,
          contextWindow,
          apiKeys,
          mcpServers,
          approvalMode,
          terminalAutoApproveRules,
          chatSessionKey,
          onSessionUpdate: (notification) => {
            if (interrupted) {
              return;
            }
            for (const event of toAcpTurnEvents(notification, turnEventContext)) {
              if (event.type === "text_delta") {
                response += event.text;
              } else if (event.type === "thought_delta") {
                thoughtText += event.text;
              } else if (event.type === "tool_call") {
                toolCalls.push(event.payload);
              } else if (event.type === "tool_result") {
                toolResults.push(event.payload);
              }
              onEvent(event);
            }
          },
        }).catch((error: unknown) => {
          throw formatAcpError(error);
        });
        void managedPromise.then(
          (lateManaged) => {
            if (interrupted) {
              lateManaged.client.cancel().catch((cancelError) => {
                console.warn("Failed to cancel late ACP client:", cancelError);
              });
              AcpClient.discardManagedClient(clientKey, lateManaged);
            }
          },
          () => undefined,
        );

        managed = await Promise.race([managedPromise, interruption]);
        if (interrupted) {
          throw new Error("Turn cancelled");
        }
        const promptResponse = await Promise.race([
          managed.client.prompt(prompt),
          interruption,
        ]);
        const stopReason =
          promptResponse && typeof promptResponse === "object" &&
          typeof (promptResponse as Record<string, unknown>).stopReason === "string"
            ? String((promptResponse as Record<string, unknown>).stopReason)
            : undefined;

        const thoughtSteps = thoughtText.trim().length > 0 ? [thoughtText] : [];

        return {
          response,
          thoughtText,
          thoughtSteps,
          toolCalls,
          toolResults,
          sessionId: managed.acpSessionId,
          stopReason,
        };
      } catch (error) {
        if (!abortSignal?.aborted) {
          console.error(`ACP prompt failed for agent '${agentId}':`, error);
        }
        // Failed or aborted turns can leave the session active or unusable.
        if (managed) {
          AcpClient.discardManagedClient(clientKey, managed);
        }
        throw formatAcpError(error);
      } finally {
        clearTimeout(promptTimeout);
        abortSignal?.removeEventListener("abort", handleAbort);
      }
    });
  }

  static discardManagedClient(key: string, managed: ManagedAcpClient): void {
    if (managedClients.get(key) !== managed) {
      return;
    }
    managedClients.delete(key);
    managed.onSessionUpdate = undefined;
    void shutdownManagedClient(managed).catch((error: unknown) => {
      console.warn("Failed to close discarded ACP client:", error);
    });
  }

  static closeAll(): Promise<void> {
    if (closingClients) {
      return closingClients;
    }
    isClosingClients = true;
    closingClients = (async () => {
      try {
        const clients = Array.from(managedClients.values());
        managedClients.clear();
        for (const client of clients) {
          client.onSessionUpdate = undefined;
        }
        await Promise.allSettled([
          ...clients.map((entry) => shutdownManagedClient(entry)),
          ...Array.from(pendingSpawns.values(), (pending) => pending.promise),
        ]);
      } finally {
        isClosingClients = false;
        closingClients = null;
      }
    })();
    return closingClients;
  }
}
