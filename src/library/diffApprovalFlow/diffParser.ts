import type { ReviewHunk, ReviewLine } from "./types";

/** A parsed hunk plus the raw unified-diff text it was derived from. */
export interface ParsedHunk extends ReviewHunk {
  rawPatch: string;
}

/**
 * Deterministic, dependency-free hex digest of a string.
 *
 * This is intentionally NOT cryptographic (no `node:crypto`/Web Crypto):
 * `diffParser.ts` is shared by both the Node-only `GitApprovalFlow` and the
 * browser-bundled `ContentApprovalFlow` (via `diffSession.ts` -> webpack),
 * and every call site only compares digests against other digests produced
 * by this same function, so collision-resistance strength doesn't matter —
 * just stability and portability across Node and the browser.
 */
export function hash(value: string): string {
  // cyrb53 (public-domain), a fast, high-quality 53-bit string hash.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const combined = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return combined.toString(16).padStart(14, "0");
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
