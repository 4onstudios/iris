/**
 * Bridges the frontend's existing `/api/agent/chat` REST+SSE contract (see
 * `@4onstudios/iris-agent`'s `api/agent.ts`) onto the ACP `IrisClient` SDK,
 * instead of the in-process chat pipeline `agentRouter` normally serves.
 *
 * This is deliberately scaled down relative to the original REST handler:
 *  - No server-side observational memory (conversation context is rebuilt
 *    into the prompt text per turn instead; see `./promptBuilder.ts`).
 *  - No slash-command execution.
 *  - No host-session/multi-agent lifecycle management.
 *  - Tool calls that require confirmation (`session/request_permission`) are
 *    rejected by default within the ACP turn, rather than pausing the turn
 *    and resuming later via `/api/agent/command-confirmation` the way the
 *    REST handler does. The agent sees the rejection and can react to it in
 *    its response; the rejected call still surfaces to the client as a
 *    normal failed `tool_result`.
 *
 * All other `/api/agent/*` routes (including `/command-confirmation`, which
 * needs no changes) continue to be served by the original `agentRouter` this
 * router is mounted alongside.
 */
import crypto from "crypto";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import type * as acp from "@agentclientprotocol/sdk";
import {
  checkoutIrisClient,
  ensureIrisClientPoolSweepRunning,
  type CheckedOutIrisClient,
} from "./irisClientPool";
import {
  buildChatPrompt,
  type ChatConversationMessage,
  type ChatContextSummaryEntry,
  type ChatFileInContext,
  type ChatWorkspaceTreeNode,
} from "./promptBuilder";

type AgentChatRequestBody = {
  message: string;
  chatSessionId?: string;
  runId?: string;
  conversationHistory?: ChatConversationMessage[];
  toolResults?: Array<Record<string, unknown>>;
  filesInContext?: ChatFileInContext[];
  workspaceRoot?: string;
  workspaceStructure?: ChatWorkspaceTreeNode;
  contextSummary?: ChatContextSummaryEntry[];
  maxSteps?: number;
  stream?: boolean;
};

type ToolCallRecord = {
  name: string;
  args: Record<string, unknown>;
  status: string;
  toolCallId?: string;
};

type ToolResultRecord = ToolCallRecord & {
  result: unknown;
};

type SuspendedToolRecord = {
  name?: string;
  toolCallId?: string;
  suspendPayload?: Record<string, unknown>;
};

const router = express.Router();
ensureIrisClientPoolSweepRunning();

const writeSseEvent = (res: Response, event: string, data: unknown): void => {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
};

const extractContentText = (content: unknown): string => {
  if (!content || typeof content !== "object") return "";
  const block = content as { type?: string; text?: string };
  return block.type === "text" && typeof block.text === "string" ? block.text : "";
};

const extractToolCallContentText = (
  content: Array<Record<string, unknown>> | undefined,
): string => {
  if (!Array.isArray(content) || content.length === 0) return "";
  return content
    .map((entry) => {
      const inner = entry?.content as { type?: string; text?: string } | undefined;
      return inner?.type === "text" && typeof inner.text === "string" ? inner.text : "";
    })
    .filter(Boolean)
    .join("\n");
};

const normalizeArgs = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/**
 * Translates one ACP `SessionNotification` into the SSE event(s) the
 * frontend's `chatSseStream.ts` consumer understands, while updating the
 * turn-local accumulators needed to build the final `done` payload.
 */
const handleSessionNotification = (
  res: Response,
  notification: acp.SessionNotification,
  state: {
    responseText: string;
    thoughtText: string;
    stepsUsed: number;
    pendingToolCalls: Map<string, ToolCallRecord>;
    executedToolResults: ToolResultRecord[];
  },
): void => {
  const update = notification.update as Record<string, unknown> & {
    sessionUpdate: string;
  };

  switch (update.sessionUpdate) {
    case "agent_message_chunk": {
      const text = extractContentText(update.content);
      if (text) {
        state.responseText += text;
        writeSseEvent(res, "text_delta", { text });
      }
      break;
    }
    case "agent_thought_chunk": {
      const text = extractContentText(update.content);
      if (text) {
        state.thoughtText += text;
        writeSseEvent(res, "thought_delta", { text });
      }
      break;
    }
    case "tool_call": {
      const toolCallId = typeof update.toolCallId === "string" ? update.toolCallId : undefined;
      const name =
        (typeof update.name === "string" && update.name) ||
        (typeof update.title === "string" && update.title) ||
        "tool";
      const args = normalizeArgs(update.rawInput);
      const status = typeof update.status === "string" ? update.status : "pending";
      state.stepsUsed += 1;
      if (toolCallId) {
        state.pendingToolCalls.set(toolCallId, { name, args, status, toolCallId });
      }
      writeSseEvent(res, "tool_call", { name, toolName: name, args, status, toolCallId });
      break;
    }
    case "tool_call_update": {
      const toolCallId = typeof update.toolCallId === "string" ? update.toolCallId : undefined;
      const known = toolCallId ? state.pendingToolCalls.get(toolCallId) : undefined;
      const name = known?.name || (typeof update.title === "string" ? update.title : "tool");
      const args = known?.args ?? {};
      const status = typeof update.status === "string" ? update.status : "completed";

      if (status === "pending" || status === "in_progress") {
        // Not terminal yet; keep it surfaced as an in-flight tool call.
        writeSseEvent(res, "tool_call", { name, toolName: name, args, status, toolCallId });
        if (toolCallId) {
          state.pendingToolCalls.set(toolCallId, { name, args, status, toolCallId });
        }
        break;
      }

      const rawOutput = update.rawOutput;
      const contentText = extractToolCallContentText(
        update.content as Array<Record<string, unknown>> | undefined,
      );
      const result = rawOutput !== undefined ? rawOutput : { value: contentText };

      if (toolCallId) {
        state.pendingToolCalls.delete(toolCallId);
      }
      state.executedToolResults.push({ name, args, status, result, toolCallId });
      writeSseEvent(res, "tool_result", { name, toolName: name, args, status, result, toolCallId });
      break;
    }
    default:
      // Plans, mode/config updates, usage/compaction notices, etc. have no
      // corresponding event in the REST contract and are intentionally
      // dropped for this scaled-down bridge.
      break;
  }
};

const buildRejectPermissionHandler = () => (
  params: acp.RequestPermissionRequest,
): acp.RequestPermissionOutcome => {
  const rejectOption = params.options.find((option) => option.kind === "reject_once");
  if (rejectOption) {
    return { outcome: "selected", optionId: rejectOption.optionId };
  }
  return { outcome: "cancelled" };
};

const resolveWorkspaceRoot = (body: AgentChatRequestBody): string =>
  typeof body.workspaceRoot === "string" && body.workspaceRoot.trim().length > 0
    ? body.workspaceRoot
    : process.cwd();

router.post("/chat", async (req: Request, res: Response, next: NextFunction) => {
  const body = req.body as AgentChatRequestBody;

  if (typeof body?.message !== "string" || body.message.trim().length === 0) {
    res.status(400).json({ success: false, error: "Missing message" });
    return;
  }

  const workspaceRoot = resolveWorkspaceRoot(body);
  const wantsStream = body.stream !== false;
  const runId = body.runId || crypto.randomUUID();

  if (wantsStream) {
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
  }

  const state = {
    responseText: "",
    thoughtText: "",
    stepsUsed: 0,
    pendingToolCalls: new Map<string, ToolCallRecord>(),
    executedToolResults: [] as ToolResultRecord[],
  };

  let checkedOut: CheckedOutIrisClient | undefined;
  let clientAborted = false;
  const onClientClose = () => {
    clientAborted = true;
    void checkedOut?.entry.spawned.client.cancel().catch(() => undefined);
  };
  res.on("close", onClientClose);

  try {
    const prompt = await buildChatPrompt({
      message: body.message,
      workspaceRoot,
      conversationHistory: body.conversationHistory,
      toolResults: body.toolResults,
      filesInContext: body.filesInContext,
      workspaceStructure: body.workspaceStructure,
      contextSummary: body.contextSummary,
    });

    checkedOut = await checkoutIrisClient(workspaceRoot);
    checkedOut.bind(
      (notification) => handleSessionNotification(res, notification, state),
      buildRejectPermissionHandler(),
    );

    await checkedOut.entry.spawned.client.openSession(workspaceRoot);
    const promptResponse = await checkedOut.entry.spawned.client.prompt(prompt);

    const suspendedTools: SuspendedToolRecord[] = Array.isArray(
      (promptResponse._meta as { iris?: { suspendedTools?: unknown } } | undefined)?.iris
        ?.suspendedTools,
    )
      ? ((promptResponse._meta as { iris: { suspendedTools: SuspendedToolRecord[] } }).iris
          .suspendedTools ?? [])
      : [];

    for (const suspended of suspendedTools) {
      writeSseEvent(res, "tool_suspended", {
        name: suspended.name,
        toolCallId: suspended.toolCallId,
        suspendPayload: suspended.suspendPayload,
      });
    }

    const stopReason = promptResponse.stopReason;
    const cancelled = stopReason === "cancelled" || clientAborted;
    const donePayload = {
      success: true,
      runId,
      lifecycleState: cancelled ? "cancelled" : "completed",
      stopReason,
      cancelled,
      response: state.responseText,
      thoughtSteps: state.thoughtText.trim().length > 0 ? [state.thoughtText] : [],
      toolCalls: Array.from(state.pendingToolCalls.values()),
      executedToolResults: state.executedToolResults,
      suspendedTools,
      autoFixAttempted: false,
      autoFixFailureCount: 0,
      reflectionAttemptCount: 0,
      usage: promptResponse.usage,
      maxStepsReached: stopReason === "max_turn_requests",
      stepsUsed: state.stepsUsed,
      maxSteps: body.maxSteps,
      toolCallsUsed: state.stepsUsed,
    };

    if (wantsStream) {
      writeSseEvent(res, "done", donePayload);
      res.end();
    } else {
      res.json(donePayload);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (wantsStream && !res.headersSent) {
      res.status(200);
      res.setHeader("Content-Type", "text/event-stream");
    }
    if (wantsStream) {
      writeSseEvent(res, "error", { error: message });
      res.end();
    } else if (!res.headersSent) {
      res.status(500).json({ success: false, error: message });
    } else {
      next(error);
    }
  } finally {
    res.off("close", onClientClose);
    if (checkedOut) {
      const discard = clientAborted;
      try {
        // Best-effort: make sure the session is closed before returning this
        // subprocess to the idle pool so the next checkout can open a fresh
        // session.
        await checkedOut.entry.spawned.client.closeSession().catch(() => undefined);
      } finally {
        await checkedOut.release({ discard });
      }
    }
  }
});

export default router;
