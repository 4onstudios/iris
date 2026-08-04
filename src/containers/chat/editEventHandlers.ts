import type { Dispatch, SetStateAction } from "react";
import {
  applyKeepCloseDiffCompletion,
  applyUndoCloseDiffCompletion,
  dispatchKeepFileChange,
  dispatchUndoFileChange,
  type PendingFileChange,
} from "../../library/diff";
import { revealNextPendingChatEdit } from "../../library/chatEditingCodeEditorIntegration";
import {
  applyEditLifecycleTransition,
  type EditLifecycleModel,
} from "../../library/chatEditLifecycle";
import type { ChatEditingSession, FileEntryLifecycleState } from "../../library/chatEditingSession";
import type { AnyRecord } from "./core";

const normalizePathForCompare = (value: string): string => {
  const withoutUri = value.replace(/^file:\/\//, "");
  const decoded = (() => {
    try {
      return decodeURIComponent(withoutUri);
    } catch {
      return withoutUri;
    }
  })();

  return decoded
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/$/, "");
};

const isSameFilePath = (left: string, right: string): boolean => {
  const normalizedLeft = normalizePathForCompare(left);
  const normalizedRight = normalizePathForCompare(right);

  if (normalizedLeft === normalizedRight) {
    return true;
  }

  return (
    normalizedLeft.endsWith(`/${normalizedRight}`) ||
    normalizedRight.endsWith(`/${normalizedLeft}`)
  );
};

type FileEntryStateSetter = Dispatch<SetStateAction<Record<string, FileEntryLifecycleState>>>;
type PendingChangesSetter<T extends PendingFileChange> = Dispatch<SetStateAction<T[]>>;

type ChatFileResolvedDeps<T extends PendingFileChange> = {
  payload: AnyRecord;
  session: ChatEditingSession;
  setFileEntryStates: FileEntryStateSetter;
  setCurrentFileChanges: PendingChangesSetter<T>;
  setEditLifecycleModel: Dispatch<SetStateAction<EditLifecycleModel>>;
};

export const handleChatFileResolvedPayload = <T extends PendingFileChange>({
  payload,
  session,
  setFileEntryStates,
  setCurrentFileChanges,
  setEditLifecycleModel,
}: ChatFileResolvedDeps<T>): void => {
  if (!payload?.filePath) {
    return;
  }

  const { filePath, action, newContent, oldContent, fileExisted } = payload;
  const isAccept = action === "accept";
  const skipDiffCloseDispatch = payload.skipDiffCloseDispatch === true;

  if (skipDiffCloseDispatch) {
    setFileEntryStates((prev) => {
      const next = isAccept ? "accepted" : "rejected";
      return prev[filePath] === next ? prev : { ...prev, [filePath]: next };
    });

    setCurrentFileChanges((prev) => {
      const nextChanges = prev.filter((change) => !isSameFilePath(change.filePath, filePath));

      // Entry already removed (e.g. last-hunk CHAT_HUNK_RESOLVED handler settled the UI).
      if (nextChanges.length === prev.length) {
        return prev;
      }

      revealNextPendingChatEdit({
        session,
        pendingChanges: nextChanges,
        resolvedFilePath: filePath,
      });

      if (nextChanges.length === 0) {
        setEditLifecycleModel((prevModel) =>
          applyEditLifecycleTransition(prevModel, {
            type: isAccept ? "accepted" : "discarded",
          }),
        );
      }

      return nextChanges;
    });

    return;
  }

  const fileChange: PendingFileChange = {
    filePath,
    newContent: newContent ?? "",
    oldContent: oldContent ?? "",
    fileExisted: fileExisted !== false,
  };

  if (isAccept) {
    dispatchKeepFileChange(fileChange, (result) => {
      if (!result?.success) return;

      setFileEntryStates((prev) => ({
        ...prev,
        [filePath]: "accepted",
      }));

      setCurrentFileChanges((prev) => {
        const { nextChanges, allUndone } = applyKeepCloseDiffCompletion(
          prev,
          filePath,
          result,
        );

        if (prev.length === nextChanges.length) {
          const normalizedTarget = normalizePathForCompare(filePath);
          const availablePaths = prev.map((change) => change.filePath);
          const normalizedAvailablePaths = availablePaths.map((path) =>
            normalizePathForCompare(path),
          );
          console.warn("[CHAT_FILE_RESOLVED] keep completion did not remove pending change", {
            filePath,
            normalizedTarget,
            availablePaths,
            normalizedAvailablePaths,
          });
        }

        revealNextPendingChatEdit({
          session,
          pendingChanges: nextChanges,
          resolvedFilePath: filePath,
        });

        if (allUndone) {
          setEditLifecycleModel((prevModel) =>
            applyEditLifecycleTransition(prevModel, { type: "accepted" }),
          );
        }

        return nextChanges;
      });
    });

    return;
  }

  dispatchUndoFileChange(fileChange, (result) => {
    if (!result?.success) return;

    setFileEntryStates((prev) => ({
      ...prev,
      [filePath]: "rejected",
    }));

    setCurrentFileChanges((prev) => {
      const { nextChanges, allUndone } = applyUndoCloseDiffCompletion(
        prev,
        filePath,
        result,
      );

      if (prev.length === nextChanges.length) {
        const normalizedTarget = normalizePathForCompare(filePath);
        const availablePaths = prev.map((change) => change.filePath);
        const normalizedAvailablePaths = availablePaths.map((path) =>
          normalizePathForCompare(path),
        );
        console.warn("[CHAT_FILE_RESOLVED] undo completion did not remove pending change", {
          filePath,
          normalizedTarget,
          availablePaths,
          normalizedAvailablePaths,
        });
      }

      revealNextPendingChatEdit({
        session,
        pendingChanges: nextChanges,
        resolvedFilePath: filePath,
      });

      if (allUndone) {
        setEditLifecycleModel((prevModel) =>
          applyEditLifecycleTransition(prevModel, { type: "discarded" }),
        );
      }

      return nextChanges;
    });
  });
};

type ChatHunkResolvedDeps<T extends PendingFileChange> = {
  payload: AnyRecord;
  session?: ChatEditingSession;
  setFileEntryStates: FileEntryStateSetter;
  setCurrentFileChanges: PendingChangesSetter<T>;
  setEditLifecycleModel?: Dispatch<SetStateAction<EditLifecycleModel>>;
};

export const handleChatHunkResolvedPayload = <T extends PendingFileChange>({
  payload,
  session,
  setFileEntryStates,
  setCurrentFileChanges,
  setEditLifecycleModel,
}: ChatHunkResolvedDeps<T>): void => {
  if (!payload?.filePath) {
    return;
  }

  const { filePath, action, remainingHunks } = payload;
  const isFileResolved = typeof remainingHunks === "number" && remainingHunks <= 0;
  const isAccept = action === "accept";

  if (!isFileResolved) {
    // Hunks remain: keep the entry pending, but refresh its contents and
    // diff stats so the chat only reflects the still-unresolved hunks.
    setCurrentFileChanges((prev) =>
      prev.map((change) => {
        if (!isSameFilePath(change.filePath, filePath)) {
          return change;
        }

        const nextChange: AnyRecord = { ...change };
        if (typeof payload.oldContent === "string") {
          nextChange.oldContent = payload.oldContent;
        }
        if (typeof payload.newContent === "string") {
          nextChange.newContent = payload.newContent;
        }
        if (typeof payload.diffContent === "string") {
          nextChange.diff = payload.diffContent;
        }
        if (typeof payload.linesAdded === "number") {
          nextChange.linesAdded = payload.linesAdded;
        }
        if (typeof payload.linesRemoved === "number") {
          nextChange.linesRemoved = payload.linesRemoved;
        }

        return nextChange as T;
      }),
    );

    return;
  }

  // Last hunk resolved: clear the chat entry synchronously, exactly like the
  // Accept All / Undo All toolbar flow (CHAT_FILE_RESOLVED with
  // skipDiffCloseDispatch) does.
  setFileEntryStates((prev) => ({
    ...prev,
    [filePath]: isAccept ? "accepted" : "rejected",
  }));

  setCurrentFileChanges((prev) => {
    const exists = prev.some((change) => isSameFilePath(change.filePath, filePath));
    if (!exists) {
      return prev;
    }

    const nextChanges = prev.filter(
      (change) => !isSameFilePath(change.filePath, filePath),
    );

    if (session) {
      revealNextPendingChatEdit({
        session,
        pendingChanges: nextChanges,
        resolvedFilePath: filePath,
      });
    }

    if (nextChanges.length === 0 && setEditLifecycleModel) {
      setEditLifecycleModel((prevModel) =>
        applyEditLifecycleTransition(prevModel, {
          type: isAccept ? "accepted" : "discarded",
        }),
      );
    }

    return nextChanges;
  });
};
