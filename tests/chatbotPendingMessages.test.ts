import {
  clampStalePendingMessages,
  buildPendingMessages,
} from "../src/containers/chat/useChatConversationController";
import type { ChatMessagePayload } from "../src/containers/chat/chatMessagePayload";

describe("clampStalePendingMessages", () => {
  it("leaves completed messages unchanged", () => {
    const messages: ChatMessagePayload[] = [
      { id: "a", message: "hello", isUserSubmitted: true, isComplete: true },
      { id: "b", message: "world", isUserSubmitted: false, isComplete: true, isLoading: false },
    ];
    const result = clampStalePendingMessages(messages);
    expect(result).toEqual(messages);
  });

  it("clamps a message stuck with isLoading:true", () => {
    const messages: ChatMessagePayload[] = [
      { id: "a", message: "user", isUserSubmitted: true, isComplete: true },
      { id: "b", message: "", isUserSubmitted: false, isComplete: false, isLoading: true },
    ];
    const result = clampStalePendingMessages(messages);
    expect(result[1]).toMatchObject({
      id: "b",
      isLoading: false,
      isStreaming: false,
      isComplete: true,
    });
  });

  it("clamps a message stuck with isStreaming:true", () => {
    const messages: ChatMessagePayload[] = [
      { id: "a", message: "user", isUserSubmitted: true, isComplete: true },
      { id: "b", message: "partial…", isUserSubmitted: false, isComplete: false, isStreaming: true },
    ];
    const result = clampStalePendingMessages(messages);
    expect(result[1]).toMatchObject({
      isLoading: false,
      isStreaming: false,
      isComplete: true,
    });
  });

  it("preserves other fields on the clamped message", () => {
    const messages: ChatMessagePayload[] = [
      {
        id: "c",
        message: "half-done",
        isUserSubmitted: false,
        isComplete: false,
        isLoading: true,
        isStreaming: true,
        modelId: "gpt-4o",
      },
    ];
    const result = clampStalePendingMessages(messages);
    expect(result[0].id).toBe("c");
    expect(result[0].message).toBe("half-done");
    expect(result[0].modelId).toBe("gpt-4o");
  });

  it("returns an empty array unchanged", () => {
    expect(clampStalePendingMessages([])).toEqual([]);
  });
});

describe("buildPendingMessages — stale-loading guard", () => {
  const baseArgs = {
    isRegeneration: false,
    continuationMessageId: null,
    assistantMessageId: "new-assistant",
    preserveLastMessage: false,
    hasIncomingToolResults: false,
    normalizedMessage: "new question",
    selectedModel: "gpt-4o",
  };

  it("clears isLoading from previous assistant messages before appending the new turn", () => {
    const baseMessages: ChatMessagePayload[] = [
      { id: "u1", message: "hi", isUserSubmitted: true, isComplete: true },
      { id: "a1", message: "", isUserSubmitted: false, isComplete: false, isLoading: true },
    ];

    const result = buildPendingMessages({ baseMessages, ...baseArgs });

    // The stale assistant message must no longer spin
    const stale = result.find((m) => m.id === "a1");
    expect(stale).toBeDefined();
    expect(stale?.isLoading).toBe(false);
    expect(stale?.isStreaming).toBe(false);
    expect(stale?.isComplete).toBe(true);

    // The new assistant placeholder must still be loading
    const newMsg = result[result.length - 1];
    expect(newMsg.isLoading).toBe(true);
    expect(newMsg.isUserSubmitted).toBe(false);
  });

  it("clears isStreaming from previous messages before appending the new turn", () => {
    const baseMessages: ChatMessagePayload[] = [
      { id: "u1", message: "hi", isUserSubmitted: true, isComplete: true },
      { id: "a1", message: "partial", isUserSubmitted: false, isComplete: false, isStreaming: true },
    ];

    const result = buildPendingMessages({ baseMessages, ...baseArgs });

    const stale = result.find((m) => m.id === "a1");
    expect(stale?.isStreaming).toBe(false);
    expect(stale?.isComplete).toBe(true);
  });

  it("does not affect already-complete messages", () => {
    const baseMessages: ChatMessagePayload[] = [
      { id: "u1", message: "hi", isUserSubmitted: true, isComplete: true },
      { id: "a1", message: "done", isUserSubmitted: false, isComplete: true, isLoading: false },
    ];

    const result = buildPendingMessages({ baseMessages, ...baseArgs });

    const existing = result.find((m) => m.id === "a1");
    expect(existing?.isComplete).toBe(true);
    expect(existing?.isLoading).toBe(false);
  });

  it("keeps image context attached to the submitted user message", () => {
    const contextAttachments = [
      {
        id: "clipboard-image-1.png",
        kind: "image" as const,
        name: "clipboard-image-1.png",
        previewUrl: "data:image/png;base64,image-data",
      },
    ];

    const result = buildPendingMessages({
      baseMessages: [],
      ...baseArgs,
      contextAttachments,
    });

    expect(result[0]).toMatchObject({
      message: "new question",
      isUserSubmitted: true,
      contextAttachments,
    });
  });

  it("appends a continuation placeholder when continuationMessageId is missing and preserves the last message", () => {
    const baseMessages: ChatMessagePayload[] = [
      { id: "u1", message: "first prompt", isUserSubmitted: true, isComplete: true },
      { id: "a1", message: "first answer", isUserSubmitted: false, isComplete: true, isLoading: false },
      { id: "u2", message: "second prompt", isUserSubmitted: true, isComplete: true },
      { id: "a2", message: "second answer", isUserSubmitted: false, isComplete: true, isLoading: false },
    ];

    const result = buildPendingMessages({
      baseMessages,
      isRegeneration: true,
      continuationMessageId: "missing-continuation-id",
      assistantMessageId: "missing-continuation-id",
      preserveLastMessage: true,
      hasIncomingToolResults: false,
      normalizedMessage: "ignored",
      selectedModel: "gpt-4o",
    });

    // Existing messages stay intact, including the previous last assistant turn.
    expect(result).toHaveLength(baseMessages.length + 1);
    expect(result.find((message) => message.id === "a2")?.message).toBe("second answer");

    const appended = result[result.length - 1];
    expect(appended).toMatchObject({
      id: "missing-continuation-id",
      message: "",
      modelId: "gpt-4o",
      isUserSubmitted: false,
      isComplete: false,
      isLoading: true,
    });
  });

  it("reuses the preallocated assistant id across pending-message builds", () => {
    const args = {
      baseMessages: [
        { id: "u1", message: "prompt", isUserSubmitted: true, isComplete: true },
        { id: "a1", message: "answer", isUserSubmitted: false, isComplete: true },
      ],
      isRegeneration: true,
      continuationMessageId: null,
      assistantMessageId: "preallocated-assistant",
      preserveLastMessage: false,
      hasIncomingToolResults: false,
      normalizedMessage: "prompt",
      selectedModel: "gpt-4o",
    };

    const staged = buildPendingMessages(args);
    const fallback = buildPendingMessages(args);

    expect(staged[staged.length - 1].id).toBe("preallocated-assistant");
    expect(fallback[fallback.length - 1].id).toBe("preallocated-assistant");
  });

  it("preserves newer active turns when reopening an addressed continuation", () => {
    const result = buildPendingMessages({
      baseMessages: [
        {
          id: "addressed-assistant",
          message: "partial",
          isUserSubmitted: false,
          isLoading: true,
          isStreaming: true,
        },
        {
          id: "newer-assistant",
          message: "newer partial",
          isUserSubmitted: false,
          isLoading: true,
          isStreaming: true,
        },
      ],
      isRegeneration: true,
      continuationMessageId: "addressed-assistant",
      assistantMessageId: "addressed-assistant",
      preserveLastMessage: true,
      hasIncomingToolResults: false,
      normalizedMessage: "ignored",
      selectedModel: "gpt-4o",
    });

    expect(result[0]).toMatchObject({
      id: "addressed-assistant",
      isLoading: true,
      isStreaming: true,
      isComplete: false,
    });
    expect(result[1]).toMatchObject({
      id: "newer-assistant",
      isLoading: true,
      isStreaming: true,
    });
  });
});
