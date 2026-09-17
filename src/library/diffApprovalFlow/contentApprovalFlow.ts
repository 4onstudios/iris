import { structuredPatch } from "diff";
import { hash, hashId, parseHunk } from "./diffParser";
import {
  approveAllFiles,
  refreshReview,
  rejectAllFiles,
  setFileDecision,
  setHunkDecision,
} from "./reviewDecisions";
import type { GitReview, ReviewFile, ReviewHunk, ReviewLine } from "./types";

/**
 * Generate a review-session identifier without depending on `node:crypto`,
 * since this module is bundled for the browser (via `diffSession.ts`).
 * Prefers the standard Web Crypto `crypto.randomUUID()` (available in both
 * modern browsers and Node >= 19 as a global), falling back to a manual
 * RFC 4122-ish v4 UUID for older/unusual runtimes.
 */
function generateReviewId(): string {
  const globalCrypto = (
    globalThis as { crypto?: { randomUUID?: () => string } }
  ).crypto;
  if (typeof globalCrypto?.randomUUID === "function") {
    return globalCrypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface ContentReviewOptions {
  /** Number of context lines around each change. Defaults to 3, matching `git diff`. */
  context?: number;
  version?: number;
}

/** The portion of a hunk's line ranges that actually changed, excluding shared leading/trailing context. */
export interface ContentHunkRange {
  originalRangeStart: number;
  originalRangeLines: number;
  modifiedRangeStart: number;
  modifiedRangeLines: number;
}

export interface ResolvedContent {
  originalContent: string;
  modifiedContent: string;
}

export function detectEol(text: string): string {
  if (text.includes("\r\n")) return "\r\n";
  if (text.includes("\r")) return "\r";
  return "\n";
}

export function hasTrailingNewline(text: string): boolean {
  return /(\r\n|\r|\n)$/.test(text);
}

export function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  // When text ends with a newline, split() produces a trailing empty string.
  // Strip it so joinLines + hasTrailingNewline doesn't double-add the EOL.
  const lines = text.split(/\r\n|\r|\n/);
  if (
    lines.length > 0 &&
    lines[lines.length - 1] === "" &&
    hasTrailingNewline(text)
  ) {
    lines.pop();
  }
  return lines;
}

export function joinLines(
  lines: string[],
  eol: string,
  trailingNewline: boolean,
): string {
  if (lines.length === 0) return "";
  const joined = lines.join(eol);
  return trailingNewline ? `${joined}${eol}` : joined;
}

export function getLineSlice(
  text: string,
  startLine: number,
  lineCount: number,
): string[] {
  if (lineCount <= 0) return [];
  const lines = splitLines(text);
  const startIndex = Math.max(0, startLine - 1);
  const endIndex = Math.max(startIndex, startIndex + lineCount);
  // Return the raw line array. Round-tripping the slice through a joined
  // string loses blank lines (splitLines("") is [] and a trailing empty line
  // is folded into the EOL), which made whitespace-only hunks unresolvable.
  return lines.slice(startIndex, endIndex);
}

export function replaceLineRange(
  text: string,
  startLine: number,
  lineCount: number,
  replacementLines: string[],
  sourceTrailingNewline?: boolean,
  sourceEol?: string,
): string {
  const targetLines = splitLines(text);
  const startIndex = Math.max(0, startLine - 1);
  const safeDeleteCount = Math.max(0, lineCount);
  // For an empty target (e.g. accepting into a new file) fall back to the
  // source side's EOL so CRLF content round-trips.
  const eol = text.length > 0 ? detectEol(text) : (sourceEol ?? "\n");

  // When the replaced range reaches the end of the file, the trailing-newline
  // state must come from the source side of the diff — otherwise a hunk that
  // adds/removes the final newline can never converge and stays unresolvable.
  const replacesThroughEnd = startIndex + safeDeleteCount >= targetLines.length;
  const trailingNewline =
    replacesThroughEnd && sourceTrailingNewline !== undefined
      ? sourceTrailingNewline
      : hasTrailingNewline(text);

  targetLines.splice(startIndex, safeDeleteCount, ...replacementLines);
  return joinLines(targetLines, eol, trailingNewline);
}

/**
 * Compute the trimmed old/new line ranges a hunk actually changes, excluding
 * shared leading/trailing context lines. Used to fold a single hunk's
 * decision into content without disturbing the rest of the file.
 */
function buildRangeMetadata(hunk: ReviewHunk): ContentHunkRange {
  const relevantLines = hunk.lines.filter((line) => line.type !== "meta");

  let leadingContext = 0;
  while (
    leadingContext < relevantLines.length &&
    relevantLines[leadingContext].type === "context"
  ) {
    leadingContext += 1;
  }

  let trailingContext = 0;
  while (
    trailingContext < relevantLines.length - leadingContext &&
    relevantLines[relevantLines.length - 1 - trailingContext].type === "context"
  ) {
    trailingContext += 1;
  }

  const leadingSlice = relevantLines.slice(0, leadingContext);
  const trailingSlice = relevantLines.slice(
    relevantLines.length - trailingContext,
  );

  const leadingOriginalContext = leadingSlice.filter(
    (line) => line.type !== "add",
  ).length;
  const leadingModifiedContext = leadingSlice.filter(
    (line) => line.type !== "delete",
  ).length;
  const trailingOriginalContext = trailingSlice.filter(
    (line) => line.type !== "add",
  ).length;
  const trailingModifiedContext = trailingSlice.filter(
    (line) => line.type !== "delete",
  ).length;

  const originalRangeStart = hunk.oldStart + leadingOriginalContext;
  const modifiedRangeStart = hunk.newStart + leadingModifiedContext;
  const originalRangeLines = Math.max(
    0,
    (hunk.oldLines || 0) - leadingOriginalContext - trailingOriginalContext,
  );
  const modifiedRangeLines = Math.max(
    0,
    (hunk.newLines || 0) - leadingModifiedContext - trailingModifiedContext,
  );

  return {
    originalRangeStart,
    originalRangeLines,
    modifiedRangeStart,
    modifiedRangeLines,
  };
}

/** Reconstruct the raw `+`/`-`/` `/`\` prefixed unified-diff lines for a hunk. */
function toRawLines(lines: ReviewLine[]): string[] {
  return lines.map((line) => {
    if (line.type === "add") return `+${line.content}`;
    if (line.type === "delete") return `-${line.content}`;
    if (line.type === "meta") return line.content;
    return ` ${line.content}`;
  });
}

/**
 * ContentApprovalFlow
 *
 * Reviews two in-memory strings (no Git, no file system) using the exact same
 * hunk-parsing and decision-tracking engine as `GitApprovalFlow`
 * (see diffParser.ts / reviewDecisions.ts). Designed for interactive
 * editors where hunk decisions must be folded into content immediately,
 * rather than deferred to a final Git commit.
 */
export class ContentApprovalFlow {
  static createReview(
    filePath: string,
    originalContent = "",
    modifiedContent = "",
    options: ContentReviewOptions = {},
  ): GitReview {
    const patch = structuredPatch(
      filePath,
      filePath,
      originalContent,
      modifiedContent,
      "",
      "",
      { context: options.context ?? 3 },
    ) as {
      hunks?: Array<{
        oldStart: number;
        oldLines: number;
        newStart: number;
        newLines: number;
        lines: string[];
      }>;
    };

    const hunks: ReviewHunk[] = (patch.hunks ?? []).map((hunk) => {
      const header = `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`;
      const { rawPatch: _rawPatch, ...parsed } = parseHunk(
        [header, ...hunk.lines],
        filePath,
        filePath,
      );
      return parsed;
    });

    const additions = hunks.reduce((sum, hunk) => sum + hunk.additions, 0);
    const deletions = hunks.reduce((sum, hunk) => sum + hunk.deletions, 0);

    const files: ReviewFile[] = hunks.length
      ? [
          {
            id: hashId(filePath),
            oldPath: filePath,
            newPath: filePath,
            additions,
            deletions,
            binary: false,
            approvalMode: "hunk",
            decision: "pending",
            hunks,
          },
        ]
      : [];

    const review: GitReview = {
      id: generateReviewId(),
      baseRef: "content:original",
      baseSha: hash(originalContent),
      source: {
        type: "content",
        originalHash: hash(originalContent),
        modifiedHash: hash(modifiedContent),
      },
      scope: { type: "files", files: [filePath] },
      createdAt: new Date().toISOString(),
      status: "pending",
      files,
    };

    refreshReview(review);
    return review;
  }

  static approveHunk(review: GitReview, hunkId: string): GitReview {
    return setHunkDecision(review, hunkId, "approved");
  }

  static rejectHunk(review: GitReview, hunkId: string): GitReview {
    return setHunkDecision(review, hunkId, "rejected");
  }

  static resetHunk(review: GitReview, hunkId: string): GitReview {
    return setHunkDecision(review, hunkId, "pending");
  }

  static approveFile(review: GitReview, fileId: string): GitReview {
    return setFileDecision(review, fileId, "approved");
  }

  static rejectFile(review: GitReview, fileId: string): GitReview {
    return setFileDecision(review, fileId, "rejected");
  }

  static resetFile(review: GitReview, fileId: string): GitReview {
    return setFileDecision(review, fileId, "pending");
  }

  static approveAll(review: GitReview): GitReview {
    return approveAllFiles(review);
  }

  static rejectAll(review: GitReview): GitReview {
    return rejectAllFiles(review);
  }

  /** The trimmed old/new ranges a hunk changes, for folding a decision into content. */
  static getHunkRange(hunk: ReviewHunk): ContentHunkRange {
    return buildRangeMetadata(hunk);
  }

  /** Render a hunk back into raw unified-diff text (used to rebuild a displayable patch). */
  static renderHunkPatch(hunk: ReviewHunk): string {
    return [hunk.header, ...toRawLines(hunk.lines)].join("\n");
  }

  /**
   * Fold a single hunk's decision into the reviewed content immediately, the
   * way an interactive editor needs to (no Git commit involved):
   *  - "accept" advances the baseline (`originalContent`) forward to match
   *    the modified side for that hunk's range.
   *  - "reject" regresses the modified side back to the original for that
   *    hunk's range.
   *
   * `range` is typically the result of a prior `getHunkRange(hunk)` call,
   * cached by the caller alongside its own hunk representation.
   *
   * Callers should re-run `createReview` on the returned content to get the
   * remaining (still-pending) hunks.
   */
  static resolveHunk(
    originalContent: string,
    modifiedContent: string,
    range: ContentHunkRange,
    action: "accept" | "reject",
  ): ResolvedContent {
    if (action === "accept") {
      const acceptedLines = getLineSlice(
        modifiedContent,
        range.modifiedRangeStart,
        range.modifiedRangeLines,
      );
      const nextOriginal = replaceLineRange(
        originalContent,
        range.originalRangeStart,
        range.originalRangeLines,
        acceptedLines,
        hasTrailingNewline(modifiedContent),
        detectEol(modifiedContent),
      );
      return { originalContent: nextOriginal, modifiedContent };
    }

    const restoredLines = getLineSlice(
      originalContent,
      range.originalRangeStart,
      range.originalRangeLines,
    );
    const nextModified = replaceLineRange(
      modifiedContent,
      range.modifiedRangeStart,
      range.modifiedRangeLines,
      restoredLines,
      hasTrailingNewline(originalContent),
      detectEol(originalContent),
    );
    return { originalContent, modifiedContent: nextModified };
  }
}
