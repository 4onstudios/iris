import {
  startSequentialCommandConfirmations,
  invalidateActiveConfirmationFlow,
  isCommandExecutionFailure,
} from "../src/containers/chat/commandConfirmationFlow";

describe("startSequentialCommandConfirmations", () => {
  it("classifies nonzero exit codes as failed even when a transport reports success", () => {
    expect(isCommandExecutionFailure({ success: true, exitCode: 1 })).toBe(true);
    expect(isCommandExecutionFailure({ success: false })).toBe(true);
    expect(isCommandExecutionFailure({ success: true, exitCode: 0 })).toBe(false);
  });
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
      confirmationFlowActiveRef: { current: 0 },
      invalidatedConfirmationFlowTokensRef: { current: new Set<number>() },
      confirmationFlowExecutingRef: { current: false },
      confirmationExecutionControllerRef: { current: null },
      notifyConfirmationFlowChanged: () => undefined,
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
      confirmationFlowActiveRef: { current: 0 },
      invalidatedConfirmationFlowTokensRef: { current: new Set<number>() },
      confirmationFlowExecutingRef: { current: false },
      confirmationExecutionControllerRef: { current: null },
      notifyConfirmationFlowChanged: () => undefined,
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
      confirmationFlowActiveRef: { current: 0 },
      invalidatedConfirmationFlowTokensRef: { current: new Set<number>() },
      confirmationFlowExecutingRef: { current: false },
      confirmationExecutionControllerRef: { current: null },
      notifyConfirmationFlowChanged: () => undefined,
    });

    expect(messages.some((message) => message.id === "addressed-assistant")).toBe(false);
    expect(messages.some((message) => message.id === "newer-assistant")).toBe(true);
  });

  it("preserves an addressed turn with renderable SSE progress but stops its streaming state", () => {
    const progressCases: Record<string, unknown>[] = [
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
        confirmationFlowActiveRef: { current: 0 },
        invalidatedConfirmationFlowTokensRef: { current: new Set<number>() },
        confirmationFlowExecutingRef: { current: false },
        confirmationExecutionControllerRef: { current: null },
      notifyConfirmationFlowChanged: () => undefined,
      });

      expect(messages).toContainEqual(
        expect.objectContaining({
          id: "addressed-assistant",
          isLoading: false,
          isStreaming: false,
        }),
      );
    }
  });

  it("removes a placeholder whose only progress is the suspended tool call", () => {
    let messages: Record<string, unknown>[] = [
      {
        id: "addressed-assistant",
        isUserSubmitted: false,
        isLoading: true,
        isStreaming: true,
        message: "",
        // Codex/ACP streams the suspended call as a tool result before the
        // turn stops; the confirmation card already renders it.
        toolResults: [
          {
            name: "runTerminalCommand",
            result: { status: "pending_confirmation", command: "git status -sb" },
          },
        ],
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
      confirmationFlowActiveRef: { current: 0 },
      invalidatedConfirmationFlowTokensRef: { current: new Set<number>() },
      confirmationFlowExecutingRef: { current: false },
      confirmationExecutionControllerRef: { current: null },
      notifyConfirmationFlowChanged: () => undefined,
    });

    expect(messages.some((message) => message.id === "addressed-assistant")).toBe(false);
  });

  it("keeps the send guard set when invalidated while a command is still executing", async () => {
    let messages: Record<string, unknown>[] = [];
    let resolveExecution: (() => void) | undefined;
    const executionPromise = new Promise<{ result: Record<string, unknown> }>((resolve) => {
      resolveExecution = () => resolve({ result: { success: true } });
    });

    const confirmationFlowActiveRef = { current: 0 };
    const invalidatedConfirmationFlowTokensRef = { current: new Set<number>() };
    const confirmationFlowExecutingRef = { current: false };
    const confirmationExecutionControllerRef: { current: AbortController | null } = {
      current: null,
    };

    startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-1",
          command: "echo pending",
          action: "run",
          target: "terminal",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo pending" },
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
      executeCommandConfirmation: async () => executionPromise,
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      confirmationExecutionControllerRef,
      notifyConfirmationFlowChanged: () => undefined,
    });

    const activeToken = confirmationFlowActiveRef.current;
    expect(activeToken).not.toBe(0);

    const confirmation = messages.find((msg) => msg.id !== "assistant-1") as Record<
      string,
      unknown
    >;
    const approvePromise = (confirmation.onApprove as () => Promise<void>)();

    // Command is genuinely executing now; invalidating should NOT clear the
    // guard immediately, since a stale flow must not overlap with a new send.
    expect(confirmationFlowExecutingRef.current).toBe(true);
    invalidateActiveConfirmationFlow(
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      () => undefined,
    );
    expect(confirmationFlowActiveRef.current).toBe(activeToken);
    expect(invalidatedConfirmationFlowTokensRef.current.has(activeToken)).toBe(true);

    resolveExecution?.();
    await approvePromise;

    // Once the in-flight execution settled, the flow's own cleanup should
    // have released the guard.
    expect(confirmationFlowActiveRef.current).toBe(0);
  });

  it("keeps the send guard set while the final continuation is pending", async () => {
    let messages: Record<string, unknown>[] = [];
    let resolveContinuation: (() => void) | undefined;
    const continuationPromise = new Promise<void>((resolve) => {
      resolveContinuation = resolve;
    });

    const confirmationFlowActiveRef = { current: 0 };
    const invalidatedConfirmationFlowTokensRef = { current: new Set<number>() };
    const confirmationFlowExecutingRef = { current: false };
    const confirmationExecutionControllerRef: { current: AbortController | null } = {
      current: null,
    };
    const onSendMessage = jest.fn(async () => continuationPromise);

    startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-continuation",
          command: "echo continue",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo continue" },
        },
      ],
      assistantMessageId: "assistant-1",
      setMessages: (updater) => {
        messages = typeof updater === "function" ? updater(messages) : updater;
      },
      onSendMessage,
      markConfirmationPending: () => ["id:conf-continuation"],
      markResolvedFromKeys: () => undefined,
      saveTerminalAutoApproveRule: () => undefined,
      executeCommandConfirmation: async () => ({ result: { success: true } }),
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      confirmationExecutionControllerRef,
      notifyConfirmationFlowChanged: () => undefined,
    });

    const confirmation = messages[0] as Record<string, unknown>;
    const approvePromise = (confirmation.onApprove as () => Promise<void>)();
    await Promise.resolve();
    await Promise.resolve();

    expect(confirmationFlowExecutingRef.current).toBe(true);
    expect(onSendMessage).toHaveBeenCalledWith(
      "",
      true,
      expect.objectContaining({
        continuationGuard: expect.any(Function),
        abortSignal: expect.any(AbortSignal),
      }),
    );
    const activeToken = confirmationFlowActiveRef.current;
    invalidateActiveConfirmationFlow(
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      () => undefined,
    );
    expect(confirmationFlowActiveRef.current).toBe(activeToken);

    resolveContinuation?.();
    await approvePromise;
    expect(confirmationFlowExecutingRef.current).toBe(false);
    expect(confirmationFlowActiveRef.current).toBe(0);
  });

  it("settles an invalidated flow after displaying the next confirmation", async () => {
    let messages: Record<string, unknown>[] = [];
    const confirmationFlowActiveRef = { current: 0 };
    const invalidatedConfirmationFlowTokensRef = { current: new Set<number>() };
    const confirmationFlowExecutingRef = { current: false };
    const confirmationExecutionControllerRef: { current: AbortController | null } = {
      current: null,
    };

    startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-first",
          command: "echo first",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo first" },
        },
        {
          confirmationId: "conf-second",
          command: "echo second",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo second" },
        },
      ],
      assistantMessageId: "assistant-1",
      setMessages: (updater) => {
        messages = typeof updater === "function" ? updater(messages) : updater;
      },
      onSendMessage: async () => undefined,
      markConfirmationPending: (confirmation) => [
        `id:${String(confirmation.confirmationId)}`,
      ],
      markResolvedFromKeys: () => undefined,
      saveTerminalAutoApproveRule: () => undefined,
      executeCommandConfirmation: async () => ({ result: { success: true } }),
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      confirmationExecutionControllerRef,
      notifyConfirmationFlowChanged: () => undefined,
    });

    const firstConfirmation = messages[0];
    const approvePromise = (firstConfirmation.onApprove as () => Promise<void>)();
    await Promise.resolve();

    expect(messages).toHaveLength(2);
    expect(confirmationFlowExecutingRef.current).toBe(true);
    invalidateActiveConfirmationFlow(
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      () => undefined,
    );

    await approvePromise;

    expect(confirmationFlowExecutingRef.current).toBe(false);
    expect(confirmationFlowActiveRef.current).toBe(0);
  });

  it("clears the send guard and ignores stale handlers when invalidated while awaiting approval", async () => {
    let messages: Record<string, unknown>[] = [];
    const executeCommandConfirmation = jest.fn(async () => ({
      result: { success: true },
    }));
    const onSendMessage = jest.fn(async () => undefined);
    const markResolvedFromKeys = jest.fn();
    const saveTerminalAutoApproveRule = jest.fn();

    const confirmationFlowActiveRef = { current: 0 };
    const invalidatedConfirmationFlowTokensRef = { current: new Set<number>() };
    const confirmationFlowExecutingRef = { current: false };
    const confirmationExecutionControllerRef: { current: AbortController | null } = {
      current: null,
    };

    startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-1",
          command: "echo idle",
          action: "run",
          target: "terminal",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo idle" },
        },
      ],
      assistantMessageId: "assistant-1",
      setMessages: (updater) => {
        messages = typeof updater === "function" ? updater(messages) : updater;
      },
      onSendMessage,
      markConfirmationPending: () => ["id:conf-1"],
      markResolvedFromKeys,
      saveTerminalAutoApproveRule,
      executeCommandConfirmation,
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      confirmationExecutionControllerRef,
      notifyConfirmationFlowChanged: () => undefined,
    });

    expect(confirmationFlowActiveRef.current).not.toBe(0);
    expect(confirmationFlowExecutingRef.current).toBe(false);
    const staleConfirmation = messages[0];

    invalidateActiveConfirmationFlow(
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      () => undefined,
    );

    // Nothing was executing (the card was merely displayed), so the guard
    // should be released right away rather than waiting for anything.
    expect(confirmationFlowActiveRef.current).toBe(0);
    expect(invalidatedConfirmationFlowTokensRef.current.size).toBe(0);

    await (staleConfirmation.onApprove as () => Promise<void>)();
    await (staleConfirmation.onAlwaysAllow as () => Promise<void>)();
    await (staleConfirmation.onSkip as () => Promise<void>)();

    expect(executeCommandConfirmation).not.toHaveBeenCalled();
    expect(saveTerminalAutoApproveRule).not.toHaveBeenCalled();
    expect(markResolvedFromKeys).not.toHaveBeenCalled();
    expect(onSendMessage).not.toHaveBeenCalled();
  });

  it("aborts the flow's execution controller so an approved command can be cancelled", async () => {
    let messages: Record<string, unknown>[] = [];
    let capturedAbortSignal: AbortSignal | undefined;

    const confirmationFlowActiveRef = { current: 0 };
    const invalidatedConfirmationFlowTokensRef = { current: new Set<number>() };
    const confirmationFlowExecutingRef = { current: false };
    const confirmationExecutionControllerRef: { current: AbortController | null } = {
      current: null,
    };

    startSequentialCommandConfirmations({
      confirmationsToHandle: [
        {
          confirmationId: "conf-1",
          command: "echo cancel-me",
          action: "run",
          target: "terminal",
          toolName: "runTerminalCommand",
          toolArgs: { command: "echo cancel-me" },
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
      executeCommandConfirmation: async ({ abortSignal }) => {
        capturedAbortSignal = abortSignal;
        return { result: { success: true } };
      },
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationFlowExecutingRef,
      confirmationExecutionControllerRef,
      notifyConfirmationFlowChanged: () => undefined,
    });

    const confirmation = messages.find((msg) => msg.id !== "assistant-1") as Record<
      string,
      unknown
    >;

    expect(confirmationExecutionControllerRef.current).toBeInstanceOf(AbortController);
    const controller = confirmationExecutionControllerRef.current as AbortController;

    await (confirmation.onApprove as () => Promise<void>)();

    expect(capturedAbortSignal).toBe(controller.signal);
    expect(capturedAbortSignal?.aborted).toBe(false);

    controller.abort();
    expect(controller.signal.aborted).toBe(true);
  });
});
