import * as acp from "@agentclientprotocol/sdk";
import { Readable, Writable } from "node:stream";

import { createCodingAgent } from "./index";
import {
  assertAcpRuntimeIsConfigured,
  hydrateDesktopApiKeys,
} from "./acpRuntime";
import {
  appendToolConversationTurns,
  extractTextFromResult,
  getChunkString,
  getToolArgs,
  getToolCallId,
  getToolKind,
  getToolTitle,
  normalizePromptText,
} from "./acpHelpers";
import { sanitizeMcpServers, toStableMcpFingerprint, type McpServerConfig } from "../library/mcpSettings";
import { AgentRegistry, type AgentDescriptor } from "./host";

// ACP is intentionally exposed as a standalone stdio entrypoint so ACP-compatible
// hosts can reuse the Iris coding agent without depending on the main Iris HTTP server.

type AgentRuntime = Awaited<ReturnType<typeof createCodingAgent>>;

type AgentRuntimeWithApproval = AgentRuntime;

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

type IrisAcpOptions = {
  modelId?: string;
  workspacePath?: string;
  name?: string;
  mcpServers?: McpServerConfig[];
  preferredAgentId?: string;
};

type IrisSessionState = {
  cwd: string;
  mcpServers: McpServerConfig[];
  conversation: Array<{
    role: "user" | "assistant" | "system" | "tool";
    content: string;
    toolCalls?: Array<Record<string, unknown>>;
  }>;
  abortController: AbortController | null;
};

const sessionStore = new Map<string, IrisSessionState>();
const agentCache = new Map<string, Promise<AgentRuntimeWithApproval>>();

const getDefaultWorkspacePath = (): string => process.cwd();

const randomSessionId = (): string => {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `session_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
};

const isTruthy = (value: string | undefined): boolean => {
  if (!value) {
    return false;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
};

const getExternalAgentDescriptor = (): AgentDescriptor => {
  const configuredId = process.env.IRIS_ACP_EXTERNAL_AGENT_ID?.trim();
  const configuredName = process.env.IRIS_ACP_EXTERNAL_AGENT_NAME?.trim();
  const id = configuredId && configuredId.length > 0 ? configuredId : "external-agent";

  return {
    id,
    name: configuredName && configuredName.length > 0 ? configuredName : "External Agent (Shim)",
    version: "0.1.0",
    source: "external",
    description: "Feature-flagged external agent registration hook for ACP host integration.",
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

const collectToolCalls = (
  result: Record<string, unknown>,
): Array<Record<string, unknown>> => {
  const collected: Array<Record<string, unknown>> = [];

  if (Array.isArray(result.toolCalls)) {
    for (const item of result.toolCalls) {
      if (item && typeof item === "object") {
        collected.push(item as Record<string, unknown>);
      }
    }
  }

  const steps = Array.isArray(result.steps) ? result.steps : [];
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const content = (step as Record<string, unknown>).content;
    if (!Array.isArray(content)) continue;

    for (const item of content) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (typeof record.toolName !== "string" && typeof record.toolCallId !== "string") {
        continue;
      }

      if (record.type === "tool-call" || record.type === "tool_call" || record.type === "tool_suspended") {
        collected.push(record);
      }
    }
  }

  return collected;
};

const getSuspendedToolCalls = (result: Record<string, unknown>): Array<Record<string, unknown>> => {
  return collectToolCalls(result).filter((toolCall) => {
    const status = typeof toolCall.status === "string" ? toolCall.status.toLowerCase() : "";
    return toolCall.type === "tool_suspended" || status === "pending_confirmation";
  });
};

const getOrCreateAgentRuntime = async (
  modelId: string,
  workspacePath: string,
  mcpServers: McpServerConfig[],
  preferredAgentId?: string,
): Promise<AgentRuntimeWithApproval> => {
  const normalizedServers = sanitizeMcpServers(mcpServers);
  const normalizedPreferredAgentId = preferredAgentId?.trim() || "";
  const cacheKey = `${modelId}:${workspacePath}:${toStableMcpFingerprint(normalizedServers)}:${normalizedPreferredAgentId}`;
  const existing = agentCache.get(cacheKey);

  if (existing) {
    return existing;
  }

  const registry = new AgentRegistry<AgentRuntimeWithApproval>();
  registry.registerBuiltin(
    IRIS_DEFAULT_AGENT_DESCRIPTOR,
    () =>
      createCodingAgent(modelId, workspacePath, {
        mcpServers: normalizedServers,
      }),
    { asDefault: true },
  );

  if (isTruthy(process.env.IRIS_ACP_ENABLE_EXTERNAL_AGENT_SHIM)) {
    const externalDescriptor = getExternalAgentDescriptor();
    registry.registerExternal(
      externalDescriptor,
      () =>
        createCodingAgent(modelId, workspacePath, {
          mcpServers: normalizedServers,
        }),
    );
  }

  const created = registry.createRuntime(normalizedPreferredAgentId || undefined);
  agentCache.set(cacheKey, created);

  try {
    return await created;
  } catch (error) {
    agentCache.delete(cacheKey);
    throw error;
  }
};

type AcpSessionClient = {
  notify: (method: unknown, payload: unknown) => Promise<unknown>;
  request: (method: unknown, payload: unknown) => Promise<{
    outcome?: {
      outcome?: string;
      optionId?: string;
    };
  }>;
};

type AgentTurnResult = {
  result: Record<string, unknown>;
  assistantText: string;
};

type ResolvedAgentResult = Record<string, unknown> & {
  text: string;
  streamedText: string;
};

type AgentTurnOutput = {
  fullStream: ReadableStream<unknown>;
  getFullOutput: () => Promise<Record<string, unknown>>;
};

const streamAgentTurn = async (
  output: AgentTurnOutput,
  sessionId: string,
  client: AcpSessionClient,
): Promise<AgentTurnResult> => {
  const reader = output.fullStream.getReader();
  const pendingToolCalls = new Map<
    string,
    {
      toolCallId: string;
      title: string;
      kind: string;
      rawInput: Record<string, unknown>;
    }
  >();

  let assistantText = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      if (!value || typeof value !== "object") {
        continue;
      }

      const chunk = value as Record<string, unknown>;
      const chunkType = getChunkString(chunk, "type");

      if (chunkType === "text-delta") {
        const textDelta = getChunkString(chunk, "textDelta");
        if (textDelta.length > 0) {
          assistantText += textDelta;
          await client.notify(acp.methods.client.session.update, {
            sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: {
                type: "text",
                text: textDelta,
              },
            },
          } as unknown as acp.SessionNotification);
        }
        continue;
      }

      if (
        chunkType === "tool-call-streaming-start" ||
        chunkType === "tool-call-delta" ||
        chunkType === "tool-call"
      ) {
        const toolCallId = getChunkString(chunk, "toolCallId") || "tool-call";
        const title = getChunkString(chunk, "toolName") || getChunkString(chunk, "name") || "Tool call";
        const kind = getChunkString(chunk, "toolType") || getChunkString(chunk, "type") || "execute";
        const existing = pendingToolCalls.get(toolCallId) || {
          toolCallId,
          title,
          kind,
          rawInput: {},
        };

        const argsTextDelta = getChunkString(chunk, "argsTextDelta");
        if (argsTextDelta.length > 0) {
          existing.rawInput = {
            ...existing.rawInput,
            argsTextDelta,
          };
        }

        pendingToolCalls.set(toolCallId, existing);

        await client.notify(acp.methods.client.session.update, {
          sessionId,
          update: {
            sessionUpdate: "tool_call",
            toolCallId,
            title,
            kind,
            status: "pending",
            content: [],
            rawInput: existing.rawInput,
          },
        } as unknown as acp.SessionNotification);
      }
    }
  } finally {
    reader.releaseLock();
  }

  return {
    result: await output.getFullOutput(),
    assistantText,
  };
};

const resolveAgentResult = async (
  runtime: AgentRuntimeWithApproval,
  initialMessages: Array<{ role: string; content: string }>,
  sessionId: string,
  client: AcpSessionClient,
  session: IrisSessionState,
): Promise<ResolvedAgentResult> => {
  let output = (await runtime.stream(initialMessages as any)) as unknown as AgentTurnOutput;
  let lastResult: Record<string, unknown> = {};
  let streamedText = "";

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const turn = await streamAgentTurn(output, sessionId, client);
    lastResult = turn.result;
    streamedText += turn.assistantText;

    const suspendedTools = getSuspendedToolCalls(turn.result);
    if (suspendedTools.length === 0) {
      appendToolConversationTurns(session, turn.result);
      return {
        ...turn.result,
        text: streamedText.length > 0 ? streamedText : extractTextFromResult(turn.result),
        streamedText,
      };
    }

    const toolCall = suspendedTools[0];
    const toolCallId = getToolCallId(toolCall, 0);
    const title = getToolTitle(toolCall);
    const kind = getToolKind(toolCall);
    const args = getToolArgs(toolCall);
    const runId = typeof turn.result.runId === "string" ? turn.result.runId : undefined;

    await client.notify(acp.methods.client.session.update, {
      sessionId,
      update: {
        sessionUpdate: "tool_call",
        toolCallId,
        title,
        kind,
        status: "pending",
        content: [],
        rawInput: args,
      },
    } as unknown as acp.SessionNotification);

    const permission = await client.request(
      acp.methods.client.session.requestPermission,
      {
        sessionId,
        toolCall: {
          toolCallId,
          title,
          kind,
          status: "pending",
          content: [],
          rawInput: args,
        },
        options: [
          { kind: "allow_once", name: "Allow", optionId: "allow" },
          { kind: "reject_once", name: "Reject", optionId: "reject" },
        ],
      } as unknown as acp.RequestPermissionRequest,
    );

    const approved =
      permission.outcome?.outcome === "selected" &&
      permission.outcome?.optionId === "allow";

    await client.notify(acp.methods.client.session.update, {
      sessionId,
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: approved ? "completed" : "rejected",
        rawOutput: {
          approved,
          outcome: permission.outcome,
        },
      },
    } as unknown as acp.SessionNotification);

    if (!approved) {
      appendToolConversationTurns(session, turn.result, {
        approved: false,
        toolCallId,
        title,
        kind,
        rawInput: args,
        outcome: permission.outcome,
      });
      return {
        ...turn.result,
        stopReason: "cancelled",
        text: streamedText.length > 0 ? streamedText : extractTextFromResult(turn.result),
        streamedText,
      };
    }

    if (!runId || typeof runtime.approveToolCall !== "function") {
      appendToolConversationTurns(session, turn.result, {
        approved: true,
        toolCallId,
        title,
        kind,
        rawInput: args,
        outcome: permission.outcome,
      });
      return {
        ...turn.result,
        text: streamedText.length > 0 ? streamedText : extractTextFromResult(turn.result),
        streamedText,
      };
    }

    output = (await runtime.approveToolCall({
      runId,
      toolCallId,
    })) as unknown as AgentTurnOutput;
  }

  return {
    ...lastResult,
    text: streamedText.length > 0 ? streamedText : extractTextFromResult(lastResult),
    streamedText,
  };
};

const getResultText = (result: Record<string, unknown>): string => {
  if (typeof result.text === "string" && result.text.trim().length > 0) {
    return result.text.trim();
  }

  return extractTextFromResult(result);
};

export const createIrisAcpApp = (options: IrisAcpOptions = {}) => {
  const appName = options.name || "iris-agent";
  const defaultModelId = options.modelId || process.env.IRIS_ACP_MODEL_ID || "gpt-4o";
  const defaultWorkspacePath = options.workspacePath || process.env.IRIS_ACP_WORKSPACE || getDefaultWorkspacePath();
  const defaultMcpServers = options.mcpServers || [];
  const defaultPreferredAgentId = options.preferredAgentId || process.env.IRIS_ACP_PREFERRED_AGENT_ID || "";

  return acp
    .agent({ name: appName })
    .onRequest(acp.methods.agent.initialize, async () => ({
      protocolVersion: acp.PROTOCOL_VERSION,
      agentCapabilities: {
        loadSession: false,
      },
      authMethods: [],
    }))
    .onRequest(acp.methods.agent.session.new, async (ctx) => {
      const sessionId = randomSessionId();
      const cwd = typeof ctx.params.cwd === "string" && ctx.params.cwd.trim()
        ? ctx.params.cwd
        : defaultWorkspacePath;
      const mcpServers = sanitizeMcpServers(
        Array.isArray(ctx.params.mcpServers)
          ? (ctx.params.mcpServers as unknown as McpServerConfig[])
          : defaultMcpServers,
      );

      sessionStore.set(sessionId, {
        cwd,
        mcpServers,
        conversation: [],
        abortController: null,
      });

      return { sessionId };
    })
    .onRequest(acp.methods.agent.authenticate, async () => ({}))
    .onRequest(acp.methods.agent.session.prompt, async (ctx) => {
      const session = sessionStore.get(ctx.params.sessionId);
      if (!session) {
        throw new Error(`Session ${ctx.params.sessionId} not found`);
      }

      session.abortController?.abort();
      const abortController = new AbortController();
      session.abortController = abortController;

      const onAbort = () => abortController.abort();
      ctx.signal.addEventListener("abort", onAbort, { once: true });

      try {
        const promptText = normalizePromptText(ctx.params.prompt);
        const runtime = await getOrCreateAgentRuntime(
          defaultModelId,
          session.cwd,
          session.mcpServers,
          defaultPreferredAgentId,
        );

        const promptMessages = [
          ...session.conversation,
          {
            role: "user" as const,
            content: promptText,
          },
        ];

        const result = await resolveAgentResult(
          runtime,
          promptMessages,
          ctx.params.sessionId,
          ctx.client as unknown as AcpSessionClient,
          session,
        );
        const responseText = getResultText(result);
        session.conversation.push({
          role: "user",
          content: promptText,
        });
        session.conversation.push({
          role: "assistant",
          content: responseText,
          toolCalls: Array.isArray(result.toolCalls)
            ? (result.toolCalls as Array<Record<string, unknown>>)
            : undefined,
        });

        if (responseText.length > 0 && result.streamedText.length === 0) {
          await ctx.client.notify(acp.methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: {
                type: "text",
                text: responseText,
              },
            },
          } as unknown as acp.SessionNotification);
        }

        return {
          stopReason: "end_turn",
          ...(typeof result.usage === "object" && result.usage ? { usage: result.usage } : {}),
        } as acp.PromptResponse;
      } catch (error) {
        if (abortController.signal.aborted) {
          return { stopReason: "cancelled" } as acp.PromptResponse;
        }

        throw error;
      } finally {
        ctx.signal.removeEventListener("abort", onAbort);
        if (session.abortController === abortController) {
          session.abortController = null;
        }
      }
    })
    .onNotification(acp.methods.agent.session.cancel, (ctx) => {
      const session = sessionStore.get(ctx.params.sessionId);
      session?.abortController?.abort();
    });
};

export const runIrisAcpAgent = async (options: IrisAcpOptions = {}): Promise<void> => {
  const modelId = options.modelId || process.env.IRIS_ACP_MODEL_ID || "gpt-4o";
  await hydrateDesktopApiKeys();
  assertAcpRuntimeIsConfigured(modelId);

  const input = Writable.toWeb(process.stdout);
  const output = Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>;
  const stream = acp.ndJsonStream(input, output);

  const app = createIrisAcpApp(options);
  app.connect(stream);
};

const parseArgValue = (argv: string[], name: string): string | undefined => {
  const prefix = `--${name}=`;
  const direct = argv.find((arg) => arg.startsWith(prefix));
  if (direct) {
    return direct.slice(prefix.length);
  }

  const index = argv.indexOf(`--${name}`);
  if (index >= 0 && index + 1 < argv.length) {
    return argv[index + 1];
  }

  return undefined;
};

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2);
  await runIrisAcpAgent({
    modelId: parseArgValue(argv, "model"),
    workspacePath: parseArgValue(argv, "workspace"),
    name: parseArgValue(argv, "name"),
    preferredAgentId: parseArgValue(argv, "agent"),
  });
};

const isDirectExecution = (): boolean => {
  const entryPath = process.argv[1]?.replace(/\\/g, "/").trim();
  if (!entryPath) {
    return false;
  }

  return (
    entryPath.endsWith("/src/agent/acp.ts") ||
    entryPath.endsWith("/src/agent/acp.js") ||
    entryPath.endsWith("/dist/acp.js")
  );
};

if (isDirectExecution()) {
  main().catch((error: unknown) => {
    console.error("ACP agent failed:", error);
    process.exitCode = 1;
  });
}
