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
): T[] => {
  const normalizePathForCompare = (value: string): string => {
    const withoutUri = value.replace(/^file:\/\//, "");
    const decoded = (() => {
      try {
        return decodeURIComponent(withoutUri);
      } catch {
        return withoutUri;
      }
    })();

    return decoded
      .replace(/\\/g, "/")
      .replace(/\/{2,}/g, "/")
      .replace(/\/$/, "");
  };

  const normalizedTarget = normalizePathForCompare(filePath);

  return changes.filter((change) => {
    if (change.filePath === filePath) {
      return false;
    }

    return normalizePathForCompare(change.filePath) !== normalizedTarget;
  });
};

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

  // The "full file" source is used only for snippet expansion: when the payload
  // carries a partial snippet, we splice it back into the full file. We must
  // never let it override an authoritative full-file payload, because when the
  // edited file is open in focus this snapshot can still be the STALE pre-write
  // content — which would make the diff appear unchanged ("already there").
  const fullModifiedSource = hasDefaultModified
    ? defaultContent
    : hasLatestModified
      ? latestModified
      : "";
  const hasFullModifiedSource = typeof fullModifiedSource === "string";

  // When the payload provides both sides, treat them as the source of truth.
  // Only reconstruct from a full-file source when it genuinely contains the
  // modified snippet (i.e. the payload really is a partial snippet).
  if (hasPayloadOriginal && hasPayloadModified) {
    const isSnippetOfFullSource =
      hasFullModifiedSource &&
      fullModifiedSource.length > 0 &&
      normalizedPayloadModified.length > 0 &&
      fullModifiedSource !== normalizedPayloadModified &&
      fullModifiedSource.includes(normalizedPayloadModified);

    if (isSnippetOfFullSource) {
      return {
        originalContent: fullModifiedSource.replace(
          normalizedPayloadModified,
          normalizedPayloadOriginal,
        ),
        modifiedContent: fullModifiedSource,
      };
    }

    return {
      originalContent:
        typeof baselineOriginal === "string"
          ? baselineOriginal
          : normalizedPayloadOriginal,
      modifiedContent: normalizedPayloadModified,
    };
  }

  if (typeof baselineOriginal === "string") {
    const latestMatchesBaseline =
      hasLatestModified && latestModified === baselineOriginal;

    const baselineAwareModified = hasDefaultModified
      ? defaultContent
      : hasPayloadModified && (!hasLatestModified || latestMatchesBaseline)
        ? payloadModified
        : hasLatestModified
          ? latestModified
          : hasPayloadModified
            ? payloadModified
            : "";

    return {
      originalContent: baselineOriginal,
      modifiedContent: baselineAwareModified,
    };
  }

  const canReconstructFromSnippet =
    hasFullModifiedSource &&
    fullModifiedSource.length > 0 &&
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
    modifiedContent: hasFullModifiedSource
      ? fullModifiedSource
      : normalizedPayloadModified,
  };
};
