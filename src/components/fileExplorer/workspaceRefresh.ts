import { type ExplorerNode } from "./types";
import { isAbsoluteWorkspacePath, normalizePathForLookup } from "./utils";

type ResolvePathWithinWorkspaceArgs = {
  targetPath: string;
  directoryPath?: string | null;
  fileStructurePath?: string | null;
  desktopWorkspacePath?: string | null;
};

type ResolveRefreshPathForChangeArgs = {
  changedPath: string;
  changedTool: string | null;
  directoryPath?: string | null;
  fileStructurePath?: string | null;
  desktopWorkspacePath?: string | null;
  fileStructure: ExplorerNode | null;
};

export const getWorkspaceRelativeFolderPath = (
  folderPath: string,
  rootPath: string,
): string => {
  const normalizedFolderPath = normalizePathForLookup(folderPath).replace(/\/+$/, "");
  const normalizedRootPath = normalizePathForLookup(rootPath).replace(/\/+$/, "");

  if (normalizedFolderPath === normalizedRootPath) {
    return "";
  }

  if (normalizedFolderPath.startsWith(`${normalizedRootPath}/`)) {
    return normalizedFolderPath.slice(normalizedRootPath.length + 1);
  }

  return normalizedFolderPath;
};

export const getWorkspaceChildPath = (
  folderPath: string,
  rootPath: string,
  childName: string,
): string => {
  const relativeFolderPath = getWorkspaceRelativeFolderPath(folderPath, rootPath);
  return relativeFolderPath
    ? `${relativeFolderPath}/${childName}`
    : childName;
};

export const getDirectoryHandleForWorkspacePath = async (
  rootHandle: FileSystemDirectoryHandle,
  folderPath: string,
  rootPath: string,
): Promise<FileSystemDirectoryHandle> => {
  const relativeFolderPath = getWorkspaceRelativeFolderPath(folderPath, rootPath);
  let currentHandle = rootHandle;

  for (const part of relativeFolderPath.split("/").filter(Boolean)) {
    currentHandle = await currentHandle.getDirectoryHandle(part);
  }

  return currentHandle;
};

export const getOrCreateDirectoryHandle = async (
  parentHandle: FileSystemDirectoryHandle,
  directoryName: string,
): Promise<{ handle: FileSystemDirectoryHandle; created: boolean }> => {
  try {
    const handle = await parentHandle.getDirectoryHandle(directoryName);
    return { handle, created: false };
  } catch (error) {
    const errorName =
      typeof error === "object" && error !== null && "name" in error
        ? String(error.name)
        : "";

    if (errorName !== "NotFoundError") {
      throw error;
    }
  }

  const handle = await parentHandle.getDirectoryHandle(directoryName, {
    create: true,
  });
  return { handle, created: true };
};

export const resolvePathWithinWorkspace = ({
  targetPath,
  directoryPath,
  fileStructurePath,
  desktopWorkspacePath,
}: ResolvePathWithinWorkspaceArgs): string => {
  const normalizedTarget = normalizePathForLookup(targetPath.trim());
  if (!normalizedTarget) {
    return normalizedTarget;
  }

  if (isAbsoluteWorkspacePath(normalizedTarget)) {
    return normalizedTarget;
  }

  const workspaceRootCandidate =
    directoryPath ||
    fileStructurePath ||
    desktopWorkspacePath ||
    "";

  if (!workspaceRootCandidate) {
    return normalizedTarget;
  }

  const normalizedRoot = normalizePathForLookup(workspaceRootCandidate).replace(/\/$/, "");
  const trimmedTarget = normalizedTarget.replace(/^\.\//, "");
  return `${normalizedRoot}/${trimmedTarget}`;
};

export const getParentDirectoryPath = (
  targetPath: string,
  fallbackRoot?: string | null,
): string | null => {
  const normalizedTarget = normalizePathForLookup(targetPath).replace(/\/+$/, "");
  if (!normalizedTarget) {
    return null;
  }

  const idx = normalizedTarget.lastIndexOf("/");
  if (idx <= 0) {
    return fallbackRoot || normalizedTarget;
  }

  return normalizedTarget.slice(0, idx);
};

export const findClosestKnownFolderPath = (
  targetPath: string,
  fileStructure: ExplorerNode | null,
): string | null => {
  if (!fileStructure) {
    return null;
  }

  const normalizedTarget = normalizePathForLookup(targetPath).replace(/\/+$/, "");
  let bestMatch: string | null = null;
  let bestLength = -1;

  const visit = (node: ExplorerNode) => {
    if (node.type !== "folder") {
      return;
    }

    const nodePath = normalizePathForLookup(node.path).replace(/\/+$/, "");
    const isMatch =
      normalizedTarget === nodePath || normalizedTarget.startsWith(`${nodePath}/`);

    if (isMatch && nodePath.length > bestLength) {
      bestMatch = node.path;
      bestLength = nodePath.length;
    }

    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        visit(child);
      }
    }
  };

  visit(fileStructure);
  return bestMatch;
};

export const findFolderByPath = (
  fileStructure: ExplorerNode | null,
  folderPath: string,
): ExplorerNode | null => {
  if (!fileStructure) {
    return null;
  }

  const normalizedFolderPath = normalizePathForLookup(folderPath).replace(/\/+$/, "");

  const visit = (node: ExplorerNode): ExplorerNode | null => {
    const normalizedNodePath = normalizePathForLookup(node.path).replace(/\/+$/, "");
    if (node.type === "folder" && normalizedNodePath === normalizedFolderPath) {
      return node;
    }

    for (const child of node.children || []) {
      const match = visit(child);
      if (match) {
        return match;
      }
    }

    return null;
  };

  return visit(fileStructure);
};

/**
 * Collects every folder whose children are already loaded within the given
 * subtree, ordered parents-first. Lazy folders are skipped so a refresh never
 * forces work the user has not expanded.
 */
export const collectLoadedFolderPaths = (
  fileStructure: ExplorerNode | null,
  rootPath: string,
): string[] => {
  const root = findFolderByPath(fileStructure, rootPath);
  if (!root) {
    return [];
  }

  const paths: string[] = [];

  const visit = (node: ExplorerNode) => {
    if (node.type !== "folder" || node._needsLoad === true) {
      return;
    }

    paths.push(node.path);

    for (const child of node.children || []) {
      visit(child);
    }
  };

  visit(root);
  return paths;
};

export const DEFAULT_REFRESH_CONCURRENCY = 8;

/**
 * Maps `items` through `mapper` with at most `concurrency` calls in flight at
 * once, instead of firing them all simultaneously like `Promise.all` would.
 * A large workspace can have hundreds or thousands of already-loaded folders,
 * and re-reading every one of them after each terminal command as one
 * unbounded batch of native reads causes I/O spikes and UI latency.
 */
export const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  const limit = Math.max(1, Math.min(concurrency, items.length) || 1);
  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) {
        return;
      }
      results[index] = await mapper(items[index], index);
    }
  };

  await Promise.all(Array.from({ length: limit }, () => worker()));

  return results;
};

export const reconcileFolderChildren = (
  existingChildren: ExplorerNode[],
  refreshedChildren: ExplorerNode[],
): ExplorerNode[] => {
  const existingByPath = new Map(
    existingChildren.map((child) => [
      normalizePathForLookup(child.path).replace(/\/+$/, ""),
      child,
    ]),
  );

  return refreshedChildren.map((refreshedChild) => {
    const existingChild = existingByPath.get(
      normalizePathForLookup(refreshedChild.path).replace(/\/+$/, ""),
    );

    if (
      existingChild?.type !== "folder" ||
      refreshedChild.type !== "folder" ||
      existingChild._needsLoad === true
    ) {
      return refreshedChild;
    }

    return {
      ...refreshedChild,
      children: existingChild.children,
      _needsLoad: existingChild._needsLoad,
    };
  });
};

export const updateFolderChildren = (
  fileStructure: ExplorerNode,
  folderPath: string,
  refreshedChildren: ExplorerNode[],
  newlyCreatedEmptyChildPath?: string,
): ExplorerNode => {
  const normalizedFolderPath = normalizePathForLookup(folderPath).replace(/\/+$/, "");
  const normalizedNodePath = normalizePathForLookup(fileStructure.path).replace(/\/+$/, "");

  if (fileStructure.type === "folder" && normalizedNodePath === normalizedFolderPath) {
    const normalizedNewChildPath = newlyCreatedEmptyChildPath
      ? normalizePathForLookup(newlyCreatedEmptyChildPath).replace(/\/+$/, "")
      : null;
    const children = normalizedNewChildPath
      ? refreshedChildren.map((child) => {
          const normalizedChildPath = normalizePathForLookup(child.path).replace(/\/+$/, "");
          if (child.type !== "folder" || normalizedChildPath !== normalizedNewChildPath) {
            return child;
          }

          return {
            ...child,
            children: [],
            _needsLoad: false,
          };
        })
      : refreshedChildren;

    return {
      ...fileStructure,
      children: reconcileFolderChildren(fileStructure.children || [], children),
      _needsLoad: false,
    };
  }

  if (!fileStructure.children) {
    return fileStructure;
  }

  let changed = false;
  const children = fileStructure.children.map((child) => {
    const updatedChild = updateFolderChildren(
      child,
      folderPath,
      refreshedChildren,
      newlyCreatedEmptyChildPath,
    );
    changed ||= updatedChild !== child;
    return updatedChild;
  });

  return changed ? { ...fileStructure, children } : fileStructure;
};

export const resolveRefreshPathForChange = ({
  changedPath,
  changedTool,
  directoryPath,
  fileStructurePath,
  desktopWorkspacePath,
  fileStructure,
}: ResolveRefreshPathForChangeArgs): string | null => {
  const resolvedPath = resolvePathWithinWorkspace({
    targetPath: changedPath,
    directoryPath,
    fileStructurePath,
    desktopWorkspacePath,
  });

  const fallbackRoot = directoryPath || fileStructurePath || desktopWorkspacePath || null;
  const parentPath = getParentDirectoryPath(resolvedPath, fallbackRoot);
  const likelyTargetFolder =
    changedTool === "createDirectory"
      ? parentPath
      : parentPath || resolvedPath;

  if (!likelyTargetFolder) {
    return null;
  }

  return (
    findClosestKnownFolderPath(likelyTargetFolder, fileStructure) ||
    findClosestKnownFolderPath(resolvedPath, fileStructure)
  );
};
