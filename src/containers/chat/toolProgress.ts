import {
  type AnyRecord,
  type ChatToolResult,
  UNKNOWN_TOOL_NAME,
  PENDING_TOOL_STATUS,
} from "./core";

type ToolTimelineKind = "read" | "edit" | "create" | "delete" | "search" | "command" | "diff" | "tool";

type ToolTimelinePresentation = {
  kind: ToolTimelineKind;
  label: string;
};

const TOOL_TIMELINE_BY_NAME: Record<string, ToolTimelinePresentation> = {
  readfile: { kind: "read", label: "Read" },
  read_file: { kind: "read", label: "Read" },
  mastra_workspace_read_file: { kind: "read", label: "Read" },
  listdirectory: { kind: "read", label: "Listed" },
  mastra_workspace_list_files: { kind: "read", label: "Listed" },
  writefile: { kind: "create", label: "Created" },
  create_file: { kind: "create", label: "Created" },
  mastra_workspace_write_file: { kind: "create", label: "Created" },
  createdirectory: { kind: "create", label: "Created" },
  mastra_workspace_mkdir: { kind: "create", label: "Created" },
  editfile: { kind: "edit", label: "Edited" },
  replace_string_in_file: { kind: "edit", label: "Edited" },
  mastra_workspace_edit_file: { kind: "edit", label: "Edited" },
  deletefile: { kind: "delete", label: "Deleted" },
  mastra_workspace_delete: { kind: "delete", label: "Deleted" },
  searchfiles: { kind: "search", label: "Searched" },
  grep_search: { kind: "search", label: "Searched" },
  semantic_search: { kind: "search", label: "Searched" },
  grepsearch: { kind: "search", label: "Searched" },
  mastra_workspace_grep: { kind: "search", label: "Searched" },
  mastra_workspace_search: { kind: "search", label: "Searched" },
  regexsearch: { kind: "search", label: "Searched" },
  runterminalcommand: { kind: "command", label: "Ran" },
  run_in_terminal: { kind: "command", label: "Ran" },
  executecommand: { kind: "command", label: "Ran" },
  execute_command: { kind: "command", label: "Ran" },
  mastra_workspace_execute_command: { kind: "command", label: "Ran" },
  applydiff: { kind: "diff", label: "Applied diff" },
};

const toReadableLabel = (value: string): string => {
  const normalized = value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();

  if (!normalized) {
    return "Executed";
  }

  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
};

export const normalizeToolName = (value: unknown): string => {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : UNKNOWN_TOOL_NAME;
};

export const toToolStatus = (value: unknown): string => {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim().toLowerCase();
  }
  return PENDING_TOOL_STATUS;
};

export const toToolTimelinePresentation = (
  value: unknown,
): ToolTimelinePresentation => {
  const normalizedName = normalizeToolName(value);
  const byLookup = TOOL_TIMELINE_BY_NAME[normalizedName.toLowerCase()];
  if (byLookup) {
    return byLookup;
  }

  return {
    kind: "tool",
    label: toReadableLabel(normalizedName),
  };
};

export const upsertToolProgress = (
  existing: ChatToolResult[],
  incoming: ChatToolResult,
): ChatToolResult[] => {
  const name = normalizeToolName(incoming.name || incoming.tool);
  const argsSignature = JSON.stringify(incoming.args || {});
  const incomingToolCallId =
    typeof incoming.result?.toolCallId === "string"
      ? incoming.result.toolCallId
      : typeof incoming.args?.toolCallId === "string"
        ? incoming.args.toolCallId
        : null;

  const existingIndex = existing.findIndex((item) => {
    const itemName = normalizeToolName(item.name || item.tool);
    if (itemName !== name) {
      return false;
    }

    const itemToolCallId =
      typeof item.result?.toolCallId === "string"
        ? item.result.toolCallId
        : typeof item.args?.toolCallId === "string"
          ? item.args.toolCallId
          : null;

    if (incomingToolCallId && itemToolCallId) {
      return incomingToolCallId === itemToolCallId;
    }

    return JSON.stringify(item.args || {}) === argsSignature;
  });

  const merged: ChatToolResult = {
    ...(existingIndex >= 0 ? existing[existingIndex] : {}),
    ...incoming,
    name,
    tool: name,
  };

  if (existingIndex >= 0) {
    const next = [...existing];
    next[existingIndex] = merged;
    return next;
  }

  return [...existing, merged];
};
