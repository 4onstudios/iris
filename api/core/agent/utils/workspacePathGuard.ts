import fs from "fs/promises";
import path from "path";

const isPathWithin = (basePath: string, targetPath: string): boolean => {
  const relative = path.relative(basePath, targetPath);
  return !(
    path.isAbsolute(relative) ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`)
  );
};

export const isWorkspaceMutationPathAllowed = async (
  workspaceBasePath: string,
  filePath: string,
): Promise<boolean> => {
  const resolvedWorkspace = path.resolve(workspaceBasePath);
  const resolvedTarget = path.resolve(filePath);

  if (!isPathWithin(resolvedWorkspace, resolvedTarget)) {
    return false;
  }

  let realWorkspace = resolvedWorkspace;
  try {
    realWorkspace = await fs.realpath(resolvedWorkspace);
  } catch {
    // The workspace is normally initialized before mutations are exposed.
  }

  try {
    return isPathWithin(realWorkspace, await fs.realpath(resolvedTarget));
  } catch {
    // New files do not have a realpath yet. Validate the nearest existing
    // parent so a symlinked directory cannot escape the workspace.
    let ancestor = path.dirname(resolvedTarget);
    while (ancestor !== path.dirname(ancestor)) {
      try {
        return isPathWithin(realWorkspace, await fs.realpath(ancestor));
      } catch {
        ancestor = path.dirname(ancestor);
      }
    }

    return false;
  }
};
