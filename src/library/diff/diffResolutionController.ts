import { findNextUnresolvedDiffTabPathFor } from "./diffTabNavigation";

export type DiffTabRecord = {
  path: string;
};

export type DiffCloseResolutionKind =
  | "unchanged"
  | "next-unresolved-diff"
  | "source-file"
  | "fallback-tab"
  | "no-tabs";

export type DiffCloseResolutionResult<T extends DiffTabRecord> = {
  nextTabs: T[];
  shouldUpdateActiveTab: boolean;
  nextActivePath: string | null;
  nextCurrentTab: T | null;
  resolutionKind: DiffCloseResolutionKind;
};

export const resolveCloseDiffTabNavigation = <T extends DiffTabRecord>({
  tabs,
  diffPath,
  activeTab,
  filePath,
  isNewFileRevert,
  preferSourceFile,
  isUnresolvedDiffTab,
}: {
  tabs: T[];
  diffPath: string;
  activeTab: string | null;
  filePath: string;
  isNewFileRevert: boolean;
  preferSourceFile?: boolean;
  isUnresolvedDiffTab: (tab: T) => boolean;
}): DiffCloseResolutionResult<T> => {
  const currentIndex = tabs.findIndex((tab) => tab.path === diffPath);
  const nextTabs = tabs.filter((tab) => tab.path !== diffPath);

  if (activeTab !== diffPath) {
    return {
      nextTabs,
      shouldUpdateActiveTab: false,
      nextActivePath: activeTab,
      nextCurrentTab: null,
      resolutionKind: "unchanged",
    };
  }

  const nextUnresolvedDiffPath =
    preferSourceFile
      ? null
      : currentIndex >= 0
        ? findNextUnresolvedDiffTabPathFor(nextTabs, currentIndex, isUnresolvedDiffTab)
        : null;

  if (nextUnresolvedDiffPath) {
    const nextCurrentTab =
      nextTabs.find((tab) => tab.path === nextUnresolvedDiffPath) || null;

    return {
      nextTabs,
      shouldUpdateActiveTab: true,
      nextActivePath: nextUnresolvedDiffPath,
      nextCurrentTab,
      resolutionKind: "next-unresolved-diff",
    };
  }

  if (!isNewFileRevert) {
    return {
      nextTabs,
      shouldUpdateActiveTab: true,
      nextActivePath: filePath,
      nextCurrentTab: null,
      resolutionKind: "source-file",
    };
  }

  const fallbackTab = nextTabs.length > 0 ? nextTabs[nextTabs.length - 1] : null;

  return {
    nextTabs,
    shouldUpdateActiveTab: true,
    nextActivePath: fallbackTab?.path || null,
    nextCurrentTab: fallbackTab,
    resolutionKind: fallbackTab ? "fallback-tab" : "no-tabs",
  };
};
