import {
  applyStreamEventToState,
  applyStreamStateToMessageList,
  createInitialStreamReducerState,
} from "../src/containers/chat/streamReducer";

describe("chatbot stream reducer", () => {
  it("defers thought splitting to render time and reuses the split per state", () => {
    const initial = createInitialStreamReducerState();

    const withThought = applyStreamEventToState(initial, {
      type: "thought_delta",
      text: "First sentence. Second sentence!",
    });

    // Deltas do not split eagerly; the split happens once per render tick.
    expect(withThought.thoughtSteps).toBeUndefined();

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
    expect(next[0].thoughtSteps).toEqual(["First sentence.", "Second sentence!"]);

    // Re-rendering the same state reuses the memoized split (no re-split, no patch).
    const again = applyStreamStateToMessageList(next, withThought);
    expect(again).toBe(next);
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

  it("strips raw <tool_call> XML that GLM-style models leak into text deltas", () => {
    const initial = createInitialStreamReducerState();

    const withLeak = applyStreamEventToState(initial, {
      type: "text_delta",
      text: 'Let me search.<tool_call>grepSearch({"pattern":"complex"})',
    });
    expect(withLeak.answerText).toBe("Let me search.");

    const withClosed = applyStreamEventToState(withLeak, {
      type: "text_delta",
      text: '<tool_call>grepSearch({"q":"x"})</tool_call> Done.',
    });
    expect(withClosed.answerText).toBe("Let me search.Done.");

    const cleanDelta = applyStreamEventToState(withClosed, {
      type: "text_delta",
      text: " Final word.",
    });
    expect(cleanDelta.answerText).toBe("Let me search.Done. Final word.");

    const consecutiveLeaks = applyStreamEventToState(cleanDelta, {
      type: "text_delta",
      text: "<tool_call>first()<tool_call>second()</tool_call> Kept.",
    });
    expect(consecutiveLeaks.answerText).toBe("Let me search.Done. Final word.Kept.");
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
