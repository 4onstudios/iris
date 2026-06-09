export type DiffOpenPayload = {
  filePath?: string;
  originalContent?: string;
  modifiedContent?: string;
  diffContent?: string;
};

export const normalizeDiffContent = (value?: string | null): string =>
  (value || "").replace(/\r\n/g, "\n").replace(/\s+$/, "");

export const shouldOpenDiffTab = (payload: DiffOpenPayload): boolean => {
  if (!payload.filePath) {
    return false;
  }

  const hasDiffContent =
    typeof payload.diffContent === "string" &&
    payload.diffContent.trim().length > 0;

  // If caller provides a textual diff patch, trust it as authoritative.
  if (hasDiffContent) {
    return true;
  }

  const hasOriginal = typeof payload.originalContent === "string";
  const hasModified = typeof payload.modifiedContent === "string";

  if (hasOriginal && hasModified) {
    return (
      normalizeDiffContent(payload.originalContent) !==
      normalizeDiffContent(payload.modifiedContent)
    );
  }

  return true;
};

export const clearDiffDedupKeysForFile = (
  keys: Set<string>,
  filePath: string,
): number => {
  if (!filePath) {
    return 0;
  }

  let removed = 0;
  for (const key of [...keys]) {
    if (key.startsWith(`${filePath}-`)) {
      keys.delete(key);
      removed += 1;
    }
  }

  return removed;
};

export const removePendingFileChange = <T extends { filePath: string }>(
  changes: T[],
  filePath: string,
): T[] => changes.filter((change) => change.filePath !== filePath);
