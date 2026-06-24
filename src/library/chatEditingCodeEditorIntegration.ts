import { eventBus, Events } from "./eventBus";
import type { PendingFileChange } from "./diff/closeDiffTabUndo";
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
  if (!pendingChanges.length) {
    return;
  }

  const nextChange = session
    ? session.getNextPendingChange(pendingChanges, resolvedFilePath)
    : pendingChanges[0] || null;

  if (!nextChange?.filePath) {
    return;
  }

  const targetPath = resolvePathForOpen(nextChange.filePath);

  console.debug("[chat-editing] revealNextPendingChatEdit", {
    resolvedFilePath,
    requestedPath: nextChange.filePath,
    targetPath,
    usedSession: Boolean(session),
  });

  eventBus.emit(Events.OPEN_FILE_BY_PATH, { path: targetPath });
};
