/**
 * @jest-environment jsdom
 */

import { handleChatHunkResolvedPayload } from "../src/containers/chat/editEventHandlers";

describe("handleChatHunkResolvedPayload", () => {
  it("removes pending entry when remaining hunks reaches zero for normalized path match", () => {
    const setFileEntryStates = jest.fn((updater) => {
      const prev = {};
      return typeof updater === "function" ? updater(prev) : updater;
    });

    let nextChanges: Array<{ filePath: string; status?: string }> = [];
    const setCurrentFileChanges = jest.fn((updater) => {
      const prev = [
        {
          filePath: "file:///workspace/iris/src/containers/ChatBot.tsx",
          status: "pending",
        },
      ];
      const result = typeof updater === "function" ? updater(prev) : updater;
      nextChanges = result;
      return result;
    });

    handleChatHunkResolvedPayload({
      payload: {
        filePath: "/workspace/iris/src/containers/ChatBot.tsx",
        action: "accept",
        remainingHunks: 0,
      },
      setFileEntryStates,
      setCurrentFileChanges,
    });

    expect(setFileEntryStates).toHaveBeenCalled();
    expect(setCurrentFileChanges).toHaveBeenCalled();
    expect(nextChanges).toEqual([]);
  });

  it("removes pending entry when list path is relative and payload path is absolute", () => {
    let nextChanges: Array<{ filePath: string; status?: string }> = [];

    const setFileEntryStates = jest.fn((updater) => {
      const prev = {};
      return typeof updater === "function" ? updater(prev) : updater;
    });

    const setCurrentFileChanges = jest.fn((updater) => {
      const prev = [
        {
          filePath: "src/containers/ChatBot.tsx",
          status: "pending",
        },
      ];
      const result = typeof updater === "function" ? updater(prev) : updater;
      nextChanges = result;
      return result;
    });

    handleChatHunkResolvedPayload({
      payload: {
        filePath: "/workspace/iris/src/containers/ChatBot.tsx",
        action: "accept",
        remainingHunks: 0,
      },
      setFileEntryStates,
      setCurrentFileChanges,
    });

    expect(setFileEntryStates).toHaveBeenCalled();
    expect(setCurrentFileChanges).toHaveBeenCalled();
    expect(nextChanges).toEqual([]);
  });

  it("keeps entry pending and refreshes diff stats when hunks remain", () => {
    let nextChanges: Array<Record<string, unknown>> = [];

    const setFileEntryStates = jest.fn((updater) => {
      const prev = {};
      return typeof updater === "function" ? updater(prev) : updater;
    });

    const setCurrentFileChanges = jest.fn((updater) => {
      const prev = [
        {
          filePath: "file:///workspace/iris/src/routes/App.tsx",
          status: "pending",
          diff: "old-diff",
          linesAdded: 10,
          linesRemoved: 4,
        },
      ];
      const result = typeof updater === "function" ? updater(prev) : updater;
      nextChanges = result;
      return result;
    });

    handleChatHunkResolvedPayload({
      payload: {
        filePath: "/workspace/iris/src/routes/App.tsx",
        action: "reject",
        remainingHunks: 2,
        oldContent: "remaining old",
        newContent: "remaining new",
        diffContent: "remaining-diff",
        linesAdded: 6,
        linesRemoved: 2,
      },
      setFileEntryStates,
      setCurrentFileChanges,
    });

    // Partially resolved files must stay "pending" — flipping the entry state
    // mid-session mislabels them as kept/undone in the composer summary.
    expect(setFileEntryStates).not.toHaveBeenCalled();
    expect(setCurrentFileChanges).toHaveBeenCalled();
    expect(nextChanges).toEqual([
      {
        filePath: "file:///workspace/iris/src/routes/App.tsx",
        status: "pending",
        oldContent: "remaining old",
        newContent: "remaining new",
        diff: "remaining-diff",
        linesAdded: 6,
        linesRemoved: 2,
      },
    ]);
  });

  it("ends the edit lifecycle when the last hunk of the last file resolves", () => {
    const setFileEntryStates = jest.fn((updater) => {
      const prev = {};
      return typeof updater === "function" ? updater(prev) : updater;
    });

    let nextChanges: Array<{ filePath: string }> = [];
    const setCurrentFileChanges = jest.fn((updater) => {
      const prev = [{ filePath: "/workspace/iris/src/routes/App.tsx" }];
      const result = typeof updater === "function" ? updater(prev) : updater;
      nextChanges = result;
      return result;
    });

    const lifecycleTransitions: Array<Record<string, unknown>> = [];
    const setEditLifecycleModel = jest.fn((updater) => {
      const prevModel = {
        pendingCount: 1,
        handled: "pending",
        resolution: "unknown",
        summary: "pending-acceptance",
      };
      const result =
        typeof updater === "function" ? updater(prevModel) : updater;
      lifecycleTransitions.push(result);
      return result;
    });

    handleChatHunkResolvedPayload({
      payload: {
        filePath: "/workspace/iris/src/routes/App.tsx",
        action: "accept",
        remainingHunks: 0,
      },
      setFileEntryStates,
      setCurrentFileChanges,
      setEditLifecycleModel,
    });

    expect(nextChanges).toEqual([]);
    expect(setEditLifecycleModel).toHaveBeenCalled();
    expect(lifecycleTransitions[0]).toMatchObject({
      handled: "handled",
      resolution: "accepted",
      summary: "accepted",
    });
  });
});
