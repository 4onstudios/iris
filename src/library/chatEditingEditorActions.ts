import { eventBus, Events } from "./eventBus";
import type { Dispatch, SetStateAction } from "react";
import {
  applyKeepCloseDiffCompletion,
  applyUndoCloseDiffCompletion,
  createAcceptCloseDiffPayload,
  createUndoCloseDiffPayload,
  type PendingFileChange,
} from "./closeDiffTabUndo";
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
};

export const runChatKeepAllCommand = <T extends PendingFileChange>({
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setAreChangesAccepted,
}: ChatEditingComposerCommandDeps<T>): void => {
  if (currentFileChanges.length === 0) {
    return;
  }

  // Guard against duplicate emissions from React concurrent rendering.
  // The setState callback can be invoked multiple times; only emit once.
  let hasEmittedAccepted = false;

  currentFileChanges.forEach((file) => {
    eventBus.emit(
      Events.CLOSE_DIFF_TAB,
      createAcceptCloseDiffPayload(file, (result) => {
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
          if (allUndone && !hasEmittedAccepted) {
            hasEmittedAccepted = true;
            setAreChangesAccepted(true);
            eventBus.emit(Events.CHANGES_ACCEPTED);
          }
          return nextChanges;
        });
      }),
    );
  });
};

export const runChatUndoAllCommand = <T extends PendingFileChange>({
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setAreChangesAccepted,
}: ChatEditingComposerCommandDeps<T>): void => {
  if (currentFileChanges.length === 0) {
    return;
  }

  // Guard against duplicate emissions from React concurrent rendering.
  // The setState callback can be invoked multiple times; only emit once.
  let hasEmittedUndone = false;

  currentFileChanges.forEach((file) => {
    eventBus.emit(
      Events.CLOSE_DIFF_TAB,
      createUndoCloseDiffPayload(file, (result) => {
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
          if (allUndone && !hasEmittedUndone) {
            hasEmittedUndone = true;
            setAreChangesAccepted(true);
            eventBus.emit(Events.CHANGES_UNDONE);
          }
          return nextChanges;
        });
      }),
    );
  });
};

export const runChatUndoFileCommand = <T extends PendingFileChange>({
  filePath,
  currentFileChanges,
  setFileEntryStates,
  setCurrentFileChanges,
  setAreChangesAccepted,
}: ChatEditingComposerCommandDeps<T> & { filePath: string }): void => {
  const targetFile = currentFileChanges.find((file) => file.filePath === filePath);
  if (!targetFile) {
    return;
  }

  // Guard against duplicate emissions from React concurrent rendering.
  let hasEmittedUndone = false;

  eventBus.emit(
    Events.CLOSE_DIFF_TAB,
    createUndoCloseDiffPayload(targetFile, (result) => {
      if (!result?.success) {
        return;
      }

      setFileEntryStates((prev) => ({
        ...prev,
        [filePath]: "rejected",
      }));

      setCurrentFileChanges((prev) => {
        const { nextChanges, allUndone } = applyUndoCloseDiffCompletion(prev, filePath, result);
        if (allUndone && !hasEmittedUndone) {
          hasEmittedUndone = true;
          setAreChangesAccepted(true);
          eventBus.emit(Events.CHANGES_UNDONE);
        }
        return nextChanges;
      });
    }),
  );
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
  const unsubscribeKeepAll = eventBus.subscribe(Events.CHAT_KEEP_ALL_CHANGES, () => {
    keepAll();
  });

  const unsubscribeUndoAll = eventBus.subscribe(Events.CHAT_UNDO_ALL_CHANGES, () => {
    undoAll();
  });

  return () => {
    unsubscribeKeepAll();
    unsubscribeUndoAll();
  };
};
