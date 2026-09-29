import fs from "node:fs";
import path from "node:path";
import { createTwoFilesPatch, structuredPatch } from "diff";
import { isPathInsideWorkspace } from "./acpWorkspacePath";

export type AcpFileChangeKind = "add" | "delete" | "update";

type AcpFileHunk = { oldText: string | null; newText: string };

export type AcpFileChange = {
  path: string;
  kind: AcpFileChangeKind;
  hunks: AcpFileHunk[];
};

export type AcpFileChangeToolCall = {
  toolName: "writeFile" | "editFile" | "deleteFile";
  changes: AcpFileChange[];
};

const FILE_CHANGE_TOOL_KINDS = new Set(["edit", "delete", "move"]);

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const toChangeKind = (entry: Record<string, unknown>): AcpFileChangeKind => {
  const metaKind = asRecord(entry._meta).kind;
  if (metaKind === "add" || metaKind === "delete" || metaKind === "update") {
    return metaKind;
  }

  const oldText = typeof entry.oldText === "string" ? entry.oldText : null;
  const newText = typeof entry.newText === "string" ? entry.newText : "";
  if (!oldText && newText) {
    return "add";
  }
  if (oldText && !newText) {
    return "delete";
  }
  return "update";
};

const toolNameForChanges = (
  changes: AcpFileChange[],
  acpKind: unknown,
): AcpFileChangeToolCall["toolName"] => {
  if (changes.length > 0 && changes.every((change) => change.kind === "delete")) {
    return "deleteFile";
  }
  if (changes.length > 0 && changes.every((change) => change.kind === "add")) {
    return "writeFile";
  }
  return acpKind === "delete" && changes.length === 0 ? "deleteFile" : "editFile";
};

const toolNameForChange = (change: AcpFileChange): AcpFileChangeToolCall["toolName"] =>
  change.kind === "delete" ? "deleteFile" : change.kind === "add" ? "writeFile" : "editFile";

/**
 * Standard ACP agents such as Codex report file edits as `kind: "edit"` tool
 * calls whose content carries `{ type: "diff", path, oldText, newText }`
 * entries instead of Iris tool names. Returns null for non-file tool calls and
 * for named tools (the Iris agent names its tools and reports its own diffs).
 */
export const extractAcpFileChangeToolCall = (
  update: Record<string, unknown>,
): AcpFileChangeToolCall | null => {
  if (typeof update.name === "string" && update.name.trim()) {
    return null;
  }

  const byPath = new Map<string, AcpFileChange>();
  const content = Array.isArray(update.content) ? update.content : [];

  for (const item of content) {
    const entry = asRecord(item);
    if (entry.type !== "diff" || typeof entry.path !== "string" || !entry.path.trim()) {
      continue;
    }

    const filePath = entry.path.trim();
    const kind = toChangeKind(entry);
    const hunk: AcpFileHunk = {
      oldText: typeof entry.oldText === "string" ? entry.oldText : null,
      newText: typeof entry.newText === "string" ? entry.newText : "",
    };
    const existing = byPath.get(filePath);
    if (existing) {
      existing.hunks.push(hunk);
    } else {
      byPath.set(filePath, { path: filePath, kind, hunks: [hunk] });
    }
  }

  if (byPath.size === 0 && !FILE_CHANGE_TOOL_KINDS.has(String(update.kind))) {
    return null;
  }

  if (byPath.size === 0 && Array.isArray(update.locations)) {
    for (const location of update.locations) {
      const locationPath = asRecord(location).path;
      if (typeof locationPath === "string" && locationPath.trim()) {
        byPath.set(locationPath.trim(), {
          path: locationPath.trim(),
          kind: update.kind === "delete" ? "delete" : "update",
          hunks: [],
        });
      }
    }
  }

  const changes = Array.from(byPath.values());
  return { toolName: toolNameForChanges(changes, update.kind), changes };
};

export const buildAcpFileChangeArgs = (
  fileChange: AcpFileChangeToolCall,
  rawInput: unknown,
): Record<string, unknown> => {
  const args: Record<string, unknown> = { ...asRecord(rawInput) };
  const firstPath = fileChange.changes[0]?.path;
  if (firstPath) {
    args.filePath = firstPath;
  }
  if (fileChange.changes.length > 0) {
    args.changes = fileChange.changes.map((change) => ({
      path: change.path,
      kind: change.kind,
    }));
  }
  return args;
};

const resolveChangePath = (filePath: string, workspace: string): string =>
  path.isAbsolute(filePath) ? filePath : path.resolve(workspace, filePath);

export const isAcpFileChangeInsideWorkspace = (
  fileChange: AcpFileChangeToolCall,
  workspace: string,
): boolean =>
  fileChange.changes.every((change) =>
    isPathInsideWorkspace(resolveChangePath(change.path, workspace), workspace),
  );

const readTextFile = (filePath: string): string | null => {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
};

/**
 * Reconstructs the pre-edit file by reverse-applying hunks from the bottom of
 * the current file upward. Returns null when a hunk can no longer be located.
 */
const reverseApplyHunks = (current: string, hunks: AcpFileHunk[]): string | null => {
  if (current === "" && hunks.length === 1 && hunks[0].newText === "") {
    return hunks[0].oldText;
  }

  let result = current;
  let searchEnd = result.length;

  for (let index = hunks.length - 1; index >= 0; index -= 1) {
    const { oldText, newText } = hunks[index];
    if (oldText === null || !newText) {
      return null;
    }

    const start = result.lastIndexOf(newText, Math.max(0, searchEnd - newText.length));
    if (start < 0) {
      return null;
    }

    result = result.slice(0, start) + oldText + result.slice(start + newText.length);
    searchEnd = start;
  }

  return result;
};

const countChangedLines = (filePath: string, oldContent: string, newContent: string) => {
  let linesAdded = 0;
  let linesRemoved = 0;
  for (const hunk of structuredPatch(filePath, filePath, oldContent, newContent).hunks) {
    for (const line of hunk.lines) {
      if (line.startsWith("+")) {
        linesAdded += 1;
      } else if (line.startsWith("-")) {
        linesRemoved += 1;
      }
    }
  }
  return { linesAdded, linesRemoved };
};

const buildDiffPayload = (
  change: AcpFileChange,
  workspace: string,
): Record<string, unknown> => {
  const absolutePath = resolveChangePath(change.path, workspace);
  const base: Record<string, unknown> = {
    success: true,
    filePath: absolutePath,
    path: absolutePath,
    changeKind: change.kind,
  };

  if (change.kind === "delete") {
    // The file is already gone by the time the call completes, so reconstruct
    // its previous contents from the reported hunks. Without the full payload
    // the Keep/Undo collector drops the mutation and the delete cannot be
    // reviewed or undone. An explicitly reported empty oldText is a known
    // empty file; absent oldText is not.
    const previousContent =
      readTextFile(absolutePath) ??
      (change.hunks.length > 0 && change.hunks.every((hunk) => hunk.oldText !== null)
        ? change.hunks.map((hunk) => hunk.oldText).join("")
        : null);

    if (previousContent === null) {
      return { ...base, deleted: true };
    }

    return {
      ...base,
      deleted: true,
      fileExisted: true,
      oldContent: previousContent,
      newContent: "",
      diff: createTwoFilesPatch(change.path, change.path, previousContent, ""),
      ...countChangedLines(change.path, previousContent, ""),
    };
  }

  const current = readTextFile(absolutePath);
  const newContent =
    current ?? (change.kind === "add" ? change.hunks.map((hunk) => hunk.newText).join("") : null);
  const oldContent =
    change.kind === "add" ? "" : newContent === null ? null : reverseApplyHunks(newContent, change.hunks);

  if (newContent === null || oldContent === null) {
    return {
      ...base,
      success: false,
      error: `Could not reconstruct the previous contents of ${change.path} for review`,
    };
  }
  if (oldContent === newContent && change.kind !== "add") {
    return base;
  }

  return {
    ...base,
    fileExisted: change.kind !== "add",
    oldContent,
    newContent,
    diff: createTwoFilesPatch(change.path, change.path, oldContent, newContent),
    ...countChangedLines(change.path, oldContent, newContent),
  };
};

/**
 * Expands a completed ACP file-change tool call into one Iris-style mutation
 * result per file so the explorer refresh and pending-edit review pick it up.
 */
export const buildAcpFileChangeResults = (params: {
  fileChange: AcpFileChangeToolCall;
  toolCallId: string;
  rawInput: unknown;
  rawOutput: unknown;
  workspace: string;
}): Array<Record<string, unknown>> => {
  const { fileChange, toolCallId, rawInput, rawOutput, workspace } = params;

  if (!isAcpFileChangeInsideWorkspace(fileChange, workspace)) {
    return [{
      name: fileChange.toolName,
      toolCallId: toolCallId || undefined,
      args: {},
      status: "failed",
      result: { success: false, error: "ACP file change is outside the workspace" },
    }];
  }

  if (fileChange.changes.length === 0) {
    return [
      {
        name: fileChange.toolName,
        toolCallId: toolCallId || undefined,
        args: buildAcpFileChangeArgs(fileChange, rawInput),
        status: "completed",
        result: { success: true, value: rawOutput },
      },
    ];
  }

  return fileChange.changes.map((change, index) => ({
    name: toolNameForChange(change),
    toolCallId: toolCallId ? (index === 0 ? toolCallId : `${toolCallId}:${index}`) : undefined,
    args: {
      ...asRecord(rawInput),
      filePath: resolveChangePath(change.path, workspace),
    },
    status: "completed",
    result: buildDiffPayload(change, workspace),
  }));
};
