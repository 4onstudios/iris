import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { resolveMcpOAuthServer } from "@4onstudios/iris-agent/api/agent";
import { sanitizeApiKeys } from "../acpRuntime";
import { AcpClient, buildEnrichedPrompt, isBypassApprovalMode } from "../acpClient";
import { DEFAULT_ACP_AGENT_ID, agentManagesModel, parseAcpContextWindow } from "../acpAgentConfig";
import type { AhpConfig } from "../ahpClient";
import { startSseHeartbeat } from "./sseHeartbeat";
import { sanitizeMcpServers } from "../../library/mcpSettings";

type AcpPromptOptions = Parameters<typeof AcpClient.prompt>[0];
type AcpPromptResult = Awaited<ReturnType<typeof AcpClient.prompt>>;

export type AgentChatRouteDependencies = {
  promptAcp: (options: AcpPromptOptions) => Promise<AcpPromptResult>;
  promptAhp: (config: AhpConfig, options: AcpPromptOptions) => Promise<AcpPromptResult>;
  resolveMcpOAuthServer: typeof resolveMcpOAuthServer;
  resolveWorkspaceRoot: (workspaceRoot: string) => Promise<string>;
};

export const createAgentChatHandler = (
  dependencies: AgentChatRouteDependencies,
): RequestHandler => async (req: Request, res: Response, next: NextFunction) => {
  const isLegacyRequested = req.body?.useLegacyApi === true || req.body?.useAcp === false;
  if (isLegacyRequested) return next();

  const agentId = typeof req.body?.agentId === "string" && req.body.agentId.trim()
    ? req.body.agentId.trim()
    : DEFAULT_ACP_AGENT_ID;
  const requestedWorkspaceRoot = typeof req.body?.workspaceRoot === "string" && req.body.workspaceRoot.trim()
    ? req.body.workspaceRoot.trim()
    : process.cwd();
  const chatSessionKey = typeof req.body?.chatSessionId === "string" && req.body.chatSessionId.trim()
    ? req.body.chatSessionId.trim()
    : `transient-${Date.now()}`;
  const message = typeof req.body?.message === "string" ? req.body.message : "";
  const modelId = typeof req.body?.modelId === "string" && req.body.modelId.trim()
    ? req.body.modelId.trim()
    : undefined;
  if (!message.trim()) {
    return res.status(400).json({ success: false, error: "Missing chat message" });
  }

  let workspaceRoot: string;
  let contextWindow: number | undefined;
  const ahpConfig = res.locals.ahpConfig as AhpConfig | undefined;
  try {
    contextWindow = ahpConfig || agentManagesModel(agentId)
      ? undefined
      : parseAcpContextWindow(req.body?.contextWindow);
    workspaceRoot = await dependencies.resolveWorkspaceRoot(requestedWorkspaceRoot);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return res.status(400).json({ success: false, error: errorMessage || "Invalid workspace root" });
  }

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const abortController = new AbortController();
  let closed = false;
  let turnFinished = false;
  const stopHeartbeat = startSseHeartbeat(res);

  res.on("close", () => {
    closed = true;
    stopHeartbeat();
    if (!turnFinished) abortController.abort();
  });

  const writeEvent = (event: string, payload: Record<string, unknown>) => {
    if (closed || res.destroyed) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const apiKeys = sanitizeApiKeys(
    req.body?.apiKeys && typeof req.body.apiKeys === "object"
      ? req.body.apiKeys as Record<string, unknown>
      : undefined,
  );
  let mcpServers = Array.isArray(req.body?.mcpServers)
    ? sanitizeMcpServers(req.body.mcpServers)
    : undefined;
  const approvalMode = (() => {
    const requested = typeof req.body?.approvalMode === "string" && req.body.approvalMode.trim()
      ? req.body.approvalMode.trim()
      : undefined;
    if (isBypassApprovalMode(requested) && !process.env.TAURI_BUNDLED) return undefined;
    return requested;
  })();
  const terminalAutoApproveRules = Array.isArray(req.body?.terminalAutoApproveRules)
    ? req.body.terminalAutoApproveRules as Array<Record<string, unknown>>
    : undefined;
  const enabledSkills = Array.isArray(req.body?.enabledSkills) ? req.body.enabledSkills : undefined;
  const enrichedPrompt = buildEnrichedPrompt({
    message,
    workspaceRoot,
    conversationHistory: Array.isArray(req.body?.conversationHistory) ? req.body.conversationHistory : undefined,
    filesInContext: Array.isArray(req.body?.filesInContext) ? req.body.filesInContext : undefined,
    contextSummary: Array.isArray(req.body?.contextSummary) ? req.body.contextSummary : undefined,
    terminalContext: req.body?.terminalContext,
    workspaceStructure: typeof req.body?.workspaceStructure === "string" ? req.body.workspaceStructure : undefined,
    enabledSkills,
  });

  try {
    if (mcpServers && !ahpConfig) {
      mcpServers = await Promise.all(mcpServers.map(async (server) => ({
        ...server,
        headers: (await dependencies.resolveMcpOAuthServer(server)).headers,
      })));
    }
    const prompt = ahpConfig
      ? (options: AcpPromptOptions) => dependencies.promptAhp(ahpConfig, options)
      : dependencies.promptAcp;
    const result = await prompt({
      agentId,
      workspace: workspaceRoot,
      modelId,
      contextWindow,
      apiKeys,
      mcpServers,
      approvalMode,
      terminalAutoApproveRules,
      chatSessionKey,
      prompt: enrichedPrompt,
      abortSignal: abortController.signal,
      onEvent: (event) => {
        if (event.type === "text_delta" || event.type === "thought_delta") {
          writeEvent(event.type, { text: event.text });
          return;
        }
        writeEvent(event.type, event.payload);
      },
    });

    turnFinished = true;
    writeEvent("done", {
      success: true,
      response: result.response,
      thoughtSteps: result.thoughtSteps,
      toolCalls: result.toolCalls,
      toolResults: result.toolResults,
      executedToolResults: result.toolResults,
      [ahpConfig ? "ahp" : "acp"]: { agentId, sessionId: result.sessionId, stopReason: result.stopReason },
    });
  } catch (error) {
    turnFinished = true;
    const errorMessage = error instanceof Error ? error.message : String(error);
    writeEvent("done", {
      success: false,
      error: errorMessage || (ahpConfig ? "AHP chat failed" : "ACP chat failed"),
    });
  } finally {
    turnFinished = true;
    stopHeartbeat();
    if (!res.destroyed) res.end();
  }
};