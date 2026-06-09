export type DiffOpenPayload = {
  filePath?: string;
  originalContent?: string;
  modifiedContent?: string;
  defaultContent?: string;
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

export const removeDiffTabEntry = <T extends Record<string, unknown>>(
  diffTabs: T,
  filePath: string,
): T => {
  const diffPath = `diff://${filePath}`;
  if (!(diffPath in diffTabs)) {
    return diffTabs;
  }

  const next = { ...diffTabs };
  delete next[diffPath];
  return next as T;
};

export const removeFileDiffStateEntry = <T extends Record<string, unknown>>(
  stateMap: T,
  filePath: string,
): T => {
  if (!(filePath in stateMap)) {
    return stateMap;
  }

  const next = { ...stateMap };
  delete next[filePath];
  return next as T;
};

export const resolveDiffTabContents = ({
  payloadOriginal,
  payloadModified,
  defaultContent,
  baselineOriginal,
  latestModified,
}: {
  payloadOriginal?: string;
  payloadModified?: string;
  defaultContent?: string;
  baselineOriginal?: string;
  latestModified?: string;
}): { originalContent: string; modifiedContent: string } => {
  const hasPayloadOriginal = typeof payloadOriginal === "string";
  const hasPayloadModified = typeof payloadModified === "string";
  const hasDefaultModified = typeof defaultContent === "string";
  const hasLatestModified = typeof latestModified === "string";

  const normalizedPayloadOriginal = hasPayloadOriginal ? payloadOriginal : "";
  const normalizedPayloadModified = hasPayloadModified ? payloadModified : "";

  // Priority order for the "new" side:
  //   1. defaultContent (explicit full-file override)
  //   2. latestModified (full in-editor snapshot, used for snippet expansion)
  //   3. payloadModified (e.g. full file from a direct file-write event)
  const preferredModifiedContent = hasDefaultModified
    ? defaultContent
    : hasLatestModified
      ? latestModified
      : hasPayloadModified
        ? payloadModified
        : "";

  if (typeof baselineOriginal === "string") {
    return {
      originalContent: baselineOriginal,
      modifiedContent:
        hasDefaultModified || hasLatestModified || hasPayloadModified
          ? preferredModifiedContent
          : "",
    };
  }

  const fullModifiedSource = preferredModifiedContent;
  const hasFullModifiedSource = fullModifiedSource.length > 0;
  const canReconstructFromSnippet =
    hasFullModifiedSource &&
    normalizedPayloadOriginal.length > 0 &&
    normalizedPayloadModified.length > 0 &&
    fullModifiedSource.includes(normalizedPayloadModified);

  if (canReconstructFromSnippet) {
    return {
      originalContent: fullModifiedSource.replace(
        normalizedPayloadModified,
        normalizedPayloadOriginal,
      ),
      modifiedContent: fullModifiedSource,
    };
  }

  return {
    originalContent: normalizedPayloadOriginal,
    modifiedContent:
      hasDefaultModified || hasLatestModified
        ? preferredModifiedContent
        : normalizedPayloadModified,
  };
};
