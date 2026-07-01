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
      setMessages: (updater) => {
        messages = typeof updater === "function" ? updater(messages) : updater;
      },
      onSendMessage: async () => undefined,
      markConfirmationPending: () => ["id:conf-1"],
      markResolvedFromKeys: () => undefined,
      saveTerminalAutoApproveRule: () => undefined,
      executeCommandConfirmation: async () => ({ result: { success: true } }),
    });

    expect(result).toEqual({ success: true, requiresConfirmation: true });

    const confirmationMessage = messages.find(
      (msg) => msg.id !== "assistant-1",
    ) as Record<string, unknown>;
    expect(typeof confirmationMessage.onAlwaysAllow).toBe("function");

    (confirmationMessage.onSkip as () => void)();

    const skippedMessage = messages.find(
      (msg) => msg.id === confirmationMessage.id,
    ) as Record<string, unknown>;

    expect(skippedMessage.type).toBeUndefined();
    expect(skippedMessage.onApprove).toBeUndefined();
    expect(skippedMessage.onSkip).toBeUndefined();
    expect(skippedMessage.onAlwaysAllow).toBeUndefined();
    expect(skippedMessage.message).toBe("Command execution skipped");
  });
});
