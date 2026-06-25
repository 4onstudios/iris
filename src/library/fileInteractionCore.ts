export type TauriDirectoryEntry = {
  name: string;
  path?: string;
  hasChildren?: boolean;
  children?: unknown;
  isDirectory?: boolean;
  isFile?: boolean;
};

export const getErrorMessage = (err: unknown): string => {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
};

export const resolveTauriEntryPath = (
  parentPath: string,
  entry: Pick<TauriDirectoryEntry, "name" | "path">,
): string => {
  if (typeof entry.path === "string" && entry.path.length > 0) {
    return entry.path;
  }

  if (!parentPath) {
    return entry.name;
  }

  const separator = parentPath.includes("\\") ? "\\" : "/";
  if (parentPath.endsWith("/") || parentPath.endsWith("\\")) {
    return `${parentPath}${entry.name}`;
  }

  return `${parentPath}${separator}${entry.name}`;
};

export const isTauriDirectoryEntry = (entry: TauriDirectoryEntry): boolean => {
  if (typeof entry.isDirectory === "boolean") {
    return entry.isDirectory;
  }

  if (typeof entry.isFile === "boolean") {
    return !entry.isFile;
  }

  return Boolean(entry.children);
};
