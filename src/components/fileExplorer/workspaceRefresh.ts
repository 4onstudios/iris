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
