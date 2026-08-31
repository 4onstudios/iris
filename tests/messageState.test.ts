import {
  mergeToolResultsIntoLastAssistantMessage,
  patchAssistantMessage,
} from "../src/containers/chat/messageState";
import { normalizeAndDedupeToolResults } from "../src/containers/chat/finalResultProcessor";

describe("messageState", () => {
  it("patches the latest assistant message by default", () => {
    const result = patchAssistantMessage(
      [
        { id: "user-1", isUserSubmitted: true, message: "hi" },
        { id: "assistant-1", isUserSubmitted: false, message: "old" },
      ],
      { message: "new", isLoading: false },
    );

    expect(result).toEqual([
      { id: "user-1", isUserSubmitted: true, message: "hi" },
      {
        id: "assistant-1",
        isUserSubmitted: false,
        message: "new",
        isLoading: false,
      },
    ]);
  });

  it("patches a continuation message when id is provided", () => {
    const result = patchAssistantMessage(
      [
        { id: "assistant-1", isUserSubmitted: false, message: "first" },
        { id: "assistant-2", isUserSubmitted: false, message: "second" },
      ],
      { message: "updated" },
      "assistant-1",
    );

    expect(result[0]).toMatchObject({ message: "updated" });
    expect(result[1]).toMatchObject({ message: "second" });
  });

  it("merges executed tool results into the last assistant message", () => {
    const result = mergeToolResultsIntoLastAssistantMessage(
      [
        { id: "assistant-1", isUserSubmitted: false, toolResults: [] },
      ],
      [
        {
          name: "runTerminalCommand",
          args: { command: "git status -sb" },
          status: "completed",
          result: { success: true },
        },
      ],
      normalizeAndDedupeToolResults,
    );

    expect(result[0]).toMatchObject({
      toolResults: [
        {
          tool: "runTerminalCommand",
          name: "runTerminalCommand",
          args: { command: "git status -sb" },
          status: "completed",
          result: { success: true },
        },
      ],
    });
  });

  it("merges tool results into the addressed assistant turn", () => {
    const result = mergeToolResultsIntoLastAssistantMessage(
      [
        { id: "assistant-1", isUserSubmitted: false, toolResults: [] },
        { id: "assistant-2", isUserSubmitted: false, toolResults: [] },
      ],
      [
        {
          name: "readFile",
          args: { filePath: "README.md" },
          status: "completed",
          result: { success: true },
        },
      ],
      normalizeAndDedupeToolResults,
      "assistant-1",
    );

    expect(result[0].toolResults).toHaveLength(1);
    expect(result[1].toolResults).toEqual([]);
  });

  it("does not merge into a newer turn when the addressed turn is missing", () => {
    const messages = [
      { id: "assistant-1", isUserSubmitted: false, toolResults: [] },
      { id: "assistant-2", isUserSubmitted: false, toolResults: [] },
    ];
    const result = mergeToolResultsIntoLastAssistantMessage(
      messages,
      [
        {
          name: "readFile",
          args: { filePath: "README.md" },
          status: "completed",
          result: { success: true },
        },
      ],
      normalizeAndDedupeToolResults,
      "trimmed-assistant",
    );

    expect(result).toBe(messages);
    expect(result[0].toolResults).toEqual([]);
    expect(result[1].toolResults).toEqual([]);
  });
});
