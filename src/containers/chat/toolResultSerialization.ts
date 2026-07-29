export type SerializableToolResult = {
  tool?: string;
  name?: string;
  status?: string;
  result?: unknown;
};

const toRecord = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== "object") {
    return null;
  }
  return value as Record<string, unknown>;
};

const firstNonEmptyString = (...values: unknown[]): string => {
  for (const value of values) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return "";
};

export const serializeToolResultForContinuation = (
  toolResult: SerializableToolResult,
  unknownToolLabel = "unknown_tool",
): string => {
  const toolName = toolResult.tool || toolResult.name || unknownToolLabel;
  const rawResult = toRecord(toolResult.result) || {};
  const nestedValue = toRecord(rawResult.value);

  const status =
    firstNonEmptyString(toolResult.status, rawResult.status, nestedValue?.status) || "completed";

  const output = firstNonEmptyString(
    rawResult.output,
    rawResult.content,
    rawResult.text,
    rawResult.stdout,
    rawResult.stderr,
    nestedValue?.output,
    nestedValue?.content,
    nestedValue?.text,
    nestedValue?.stdout,
    nestedValue?.stderr,
  );

  const error = firstNonEmptyString(rawResult.error, nestedValue?.error);

  const exitCode =
    typeof rawResult.exitCode !== "undefined"
      ? rawResult.exitCode
      : typeof nestedValue?.exitCode !== "undefined"
        ? nestedValue.exitCode
        : undefined;

  const indicatesFailure =
    rawResult.success === false ||
    nestedValue?.success === false ||
    (typeof exitCode === "number" && exitCode !== 0);

  const displayStatus = indicatesFailure ? "failed" : status;

  const parts = [
    `Tool: ${toolName}`,
    `Status: ${displayStatus}`,
    typeof exitCode !== "undefined" ? `ExitCode: ${String(exitCode)}` : "",
    error ? `Error: ${error}` : "",
    output ? `Output:\n${output}` : "",
    `ResultJSON:\n${JSON.stringify(toolResult.result ?? {}, null, 2)}`,
  ].filter((part) => part.length > 0);

  return parts.join("\n");
};

export const serializeToolResultsForContinuation = (
  toolResults: SerializableToolResult[],
  unknownToolLabel = "unknown_tool",
): string => {
  return toolResults
    .map((toolResult) =>
      serializeToolResultForContinuation(toolResult, unknownToolLabel),
    )
    .join("\n\n");
};
