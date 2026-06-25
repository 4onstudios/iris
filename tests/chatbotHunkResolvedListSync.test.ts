/**
 * @jest-environment jsdom
 */

import { handleChatHunkResolvedPayload } from "../src/containers/chatbot/editEventHandlers";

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
          filePath: "file:///Users/uka.osim/iris/src/containers/ChatBot.tsx",
          status: "pending",
        },
      ];
      const result = typeof updater === "function" ? updater(prev) : updater;
      nextChanges = result;
      return result;
    });

    handleChatHunkResolvedPayload({
      payload: {
        filePath: "/Users/uka.osim/iris/src/containers/ChatBot.tsx",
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
        filePath: "/Users/uka.osim/iris/src/containers/ChatBot.tsx",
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

  it("updates pending entry status for normalized path match when hunks remain", () => {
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

    handleChatHunkResolvedPayload({
      payload: {
        filePath: "/Users/uka.osim/iris/src/routes/App.tsx",
        action: "reject",
        remainingHunks: 2,
      },
      setFileEntryStates,
      setCurrentFileChanges,
    });

    expect(setFileEntryStates).toHaveBeenCalled();
    expect(setCurrentFileChanges).toHaveBeenCalled();
    expect(nextChanges).toEqual([
      {
        filePath: "file:///Users/uka.osim/iris/src/routes/App.tsx",
        status: "rejected",
      },
    ]);
  });
});
