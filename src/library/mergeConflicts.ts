/**
 * Git merge-conflict marker parsing and resolution helpers, editor-agnostic.
 *
 * Detects standard Git conflict marker blocks:
 *   <<<<<<< HEAD
 *   (current/ours content)
 *   ||||||| base            (optional, diff3 style)
 *   (common-ancestor content)
 *   =======
 *   (incoming/theirs content)
 *   >>>>>>> branch-name
 *
 * and exposes the line ranges needed to resolve them by keeping "current",
 * "incoming", "both", or neither (used to power CodeLens actions in Monaco).
 */

const START_MARKER = /^<{7}(?:\s+(.*))?$/;
const BASE_MARKER = /^\|{7}(?:\s+(.*))?$/;
const SEP_MARKER = /^={7}\s*$/;
const END_MARKER = /^>{7}(?:\s+(.*))?$/;

export type MergeConflictBlock = {
  /** 1-based line of the `<<<<<<<` marker. */
  startLine: number;
  /** 1-based line of the optional `|||||||` marker, if present. */
  baseLine?: number;
  /** 1-based line of the `=======` marker. */
  separatorLine: number;
  /** 1-based line of the `>>>>>>>` marker. */
  endLine: number;
  /** Label captured after `<<<<<<<`, e.g. "HEAD". */
  currentLabel?: string;
  /** Label captured after `>>>>>>>`, e.g. a branch name. */
  incomingLabel?: string;
  /** Lines strictly between `<<<<<<<` and `|||||||`/`=======` (current/ours). */
  currentLines: string[];
  /** Lines strictly between `|||||||` and `=======`, if a base section exists. */
  baseLines?: string[];
  /** Lines strictly between `=======` and `>>>>>>>` (incoming/theirs). */
  incomingLines: string[];
};

/**
 * Scans `text` for well-formed Git conflict marker blocks. Malformed/partial
 * markers (missing separator or end marker) are ignored rather than throwing,
 * since this runs on every keystroke via the CodeLens provider.
 */
export const parseMergeConflicts = (text: string): MergeConflictBlock[] => {
  const lines = text.split(/\r\n|\n/);
  const blocks: MergeConflictBlock[] = [];

  let i = 0;
  while (i < lines.length) {
    const startMatch = START_MARKER.exec(lines[i]);
    if (!startMatch) {
      i += 1;
      continue;
    }

    const startLine = i + 1;
    const currentLabel = startMatch[1]?.trim() || undefined;

    let cursor = i + 1;
    const currentLines: string[] = [];
    let baseLine: number | undefined;
    const baseLines: string[] = [];
    let inBaseSection = false;
    let separatorLine: number | undefined;

    while (cursor < lines.length) {
      const line = lines[cursor];
      if (SEP_MARKER.test(line)) {
        separatorLine = cursor + 1;
        cursor += 1;
        break;
      }
      if (BASE_MARKER.test(line) && baseLine === undefined) {
        baseLine = cursor + 1;
        inBaseSection = true;
        cursor += 1;
        continue;
      }
      if (START_MARKER.test(line) || END_MARKER.test(line)) {
        // Nested/unterminated start marker, or an end marker with no
        // separator in between — abandon this block and resume scanning
        // from here rather than misparsing across blocks.
        break;
      }
      if (inBaseSection) {
        baseLines.push(line);
      } else {
        currentLines.push(line);
      }
      cursor += 1;
    }

    if (separatorLine === undefined) {
      // No `=======` found before EOF/next start marker: not a real conflict.
      i = startLine; // resume just past the unmatched start marker
      continue;
    }

    const incomingLines: string[] = [];
    let endLine: number | undefined;
    let incomingLabel: string | undefined;

    while (cursor < lines.length) {
      const line = lines[cursor];
      const endMatch = END_MARKER.exec(line);
      if (endMatch) {
        endLine = cursor + 1;
        incomingLabel = endMatch[1]?.trim() || undefined;
        cursor += 1;
        break;
      }
      if (START_MARKER.test(line) || SEP_MARKER.test(line)) {
        // Unterminated block — bail out, resume scanning after the separator.
        break;
      }
      incomingLines.push(line);
      cursor += 1;
    }

    if (endLine === undefined) {
      i = separatorLine; // resume just past the unmatched separator
      continue;
    }

    blocks.push({
      startLine,
      baseLine,
      separatorLine,
      endLine,
      currentLabel,
      incomingLabel,
      currentLines,
      baseLines: baseLine !== undefined ? baseLines : undefined,
      incomingLines,
    });

    i = endLine; // continue scanning after this block
  }

  return blocks;
};

/**
 * Shallow-compares two block arrays by the metadata the merge-conflict
 * navigator actually renders (block count and each block's `startLine`)
 * rather than doing a deep content comparison. The navigator only shows
 * "N of M Conflicts" and jumps to `startLine`, so comparing full captured
 * lines would defeat the point of this check: editing text *inside* an
 * unresolved conflict changes `currentLines`/`incomingLines` content on
 * every keystroke while marker positions stay put, which would make this
 * return false (and force a `CodeEditor` rerender) on every keystroke of
 * an in-progress conflict resolution — the exact case this check exists to
 * avoid.
 */
export const areMergeConflictBlocksEqual = (
  a: MergeConflictBlock[],
  b: MergeConflictBlock[],
): boolean => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((block, i) => block.startLine === b[i].startLine);
};

export type MergeConflictResolution = "current" | "incoming" | "both";

/**
 * Computes the replacement text for a conflict block given a resolution
 * choice. Returns the lines that should replace the entire
 * `startLine`..`endLine` range (inclusive), with markers removed.
 */
export const resolveMergeConflictLines = (
  block: MergeConflictBlock,
  resolution: MergeConflictResolution,
): string[] => {
  switch (resolution) {
    case "current":
      return block.currentLines;
    case "incoming":
      return block.incomingLines;
    case "both":
      return [...block.currentLines, ...block.incomingLines];
    default:
      return [];
  }
};
