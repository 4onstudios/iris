import type { ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { IrisClient } from "@4onstudios/iris-agent";
import {
  DEFAULT_ACP_AGENT_ID,
  getAcpAgentConfig,
  listAcpAgentDescriptors,
  type AgentDescriptor,
} from "./acpAgentConfig";
import { loadDesktopStoredApiKeys, sanitizeApiKeys } from "./acpRuntime";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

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
};

type AcpClientSpawnOptions = {
  agentId: string;
  workspace: string;
  modelId?: string;
  apiKeys?: Record<string, string>;
  mcpServers?: Array<Record<string, unknown>>;
  approvalMode?: string;
  terminalAutoApproveRules?: Array<Record<string, unknown>>;
  onSessionUpdate: (notification: AcpSessionUpdate) => void;
};

export const buildEnrichedPrompt = (params: {
  message: string;
  conversationHistory?: Array<{ role?: string; content?: string }>;
  filesInContext?: Array<{ path?: string; name?: string; content?: string }>;
  contextSummary?: Array<{ id?: string; preview?: string; content?: string }>;
  terminalContext?: string | Record<string, unknown> | null;
  workspaceStructure?: string | null;
}): string => {
  const sections: string[] = [];

  if (Array.isArray(params.filesInContext) && params.filesInContext.length > 0) {
    const validFiles = params.filesInContext.filter(
      (f) => f && (f.path || f.name) && typeof f.content === "string" && f.content.length > 0,
    );
    if (validFiles.length > 0) {
      const formattedFiles = validFiles
        .map((f) => `### File: ${f.path || f.name}\n\`\`\`\n${f.content}\n\`\`\``)
        .join("\n\n");
      sections.push(`## Attached Files in Context\n${formattedFiles}`);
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
const sessionUpdateHandlers = new Map<string, (notification: AcpSessionUpdate) => void>();

const getMcpServersFingerprint = (mcpServers?: Array<Record<string, unknown>>): string => {
  if (!mcpServers || mcpServers.length === 0) {
    return "no-mcp";
  }
  return mcpServers
    .map((s) => `${s.id || s.name || s.command}:${s.enabled !== false ? "1" : "0"}`)
    .sort()
    .join(",");
};

const makeClientKey = (
  agentId: string,
  workspace: string,
  chatSessionKey: string,
  modelId?: string,
  mcpServers?: Array<Record<string, unknown>>,
) => `${agentId}:${workspace}:${chatSessionKey}:${modelId || "default"}:${getMcpServersFingerprint(mcpServers)}`;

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
  return "pending";
};

const toAcpTurnEvent = (
  notification: AcpSessionUpdate,
  toolNamesById: Map<string, string>,
): AcpTurnEvent | null => {
  const update = notification.update;
  if (!update || typeof update !== "object") {
    return null;
  }

  const updateType = typeof update.sessionUpdate === "string" ? update.sessionUpdate : "";

  if (updateType === "agent_message_chunk" || updateType === "agent_thought_chunk") {
    const text = getTextFromContent(update.content);
    if (!text) {
      return null;
    }

    return updateType === "agent_thought_chunk"
      ? { type: "thought_delta", text }
      : { type: "text_delta", text };
  }

  if (updateType === "tool_call") {
    const toolCallId = typeof update.toolCallId === "string" ? update.toolCallId : "";
    const name =
      typeof update.name === "string" && update.name.trim()
        ? update.name.trim()
        : typeof update.title === "string" && update.title.trim()
          ? update.title.trim()
          : "tool";

    if (toolCallId) {
      toolNamesById.set(toolCallId, name);
    }

    return {
      type: "tool_call",
      payload: {
        name,
        toolCallId: toolCallId || undefined,
        args:
          update.rawInput && typeof update.rawInput === "object"
            ? update.rawInput
            : {},
        status: "pending",
      },
    };
  }

  if (updateType === "tool_call_update") {
    const toolCallId = typeof update.toolCallId === "string" ? update.toolCallId : "";
    const rawOutput = update.rawOutput ?? update.content;
    const name =
      (toolCallId ? toolNamesById.get(toolCallId) : undefined) ||
      (typeof update.name === "string" && update.name.trim() ? update.name.trim() : "tool");

    return {
      type: "tool_result",
      payload: {
        name,
        toolCallId: toolCallId || undefined,
        status: normalizeToolStatus(update.status),
        result: {
          success: normalizeToolStatus(update.status) !== "failed",
          value: rawOutput,
          output: extractToolOutputText(rawOutput),
        },
      },
    };
  }

  return null;
};

const resolveAgentSpawnCommand = (
  rawCommand: string,
  rawArgs: string[]
): { command: string; args: string[] } => {
  if (rawCommand === "iris-agent") {
    const candidates = [
      path.resolve(process.cwd(), "node_modules/@4onstudios/iris-agent/dist/cli.js"),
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

    const desktopKeys = sanitizeApiKeys(await loadDesktopStoredApiKeys());
    const validApiKeys = sanitizeApiKeys(apiKeys);
    const localBinPath = path.resolve(process.cwd(), "node_modules/.bin");
    const existingPath = process.env.PATH || "";
    const mergedEnv: Record<string, string> = {
      ...(process.env as Record<string, string>),
      PATH: existingPath ? `${localBinPath}:${existingPath}` : localBinPath,
      ...desktopKeys,
      ...validApiKeys,
    };

    if (modelId && modelId.trim()) {
      mergedEnv.AIRIS_ACP_MODEL_ID = modelId.trim();
      mergedEnv.IRIS_ACP_MODEL_ID = modelId.trim();
    }

    if (mcpServers && mcpServers.length > 0) {
      const mcpJson = JSON.stringify(mcpServers);
      mergedEnv.AIRIS_MCP_SERVERS = mcpJson;
      mergedEnv.IRIS_MCP_SERVERS = mcpJson;
    }

    if (approvalMode && approvalMode.trim()) {
      mergedEnv.AIRIS_APPROVAL_MODE = approvalMode.trim();
      mergedEnv.IRIS_APPROVAL_MODE = approvalMode.trim();
    }

    if (terminalAutoApproveRules && Array.isArray(terminalAutoApproveRules) && terminalAutoApproveRules.length > 0) {
      const rulesJson = JSON.stringify(terminalAutoApproveRules);
      mergedEnv.AIRIS_TERMINAL_AUTO_APPROVE_RULES = rulesJson;
      mergedEnv.IRIS_TERMINAL_AUTO_APPROVE_RULES = rulesJson;
    }

    const rawArgs = config.args(workspace, { modelId });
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
    });
  }

  static async getOrCreateManagedClient({
    agentId = DEFAULT_ACP_AGENT_ID,
    workspace,
    modelId,
    apiKeys,
    mcpServers,
    approvalMode,
    terminalAutoApproveRules,
    chatSessionKey,
    onSessionUpdate,
  }: AcpClientSpawnOptions & { chatSessionKey: string }): Promise<ManagedAcpClient> {
    const key = makeClientKey(agentId, workspace, chatSessionKey, modelId, mcpServers);
    sessionUpdateHandlers.set(key, onSessionUpdate);
    const existing = managedClients.get(key);
    if (existing) {
      return existing;
    }

    const spawned = await AcpClient.spawn({
      agentId,
      workspace,
      modelId,
      apiKeys,
      mcpServers,
      approvalMode,
      terminalAutoApproveRules,
      onSessionUpdate: (notification) => {
        sessionUpdateHandlers.get(key)?.(notification);
      },
    });
    const acpSessionId = await spawned.client.openSession(workspace);
    const managed: ManagedAcpClient = {
      agentId,
      workspace,
      chatSessionKey,
      acpSessionId,
      client: spawned.client,
      process: spawned.process,
    };
    managedClients.set(key, managed);
    return managed;
  }

  static async prompt({
    agentId,
    workspace,
    modelId,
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
    const toolResults: Array<Record<string, unknown>> = [];
    const toolNamesById = new Map<string, string>();

    const managed = await AcpClient.getOrCreateManagedClient({
      agentId,
      workspace,
      modelId,
      apiKeys,
      mcpServers,
      approvalMode,
      terminalAutoApproveRules,
      chatSessionKey,
      onSessionUpdate: (notification) => {
        const event = toAcpTurnEvent(notification, toolNamesById);
        if (!event) {
          return;
        }

        if (event.type === "text_delta") {
          response += event.text;
        } else if (event.type === "tool_result") {
          toolResults.push(event.payload);
        }
        onEvent(event);
      },
    });

    if (abortSignal?.aborted) {
      await managed.client.cancel().catch(() => {});
      throw new Error("Turn cancelled");
    }

    const handleAbort = () => {
      managed.client.cancel().catch((err) => {
        console.warn("Failed to cancel ACP prompt on abort:", err);
      });
    };

    abortSignal?.addEventListener("abort", handleAbort, { once: true });

    try {
      const promptResponse = await managed.client.prompt(prompt);
      const stopReason =
        promptResponse && typeof promptResponse === "object" &&
        typeof (promptResponse as Record<string, unknown>).stopReason === "string"
          ? String((promptResponse as Record<string, unknown>).stopReason)
          : undefined;

      return {
        response,
        toolResults,
        sessionId: managed.acpSessionId,
        stopReason,
      };
    } finally {
      abortSignal?.removeEventListener("abort", handleAbort);
    }
  }

  static async closeAll(): Promise<void> {
    const clients = Array.from(managedClients.values());
    managedClients.clear();
    sessionUpdateHandlers.clear();
    await Promise.allSettled(clients.map((entry) => entry.client.close()));
  }
}
