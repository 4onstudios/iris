import type { TimelineEntryDiff } from "./chatEditingTimeline";
import type { PendingFileChange } from "./diff/closeDiffTabUndo";

export type ChatEditingModifiedDocumentEntry = PendingFileChange & {
  diff: string;
  linesAdded: number;
  linesRemoved: number;
};

const prefixedDiffLines = (content: string, prefix: string): string => {
  if (!content) {
    return `${prefix}`;
  }

  return content
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");
};

export const buildSyntheticDiff = (
  filePath: string,
  oldContent: string,
  newContent: string,
): string => {
  return [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    "@@",
    prefixedDiffLines(oldContent, "-"),
    prefixedDiffLines(newContent, "+"),
  ].join("\n");
};

export const createModifiedDocumentEntryFromTimelineDiff = (
  diff: TimelineEntryDiff,
): ChatEditingModifiedDocumentEntry => ({
  filePath: diff.filePath,
  oldContent: diff.originalContent,
  newContent: diff.modifiedContent,
  diff: buildSyntheticDiff(diff.filePath, diff.originalContent, diff.modifiedContent),
  linesAdded: diff.added,
  linesRemoved: diff.removed,
  fileExisted: true,
});

export const mapTimelineDiffsToModifiedDocumentEntries = (
  diffs: TimelineEntryDiff[],
): ChatEditingModifiedDocumentEntry[] => {
  return diffs
    .filter((diff) => !diff.identical)
    .map((diff) => createModifiedDocumentEntryFromTimelineDiff(diff));
};
