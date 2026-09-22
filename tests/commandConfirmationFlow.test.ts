import { startSequentialCommandConfirmations } from "../src/containers/chat/commandConfirmationFlow";

describe("startSequentialCommandConfirmations", () => {
  it("clears all confirmation handlers when a command is skipped", async () => {
    let messages: Record<string, unknown>[] = [
      {
        id: "assistant-1",
        isUserSubmitted: false,
        isLoading: true,
        isStreaming: false,
        message: "",
      },
    ];

    const result = startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-1",
          command: "git status -sb",
          action: "run",
          target: "terminal",
          toolName: "runTerminalCommand",
          toolArgs: { command: "git status -sb" },
        },
      ],
      assistantMessageId: "assistant-1",
      setMessages: (updater) => {
        messages = typeof updater === "function" ? updater(messages) : updater;
      },
      onSendMessage: async () => undefined,
      markConfirmationPending: () => ["id:conf-1"],
      markResolvedFromKeys: () => undefined,
      saveTerminalAutoApproveRule: () => undefined,
      executeCommandConfirmation: async () => ({ result: { success: true } }),
      confirmationFlowActiveRef: { current: false },
    });

    expect(result).toEqual({ success: true, requiresConfirmation: true });

    const confirmationMessage = messages.find(
      (msg) => msg.id !== "assistant-1",
    ) as Record<string, unknown>;
    expect(typeof confirmationMessage.onAlwaysAllow).toBe("function");

    await (confirmationMessage.onSkip as () => Promise<void>)();

    const skippedMessage = messages.find(
      (msg) => msg.id === confirmationMessage.id,
    ) as Record<string, unknown>;

    expect(skippedMessage.type).toBeUndefined();
    expect(skippedMessage.onApprove).toBeUndefined();
    expect(skippedMessage.onSkip).toBeUndefined();
    expect(skippedMessage.onAlwaysAllow).toBeUndefined();
    expect(skippedMessage.message).toBe("Command execution skipped");
  });

  it("continues through remaining confirmations when one is skipped", async () => {
    let messages: Record<string, unknown>[] = [];
    const onSendMessage = jest.fn(async () => undefined);

    startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-1",
          command: "echo first",
          action: "run",
          target: "terminal",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo first" },
        },
        {
          confirmationId: "conf-2",
          command: "echo second",
          action: "run",
          target: "terminal",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo second" },
        },
      ],
      assistantMessageId: "assistant-1",
      setMessages: (updater) => {
        messages = typeof updater === "function" ? updater(messages) : updater;
      },
      onSendMessage,
      markConfirmationPending: (confirmation) => [`id:${String(confirmation.confirmationId || "")}`],
      markResolvedFromKeys: () => undefined,
      saveTerminalAutoApproveRule: () => undefined,
      executeCommandConfirmation: async () => ({ result: { success: true } }),
      confirmationFlowActiveRef: { current: false },
    });

    const firstConfirmation = messages[0] as Record<string, unknown>;
    expect(String(firstConfirmation.command)).toBe("echo first");

    await (firstConfirmation.onSkip as () => Promise<void>)();

    const secondConfirmation = messages[messages.length - 1] as Record<string, unknown>;
    expect(String(secondConfirmation.command)).toBe("echo second");

    await (secondConfirmation.onSkip as () => Promise<void>)();

    expect(onSendMessage).toHaveBeenCalledTimes(1);
    expect(onSendMessage).toHaveBeenCalledWith(
      "",
      true,
      expect.objectContaining({
        preserveLastMessage: true,
        continuationMessageId: expect.any(String),
        toolResults: expect.arrayContaining([
          expect.objectContaining({
            result: expect.objectContaining({
              skipped: true,
            }),
          }),
        ]),
      }),
    );
  });

  it("removes only the addressed streaming placeholder before showing a confirmation", () => {
    let messages: Record<string, unknown>[] = [
      {
        id: "addressed-assistant",
        isUserSubmitted: false,
        isLoading: true,
        isStreaming: true,
        message: "",
      },
      {
        id: "newer-assistant",
        isUserSubmitted: false,
        isLoading: true,
        isStreaming: true,
        message: "",
      },
    ];

    startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-1",
          command: "git status -sb",
          toolName: "runTerminalCommand",
          toolArgs: { command: "git status -sb" },
        },
      ],
      assistantMessageId: "addressed-assistant",
      setMessages: (updater) => {
        messages = typeof updater === "function" ? updater(messages) : updater;
      },
      onSendMessage: async () => undefined,
      markConfirmationPending: () => ["id:conf-1"],
      markResolvedFromKeys: () => undefined,
      saveTerminalAutoApproveRule: () => undefined,
      executeCommandConfirmation: async () => ({ result: { success: true } }),
      confirmationFlowActiveRef: { current: false },
    });

    expect(messages.some((message) => message.id === "addressed-assistant")).toBe(false);
    expect(messages.some((message) => message.id === "newer-assistant")).toBe(true);
  });

  it("preserves an addressed turn with renderable SSE progress", () => {
    const progressCases: Record<string, unknown>[] = [
      { toolResults: [{ name: "runTerminalCommand", status: "pending_confirmation" }] },
      { thoughtSteps: ["Preparing command"] },
      { content: [{ kind: "tool-call", name: "runTerminalCommand" }] },
    ];

    for (const progress of progressCases) {
      let messages: Record<string, unknown>[] = [
        {
          id: "addressed-assistant",
          isUserSubmitted: false,
          isLoading: true,
          isStreaming: true,
          message: "",
          ...progress,
        },
      ];

      startSequentialCommandConfirmations({
        confirmationsToHandle: [
          {
            confirmationId: "conf-1",
            command: "git status -sb",
            toolName: "runTerminalCommand",
            toolArgs: { command: "git status -sb" },
          },
        ],
        assistantMessageId: "addressed-assistant",
        setMessages: (updater) => {
          messages = typeof updater === "function" ? updater(messages) : updater;
        },
        onSendMessage: async () => undefined,
        markConfirmationPending: () => ["id:conf-1"],
        markResolvedFromKeys: () => undefined,
        saveTerminalAutoApproveRule: () => undefined,
        executeCommandConfirmation: async () => ({ result: { success: true } }),
        confirmationFlowActiveRef: { current: false },
      });

      expect(messages).toContainEqual(expect.objectContaining({ id: "addressed-assistant" }));
    }
  });
});
