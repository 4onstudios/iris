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

  if (
    isAbsoluteWorkspacePath(normalizedRootPath) &&
    normalizedFolderPath.startsWith(`${normalizedRootPath}/`)
  ) {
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

  // A browser (File System Access API) workspace's root node path is a
  // virtual name (e.g. the picked directory's handle name), not a real
  // filesystem path, and every other node in that tree is already stored
  // root-relative (it does not carry that name as a prefix). Prepending it
  // here would turn "src/file.ts" into "root/src/file.ts", which only
  // matches the tree's root node instead of the already-loaded "src" folder,
  // so keep browser-mode paths in that root-relative namespace as-is.
  if (!workspaceRootCandidate || !isAbsoluteWorkspacePath(workspaceRootCandidate)) {
    return normalizedTarget.replace(/^\.\//, "");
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

export type RefreshGeneration = {
  path: string;
  generation: number;
  workspaceEpoch: number;
};

const pathsOverlap = (firstPath: string, secondPath: string): boolean =>
  firstPath === secondPath ||
  firstPath.startsWith(`${secondPath}/`) ||
  secondPath.startsWith(`${firstPath}/`);

const isPathAncestorOf = (parentPath: string, childPath: string): boolean =>
  childPath.startsWith(`${parentPath}/`);

export type WorkspaceRefreshRequest = {
  path: string | null;
  recursive: boolean;
};

export const coalesceWorkspaceRefreshRequests = (
  requests: WorkspaceRefreshRequest[],
): WorkspaceRefreshRequest[] => {
  const coalesced: WorkspaceRefreshRequest[] = [];

  for (const request of requests) {
    if (!request.path) {
      return [{ path: null, recursive: true }];
    }

    const path = normalizePathForLookup(request.path).replace(/\/+$/, "");
    const normalizedRequest = { ...request, path };
    const matchingIndex = coalesced.findIndex(
      (existing) => existing.path === path,
    );

    if (matchingIndex >= 0) {
      coalesced[matchingIndex] = {
        ...coalesced[matchingIndex],
        recursive:
          coalesced[matchingIndex].recursive || normalizedRequest.recursive,
      };
      if (coalesced[matchingIndex].recursive) {
        for (let index = coalesced.length - 1; index >= 0; index -= 1) {
          const existingPath = coalesced[index].path;
          if (
            index !== matchingIndex &&
            existingPath !== null &&
            isPathAncestorOf(path, existingPath)
          ) {
            coalesced.splice(index, 1);
          }
        }
      }
      continue;
    }

    if (
      coalesced.some(
        (existing) =>
          existing.recursive &&
          existing.path !== null &&
          isPathAncestorOf(existing.path, path),
      )
    ) {
      continue;
    }

    if (normalizedRequest.recursive) {
      for (let index = coalesced.length - 1; index >= 0; index -= 1) {
        const existingPath = coalesced[index].path;
        if (existingPath !== null && isPathAncestorOf(path, existingPath)) {
          coalesced.splice(index, 1);
        }
      }
    }

    coalesced.push(normalizedRequest);
  }

  return coalesced;
};

/**
 * Tracks in-flight refreshes by their subtree root. A newer refresh only
 * invalidates a request for the same subtree or one of its ancestors or
 * descendants; requests for separate branches may complete independently.
 */
export class RefreshGenerationTracker {
  private workspaceEpoch = 0;
  private nextGeneration = 0;
  private latestByPath = new Map<string, number>();

  start(folderPath: string): RefreshGeneration {
    const path = normalizePathForLookup(folderPath).replace(/\/+$/, "");
    const generation = ++this.nextGeneration;

    for (const trackedPath of this.latestByPath.keys()) {
      if (pathsOverlap(path, trackedPath)) {
        this.latestByPath.delete(trackedPath);
      }
    }
    this.latestByPath.set(path, generation);

    return { path, generation, workspaceEpoch: this.workspaceEpoch };
  }

  invalidateWorkspace(): number {
    this.workspaceEpoch += 1;
    this.latestByPath.clear();
    return this.workspaceEpoch;
  }

  isWorkspaceCurrent(workspaceEpoch: number): boolean {
    return workspaceEpoch === this.workspaceEpoch;
  }

  isCurrent(refresh: RefreshGeneration): boolean {
    return (
      refresh.workspaceEpoch === this.workspaceEpoch &&
      this.latestByPath.get(refresh.path) === refresh.generation
    );
  }
}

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

/**
 * Merges a fresh directory listing into `node`'s children, preserving each
 * still-loaded descendant folder's own children array and expansion state.
 * Shared by `updateFolderChildren` (single-folder updates) and
 * `applyFolderChildrenUpdates` (many-folder updates in one traversal) so both
 * apply a refreshed listing identically.
 */
const mergeRefreshedChildrenIntoNode = (
  node: ExplorerNode,
  refreshedChildren: ExplorerNode[],
  newlyCreatedEmptyChildPath?: string,
): ExplorerNode => {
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
    ...node,
    children: reconcileFolderChildren(node.children || [], children),
    _needsLoad: false,
  };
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
    return mergeRefreshedChildrenIntoNode(
      fileStructure,
      refreshedChildren,
      newlyCreatedEmptyChildPath,
    );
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

export type FolderChildrenUpdate = {
  children: ExplorerNode[];
  newlyCreatedEmptyChildPath?: string;
};

/**
 * Applies many folder-children updates (e.g. from `refreshLoadedSubtree`) in
 * a single tree traversal, keyed by normalized folder path.
 *
 * Calling `updateFolderChildren` once per folder instead re-walks the entire
 * tree from the root for every update, making that loop O(updated folders x
 * total nodes). `refreshLoadedSubtree` is explicitly meant for workspaces
 * with hundreds or thousands of loaded folders, so that quadratic cost can
 * dominate the (now-bounded) I/O work and stall the UI. This walks the tree
 * once, applying each folder's update as it is visited.
 */
export const applyFolderChildrenUpdates = (
  fileStructure: ExplorerNode,
  updatesByPath: Map<string, FolderChildrenUpdate>,
): ExplorerNode => {
  if (updatesByPath.size === 0) {
    return fileStructure;
  }

  const visit = (node: ExplorerNode): ExplorerNode => {
    const normalizedPath = normalizePathForLookup(node.path).replace(/\/+$/, "");
    const ownUpdate =
      node.type === "folder" ? updatesByPath.get(normalizedPath) : undefined;

    // Merge this folder's own refreshed listing first, using its pre-visit
    // children so descendant folders that also have an update still supply
    // their own current state (not yet touched) when we recurse into them.
    const mergedNode = ownUpdate
      ? mergeRefreshedChildrenIntoNode(node, ownUpdate.children, ownUpdate.newlyCreatedEmptyChildPath)
      : node;

    if (!mergedNode.children) {
      return mergedNode;
    }

    let childrenChanged = mergedNode !== node;
    const nextChildren = mergedNode.children.map((child) => {
      const updatedChild = visit(child);
      childrenChanged ||= updatedChild !== child;
      return updatedChild;
    });

    if (!childrenChanged) {
      return node;
    }

    return { ...mergedNode, children: nextChildren };
  };

  return visit(fileStructure);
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
