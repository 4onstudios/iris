import {
  applyStreamEventToState,
  applyStreamStateToMessageList,
  createInitialStreamReducerState,
  splitStreamingThoughtText,
} from "../src/containers/chat/streamReducer";

describe("chatbot stream reducer", () => {
  it("splits adjacent bold agent statuses into clean reasoning steps", () => {
    expect(
      splitStreamingThoughtText(
        "contextual range reading****Inspecting test cases****Examining conditional logic**",
      ),
    ).toEqual([
      "contextual range reading",
      "Inspecting test cases",
      "Examining conditional logic",
    ]);
  });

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

  it("clears provisional narration when a structured tool call starts", () => {
    const withNarration = applyStreamEventToState(createInitialStreamReducerState(), {
      type: "text_delta",
      text: 'I am checking the file. {"recipient_name":"functions.readFile"}',
    });

    const withToolCall = applyStreamEventToState(withNarration, {
      type: "tool_call",
      payload: {
        name: "read_file",
        args: { filePath: "README.md" },
        toolCallId: "call_1",
        status: "pending",
      },
    });

    expect(withToolCall.answerText).toBe("");
    expect(withToolCall.streamedToolResults).toHaveLength(1);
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

  it("tracks split tool-call XML across text deltas", () => {
    let state = createInitialStreamReducerState();

    for (const text of [
      "Before <tool_ca",
      "ll>read",
      "File(...)<\/tool_",
      "call> Done <tool_call>first()<tool_call>second()<\/tool_call> After",
    ]) {
      state = applyStreamEventToState(state, { type: "text_delta", text });
    }

    expect(state.answerText).toBe("Before Done  After");
    expect(state.toolCallXmlBuffer).toBe("");
    expect(state.insideToolCallXml).toBe(false);
  });

  it("strips provider tool transcripts leaked by custom agents across text deltas", () => {
    let state = createInitialStreamReducerState();

    for (const text of [
      "I will inspect this.\nto=todoMan",
      "ager  outcome json\n\n",
      "{\"action\":\"add\",\"item\":{\"title\":\"Find } safely\"}}",
      "\nto=searchFiles  payload json\n{\"path\":\".\",\"pattern\":\"**/*.py\"}",
      "\nInspection complete.",
    ]) {
      state = applyStreamEventToState(state, { type: "text_delta", text });
    }

    expect(state.answerText).toBe("I will inspect this.\nInspection complete.");
    expect(state.toolCallTranscriptBuffer).toBe("");
  });

  it("does not strip ordinary text containing a to assignment", () => {
    let state = createInitialStreamReducerState();
    state = applyStreamEventToState(state, { type: "text_delta", text: "Set to=primary" });
    state = applyStreamEventToState(state, { type: "text_delta", text: " before continuing.\n" });

    expect(state.answerText).toBe("Set to=primary before continuing.\n");
  });

  it("suppresses agent status chains mistakenly streamed as answer text", () => {
    let state = createInitialStreamReducerState();

    for (const text of [
      "contextual range reading**",
      "**Inspecting test cases****Analyzing conditional logic****Planning the fix*",
      "*\nThe tests now pass.",
    ]) {
      state = applyStreamEventToState(state, { type: "text_delta", text });
    }

    expect(state.answerText).toBe("\nThe tests now pass.");
    expect(state.insideAgentStatusText).toBe(false);
  });

  it("does not propagate split tool-call XML into a pending-confirmation message", () => {
    let state = createInitialStreamReducerState();
    state = applyStreamEventToState(state, {
      type: "text_delta",
      text: "Checking.<tool_call>read",
    });
    state = applyStreamEventToState(state, {
      type: "text_delta",
      text: "File(...)<\/tool_call> Ready.",
    });

    const messages = applyStreamStateToMessageList([
      {
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
    ], state);

    expect(messages[0].message).toBe("Checking.Ready.");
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

  it("updates only the assistant turn addressed by the stream", () => {
    const state = applyStreamEventToState(createInitialStreamReducerState(), {
      type: "text_delta",
      text: "First turn response",
    });
    const messages = [
      {
        id: "assistant-1",
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
      {
        id: "assistant-2",
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
    ];

    const next = applyStreamStateToMessageList(messages, state, "assistant-1");

    expect(next[0].message).toBe("First turn response");
    expect(next[1].message).toBe("");
  });

  it("avoids scanning when the addressed assistant turn is last", () => {
    const findIndexSpy = jest.spyOn(Array.prototype, "findIndex");
    const state = applyStreamEventToState(createInitialStreamReducerState(), {
      type: "text_delta",
      text: "Latest turn response",
    });
    const messages = [
      {
        id: "assistant-1",
        isUserSubmitted: false,
        isComplete: true,
        message: "Earlier response",
      },
      {
        id: "assistant-2",
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        thoughtSteps: [],
        toolResults: [],
      },
    ];

    try {
      const next = applyStreamStateToMessageList(messages, state, "assistant-2");

      expect(findIndexSpy).not.toHaveBeenCalled();
      expect(next[1].message).toBe("Latest turn response");
    } finally {
      findIndexSpy.mockRestore();
    }
  });
});
