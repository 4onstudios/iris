/**
 * @jest-environment jsdom
 */

import { handleChatFileResolvedPayload } from "../src/containers/chatbot/editEventHandlers";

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
          filePath: "file:///Users/uka.osim/iris/src/routes/App.tsx",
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
        filePath: "/Users/uka.osim/iris/src/routes/App.tsx",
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
});
