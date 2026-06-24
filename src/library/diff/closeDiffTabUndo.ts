import { removePendingFileChange } from "./diffUndoGuards";

export type PendingFileChange = {
  filePath: string;
  oldContent?: string;
  fileExisted?: boolean;
  newContent?: string;
};

export type CloseDiffTabCompletion = {
  success: boolean;
  filePath: string;
  reason?: string;
  activeFilePath?: string;
  navigatedToNextPending?: boolean;
};

export type CloseDiffTabUndoPayload = {
  filePath: string;
  revert: true;
  oldContent?: string;
  fileExisted: boolean;
  onComplete: (result: CloseDiffTabCompletion) => void;
};

export type CloseDiffTabAcceptPayload = {
  filePath: string;
  accept: true;
  newContent: string;
  onComplete: (result: CloseDiffTabCompletion) => void;
};

export type CloseDiffBatchMode = "keep" | "undo";

export type CloseDiffBatchCheckpoint = {
  filePath: string;
  status: "pending" | "dispatched" | "completed";
  result?: CloseDiffTabCompletion;
};

export type CloseDiffBatchSnapshot = {
  sessionId: string;
  mode: CloseDiffBatchMode;
  totalCount: number;
  completedCount: number;
  succeededCount: number;
  failedCount: number;
  failedPaths: string[];
  allCompleted: boolean;
  allSucceeded: boolean;
  checkpoints: CloseDiffBatchCheckpoint[];
};

const createBatchSessionId = (mode: CloseDiffBatchMode): string => {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${mode}-${Date.now()}-${randomPart}`;
};

export const createCloseDiffBatchTracker = (
  changes: PendingFileChange[],
  mode: CloseDiffBatchMode,
) => {
  const checkpoints = new Map<string, CloseDiffBatchCheckpoint>();

  changes.forEach((change) => {
    checkpoints.set(change.filePath, {
      filePath: change.filePath,
      status: "pending",
    });
  });

  const sessionId = createBatchSessionId(mode);

  const getSnapshot = (): CloseDiffBatchSnapshot => {
    const checkpointList = Array.from(checkpoints.values());
    const completed = checkpointList.filter((checkpoint) => checkpoint.status === "completed");
    const succeeded = completed.filter((checkpoint) => checkpoint.result?.success);
    const failed = completed.filter((checkpoint) => checkpoint.result && !checkpoint.result.success);

    return {
      sessionId,
      mode,
      totalCount: checkpointList.length,
      completedCount: completed.length,
      succeededCount: succeeded.length,
      failedCount: failed.length,
      failedPaths: failed.map((checkpoint) => checkpoint.filePath),
      allCompleted: completed.length === checkpointList.length,
      allSucceeded: checkpointList.length > 0 && succeeded.length === checkpointList.length,
      checkpoints: checkpointList,
    };
  };

  const markDispatched = (filePath: string): CloseDiffBatchSnapshot => {
    const checkpoint = checkpoints.get(filePath);
    if (!checkpoint) {
      return getSnapshot();
    }

    if (checkpoint.status === "pending") {
      checkpoints.set(filePath, {
        ...checkpoint,
        status: "dispatched",
      });
    }

    return getSnapshot();
  };

  const markCompleted = (
    filePath: string,
    result: CloseDiffTabCompletion,
  ): CloseDiffBatchSnapshot => {
    const checkpoint = checkpoints.get(filePath);
    if (!checkpoint) {
      return getSnapshot();
    }

    checkpoints.set(filePath, {
      ...checkpoint,
      status: "completed",
      result,
    });

    return getSnapshot();
  };

  return {
    sessionId,
    mode,
    markDispatched,
    markCompleted,
    getSnapshot,
  };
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

export const applyKeepCloseDiffCompletion = applyUndoCloseDiffCompletion;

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

export const createAcceptCloseDiffPayload = (
  change: PendingFileChange,
  onComplete: (result: CloseDiffTabCompletion) => void,
): CloseDiffTabAcceptPayload => ({
  filePath: change.filePath,
  accept: true,
  newContent: change.newContent || "",
  onComplete,
});
