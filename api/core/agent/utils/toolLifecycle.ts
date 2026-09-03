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

export type ToolExecutionStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"
  | "pending_confirmation"
  | "unknown";

const TERMINAL_STATUSES = new Set([
  "completed",
  "failed",
  "error",
  "success",
  "ok",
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

export const resolveToolExecutionStatus = (result: unknown): ToolExecutionStatus => {
  if (typeof result === "string") {
    const normalized = result.trim().toLowerCase();
    if (!normalized) return "completed";
    if (normalized === "pending_confirmation") return normalized;
    if (["pending", "queued", "started"].includes(normalized)) return "pending";
    if (["in_progress", "running"].includes(normalized)) return "in_progress";
    if (["completed", "success", "ok"].includes(normalized)) return "completed";
    if (["failed", "error", "rejected"].includes(normalized)) return "failed";
    return "completed";
  }

  if (!result || typeof result !== "object") return "completed";

  const direct = result as {
    status?: unknown;
    success?: unknown;
    is_error?: unknown;
    error?: unknown;
    value?: { status?: unknown; success?: unknown; is_error?: unknown; error?: unknown };
  };
  const nested = direct.value;

  const directStatus = typeof direct.status === "string" ? direct.status.toLowerCase() : null;
  const nestedStatus = typeof nested?.status === "string" ? nested.status.toLowerCase() : null;
  const rawStatus = directStatus ?? nestedStatus;
  const successFlag = direct.success ?? nested?.success;

  if (typeof successFlag === "boolean") {
    if (successFlag) return "completed";
    return "failed";
  }

  if (rawStatus === "pending_confirmation") return rawStatus;
  if (rawStatus && ["pending", "queued", "started"].includes(rawStatus)) return "pending";
  if (rawStatus && ["in_progress", "running"].includes(rawStatus)) return "in_progress";
  if (rawStatus && ["completed", "success", "ok"].includes(rawStatus)) return "completed";
  if (rawStatus && ["failed", "error", "rejected"].includes(rawStatus)) return "failed";

  const hasErrorFlag = direct.is_error === true || nested?.is_error === true;
  const hasErrorMessage = Boolean(direct.error || nested?.error);

  if (hasErrorFlag || hasErrorMessage) return "failed";

  return "completed";
};

const isTerminalResult = (result: unknown): boolean => {
  return TERMINAL_STATUSES.has(resolveToolExecutionStatus(result));
};

const getResultRank = (result: unknown): number => {
  const status = resolveToolExecutionStatus(result);
  if (status === "unknown") return 1;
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

export const countUniqueToolCalls = (
  pendingToolCalls: Array<{ name: string; args: ToolArgs; toolCallId?: string }>,
  executedToolResults: Array<{ name: string; args: ToolArgs; toolCallId?: string }>,
): number => {
  const seenIds = new Set<string>();
  const pendingAnonymousCounts = new Map<string, number>();
  const executedAnonymousCounts = new Map<string, number>();

  for (const call of [...pendingToolCalls, ...executedToolResults]) {
    if (call.toolCallId) {
      const key = buildDedupKey(call.name, call.args || {}, call.toolCallId);
      seenIds.add(key);
    }
  }

  for (const call of pendingToolCalls) {
    if (call.toolCallId) continue;
    const signatureKey = buildSignatureKey(call.name, call.args || {});
    pendingAnonymousCounts.set(
      signatureKey,
      (pendingAnonymousCounts.get(signatureKey) || 0) + 1,
    );
  }

  for (const result of executedToolResults) {
    if (result.toolCallId) continue;
    const signatureKey = buildSignatureKey(result.name, result.args || {});
    executedAnonymousCounts.set(
      signatureKey,
      (executedAnonymousCounts.get(signatureKey) || 0) + 1,
    );
  }

  const anonymousSignatures = new Set([
    ...pendingAnonymousCounts.keys(),
    ...executedAnonymousCounts.keys(),
  ]);
  const anonymousCount = Array.from(anonymousSignatures).reduce(
    (total, signatureKey) =>
      total +
      Math.max(
        pendingAnonymousCounts.get(signatureKey) || 0,
        executedAnonymousCounts.get(signatureKey) || 0,
      ),
    0,
  );

  return seenIds.size + anonymousCount;
};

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

    if (nextRank >= prevRank) {
      executedByKey.set(key, item);
    }
  }

  const normalizedExecuted = Array.from(executedByKey.values());
  const terminalExecutedKeys = new Set(
    normalizedExecuted.filter((result) => isTerminalResult(result.result)).map((result) => {
      const key = buildDedupKey(result.name, result.args || {}, result.toolCallId);
      return key;
    }),
  );

  const pendingByKey = new Map<string, PendingToolCall>();
  const terminalAnonymousResultsBySignature = new Map<string, number>();
  for (const result of normalizedExecuted) {
    if (!result.toolCallId && isTerminalResult(result.result)) {
      const signatureKey = buildSignatureKey(result.name, result.args || {});
      terminalAnonymousResultsBySignature.set(
        signatureKey,
        (terminalAnonymousResultsBySignature.get(signatureKey) || 0) + 1,
      );
    }
  }

  for (const [index, item] of pendingToolCalls.entries()) {
    const key = buildDedupKey(item.name, item.args || {}, item.toolCallId);

    if (item.toolCallId && terminalExecutedKeys.has(key)) {
      continue;
    }

    const signatureKey = buildSignatureKey(item.name, item.args || {});
    const matchingResultWithoutId = normalizedExecuted.filter(
      (result) =>
        !result.toolCallId &&
        buildSignatureKey(result.name, result.args || {}) === signatureKey,
    );
    const sameSignaturePendingCalls = pendingToolCalls.filter(
      (pending) => buildSignatureKey(pending.name, pending.args || {}) === signatureKey,
    );
    const hasTerminalMatch = matchingResultWithoutId.some((result) =>
      isTerminalResult(result.result),
    );

    if (
      item.toolCallId &&
      sameSignaturePendingCalls.length === 1 &&
      matchingResultWithoutId.length === 1 &&
      hasTerminalMatch
    ) {
      continue;
    }

    if (!item.toolCallId && sameSignaturePendingCalls.length === 1 && hasTerminalMatch) {
      continue;
    }

    if (!item.toolCallId && hasTerminalMatch) {
      const remainingTerminalResults =
        terminalAnonymousResultsBySignature.get(signatureKey) || 0;
      if (remainingTerminalResults > 0) {
        terminalAnonymousResultsBySignature.set(signatureKey, remainingTerminalResults - 1);
        continue;
      }
    }

    const preserveDuplicateAnonymousPending =
      !item.toolCallId && sameSignaturePendingCalls.length > 1 && hasTerminalMatch;
    const pendingKey = preserveDuplicateAnonymousPending
      ? `${signatureKey}:${index}`
      : item.toolCallId || sameSignaturePendingCalls.length === 1
        ? key
        : signatureKey;
    pendingByKey.set(pendingKey, item);
  }

  return {
    pendingToolCalls: Array.from(pendingByKey.values()),
    executedToolResults: normalizedExecuted,
  };
};
