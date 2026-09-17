import { diffWordsWithSpace } from "diff";
import {
  ContentApprovalFlow,
  type ContentHunkRange,
} from "../diffApprovalFlow/contentApprovalFlow";
import type { ReviewHunk, ReviewLine } from "../diffApprovalFlow/types";

export type DiffSessionHunkLineType = "context" | "added" | "removed" | "meta";

export type DiffSessionHunkLine = {
  type: DiffSessionHunkLineType;
  content: string;
  segments?: DiffSessionLineSegment[];
};

export type DiffSessionLineSegment = {
  text: string;
  changed: boolean;
};

export type DiffSessionHunk = {
  id: string;
  sessionVersion: number;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  linesAdded: number;
  linesRemoved: number;
  preview: string;
  lines: DiffSessionHunkLine[];
  originalRangeStart: number;
  originalRangeLines: number;
  modifiedRangeStart: number;
  modifiedRangeLines: number;
};

export type DiffSession = {
  filePath: string;
  sessionVersion: number;
  originalContent: string;
  modifiedContent: string;
  diffContent: string;
  linesAdded: number;
  linesRemoved: number;
  hunks: DiffSessionHunk[];
};

type ParsedRawHunkLine = {
  type: DiffSessionHunkLineType;
  content: string;
};

function getBaseName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

/**
 * Translate a `ReviewLine` (typed, from the shared diffApprovalFlow engine)
 * into the legacy raw-prefixed-line shape this module's display helpers were
 * originally written against, so their algorithms (word-diff segments, DTW
 * alignment) don't need to change.
 */
function reviewLineToRaw(line: ReviewLine): ParsedRawHunkLine {
  if (line.type === "add") {
    return { type: "added", content: line.content };
  }
  if (line.type === "delete") {
    return { type: "removed", content: line.content };
  }
  if (line.type === "meta") {
    return { type: "meta", content: line.content };
  }
  return { type: "context", content: line.content };
}

function reviewLineToRawPatchLine(line: ReviewLine): string {
  if (line.type === "add") return `+${line.content}`;
  if (line.type === "delete") return `-${line.content}`;
  if (line.type === "meta") return line.content;
  return ` ${line.content}`;
}

function buildHunkPreview(hunk: ReviewHunk): string {
  const firstChangedLine = hunk.lines.find(
    (line) => line.type === "add" || line.type === "delete",
  );

  if (!firstChangedLine) {
    return `Lines ${hunk.oldStart}-${hunk.oldStart + Math.max(hunk.oldLines - 1, 0)}`;
  }

  return firstChangedLine.content.trim() || `Change at line ${hunk.oldStart}`;
}

function renderPatch(filePath: string, hunks: ReviewHunk[]): string {
  const basename = getBaseName(filePath);
  const output = [`--- a/${basename}`, `+++ b/${basename}`];

  for (const hunk of hunks) {
    output.push(hunk.header);
    output.push(...hunk.lines.map(reviewLineToRawPatchLine));
  }

  return output.join("\n");
}

function createDefaultSegments(
  content: string,
  changed = false,
): DiffSessionLineSegment[] {
  return [{ text: content, changed }];
}

function buildChangedLineSegments(
  removedContent: string,
  addedContent: string,
): {
  removedSegments: DiffSessionLineSegment[];
  addedSegments: DiffSessionLineSegment[];
} {
  const parts = diffWordsWithSpace(removedContent, addedContent);
  const removedSegments: DiffSessionLineSegment[] = [];
  const addedSegments: DiffSessionLineSegment[] = [];

  parts.forEach((part: { value: string; added: any; removed: any }) => {
    const text = part.value || "";
    if (!text) {
      return;
    }

    if (part.added) {
      addedSegments.push({ text, changed: true });
      return;
    }

    if (part.removed) {
      removedSegments.push({ text, changed: true });
      return;
    }

    removedSegments.push({ text, changed: false });
    addedSegments.push({ text, changed: false });
  });

  return {
    removedSegments: removedSegments.length
      ? removedSegments
      : createDefaultSegments(removedContent, true),
    addedSegments: addedSegments.length
      ? addedSegments
      : createDefaultSegments(addedContent, true),
  };
}

function getUnchangedCharacterCount(left: string, right: string): number {
  return diffWordsWithSpace(left, right).reduce(
    (count: any, part: { added: any; removed: any; value: string | any[] }) => {
      if (part.added || part.removed) {
        return count;
      }

      return count + (part.value?.length || 0);
    },
    0,
  );
}

function scoreChangedLinePair(
  removedContent: string,
  addedContent: string,
): number {
  if (removedContent === addedContent) {
    return 1;
  }

  const removedLength = removedContent.length;
  const addedLength = addedContent.length;
  const longestLength = Math.max(removedLength, addedLength);

  if (longestLength === 0) {
    return 1;
  }

  const unchangedCharacters = getUnchangedCharacterCount(
    removedContent,
    addedContent,
  );

  return unchangedCharacters / longestLength;
}

function alignChangedBlock(
  removed: ParsedRawHunkLine[],
  added: ParsedRawHunkLine[],
): Array<{ removedLine?: ParsedRawHunkLine; addedLine?: ParsedRawHunkLine }> {
  const pairThreshold = 0.25;
  const skipPenalty = 0.08;
  const dp = Array.from({ length: removed.length + 1 }, () =>
    Array.from({ length: added.length + 1 }, () => 0),
  );

  for (
    let removedIndex = removed.length - 1;
    removedIndex >= 0;
    removedIndex -= 1
  ) {
    for (let addedIndex = added.length - 1; addedIndex >= 0; addedIndex -= 1) {
      const similarity = scoreChangedLinePair(
        removed[removedIndex].content,
        added[addedIndex].content,
      );
      const pairScore =
        similarity >= pairThreshold
          ? similarity + dp[removedIndex + 1][addedIndex + 1]
          : Number.NEGATIVE_INFINITY;
      const skipRemovedScore = dp[removedIndex + 1][addedIndex] - skipPenalty;
      const skipAddedScore = dp[removedIndex][addedIndex + 1] - skipPenalty;

      dp[removedIndex][addedIndex] = Math.max(
        pairScore,
        skipRemovedScore,
        skipAddedScore,
      );
    }
  }

  const aligned: Array<{
    removedLine?: ParsedRawHunkLine;
    addedLine?: ParsedRawHunkLine;
  }> = [];
  let removedIndex = 0;
  let addedIndex = 0;

  while (removedIndex < removed.length || addedIndex < added.length) {
    if (removedIndex >= removed.length) {
      aligned.push({ addedLine: added[addedIndex] });
      addedIndex += 1;
      continue;
    }

    if (addedIndex >= added.length) {
      aligned.push({ removedLine: removed[removedIndex] });
      removedIndex += 1;
      continue;
    }

    const similarity = scoreChangedLinePair(
      removed[removedIndex].content,
      added[addedIndex].content,
    );
    const pairScore =
      similarity >= pairThreshold
        ? similarity + dp[removedIndex + 1][addedIndex + 1]
        : Number.NEGATIVE_INFINITY;
    const skipRemovedScore = dp[removedIndex + 1][addedIndex] - skipPenalty;
    const skipAddedScore = dp[removedIndex][addedIndex + 1] - skipPenalty;
    const bestScore = dp[removedIndex][addedIndex];

    if (pairScore === bestScore) {
      aligned.push({
        removedLine: removed[removedIndex],
        addedLine: added[addedIndex],
      });
      removedIndex += 1;
      addedIndex += 1;
      continue;
    }

    if (skipRemovedScore >= skipAddedScore) {
      aligned.push({ removedLine: removed[removedIndex] });
      removedIndex += 1;
      continue;
    }

    aligned.push({ addedLine: added[addedIndex] });
    addedIndex += 1;
  }

  return aligned;
}

function finalizeChangedBlock(
  block: ParsedRawHunkLine[],
): DiffSessionHunkLine[] {
  if (!block.length) {
    return [];
  }

  const removed = block.filter((line) => line.type === "removed");
  const added = block.filter((line) => line.type === "added");
  const result: DiffSessionHunkLine[] = [];
  const alignedLines = alignChangedBlock(removed, added);

  alignedLines.forEach(({ removedLine, addedLine }) => {
    if (removedLine && addedLine) {
      const { removedSegments, addedSegments } = buildChangedLineSegments(
        removedLine.content,
        addedLine.content,
      );

      result.push({
        type: "removed",
        content: removedLine.content,
        segments: removedSegments,
      });
      result.push({
        type: "added",
        content: addedLine.content,
        segments: addedSegments,
      });
      return;
    }

    if (removedLine) {
      result.push({
        type: "removed",
        content: removedLine.content,
        segments: createDefaultSegments(removedLine.content, true),
      });
    }

    if (addedLine) {
      result.push({
        type: "added",
        content: addedLine.content,
        segments: createDefaultSegments(addedLine.content, true),
      });
    }
  });

  return result;
}

function buildHunkLines(lines: ReviewLine[]): DiffSessionHunkLine[] {
  const parsedLines = lines.map(reviewLineToRaw);
  const result: DiffSessionHunkLine[] = [];
  let changedBlock: ParsedRawHunkLine[] = [];

  const flushChangedBlock = () => {
    result.push(...finalizeChangedBlock(changedBlock));
    changedBlock = [];
  };

  parsedLines.forEach((line) => {
    if (line.type === "removed" || line.type === "added") {
      changedBlock.push(line);
      return;
    }

    flushChangedBlock();

    result.push({
      type: line.type,
      content: line.content,
      segments: createDefaultSegments(line.content, false),
    });
  });

  flushChangedBlock();

  return result;
}

function toDiffSessionHunk(
  hunk: ReviewHunk,
  sessionVersion: number,
): DiffSessionHunk {
  const range: ContentHunkRange = ContentApprovalFlow.getHunkRange(hunk);

  return {
    id: hunk.id,
    sessionVersion,
    header: hunk.header,
    oldStart: hunk.oldStart,
    oldLines: hunk.oldLines,
    newStart: hunk.newStart,
    newLines: hunk.newLines,
    linesAdded: hunk.additions,
    linesRemoved: hunk.deletions,
    preview: buildHunkPreview(hunk),
    lines: buildHunkLines(hunk.lines),
    ...range,
  };
}

/**
 * `createDiffSession`/`resolveDiffHunk`/`getNextActiveDiffHunkId` are a thin,
 * API-stable façade over `ContentApprovalFlow` (see
 * `../diffApprovalFlow/contentApprovalFlow.ts`), which is the single,
 * shared hunk-parsing/decision engine also used by `GitApprovalFlow`. Content
 * diffing, hunk-range computation, and decision folding all live there now;
 * this module only adapts the resulting `ReviewHunk[]` into the legacy
 * `DiffSession`/`DiffSessionHunk` shape consumed by `DiffEditor.tsx`,
 * `CodeEditor.tsx`, and `chatEditingTimeline.ts`, and preserves the
 * word-level diff highlighting (`DiffSessionHunkLine.segments`) those
 * consumers don't currently read but which this façade still computes.
 */
export function createDiffSession(
  filePath: string,
  originalContent = "",
  modifiedContent = "",
  options: { version?: number } = {},
): DiffSession {
  const sessionVersion = options.version ?? 1;
  const review = ContentApprovalFlow.createReview(
    filePath,
    originalContent,
    modifiedContent,
    {
      context: 3,
    },
  );
  const reviewHunks = review.files[0]?.hunks ?? [];

  const hunks = reviewHunks.map((hunk) =>
    toDiffSessionHunk(hunk, sessionVersion),
  );

  return {
    filePath,
    sessionVersion,
    originalContent,
    modifiedContent,
    diffContent: renderPatch(filePath, reviewHunks),
    linesAdded: hunks.reduce((sum, hunk) => sum + hunk.linesAdded, 0),
    linesRemoved: hunks.reduce((sum, hunk) => sum + hunk.linesRemoved, 0),
    hunks,
  };
}

export function resolveDiffHunk(
  session: DiffSession,
  hunkId: string,
  action: "accept" | "reject",
  options: { version?: number } = {},
): DiffSession {
  const hunk = session.hunks.find((candidate) => candidate.id === hunkId);

  if (!hunk) {
    return session;
  }

  const range: ContentHunkRange = {
    originalRangeStart: hunk.originalRangeStart,
    originalRangeLines: hunk.originalRangeLines,
    modifiedRangeStart: hunk.modifiedRangeStart,
    modifiedRangeLines: hunk.modifiedRangeLines,
  };

  const resolved = ContentApprovalFlow.resolveHunk(
    session.originalContent,
    session.modifiedContent,
    range,
    action,
  );

  return createDiffSession(
    session.filePath,
    resolved.originalContent,
    resolved.modifiedContent,
    { version: options.version ?? session.sessionVersion },
  );
}

export function getNextActiveDiffHunkId(
  session: DiffSession,
  resolvedHunkId: string,
  nextSession: DiffSession,
): string | undefined {
  const resolvedHunk = session.hunks.find((hunk) => hunk.id === resolvedHunkId);

  if (!nextSession.hunks.length) {
    return undefined;
  }

  if (!resolvedHunk) {
    return nextSession.hunks[0]?.id;
  }

  const resolvedAnchor =
    resolvedHunk.modifiedRangeStart ||
    resolvedHunk.newStart ||
    resolvedHunk.oldStart;

  const nextHunk = nextSession.hunks.find(
    (hunk) =>
      (hunk.modifiedRangeStart || hunk.newStart || hunk.oldStart) >
      resolvedAnchor,
  );

  if (nextHunk) {
    return nextHunk.id;
  }

  let previousHunk: DiffSessionHunk | undefined;
  for (const hunk of nextSession.hunks) {
    const anchor = hunk.modifiedRangeStart || hunk.newStart || hunk.oldStart;
    if (anchor >= resolvedAnchor) {
      break;
    }
    previousHunk = hunk;
  }

  return previousHunk?.id ?? nextSession.hunks[0]?.id;
}
