import type { MutableRefObject } from "react";
import type { PendingKeepUndoResumeState } from "./editLifecycleActions";
import {
  CHAT_EDITING_REVEAL_NEXT_CHANGE_SETTING_KEY,
  type AnyRecord,
} from "./core";
import type { ChatToolResult } from "./toolProgress";

export const waitForAnimationFrames = async (count = 1): Promise<void> => {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
};

export const waitForNavigationSettle = async (
  getFileContent: (path: string) => string | undefined,
  timeoutMs = 5000,
): Promise<void> => {
  const startTime = Date.now();
  const pollIntervalMs = 80;

  await waitForAnimationFrames(1);

  while (Date.now() - startTime < timeoutMs) {
    const activeTabEl = document.querySelector('[data-active-tab]') as HTMLElement | null;
    const activeEditor = document.querySelector('.monaco-editor .view-lines') as HTMLElement | null;

    if (activeEditor) {
      const viewLines = activeEditor.textContent || "";
      if (viewLines.trim().length > 0) {
        await waitForAnimationFrames(1);
        return;
      }
    }

    if (activeTabEl) {
      const tabPath = activeTabEl.getAttribute("data-active-tab");
      if (tabPath && !tabPath.startsWith("diff://")) {
        const fileContent = getFileContent(tabPath);
        if (typeof fileContent === "string" && fileContent.length > 0) {
          await waitForAnimationFrames(1);
          return;
        }
      }
    }

    await new Promise<void>((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  console.warn("[keep-undo] Navigation settle timed out, resuming without content check");
};

export const shouldWaitForKeepUndoNavigation = (
  firstSuspension: AnyRecord | undefined,
): boolean => {
  const rawSetting = localStorage.getItem(
    CHAT_EDITING_REVEAL_NEXT_CHANGE_SETTING_KEY,
  );
  const settingEnabled =
    rawSetting === null
      ? true
      : (() => {
          try {
            return Boolean(JSON.parse(rawSetting));
          } catch {
            return true;
          }
        })();

  if (!settingEnabled) {
    return false;
  }

  if (!firstSuspension || typeof firstSuspension !== "object") {
    return true;
  }

  const suspendPayload =
    firstSuspension.suspendPayload && typeof firstSuspension.suspendPayload === "object"
      ? (firstSuspension.suspendPayload as AnyRecord)
      : {};

  if (typeof suspendPayload.revealNextChangeOnResolve === "boolean") {
    return suspendPayload.revealNextChangeOnResolve;
  }

  if (typeof suspendPayload.waitForNavigation === "boolean") {
    return suspendPayload.waitForNavigation;
  }

  return true;
};

type ResumePendingKeepUndoDeps = {
  pendingKeepUndoResumeRef: MutableRefObject<PendingKeepUndoResumeState | null>;
  onSendMessage: (
    message: string,
    isRegeneration?: boolean,
    options?: {
      preserveLastMessage?: boolean;
      continuationMessageId?: string;
      toolResults?: ChatToolResult[];
    },
  ) => Promise<void>;
};

export const resumePendingKeepUndo = async (
  reason: "immediate" | "file-loaded" | "timeout",
  { pendingKeepUndoResumeRef, onSendMessage }: ResumePendingKeepUndoDeps,
): Promise<void> => {
  const pending = pendingKeepUndoResumeRef.current;
  if (!pending || !pending.active) {
    return;
  }

  pendingKeepUndoResumeRef.current = null;

  console.log("▶️ Resuming keep/undo continuation", {
    reason,
    requestId: pending.requestId,
    toolResults: pending.pendingToolResults.length,
  });

  await onSendMessage("", true, {
    preserveLastMessage: true,
    continuationMessageId: pending.requestId,
    toolResults: pending.pendingToolResults,
  });
};

type WaitForKeepUndoNavigationAndResumeDeps = {
  pendingKeepUndoResumeRef: MutableRefObject<PendingKeepUndoResumeState | null>;
  currentFileRef: MutableRefObject<AnyRecord | null>;
  onSendMessage: (
    message: string,
    isRegeneration?: boolean,
    options?: {
      preserveLastMessage?: boolean;
      continuationMessageId?: string;
      toolResults?: ChatToolResult[];
    },
  ) => Promise<void>;
};

export const waitForKeepUndoNavigationAndResume = async ({
  pendingKeepUndoResumeRef,
  currentFileRef,
  onSendMessage,
}: WaitForKeepUndoNavigationAndResumeDeps): Promise<void> => {
  const pending = pendingKeepUndoResumeRef.current;
  if (!pending || !pending.active) {
    return;
  }

  if (!pending.shouldWaitForNavigation) {
    await resumePendingKeepUndo("immediate", {
      pendingKeepUndoResumeRef,
      onSendMessage,
    });
    return;
  }

  const fileRef = currentFileRef.current;
  await waitForNavigationSettle((tabPath: string) =>
    fileRef?.path === tabPath ? (fileRef?.content as string) : undefined,
  );

  await resumePendingKeepUndo("file-loaded", {
    pendingKeepUndoResumeRef,
    onSendMessage,
  });
};
