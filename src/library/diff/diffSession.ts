import { diffWordsWithSpace, structuredPatch } from "diff";

export type DiffSessionHunkLineType =
  | "context"
  | "added"
  | "removed"
  | "meta";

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

type StructuredHunk = {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
};

type ParsedRawHunkLine = {
  type: DiffSessionHunkLineType;
  content: string;
};

function getBaseName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

function detectEol(text: string): string {
  if (text.includes("\r\n")) {
    return "\r\n";
  }
  if (text.includes("\r")) {
    return "\r";
  }
  return "\n";
}

function hasTrailingNewline(text: string): boolean {
  return /(\r\n|\r|\n)$/.test(text);
}

function splitLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  // When text ends with a newline, split() produces a trailing empty string.
  // Strip it so joinLines + hasTrailingNewline doesn't double-add the EOL.
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "" && hasTrailingNewline(text)) {
    lines.pop();
  }
  return lines;
}

function joinLines(lines: string[], eol: string, trailingNewline: boolean): string {
  if (lines.length === 0) {
    return "";
  }

  const joined = lines.join(eol);
  return trailingNewline ? `${joined}${eol}` : joined;
}

function getLineSlice(text: string, startLine: number, lineCount: number): string[] {
  if (lineCount <= 0) {
    return [];
  }

  const lines = splitLines(text);
  const startIndex = Math.max(0, startLine - 1);
  const endIndex = Math.max(startIndex, startIndex + lineCount);
  // Return the raw line array. Round-tripping the slice through a joined
  // string loses blank lines (splitLines("") is [] and a trailing empty line
  // is folded into the EOL), which made whitespace-only hunks unresolvable.
  return lines.slice(startIndex, endIndex);
}

function replaceLineRange(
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
  const eol = text.length > 0 ? detectEol(text) : sourceEol ?? "\n";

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

function buildRangeMetadata(hunk: StructuredHunk) {
  const relevantLines = hunk.lines.filter((line) => !line.startsWith("\\"));

  let leadingContext = 0;
  while (
    leadingContext < relevantLines.length &&
    relevantLines[leadingContext].startsWith(" ")
  ) {
    leadingContext += 1;
  }

  let trailingContext = 0;
  while (
    trailingContext < relevantLines.length - leadingContext &&
    relevantLines[relevantLines.length - 1 - trailingContext].startsWith(" ")
  ) {
    trailingContext += 1;
  }

  const leadingOriginalContext = relevantLines
    .slice(0, leadingContext)
    .filter((line) => !line.startsWith("+"))
    .length;
  const leadingModifiedContext = relevantLines
    .slice(0, leadingContext)
    .filter((line) => !line.startsWith("-"))
    .length;

  const trailingOriginalContext = relevantLines
    .slice(relevantLines.length - trailingContext)
    .filter((line) => !line.startsWith("+"))
    .length;
  const trailingModifiedContext = relevantLines
    .slice(relevantLines.length - trailingContext)
    .filter((line) => !line.startsWith("-"))
    .length;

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

function buildHunkPreview(hunk: StructuredHunk): string {
  const firstChangedLine = hunk.lines.find(
    (line) => line.startsWith("+") || line.startsWith("-"),
  );

  if (!firstChangedLine) {
    return `Lines ${hunk.oldStart}-${hunk.oldStart + Math.max(hunk.oldLines - 1, 0)}`;
  }

  return firstChangedLine.slice(1).trim() || `Change at line ${hunk.oldStart}`;
}

function renderPatch(filePath: string, hunks: StructuredHunk[]): string {
  const basename = getBaseName(filePath);
  const output = [`--- a/${basename}`, `+++ b/${basename}`];

  for (const hunk of hunks) {
    output.push(
      `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
    );
    output.push(...hunk.lines);
  }

  return output.join("\n");
}

function createDefaultSegments(content: string, changed = false): DiffSessionLineSegment[] {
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

  parts.forEach((part: { value: string; added: any; removed: any; }) => {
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
  return diffWordsWithSpace(left, right).reduce((count: any, part: { added: any; removed: any; value: string | any[]; }) => {
    if (part.added || part.removed) {
      return count;
    }

    return count + (part.value?.length || 0);
  }, 0);
}

function scoreChangedLinePair(removedContent: string, addedContent: string): number {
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

  for (let removedIndex = removed.length - 1; removedIndex >= 0; removedIndex -= 1) {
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

function parseRawHunkLines(lines: string[]): ParsedRawHunkLine[] {
  return lines.map((line) => {
    if (line.startsWith("+")) {
      return { type: "added", content: line.slice(1) };
    }
    if (line.startsWith("-")) {
      return { type: "removed", content: line.slice(1) };
    }
    if (line.startsWith("\\")) {
      return { type: "meta", content: line };
    }
    return {
      type: "context",
      content: line.startsWith(" ") ? line.slice(1) : line,
    };
  });
}

function finalizeChangedBlock(block: ParsedRawHunkLine[]): DiffSessionHunkLine[] {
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

function buildHunkLines(lines: string[]): DiffSessionHunkLine[] {
  const parsedLines = parseRawHunkLines(lines);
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

export function createDiffSession(
  filePath: string,
  originalContent = "",
  modifiedContent = "",
  options: { version?: number } = {},
): DiffSession {
  const sessionVersion = options.version ?? 1;
  const patch = structuredPatch(
    filePath,
    filePath,
    originalContent,
    modifiedContent,
    "",
    "",
    { context: 3 },
  ) as { hunks?: StructuredHunk[] };

  const hunks = (patch.hunks || []).map((hunk, index) => {
    const linesAdded = hunk.lines.filter(
      (line) => line.startsWith("+") && !line.startsWith("+++"),
    ).length;
    const linesRemoved = hunk.lines.filter(
      (line) => line.startsWith("-") && !line.startsWith("---"),
    ).length;
    const range = buildRangeMetadata(hunk);

    return {
      id: `${filePath}:${index}:${hunk.oldStart}:${hunk.newStart}`,
      sessionVersion,
      header: `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
      oldStart: hunk.oldStart,
      oldLines: hunk.oldLines,
      newStart: hunk.newStart,
      newLines: hunk.newLines,
      linesAdded,
      linesRemoved,
      preview: buildHunkPreview(hunk),
      lines: buildHunkLines(hunk.lines),
      ...range,
    } satisfies DiffSessionHunk;
  });

  return {
    filePath,
    sessionVersion,
    originalContent,
    modifiedContent,
    diffContent: renderPatch(filePath, patch.hunks || []),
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

  if (action === "accept") {
    const acceptedLines = getLineSlice(
      session.modifiedContent,
      hunk.modifiedRangeStart,
      hunk.modifiedRangeLines,
    );
    const nextOriginal = replaceLineRange(
      session.originalContent,
      hunk.originalRangeStart,
      hunk.originalRangeLines,
      acceptedLines,
      hasTrailingNewline(session.modifiedContent),
      detectEol(session.modifiedContent),
    );
    return createDiffSession(
      session.filePath,
      nextOriginal,
      session.modifiedContent,
      { version: options.version ?? session.sessionVersion },
    );
  }

  const restoredLines = getLineSlice(
    session.originalContent,
    hunk.originalRangeStart,
    hunk.originalRangeLines,
  );
  const nextModified = replaceLineRange(
    session.modifiedContent,
    hunk.modifiedRangeStart,
    hunk.modifiedRangeLines,
    restoredLines,
    hasTrailingNewline(session.originalContent),
    detectEol(session.originalContent),
  );
  return createDiffSession(
    session.filePath,
    session.originalContent,
    nextModified,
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
    resolvedHunk.modifiedRangeStart || resolvedHunk.newStart || resolvedHunk.oldStart;

  const nextHunk = nextSession.hunks.find(
    (hunk) => (hunk.modifiedRangeStart || hunk.newStart || hunk.oldStart) > resolvedAnchor,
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