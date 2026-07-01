import {
  applyStreamEventToState,
  createInitialStreamReducerState,
} from "../src/containers/chat/streamReducer";

describe("chatbot stream reducer", () => {
  it("preserves pending_confirmation status from direct tool_result payload", () => {
    const initial = createInitialStreamReducerState();

    const next = applyStreamEventToState(initial, {
      type: "tool_result",
      payload: {
        name: "executeCommand",
        args: { command: "git status" },
        result: {
          status: "pending_confirmation",
          command: "git status",
        },
      },
    });

    expect(next.streamedToolResults).toHaveLength(1);
    expect(next.streamedToolResults[0].status).toBe("pending_confirmation");
  });

  it("preserves pending_confirmation status from wrapped result payload", () => {
    const initial = createInitialStreamReducerState();

    const next = applyStreamEventToState(initial, {
      type: "tool_result",
      payload: {
        name: "executeCommand",
        args: { command: "npm test" },
        result: {
          value: {
            status: "pending_confirmation",
            command: "npm test",
          },
        },
      },
    });

    expect(next.streamedToolResults).toHaveLength(1);
    expect(next.streamedToolResults[0].status).toBe("pending_confirmation");
  });
});
