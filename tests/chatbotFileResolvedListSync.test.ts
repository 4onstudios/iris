/**
 * @jest-environment jsdom
 */

import { handleChatFileResolvedPayload } from "../src/containers/chat/editEventHandlers";

describe("handleChatFileResolvedPayload", () => {
  it("clears pending file when toolbar keep/undo path reports completed close", () => {
    let nextChanges: Array<{ filePath: string; status?: string }> = [];

    const setFileEntryStates = jest.fn((updater) => {
      const prev = {};
      return typeof updater === "function" ? updater(prev) : updater;
    });

    const setCurrentFileChanges = jest.fn((updater) => {
      const prev = [
        {
          filePath: "file:///workspace/iris/src/routes/App.tsx",
          status: "pending",
        },
      ];
      const result = typeof updater === "function" ? updater(prev) : updater;
      nextChanges = result;
      return result;
    });

    const setEditLifecycleModel = jest.fn((updater) => {
      const prev = {
        state: "editing",
        hasAcceptedAction: false,
        hasDiscardedAction: false,
        hasPendingEdits: true,
        pendingCount: 1,
      } as const;
      return typeof updater === "function" ? updater(prev) : updater;
    });

    const session = {
      consumeNextPendingFilePath: jest.fn(),
    } as any;

    handleChatFileResolvedPayload({
      payload: {
        filePath: "/workspace/iris/src/routes/App.tsx",
        action: "accept",
        skipDiffCloseDispatch: true,
      },
      session,
      setFileEntryStates,
      setCurrentFileChanges,
      setEditLifecycleModel,
    });

    expect(setFileEntryStates).toHaveBeenCalled();
    expect(setCurrentFileChanges).toHaveBeenCalled();
    expect(nextChanges).toEqual([]);
    expect(setEditLifecycleModel).toHaveBeenCalled();
  });

  it("is a no-op for currentFileChanges and lifecycle when the entry was already removed by the last-hunk handler", () => {
    // Sequence: CHAT_HUNK_RESOLVED(remainingHunks=0) already removed the entry,
    // then CHAT_FILE_RESOLVED(skipDiffCloseDispatch) arrives for the same file.
    const filePath = "/workspace/iris/src/routes/App.tsx";

    const setFileEntryStates = jest.fn((updater) => {
      const prev: Record<string, string> = { [filePath]: "accepted" };
      return typeof updater === "function" ? updater(prev) : updater;
    });

    const setCurrentFileChanges = jest.fn((updater) => {
      const prev: Array<{ filePath: string }> = [];
      return typeof updater === "function" ? updater(prev) : updater;
    });

    const setEditLifecycleModel = jest.fn();

    handleChatFileResolvedPayload({
      payload: { filePath, action: "accept", skipDiffCloseDispatch: true },
      session: { consumeNextPendingFilePath: jest.fn() } as any,
      setFileEntryStates,
      setCurrentFileChanges,
      setEditLifecycleModel,
    });

    // Updater must return the same prev reference when the value is already set
    // — prevents a spurious React re-render via Object.is bailout.
    const stablePrev: Record<string, string> = { [filePath]: "accepted" };
    const fileEntryUpdater = setFileEntryStates.mock.calls[0][0];
    expect(fileEntryUpdater(stablePrev)).toBe(stablePrev);

    // Entry is already gone: currentFileChanges updater returns prev unchanged,
    // so reveal and lifecycle transition must not be called.
    expect(setCurrentFileChanges).toHaveBeenCalled();
    expect(setEditLifecycleModel).not.toHaveBeenCalled();
  });
});
