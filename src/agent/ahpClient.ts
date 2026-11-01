import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  AhpErrorCodes,
  MessageKind,
  SUPPORTED_PROTOCOL_VERSIONS,
  type ActionType,
  type SessionState,
} from "@microsoft/agent-host-protocol";
import { AhpClient, RpcError } from "@microsoft/agent-host-protocol/client";
import { WebSocketTransport } from "@microsoft/agent-host-protocol/ws";
import type { AcpClient } from "./acpClient";

type PromptOptions = Parameters<typeof AcpClient.prompt>[0];
type PromptResult = Awaited<ReturnType<typeof AcpClient.prompt>>;
export type AhpConfig = { url: string; provider?: string };

const activeSessions = new Set<string>();

export const getAhpConfig = (
  env: NodeJS.ProcessEnv = process.env,
): AhpConfig | undefined => {
  const url = env.IRIS_AHP_URL?.trim();
  if (!url) return undefined;
  let endpoint: URL;
  try {
    endpoint = new URL(url);
  } catch {
    throw new Error("IRIS_AHP_URL must be an absolute ws:// or wss:// URL.");
  }
  if (!["ws:", "wss:"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash) {
    throw new Error("IRIS_AHP_URL must use ws:// or wss:// without userinfo or a fragment.");
  }
  if (endpoint.protocol === "ws:" && !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) {
    throw new Error("IRIS_AHP_URL requires wss:// for remote hosts. Use ws:// only for loopback hosts.");
  }
  return { url: endpoint.href, provider: env.IRIS_AHP_PROVIDER?.trim() || undefined };
};

export const testAhpConnection = async (config: AhpConfig): Promise<void> => {
  let client: AhpClient | undefined;
  let stopped = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const connect = async () => {
    const transport = await WebSocketTransport.connect(config.url);
    if (stopped) {
      await transport.close();
      return;
    }
    client = new AhpClient(transport);
    client.connect();
    await client.initialize({
      clientId: `iris-settings-${crypto.randomUUID()}`,
      protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    });
  };
  try {
    await Promise.race([
      connect(),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error("AHP connection timed out after 10 seconds.")), 10_000);
      }),
    ]);
  } finally {
    stopped = true;
    if (timeout) clearTimeout(timeout);
    if (client) await client.shutdown().catch(() => undefined);
  }
};

export const promptAhp = async (
  config: AhpConfig,
  options: PromptOptions,
): Promise<PromptResult> => {
  const key = JSON.stringify([config.url, config.provider || options.agentId, options.workspace, options.chatSessionKey, options.modelId]);
  if (activeSessions.has(key)) throw new Error("An AHP turn is already running for this chat.");
  if (options.abortSignal?.aborted) throw new Error("Turn cancelled");
  activeSessions.add(key);
  const hash = crypto.createHash("sha256").update(key).digest("hex");
  const sessionId = `ahp-session:/${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const turnId = crypto.randomUUID();
  const startedAt = Date.now();
  let client: AhpClient | undefined;
  let chatUri: string | undefined;
  let dispatched = false;
  let stopped = false;
  let rejectInterrupted!: (error: Error) => void;
  const interrupted = new Promise<never>((_resolve, reject) => { rejectInterrupted = reject; });
  const cancel = (message: string) => {
    stopped = true;
    if (client && chatUri && dispatched) {
      try {
        client.dispatch(chatUri, { type: "chat/turnCancelled" as ActionType.ChatTurnCancelled, turnId, duration: Date.now() - startedAt });
      } catch {}
    }
    rejectInterrupted(new Error(message));
    if (client) void client.shutdown().catch(() => undefined);
  };
  const onAbort = () => cancel("Turn cancelled");
  options.abortSignal?.addEventListener("abort", onAbort, { once: true });
  const timeout = setTimeout(() => cancel("AHP turn timed out after 10 minutes."), 10 * 60 * 1_000);

  const run = async (): Promise<PromptResult> => {
    const transport = await WebSocketTransport.connect(config.url);
    if (stopped) {
      await transport.close();
      throw new Error("Turn cancelled");
    }
    client = new AhpClient(transport);
    client.connect();
    await client.initialize({
      clientId: `iris-${crypto.randomUUID()}`,
      protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    });
    try {
      await client.request("createSession", {
        channel: sessionId,
        provider: config.provider || options.agentId,
        workingDirectories: [pathToFileURL(options.workspace).href],
      });
    } catch (error) {
      if (!(error instanceof RpcError) || error.code !== AhpErrorCodes.SessionAlreadyExists) throw error;
    }
    const session = await client.subscribe(sessionId);
    chatUri = (session.result.snapshot?.state as SessionState | undefined)?.defaultChat;
    if (!chatUri) throw new Error("The AHP host did not provide a default chat.");
    const { subscription } = await client.subscribe(chatUri);
    if (stopped) throw new Error("Turn cancelled");
    client.dispatch(chatUri, {
      type: "chat/turnStarted" as ActionType.ChatTurnStarted,
      turnId,
      startedAt: new Date(startedAt).toISOString(),
      message: {
        text: options.prompt,
        origin: { kind: MessageKind.User },
        ...(options.modelId ? { model: { id: options.modelId } } : {}),
      },
    });
    dispatched = true;
    let response = "";
    let thoughtText = "";
    const toolCalls: Array<Record<string, unknown>> = [];
    const toolResults: Array<Record<string, unknown>> = [];
    const toolNames = new Map<string, string>();
    const emitText = (text: string, reasoning: boolean) => {
      if (!text) return;
      if (reasoning) thoughtText += text;
      else response += text;
      options.onEvent({ type: reasoning ? "thought_delta" : "text_delta", text });
    };
    for await (const event of subscription) {
      if (stopped) throw new Error("Turn cancelled");
      if (event.type === "authRequired") throw new Error("The AHP host requires authentication. Configure credentials on the host connection.");
      if (event.type !== "action") continue;
      const action = event.params.action;
      if (action.type === "chat/inputRequested") throw new Error("The AHP host requires interactive input not yet supported in Iris.");
      if (!("turnId" in action) || action.turnId !== turnId) continue;
      switch (action.type) {
        case "chat/responsePart":
          if (action.part.kind === "markdown" || action.part.kind === "reasoning") {
            emitText(action.part.content, action.part.kind === "reasoning");
          }
          break;
        case "chat/delta":
          emitText(action.content, false);
          break;
        case "chat/reasoning":
          emitText(action.content, true);
          break;
        case "chat/toolCallStart":
          toolNames.set(action.toolCallId, action.toolName);
          break;
        case "chat/toolCallReady": {
          if (!action.confirmed) throw new Error("This AHP tool requires approval. Use the default ACP flow or another AHP client; Iris AHP approval controls are not yet supported.");
          if (action.contributor?.kind === "client") throw new Error("Client-executed AHP tools are not supported.");
          let args: unknown = action.toolInput ?? {};
          if (typeof action.toolInput === "string") {
            try {
              args = JSON.parse(action.toolInput);
            } catch {
              args = { input: action.toolInput };
            }
            if (!args || typeof args !== "object" || Array.isArray(args)) args = { input: action.toolInput };
          }
          const payload = { toolCallId: action.toolCallId, name: toolNames.get(action.toolCallId) || "tool", args };
          toolCalls.push(payload);
          options.onEvent({ type: "tool_call", payload });
          break;
        }
        case "chat/toolCallComplete": {
          if (action.requiresResultConfirmation) throw new Error("AHP tool result confirmation is not yet supported in Iris.");
          const toolCall = toolCalls.find((call) => call.toolCallId === action.toolCallId);
          const payload = {
            toolCallId: action.toolCallId,
            name: toolCall?.name || toolNames.get(action.toolCallId) || "tool",
            args: toolCall?.args || {},
            status: action.result.success ? "completed" : "failed",
            result: action.result,
          };
          toolResults.push(payload);
          options.onEvent({ type: "tool_result", payload });
          break;
        }
        case "chat/toolCallAuthRequired":
          throw new Error("The AHP host requires interactive input or authentication not yet supported in Iris.");
        case "chat/error":
          throw new Error(action.part.error.message);
        case "chat/turnCancelled":
          throw new Error("Turn cancelled");
        case "chat/turnComplete":
          dispatched = false;
          return { response, thoughtText, thoughtSteps: thoughtText.trim() ? [thoughtText] : [], toolCalls, toolResults, sessionId, stopReason: "end_turn" };
      }
    }
    throw new Error("The AHP connection closed before the turn completed.");
  };

  try {
    return await Promise.race([run(), interrupted]);
  } catch (error) {
    if (dispatched && client && chatUri && !stopped) {
      try {
        client.dispatch(chatUri, { type: "chat/turnCancelled" as ActionType.ChatTurnCancelled, turnId, duration: Date.now() - startedAt });
      } catch {}
    }
    throw error;
  } finally {
    stopped = true;
    clearTimeout(timeout);
    options.abortSignal?.removeEventListener("abort", onAbort);
    if (client) await client.shutdown().catch(() => undefined);
    activeSessions.delete(key);
  }
};