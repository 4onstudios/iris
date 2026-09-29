import type { AnyRecord, ChatToolResult } from "./core";
import { normalizeAgentThoughtText } from "./streamReducer";
import { stripRawToolCallXml } from "./toolCallText";

export type NormalizedAgentResponsePayload = {
  aiResponse: string;
  normalizedThoughtSteps: string[];
  suspendedTools: AnyRecord[];
  toolCalls: AnyRecord[];
  executedToolResults: AnyRecord[];
  autoFixAttempted: boolean;
  autoFixFailureCount: number;
  reflectionAttemptCount: number;
  gitSafety: AnyRecord | undefined;
  usage: AnyRecord | undefined;
  maxStepsReached: boolean;
  stepsUsed: number;
  maxStepsLimit: number;
  toolCallsUsed: number | undefined;
};

const WORKSPACE_MUTATION_TOOLS = new Set([
  "writeFile",
  "editFile",
  "deleteFile",
  "renameFile",
  "createDirectory",
  "applyDiff",
  "mastra_workspace_write_file",
  "mastra_workspace_edit_file",
  "mastra_workspace_delete",
  "mastra_workspace_mkdir",
]);

export type WorkspaceMutation = {
  tool: string;
  path: string | null;
};

const getToolResultPayload = (result: unknown): AnyRecord | null => {
  if (!result || typeof result !== "object") {
    return null;
  }

  const record = result as AnyRecord;
  const nestedValue = record.value;
  if (nestedValue && typeof nestedValue === "object" && !Array.isArray(nestedValue)) {
    return nestedValue as AnyRecord;
  }

  return record;
};

const isSuccessfulToolResult = (result: unknown): boolean => {
  const payload = getToolResultPayload(result);
  if (!payload) {
    return false;
  }

  return payload.success !== false &&
    !(typeof payload.error === "string" && payload.error.trim().length > 0);
};

const getMutationPath = (args: AnyRecord, result: unknown): string | null => {
  const payload = getToolResultPayload(result);
  const candidates = [args.filePath, args.path, args.newPath, args.oldPath, args.dirPath];

  if (payload) {
    candidates.push(payload.filePath, payload.newPath, payload.oldPath, payload.dirPath, payload.path);
  }

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate;
    }
  }

  return null;
};

const NON_TERMINAL_OR_FAILED_TOOL_STATUSES = new Set([
  "pending",
  "in_progress",
  "in-progress",
  "queued",
  "running",
  "pending_confirmation",
  "aborted",
  "cancelled",
  "canceled",
  "timed_out",
  "failed",
  "error",
]);

export const getSuccessfulWorkspaceMutations = (
  toolResults: ChatToolResult[],
): WorkspaceMutation[] => {
  const mutations: WorkspaceMutation[] = [];

  for (const toolResult of toolResults) {
    const tool = toolResult.name || toolResult.tool;
    const status =
      typeof toolResult.status === "string" ? toolResult.status.trim().toLowerCase() : "";
    if (
      typeof tool !== "string" ||
      !WORKSPACE_MUTATION_TOOLS.has(tool) ||
      NON_TERMINAL_OR_FAILED_TOOL_STATUSES.has(status) ||
      !isSuccessfulToolResult(toolResult.result)
    ) {
      continue;
    }

    mutations.push({
      tool,
      path: tool === "renameFile" ? null : getMutationPath(toolResult.args || {}, toolResult.result),
    });
  }

  return mutations;
};

export const normalizeThoughtSteps = (thoughtSteps: unknown[] = []): string[] =>
  Array.isArray(thoughtSteps)
    ? thoughtSteps
        .flatMap((step: unknown) =>
          typeof step === "string" ? normalizeAgentThoughtText(step) : [],
        )
    : [];

export const normalizeAndDedupeToolResults = (toolResults: unknown): ChatToolResult[] => {
  if (!Array.isArray(toolResults)) {
    return [];
  }

  const seen = new Set<string>();
  const normalized: ChatToolResult[] = [];

  for (const item of toolResults) {
    if (!item || typeof item !== "object") {
      continue;
    }

    const record = item as AnyRecord;
    const toolName =
      (typeof record.name === "string" && record.name.trim().length > 0
        ? record.name
        : typeof record.tool === "string" && record.tool.trim().length > 0
          ? record.tool
          : "tool") as string;

    const args =
      record.args && typeof record.args === "object" && !Array.isArray(record.args)
        ? (record.args as AnyRecord)
        : {};

    const status = typeof record.status === "string" && record.status.trim().length > 0
      ? record.status
      : "completed";

    const result =
      record.result && typeof record.result === "object"
        ? (record.result as AnyRecord)
        : record.result ?? null;

    const normalizedEntry: ChatToolResult = {
      tool: toolName,
      name: toolName,
      args,
      status,
      result,
    };

    const dedupeKey = JSON.stringify([
      normalizedEntry.name,
      normalizedEntry.status,
      normalizedEntry.args,
      normalizedEntry.result,
    ]);

    if (seen.has(dedupeKey)) {
      continue;
    }

    seen.add(dedupeKey);
    normalized.push(normalizedEntry);
  }

  return normalized;
};

export const extractPendingConfirmationsFromExecutedTools = (
  executed: AnyRecord[],
): AnyRecord[] => {
  if (!Array.isArray(executed) || executed.length === 0) {
    return [];
  }

  return executed
    .filter((toolResult: AnyRecord) => {
      const directStatus =
        typeof toolResult?.status === "string"
          ? toolResult.status.toLowerCase()
          : "";

      const resultPayload =
        toolResult?.result && typeof toolResult.result === "object"
          ? toolResult.result.value && typeof toolResult.result.value === "object"
            ? toolResult.result.value
            : toolResult.result
          : null;

      const nestedStatus =
        typeof resultPayload?.status === "string"
          ? resultPayload.status.toLowerCase()
          : "";

      return (
        directStatus === "pending_confirmation" ||
        nestedStatus === "pending_confirmation"
      );
    })
    .map((toolResult: AnyRecord) => {
      const resultPayload =
        toolResult?.result && typeof toolResult.result === "object"
          ? toolResult.result.value && typeof toolResult.result.value === "object"
            ? toolResult.result.value
            : toolResult.result
          : {};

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
        toolName:
          typeof toolResult?.name === "string" && toolResult.name.length > 0
            ? toolResult.name
            : "executeCommand",
        toolArgs:
          toolResult?.args && typeof toolResult.args === "object"
            ? toolResult.args
            : {},
      };
    })
    .filter((confirmation: AnyRecord) =>
      typeof confirmation.command === "string" && confirmation.command.trim().length > 0,
    );
};

export const normalizeAgentResponsePayload = (
  responseData: AnyRecord,
  maxStepsFallback: number,
): NormalizedAgentResponsePayload => {
  const rawResponse = typeof responseData?.response === "string" ? responseData.response : "";
  const aiResponse = stripRawToolCallXml(rawResponse).trim();
  const thoughtSteps = Array.isArray(responseData?.thoughtSteps)
    ? responseData.thoughtSteps
    : [];

  return {
    aiResponse,
    normalizedThoughtSteps: normalizeThoughtSteps(thoughtSteps),
    suspendedTools: Array.isArray(responseData?.suspendedTools)
      ? responseData.suspendedTools
      : [],
    toolCalls: Array.isArray(responseData?.toolCalls) ? responseData.toolCalls : [],
    executedToolResults: Array.isArray(responseData?.executedToolResults)
      ? responseData.executedToolResults
      : [],
    autoFixAttempted: Boolean(responseData?.autoFixAttempted),
    autoFixFailureCount: Number.isFinite(responseData?.autoFixFailureCount)
      ? Number(responseData.autoFixFailureCount)
      : 0,
    reflectionAttemptCount: Number.isFinite(responseData?.reflectionAttemptCount)
      ? Number(responseData.reflectionAttemptCount)
      : 0,
    gitSafety:
      responseData?.gitSafety && typeof responseData.gitSafety === "object"
        ? (responseData.gitSafety as AnyRecord)
        : undefined,
    usage:
      responseData?.usage && typeof responseData.usage === "object"
        ? (responseData.usage as AnyRecord)
        : undefined,
    maxStepsReached: Boolean(responseData?.maxStepsReached),
    stepsUsed: Number.isFinite(responseData?.stepsUsed)
      ? Number(responseData.stepsUsed)
      : 0,
    maxStepsLimit: Number.isFinite(responseData?.maxSteps)
      ? Number(responseData.maxSteps)
      : maxStepsFallback,
    toolCallsUsed: Number.isFinite(responseData?.toolCallsUsed)
      ? Math.max(0, Math.floor(Number(responseData.toolCallsUsed)))
      : undefined,
  };
};
