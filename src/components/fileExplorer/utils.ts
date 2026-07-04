export const loadExpandedFoldersFromStorage = (): Set<string> => {
  const saved = localStorage.getItem("expandedFolders");
  if (!saved) {
    return new Set<string>();
  }

  try {
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) {
      return new Set<string>();
    }

    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set<string>();
  }
};

export const normalizePathForLookup = (value: string): string =>
  value.replace(/\\/g, "/").replace(/\/+/g, "/");

export const isAbsoluteWorkspacePath = (value: string): boolean => {
  if (!value) {
    return false;
  }

  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\");
};
