import type { ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { IrisClient } from "@4onstudios/iris-agent";
import {
  DEFAULT_ACP_AGENT_ID,
  getAcpAgentConfig,
  listAcpAgentDescriptors,
  type AgentDescriptor,
} from "./acpAgentConfig";
import { loadDesktopStoredApiKeys, sanitizeApiKeys } from "./acpRuntime";
import { sanitizeMcpServers } from "../library/mcpSettings";

const currentDir = typeof __dirname !== "undefined" ? __dirname : process.cwd();

const BYPASS_APPROVAL_MODES = new Set(["Bypass Approvals", "Autopilot (Preview)", "always", "auto"]);

export const isBypassApprovalMode = (approvalMode?: string): boolean =>
  !!approvalMode && BYPASS_APPROVAL_MODES.has(approvalMode);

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
  workspaceRoot?: string | null;
  conversationHistory?: Array<{ role?: string; content?: string }>;
  filesInContext?: Array<{ path?: string; name?: string; content?: string }>;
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
const pendingSpawns = new Map<string, Promise<ManagedAcpClient>>();
const sessionUpdateHandlers = new Map<string, (notification: AcpSessionUpdate) => void>();

const getMcpServersFingerprint = (mcpServers?: Array<Record<string, unknown>>): string => {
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
      return `${s.id || ""}|${s.name || ""}|${s.command || ""}|${argsFp}|${envFp}|${s.enabled !== false ? "1" : "0"}`;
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
  apiKeys,
  mcpServers,
  approvalMode,
  terminalAutoApproveRules,
}: {
  agentId: string;
  workspace: string;
  chatSessionKey: string;
  modelId?: string;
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
  return `${agentId}:${workspace}:${chatSessionKey}:${modelId || "default"}:${approvalMode || "default"}:${keysFp}:${mcpFp}:${rulesFp}`;
};

const toAcpMcpServers = (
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

const toAcpTurnEvent = (
  notification: AcpSessionUpdate,
  toolNamesById: Map<string, string>,
  toolArgsById: Map<string, unknown>,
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
    const args =
      update.rawInput && typeof update.rawInput === "object"
        ? update.rawInput
        : {};

    if (toolCallId) {
      toolNamesById.set(toolCallId, name);
      toolArgsById.set(toolCallId, args);
    }

    return {
      type: "tool_call",
      payload: {
        name,
        toolCallId: toolCallId || undefined,
        args,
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
    const args =
      (update.rawInput && typeof update.rawInput === "object" ? update.rawInput : undefined) ||
      (toolCallId ? toolArgsById.get(toolCallId) : undefined) ||
      {};

    return {
      type: "tool_result",
      payload: {
        name,
        toolCallId: toolCallId || undefined,
        args,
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

    const desktopKeys = process.env.TAURI_BUNDLED
      ? sanitizeApiKeys(await loadDesktopStoredApiKeys())
      : {};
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
      ...safeBaseEnv,
      IRIS_DESKTOP_TOKEN: "",
      PATH: existingPath ? `${localBinPath}${path.delimiter}${existingPath}` : localBinPath,
      ...desktopKeys,
      ...validApiKeys,
    };

    if (modelId && modelId.trim()) {
      mergedEnv.AIRIS_ACP_MODEL_ID = modelId.trim();
      mergedEnv.IRIS_ACP_MODEL_ID = modelId.trim();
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
      onRequestPermission: async (request) => {
        const isAutoBypass = isBypassApprovalMode(approvalMode);

        if (isAutoBypass) {
          const allowOption =
            request.options.find(
              (opt) =>
                opt.kind === "allow_always" ||
                opt.kind === "allow_once" ||
                /allow|approve|yes/i.test(opt.name || opt.optionId),
            ) || request.options[0];
          if (allowOption) {
            return { outcome: "selected", optionId: allowOption.optionId };
          }
        }

        // In Default Approvals mode, operations requiring confirmation must NOT
        // automatically execute. Instead, notify the client about the pending confirmation
        // so the interactive CommandConfirmation card is shown in the chat UI.
        const rawInput =
          request.toolCall?.rawInput && typeof request.toolCall.rawInput === "object"
            ? (request.toolCall.rawInput as Record<string, unknown>)
            : {};
        const command =
          typeof rawInput.command === "string" && rawInput.command.trim()
            ? rawInput.command.trim()
            : typeof rawInput.cmd === "string" && rawInput.cmd.trim()
              ? rawInput.cmd.trim()
              : typeof request.toolCall?.title === "string"
                ? request.toolCall.title
                : "";

        const toolName =
          (typeof request.toolCall?.name === "string" && request.toolCall.name.trim()) ||
          (typeof request.toolCall?.title === "string" && request.toolCall.title.trim()) ||
          "runTerminalCommand";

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
        const rejectOption = request.options.find(
          (opt) =>
            opt.kind === "reject_always" ||
            opt.kind === "reject_once" ||
            /reject|deny|cancel|no/i.test(opt.name || opt.optionId),
        );
        if (rejectOption) {
          return { outcome: "selected", optionId: rejectOption.optionId };
        }
        return { outcome: "cancelled" };
      },
    });
  }

  static async getOrCreateManagedClient(
    options: AcpClientSpawnOptions & { chatSessionKey: string },
  ): Promise<ManagedAcpClient> {
    const key = makeClientKey(options);
    sessionUpdateHandlers.set(key, options.onSessionUpdate);
    const existing = managedClients.get(key);
    if (existing) {
      return existing;
    }

    let inFlight = pendingSpawns.get(key);
    if (!inFlight) {
      inFlight = (async () => {
        try {
          const spawned = await AcpClient.spawn({
            agentId: options.agentId,
            workspace: options.workspace,
            modelId: options.modelId,
            apiKeys: options.apiKeys,
            mcpServers: options.mcpServers,
            approvalMode: options.approvalMode,
            terminalAutoApproveRules: options.terminalAutoApproveRules,
            onSessionUpdate: (notification) => {
              sessionUpdateHandlers.get(key)?.(notification);
            },
          });
          const acpMcpServers = toAcpMcpServers(options.mcpServers);
          const acpSessionId = await spawned.client.openSession(options.workspace, {
            modelId: options.modelId,
            chatSessionId: options.chatSessionKey,
            mcpServers: acpMcpServers as any,
          });
          const managed: ManagedAcpClient = {
            agentId: options.agentId,
            workspace: options.workspace,
            chatSessionKey: options.chatSessionKey,
            acpSessionId,
            client: spawned.client,
            process: spawned.process,
          };
          managedClients.set(key, managed);
          return managed;
        } finally {
          pendingSpawns.delete(key);
        }
      })();
      pendingSpawns.set(key, inFlight);
    }

    return inFlight;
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
    maxSteps,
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
    maxSteps?: number;
    abortSignal?: AbortSignal;
    onEvent: (event: AcpTurnEvent) => void;
  }): Promise<AcpTurnResult> {
    let response = "";
    let thoughtText = "";
    const toolCalls: Array<Record<string, unknown>> = [];
    const toolResults: Array<Record<string, unknown>> = [];
    const toolNamesById = new Map<string, string>();
    const toolArgsById = new Map<string, unknown>();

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
        const event = toAcpTurnEvent(notification, toolNamesById, toolArgsById);
        if (!event) {
          return;
        }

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
      const promptResponse = await managed.client.prompt(
        prompt,
        typeof maxSteps === "number" ? { maxSteps } : undefined,
      );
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
