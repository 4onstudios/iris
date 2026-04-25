import { removePendingFileChange } from "./diffUndoGuards";

export type PendingFileChange = {
  filePath: string;
  oldContent?: string;
  fileExisted?: boolean;
};

export type CloseDiffTabCompletion = {
  success: boolean;
  filePath: string;
  reason?: string;
};

export type CloseDiffTabUndoPayload = {
  filePath: string;
  revert: true;
  oldContent?: string;
  fileExisted: boolean;
  onComplete: (result: CloseDiffTabCompletion) => void;
};

export const applyUndoCloseDiffCompletion = <T extends PendingFileChange>(
  changes: T[],
  filePath: string,
  result: CloseDiffTabCompletion,
): { nextChanges: T[]; allUndone: boolean } => {
  if (!result?.success) {
    return { nextChanges: changes, allUndone: false };
  }

  const nextChanges = removePendingFileChange(changes, filePath);
  return {
    nextChanges,
    allUndone: nextChanges.length === 0,
  };
};

export const createUndoCloseDiffPayload = (
  change: PendingFileChange,
  onComplete: (result: CloseDiffTabCompletion) => void,
): CloseDiffTabUndoPayload => ({
  filePath: change.filePath,
  revert: true,
  oldContent: change.oldContent,
  fileExisted: change.fileExisted !== false,
  onComplete,
});
