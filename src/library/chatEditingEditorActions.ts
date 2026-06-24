import { eventBus, Events } from "./eventBus";
import type { Dispatch, SetStateAction } from "react";
import {
  applyKeepCloseDiffCompletion,
  applyUndoCloseDiffCompletion,
  type CloseDiffTabCompletion,
  type PendingFileChange,
} from "./diff/closeDiffTabUndo";
import { dispatchKeepFileChange, dispatchUndoFileChange } from "./diff/chatDiffCommands";
import { revealNextPendingChatEdit } from "./chatEditingCodeEditorIntegration";
import type {
  ChatEditingComposerState,
  ChatEditingSession,
  FileEntryLifecycleState,
} from "./chatEditingSession";

export type FileEntryStateSetter = Dispatch<
  SetStateAction<Record<string, FileEntryLifecycleState>>
>;

export type FileChangesSetter<T extends PendingFileChange> = Dispatch<SetStateAction<T[]>>;

export type BooleanSetter = Dispatch<SetStateAction<boolean>>;

export type ChatEditingComposerCommandDeps<T extends PendingFileChange> = {
  currentFileChanges: T[];
  setFileEntryStates: FileEntryStateSetter;
  setCurrentFileChanges: FileChangesSetter<T>;
  setAreChangesAccepted: BooleanSetter;
  session?: ChatEditingSession;
  onResolvedEdit?: (payload: {
    filePath: string;
    completion: CloseDiffTabCompletion;
    allResolved: boolean;
  }) => void;
};

export const runChatKeepAllCommand = <T extends PendingFileChange>({
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setAreChangesAccepted,
  session,
  onResolvedEdit,
}: ChatEditingComposerCommandDeps<T>): void => {
  if (currentFileChanges.length === 0) {
    return;
  }

  currentFileChanges.forEach((file) => {
    dispatchKeepFileChange(file, (result) => {
        if (!result?.success) {
          return;
        }

        setFileEntryStates((prev) => ({
          ...prev,
          [file.filePath]: "accepted",
        }));

        setCurrentFileChanges((prev) => {
          const { nextChanges, allUndone } = applyKeepCloseDiffCompletion(
            prev,
            file.filePath,
            result,
          );
          // Always navigate: next pending diff if available, otherwise land
          // on the CodeEditor of the just-resolved file.
          revealNextPendingChatEdit({
            session,
            pendingChanges: nextChanges,
            resolvedFilePath: file.filePath,
          });
          if (allUndone) {
            setAreChangesAccepted(true);
          }
          onResolvedEdit?.({
            filePath: file.filePath,
            completion: result,
            allResolved: allUndone,
          });
          return nextChanges;
        });
      });
  });
};

export const runChatUndoAllCommand = <T extends PendingFileChange>({
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setAreChangesAccepted,
  session,
  onResolvedEdit,
}: ChatEditingComposerCommandDeps<T>): void => {
  if (currentFileChanges.length === 0) {
    return;
  }

  currentFileChanges.forEach((file) => {
    dispatchUndoFileChange(file, (result) => {
        if (!result?.success) {
          return;
        }

        setFileEntryStates((prev) => ({
          ...prev,
          [file.filePath]: "rejected",
        }));

        setCurrentFileChanges((prev) => {
          const { nextChanges, allUndone } = applyUndoCloseDiffCompletion(
            prev,
            file.filePath,
            result,
          );
          // Always navigate: next pending diff if available, otherwise land
          // on the CodeEditor of the just-resolved file.
          revealNextPendingChatEdit({
            session,
            pendingChanges: nextChanges,
            resolvedFilePath: file.filePath,
          });
          if (allUndone) {
            setAreChangesAccepted(true);
          }
          onResolvedEdit?.({
            filePath: file.filePath,
            completion: result,
            allResolved: allUndone,
          });
          return nextChanges;
        });
      });
  });
};

export const runChatUndoFileCommand = <T extends PendingFileChange>({
  filePath,
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setAreChangesAccepted,
  session,
  onResolvedEdit,
}: ChatEditingComposerCommandDeps<T> & { filePath: string }): void => {
  const targetFile = currentFileChanges.find((file) => file.filePath === filePath);
  if (!targetFile) {
    return;
  }

  dispatchUndoFileChange(targetFile, (result) => {
      if (!result?.success) {
        return;
      }

      setFileEntryStates((prev) => ({
        ...prev,
        [filePath]: "rejected",
      }));

      setCurrentFileChanges((prev) => {
        const { nextChanges, allUndone } = applyUndoCloseDiffCompletion(prev, filePath, result);
        // Always navigate: next pending diff if available, otherwise land
        // on the CodeEditor of the just-resolved file.
        revealNextPendingChatEdit({
          session,
          pendingChanges: nextChanges,
          resolvedFilePath: filePath,
        });
        if (allUndone) {
          setAreChangesAccepted(true);
        }
        onResolvedEdit?.({
          filePath,
          completion: result,
          allResolved: allUndone,
        });
        return nextChanges;
      });
    });
};

export const registerChatTimelineEditorActions = ({
  session,
  applyComposerState,
}: {
  session: ChatEditingSession;
  applyComposerState: (state: ChatEditingComposerState) => void;
}): (() => void) => {
  const unsubscribeUndo = eventBus.subscribe(Events.TIMELINE_ACTION_UNDO, () => {
    if (!session.canUndo()) {
      return;
    }

    session.undoToLastCheckpoint();
    applyComposerState(session.syncComposerStateFromTimeline());
    eventBus.emit(Events.TIMELINE_UNDO, {
      epoch: session.getCurrentEpoch(),
    });
  });

  const unsubscribeRedo = eventBus.subscribe(Events.TIMELINE_ACTION_REDO, () => {
    if (!session.canRedo()) {
      return;
    }

    session.redoToNextCheckpoint();
    applyComposerState(session.syncComposerStateFromTimeline());
    eventBus.emit(Events.TIMELINE_REDO, {
      epoch: session.getCurrentEpoch(),
    });
  });

  const unsubscribeNavigate = eventBus.subscribe(Events.TIMELINE_ACTION_NAVIGATE, (data) => {
    const payload = (data || {}) as {
      requestId?: string;
      stopId?: string;
      checkpointId?: string;
    };

    if (payload.checkpointId) {
      session.navigateToCheckpoint(payload.checkpointId);
      applyComposerState(session.syncComposerStateFromTimeline());
      eventBus.emit(Events.TIMELINE_NAVIGATE, {
        checkpointId: payload.checkpointId,
        epoch: session.getCurrentEpoch(),
      });
      return;
    }

    if (payload.requestId) {
      const restored = session.restoreFromSnapshot(payload.requestId, payload.stopId);
      if (restored) {
        applyComposerState(session.syncComposerStateFromTimeline());
        eventBus.emit(Events.TIMELINE_NAVIGATE, {
          requestId: payload.requestId,
          stopId: payload.stopId,
          epoch: session.getCurrentEpoch(),
        });
      }
    }
  });

  return () => {
    unsubscribeUndo();
    unsubscribeRedo();
    unsubscribeNavigate();
  };
};

export const registerChatComposerEditorActions = ({
  keepAll,
  undoAll,
}: {
  keepAll: () => void;
  undoAll: () => void;
}): (() => void) => {
  void keepAll;
  void undoAll;
  return () => {};
};
