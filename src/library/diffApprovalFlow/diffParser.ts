import { createHash } from "node:crypto";
import type { ReviewHunk, ReviewLine } from "./types";

/** A parsed hunk plus the raw unified-diff text it was derived from. */
export interface ParsedHunk extends ReviewHunk {
  rawPatch: string;
}

/** SHA-256 hex digest of a string. Shared by every flow that needs stable, content-derived IDs. */
export function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Shortened, still-practically-unique identifier derived from {@link hash}. */
export function hashId(value: string): string {
  return hash(value).slice(0, 16);
}

/**
 * Parse one unified-diff hunk — a `@@ -old,+new @@` header line followed by
 * ` `/`+`/`-`/`\` prefixed body lines — into a {@link ParsedHunk}.
 *
 * This is the single hunk-parsing engine shared by every approval flow:
 * `GitApprovalFlow` feeds it hunks sliced out of real `git diff` output, and
 * `ContentApprovalFlow` feeds it hunks produced by diffing two in-memory
 * strings. Keeping one implementation means both flows always agree on hunk
 * boundaries, line classification, and IDs.
 */
export function parseHunk(
  lines: string[],
  oldPath: string | null,
  newPath: string | null,
): ParsedHunk {
  const header = lines[0];
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(header);
  if (!match) throw new Error(`Invalid diff hunk: ${header}`);

  const oldStart = Number(match[1]);
  const oldLines = match[2] === undefined ? 1 : Number(match[2]);
  const newStart = Number(match[3]);
  const newLines = match[4] === undefined ? 1 : Number(match[4]);
  let oldLine = oldStart;
  let newLine = newStart;
  let additions = 0;
  let deletions = 0;
  const reviewLines: ReviewLine[] = [];

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.startsWith("\\")) {
      reviewLines.push({
        type: "meta",
        oldLine: null,
        newLine: null,
        content: raw,
      });
    } else if (raw.startsWith("+")) {
      additions++;
      reviewLines.push({
        type: "add",
        oldLine: null,
        newLine,
        content: raw.slice(1),
      });
      newLine++;
    } else if (raw.startsWith("-")) {
      deletions++;
      reviewLines.push({
        type: "delete",
        oldLine,
        newLine: null,
        content: raw.slice(1),
      });
      oldLine++;
    } else if (raw.startsWith(" ")) {
      reviewLines.push({
        type: "context",
        oldLine,
        newLine,
        content: raw.slice(1),
      });
      oldLine++;
      newLine++;
    }
  }

  const rawPatch = lines.join("\n");
  const id = hashId(
    [oldPath ?? "", newPath ?? "", header, rawPatch].join("\0"),
  );
  return {
    id,
    header,
    oldStart,
    oldLines,
    newStart,
    newLines,
    additions,
    deletions,
    decision: "pending",
    lines: reviewLines,
    rawPatch,
  };
}
