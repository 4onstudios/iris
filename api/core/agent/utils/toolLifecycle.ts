type ToolArgs = Record<string, unknown>;

export type PendingToolCall = {
  name: string;
  args: ToolArgs;
  toolCallId?: string;
};

export type ExecutedToolResult = {
  name: string;
  args: ToolArgs;
  result: unknown;
  toolCallId?: string;
};

const TERMINAL_STATUSES = new Set([
  "completed",
  "failed",
  "error",
  "success",
  "rejected",
]);

const IN_PROGRESS_STATUSES = new Set([
  "in_progress",
  "pending",
  "queued",
  "running",
  "started",
]);

const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
};

const getResultStatus = (result: unknown): string | null => {
  if (!result || typeof result !== "object") return null;
  const direct = (result as { status?: unknown }).status;
  if (typeof direct === "string") return direct.toLowerCase();

  const nested = (result as { value?: { status?: unknown } }).value?.status;
  if (typeof nested === "string") return nested.toLowerCase();

  return null;
};

const getResultRank = (result: unknown): number => {
  const status = getResultStatus(result);
  if (!status) return 1;
  if (TERMINAL_STATUSES.has(status)) return 3;
  if (IN_PROGRESS_STATUSES.has(status)) return 0;
  return 2;
};

const buildDedupKey = (name: string, args: ToolArgs, toolCallId?: string): string => {
  if (toolCallId) return `id:${toolCallId}`;
  return buildSignatureKey(name, args);
};

const buildSignatureKey = (name: string, args: ToolArgs): string =>
  `sig:${name}:${stableStringify(args)}`;

export const normalizeToolLifecycle = (
  pendingToolCalls: PendingToolCall[],
  executedToolResults: ExecutedToolResult[],
): {
  pendingToolCalls: PendingToolCall[];
  executedToolResults: ExecutedToolResult[];
} => {
  const executedByKey = new Map<string, ExecutedToolResult>();

  for (const item of executedToolResults) {
    const key = buildDedupKey(item.name, item.args || {}, item.toolCallId);
    const previous = executedByKey.get(key);

    if (!previous) {
      executedByKey.set(key, item);
      continue;
    }

    const prevRank = getResultRank(previous.result);
    const nextRank = getResultRank(item.result);

    // Prefer terminal states (completed/failed) over in-progress snapshots.
    if (nextRank >= prevRank) {
      executedByKey.set(key, item);
    }
  }

  const normalizedExecuted = Array.from(executedByKey.values());
  const executedKeys = new Set(executedByKey.keys());

  const pendingByKey = new Map<string, PendingToolCall>();
  for (const item of pendingToolCalls) {
    const key = buildDedupKey(item.name, item.args || {}, item.toolCallId);

    // If we already observed a tool-result for this key, don't ask client
    // to execute it again.
    if (executedKeys.has(key)) {
      continue;
    }

    const signatureKey = buildSignatureKey(item.name, item.args || {});
    const matchingResultWithoutId = normalizedExecuted.filter(
      (result) =>
        !result.toolCallId &&
        buildSignatureKey(result.name, result.args || {}) === signatureKey,
    );

    // Some provider stream adapters omit the ID on a tool-result even when the
    // matching tool-call has one. Match only a single unambiguous result so
    // separate, repeated calls with their own IDs remain distinct.
    if (item.toolCallId && matchingResultWithoutId.length === 1) {
      continue;
    }

    pendingByKey.set(key, item);
  }

  return {
    pendingToolCalls: Array.from(pendingByKey.values()),
    executedToolResults: normalizedExecuted,
  };
};
