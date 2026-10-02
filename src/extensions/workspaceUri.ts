import { isPathWithinRoot } from "../library/workspaceAccess";

/** Translate the public file URI to a desktop path within the current workspace. */
export function workspaceFilePath(uri: string, root: string): string {
  const parsed = new URL(uri);
  if (parsed.protocol !== "file:") {
    throw new Error("Only file URIs are supported");
  }
  const pathname = decodeURIComponent(parsed.pathname);
  const path = parsed.host && parsed.host !== "localhost"
    ? `\\\\${parsed.host}${pathname.replace(/\//g, "\\")}`
    : pathname.replace(/^\/([A-Za-z]:\/)/, "$1");
  const isUncPath = /^[/\\]{2}[^/\\]+[/\\]/;
  const uncRoot = isUncPath.test(root);
  const isDrivePath = /^[A-Za-z]:[/\\]/;
  const windowsRoot = uncRoot || isDrivePath.test(root);
  if (uncRoot !== isUncPath.test(path) ||
      isDrivePath.test(root) !== isDrivePath.test(path) ||
      !isPathWithinRoot(windowsRoot ? path.toLowerCase() : path, windowsRoot ? root.toLowerCase() : root)) {
    throw new Error("File is outside the workspace");
  }
  return path;
}
