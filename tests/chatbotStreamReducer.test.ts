import {
  applyStreamEventToState,
  applyStreamStateToMessageList,
  createInitialStreamReducerState,
} from "../src/containers/chat/streamReducer";

describe("chatbot stream reducer", () => {
  it("precomputes and reuses thought steps from streaming deltas", () => {
    const initial = createInitialStreamReducerState();

    const withThought = applyStreamEventToState(initial, {
      type: "thought_delta",
      text: "First sentence. Second sentence!",
    });

    expect(withThought.thoughtSteps).toEqual(["First sentence.", "Second sentence!"]);

    const prev = [
      {
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
    ];

    const next = applyStreamStateToMessageList(prev, withThought);
    expect(next).not.toBe(prev);
    expect(next[0].thoughtSteps).toEqual(withThought.thoughtSteps);
    expect(next[0].thoughtSteps).toBe(withThought.thoughtSteps);
  });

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

  it("does not mutate a finalized assistant message", () => {
    const prev = [
      {
        isUserSubmitted: false,
        isComplete: true,
        isLoading: false,
        isStreaming: false,
        message: "final answer",
        thoughtSteps: ["done"],
        toolResults: [],
      },
    ];

    const state = {
      answerText: "late delta",
      thoughtText: "late thought",
      streamedToolResults: [
        {
          tool: "executeCommand",
          name: "executeCommand",
          args: {},
          status: "in_progress",
          result: null,
        },
      ],
    };

    const next = applyStreamStateToMessageList(prev, state);

    expect(next).toBe(prev);
    expect(next[0].message).toBe("final answer");
    expect(next[0].isComplete).toBe(true);
    expect(next[0].isLoading).toBe(false);
    expect(next[0].isStreaming).toBe(false);
  });
});
