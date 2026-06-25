import { eventBus, Events } from "./eventBus";
import type { PendingFileChange } from "./diff/closeDiffTabUndo";
import { openDiffTab } from "./diff/diffEventBridge";
import type { ChatEditingSession } from "./chatEditingSession";
import { getDesktopWorkspacePath } from "./desktopWorkspace";

const isAbsolutePath = (value: string): boolean =>
  value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\");

const resolvePathForOpen = (filePath: string): string => {
  if (!filePath || isAbsolutePath(filePath)) {
    return filePath;
  }

  const workspaceRoot = getDesktopWorkspacePath();
  if (!workspaceRoot) {
    return filePath;
  }

  const normalizedRoot = workspaceRoot.replace(/[/\\]+$/, "");
  const normalizedRelative = filePath.replace(/^[/\\]+/, "");
  return `${normalizedRoot}/${normalizedRelative}`;
};

export const revealNextPendingChatEdit = ({
  session,
  pendingChanges,
  resolvedFilePath,
}: {
  session?: ChatEditingSession;
  pendingChanges: PendingFileChange[];
  resolvedFilePath: string;
}): void => {
  // No more pending changes — land on the CodeEditor of the just-resolved file.
  if (!pendingChanges.length) {
    const fallbackPath = resolvePathForOpen(resolvedFilePath);
    eventBus.emit(Events.OPEN_FILE_BY_PATH, { path: fallbackPath });
    return;
  }

  const nextChange = session
    ? session.getNextPendingChange(pendingChanges, resolvedFilePath)
    : pendingChanges[0] || null;

  if (!nextChange?.filePath) {
    return;
  }

  const targetPath = resolvePathForOpen(nextChange.filePath);

  // Navigate to the diff tab for the next pending file so the user can
  // continue reviewing hunks. Falling back to OPEN_FILE_BY_PATH ensures
  // the source file still opens if the diff tab cannot be created.
  openDiffTab({
    filePath: nextChange.filePath,
    originalContent: nextChange.oldContent || "",
    modifiedContent: nextChange.newContent || "",
    fileExisted: nextChange.fileExisted !== false,
    source: "chat-editing:reveal-next",
  });
};
