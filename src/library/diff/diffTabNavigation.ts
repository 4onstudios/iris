export type DiffTabLike = {
  path: string;
};

export const isDiffTabPath = (path?: string | null): boolean =>
  typeof path === "string" && path.startsWith("diff://");

export const findNextUnresolvedDiffTabPath = (
  tabs: DiffTabLike[],
  startIndex: number,
  isUnresolvedDiffTab: (tab: DiffTabLike) => boolean,
): string | null => {
  if (startIndex < 0 || tabs.length === 0) {
    return null;
  }

  const forwardCandidate = tabs.slice(startIndex).find(isUnresolvedDiffTab);
  if (forwardCandidate) {
    return forwardCandidate.path;
  }

  const wrappedCandidate = tabs.slice(0, startIndex).find(isUnresolvedDiffTab);
  return wrappedCandidate?.path || null;
};

export const findNextUnresolvedDiffTabPathFor = <T extends DiffTabLike>(
  tabs: T[],
  startIndex: number,
  isUnresolvedDiffTab: (tab: T) => boolean,
): string | null => {
  if (startIndex < 0 || tabs.length === 0) {
    return null;
  }

  const forwardCandidate = tabs.slice(startIndex).find(isUnresolvedDiffTab);
  if (forwardCandidate) {
    return forwardCandidate.path;
  }

  const wrappedCandidate = tabs.slice(0, startIndex).find(isUnresolvedDiffTab);
  return wrappedCandidate?.path || null;
};
