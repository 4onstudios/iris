import { isPathWithinRoot } from "../library/workspaceAccess";

/** Translate the public file URI to a desktop path within the current workspace. */
export function workspaceFilePath(uri: string, root: string): string {
  const parsed = new URL(uri);
  if (parsed.protocol !== "file:" || (parsed.host && parsed.host !== "localhost")) {
    throw new Error("Only local file URIs are supported");
  }
  const path = decodeURIComponent(parsed.pathname).replace(/^\/([A-Za-z]:\/)/, "$1");
  if (!isPathWithinRoot(path, root)) throw new Error("File is outside the workspace");
  return path;
}
