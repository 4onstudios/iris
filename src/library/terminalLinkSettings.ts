export const TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_STORAGE_KEY =
  "settings.terminalAllowOutsideWorkspaceLinks";

export const TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_SETTING_ID =
  "terminalAllowOutsideWorkspaceLinks";

export const DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS = true;

const getStorage = (
  storage?: Pick<Storage, "getItem"> | null,
): Pick<Storage, "getItem"> | null => {
  if (storage !== undefined) {
    return storage;
  }

  return typeof window !== "undefined" ? window.localStorage : null;
};

export const parseTerminalAllowOutsideWorkspaceLinks = (
  rawValue: string | null | undefined,
): boolean => {
  if (rawValue === null || rawValue === undefined) {
    return DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS;
  }

  try {
    return Boolean(JSON.parse(rawValue));
  } catch {
    return DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS;
  }
};

export const loadTerminalAllowOutsideWorkspaceLinks = (
  storage?: Pick<Storage, "getItem"> | null,
): boolean => {
  const resolvedStorage = getStorage(storage);
  if (!resolvedStorage) {
    return DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS;
  }

  const rawValue = resolvedStorage.getItem(
    TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_STORAGE_KEY,
  );
  return parseTerminalAllowOutsideWorkspaceLinks(rawValue);
};