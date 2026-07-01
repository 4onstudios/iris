import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  runChatKeepAllCommand,
  runChatUndoAllCommand,
  runChatUndoFileCommand,
  type FileChangesSetter,
  type FileEntryStateSetter,
} from "../../library/chatEditingEditorActions";
import {
  applyEditLifecycleTransition,
  type EditLifecycleModel,
} from "../../library/chatEditLifecycle";
import type { PendingFileChange } from "../../library/diff";
import type { ChatEditingSession } from "../../library/chatEditingSession";
import type { ChatToolResult } from "./toolProgress";

export type PendingKeepUndoResumeState = {
  active: boolean;
  requestId: string;
  pendingToolResults: ChatToolResult[];
  shouldWaitForNavigation: boolean;
};

type LifecycleDecision = "accepted" | "discarded";

type SharedDeps<T extends PendingFileChange> = {
  session: ChatEditingSession;
  currentFileChanges: T[];
  setFileEntryStates: FileEntryStateSetter;
  setCurrentFileChanges: FileChangesSetter<T>;
  setEditLifecycleModel: Dispatch<SetStateAction<EditLifecycleModel>>;
  pendingKeepUndoResumeRef: MutableRefObject<PendingKeepUndoResumeState | null>;
  waitForKeepUndoNavigationAndResume: () => Promise<void>;
};

const createAcceptedStateSetter = (
  setEditLifecycleModel: Dispatch<SetStateAction<EditLifecycleModel>>,
  resolution: LifecycleDecision,
) => {
  return (next: boolean | ((previousState: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(false) : next;
    setEditLifecycleModel((prev) =>
      applyEditLifecycleTransition(
        prev,
        resolved ? { type: resolution } : { type: "pending-edits" },
      ),
    );
  };
};

const updatePendingResumeAfterResolvedEdit = ({
  pendingKeepUndoResumeRef,
  waitForKeepUndoNavigationAndResume,
}: {
  pendingKeepUndoResumeRef: MutableRefObject<PendingKeepUndoResumeState | null>;
  waitForKeepUndoNavigationAndResume: () => Promise<void>;
}) => {
  return ({
    completion,
    allResolved,
  }: {
    completion: { success?: boolean; navigatedToNextPending?: boolean } | undefined;
    allResolved: boolean;
  }) => {
    const pendingResume = pendingKeepUndoResumeRef.current;

    if (!completion?.success || !allResolved || !pendingResume?.active) {
      return;
    }

    pendingKeepUndoResumeRef.current = {
      ...pendingResume,
      shouldWaitForNavigation:
        pendingResume.shouldWaitForNavigation && completion.navigatedToNextPending !== false,
    };

    void waitForKeepUndoNavigationAndResume();
  };
};

export const handleComposerKeepAllAction = <T extends PendingFileChange>({
  session,
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setEditLifecycleModel,
  pendingKeepUndoResumeRef,
  waitForKeepUndoNavigationAndResume,
}: SharedDeps<T>): void => {
  runChatKeepAllCommand({
    session,
    currentFileChanges,
    setFileEntryStates,
    setCurrentFileChanges,
    setAreChangesAccepted: createAcceptedStateSetter(setEditLifecycleModel, "accepted"),
    onResolvedEdit: updatePendingResumeAfterResolvedEdit({
      pendingKeepUndoResumeRef,
      waitForKeepUndoNavigationAndResume,
    }),
  });
};

export const handleComposerUndoAllAction = <T extends PendingFileChange>({
  session,
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setEditLifecycleModel,
  pendingKeepUndoResumeRef,
  waitForKeepUndoNavigationAndResume,
}: SharedDeps<T>): void => {
  runChatUndoAllCommand({
    session,
    currentFileChanges,
    setFileEntryStates,
    setCurrentFileChanges,
    setAreChangesAccepted: createAcceptedStateSetter(setEditLifecycleModel, "discarded"),
    onResolvedEdit: updatePendingResumeAfterResolvedEdit({
      pendingKeepUndoResumeRef,
      waitForKeepUndoNavigationAndResume,
    }),
  });
};

export const handleComposerUndoFileAction = <T extends PendingFileChange>({
  filePath,
  session,
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setEditLifecycleModel,
  pendingKeepUndoResumeRef,
  waitForKeepUndoNavigationAndResume,
}: SharedDeps<T> & { filePath: string }): void => {
  runChatUndoFileCommand({
    filePath,
    session,
    currentFileChanges,
    setFileEntryStates,
    setCurrentFileChanges,
    setAreChangesAccepted: createAcceptedStateSetter(setEditLifecycleModel, "discarded"),
    onResolvedEdit: updatePendingResumeAfterResolvedEdit({
      pendingKeepUndoResumeRef,
      waitForKeepUndoNavigationAndResume,
    }),
  });
};
