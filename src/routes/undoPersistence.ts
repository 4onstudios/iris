import { saveFileWithFeedback } from "../library/fileOperations";

export type PersistUndoToDiskParams = {
  filePath: string;
  oldContent: string;
  fileExisted: boolean;
  workspaceRoot?: string;
  fileHandle?: unknown;
  writeFileViaServer: (
    // eslint-disable-next-line no-unused-vars
    filePath: string,
    // eslint-disable-next-line no-unused-vars
    content: string,
    // eslint-disable-next-line no-unused-vars
    workspaceRoot?: string,
  ) => Promise<{ success: boolean; message?: string }>;
  deleteFileViaServer: (
    // eslint-disable-next-line no-unused-vars
    filePath: string,
    // eslint-disable-next-line no-unused-vars
    workspaceRoot?: string,
  ) => Promise<{ success: boolean; message?: string }>;
  saveFileWithFeedback: typeof saveFileWithFeedback;
};

export type PersistUndoToDiskResult = {
  success: boolean;
  mode: "write" | "delete";
  message?: string;
};

export const persistUndoToDisk = async (
  params: PersistUndoToDiskParams,
): Promise<PersistUndoToDiskResult> => {
  const {
    filePath,
    oldContent,
    fileExisted,
    workspaceRoot,
    fileHandle,
    writeFileViaServer,
    deleteFileViaServer,
    saveFileWithFeedback,
  } = params;

  if (!fileExisted) {
    const deleteResult = await deleteFileViaServer(filePath, workspaceRoot);
    return {
      success: deleteResult.success,
      mode: "delete",
      message: deleteResult.message,
    };
  }

  const serverResult = await writeFileViaServer(filePath, oldContent, workspaceRoot);
  if (serverResult.success) {
    return { success: true, mode: "write" };
  }

  if (fileHandle) {
    const fallbackResult = await saveFileWithFeedback(fileHandle as any, oldContent, filePath);
    return {
      success: fallbackResult.success,
      mode: "write",
      message: fallbackResult.message,
    };
  }

  return {
    success: false,
    mode: "write",
    message:
      serverResult.message ||
      `Could not revert ${filePath} to disk - no server access and no file handle.`,
  };
};
