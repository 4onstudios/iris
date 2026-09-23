import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { AnyRecord, ChatToolResult } from "./core";

type SetMessagesFn = Dispatch<SetStateAction<AnyRecord[]>>;

type OnSendMessageFn = (
  message: string,
  isRegeneration?: boolean,
  options?: {
    preserveLastMessage?: boolean;
    continuationMessageId?: string;
    toolResults?: ChatToolResult[];
  },
) => Promise<unknown>;

type SaveAutoApproveRuleFn = (commandLine: string) =>
  | {
      ruleKey: string;
      strategy: "exact" | "narrow";
    }
  | undefined;

type ExecuteCommandConfirmationFn = (args: {
  confirmation: AnyRecord;
  terminalRef?: any;
  onOpenTerminal?: () => void;
  abortSignal?: AbortSignal;
}) => Promise<{ result: AnyRecord }>;

type StartSequentialCommandConfirmationsArgs = {
  confirmationsToHandle: AnyRecord[];
  assistantMessageId: string;
  setMessages: SetMessagesFn;
  onSendMessage: OnSendMessageFn;
  markConfirmationPending: (confirmation: AnyRecord) => string[];
  markResolvedFromKeys: (keys: string[]) => void;
  saveTerminalAutoApproveRule: SaveAutoApproveRuleFn;
  executeCommandConfirmation: ExecuteCommandConfirmationFn;
  terminalRef?: any;
  onOpenTerminal?: () => void;
  // Holds 0 when no confirmation flow is active, or the token identifying
  // whichever flow is currently active from the moment its first card is
  // shown until the entire chain (approve/skip -> execute -> continuation)
  // settles. Callers can block new sends across the full window by checking
  // this ref, and a flow can tell whether it has been superseded/invalidated
  // (e.g. by force-end or a session switch) by comparing its own token
  // against the ref's current value before updating messages or resuming.
  confirmationFlowActiveRef: MutableRefObject<number>;
  // Tokens of flows that were invalidated (force-end, session switch) while
  // still executing a command, so their finally/continuation can tell they
  // were abandoned even though they still technically own the guard (see
  // confirmationFlowExecutingRef below for why the guard isn't cleared
  // immediately in that case).
  invalidatedConfirmationFlowTokensRef: MutableRefObject<Set<number>>;
  // True only for the span of an actual executeCommandConfirmation() call
  // (i.e. a command is genuinely running/awaiting network or terminal
  // output right now). invalidateActiveConfirmationFlow uses this to decide
  // whether it's safe to clear the guard immediately on invalidation, or
  // whether it must wait for the in-flight execution to settle first.
  confirmationFlowExecutingRef: MutableRefObject<boolean>;
  // AbortController scoped to this flow's command execution. Threaded into
  // executeCommandConfirmation so an invalidation site that also stops
  // generation (onStopGeneration) can cancel the network request for an
  // approved-but-still-running command instead of only suppressing its
  // eventual result.
  confirmationExecutionControllerRef: MutableRefObject<AbortController | null>;
};

// Monotonically increasing seed used to mint unique flow tokens. Kept at
// module scope (rather than threaded through as a ref) since uniqueness,
// not per-component isolation, is all that's required here.
let confirmationFlowTokenSeed = 0;

function beginConfirmationFlow(
  confirmationFlowActiveRef: MutableRefObject<number>,
  confirmationExecutionControllerRef: MutableRefObject<AbortController | null>,
): { token: number; controller: AbortController } {
  confirmationFlowTokenSeed += 1;
  const token = confirmationFlowTokenSeed;
  confirmationFlowActiveRef.current = token;
  const controller = new AbortController();
  confirmationExecutionControllerRef.current = controller;
  return { token, controller };
}

function isConfirmationFlowValid(
  confirmationFlowActiveRef: MutableRefObject<number>,
  invalidatedConfirmationFlowTokensRef: MutableRefObject<Set<number>>,
  token: number,
): boolean {
  return (
    confirmationFlowActiveRef.current === token &&
    !invalidatedConfirmationFlowTokensRef.current.has(token)
  );
}

// Only clears the guard if it still belongs to this flow. If the guard was
// already reassigned to a newer flow (or invalidated by force-end/session
// switch), leave it untouched so this stale flow can't clobber it.
function endConfirmationFlowIfCurrent(
  confirmationFlowActiveRef: MutableRefObject<number>,
  invalidatedConfirmationFlowTokensRef: MutableRefObject<Set<number>>,
  confirmationExecutionControllerRef: MutableRefObject<AbortController | null>,
  token: number,
): void {
  invalidatedConfirmationFlowTokensRef.current.delete(token);
  if (confirmationFlowActiveRef.current === token) {
    confirmationFlowActiveRef.current = 0;
    confirmationExecutionControllerRef.current = null;
  }
}

// Called by force-end/session-switch sites instead of clearing the guard
// directly. Marks the currently active flow's token as invalidated so its
// message updates/continuation are skipped, and only releases the guard
// immediately if nothing is actually executing right now (e.g. a card is
// merely being displayed, awaiting approval). If a command IS currently
// executing, the guard is left in place — it is released by the flow's own
// cleanup (endConfirmationFlowIfCurrent) once that execution settles, so a
// new turn can never overlap with a still-running approved command.
export function invalidateActiveConfirmationFlow(
  confirmationFlowActiveRef: MutableRefObject<number>,
  invalidatedConfirmationFlowTokensRef: MutableRefObject<Set<number>>,
  confirmationFlowExecutingRef: MutableRefObject<boolean>,
): void {
  const activeToken = confirmationFlowActiveRef.current;
  if (activeToken === 0) {
    return;
  }

  invalidatedConfirmationFlowTokensRef.current.add(activeToken);

  if (!confirmationFlowExecutingRef.current) {
    confirmationFlowActiveRef.current = 0;
  }
}

function setConfirmationRunningMessage(
  setMessages: SetMessagesFn,
  confirmationId: string,
  command: string,
) {
  setMessages((messagesPrev: AnyRecord[]) =>
    messagesPrev.map((msg: AnyRecord) =>
      msg.id === confirmationId
        ? {
            ...msg,
            type: undefined,
            // Keep `command` (rather than clearing it) so the message renderer
            // can show a VS Code terminal-style "running command" row (prompt
            // icon + spinner + command text) instead of a static text line.
            // Any saved auto-approve rule is surfaced in the completed message.
            command,
            confirmationMode: undefined,
            onApprove: undefined,
            onSkip: undefined,
            onAlwaysAllow: undefined,
            message: "",
            isLoading: true,
            isStreaming: true,
            isComplete: false,
          }
        : msg,
    ),
  );
}

function setConfirmationCompletedMessage(
  setMessages: SetMessagesFn,
  confirmationId: string,
  confirmation: AnyRecord,
  execResult: AnyRecord,
  savedRule?: { ruleKey: string; strategy: "exact" | "narrow" },
) {
  const exitCode = execResult?.exitCode;

  setMessages((messagesPrev: AnyRecord[]) =>
    messagesPrev.map((msg: AnyRecord) =>
      msg.id === confirmationId
        ? {
            ...msg,
            message: `**Command:** \`${confirmation.command}\`\n\n${
              savedRule
                ? savedRule.strategy === "narrow"
                  ? `Always allow rule saved as \`${savedRule.ruleKey}\`. `
                  : "Always allow rule saved. "
                : ""
            }Command completed.${
              exitCode !== undefined ? `\n\n**Exit code:** ${exitCode}` : ""
            }`,
            isLoading: false,
            isStreaming: false,
            isComplete: true,
            toolResults: [
              {
                name: confirmation.toolName,
                args: confirmation.toolArgs,
                result: execResult,
              },
            ],
          }
        : msg,
    ),
  );
}

function setConfirmationFailedMessage(
  setMessages: SetMessagesFn,
  confirmationId: string,
  errorMessage: string,
) {
  setMessages((messagesPrev: AnyRecord[]) =>
    messagesPrev.map((msg: AnyRecord) =>
      msg.id === confirmationId
        ? {
            ...msg,
            message: `Command execution failed: ${errorMessage}`,
            isLoading: false,
            isStreaming: false,
            isComplete: true,
          }
        : msg,
    ),
  );
}

function setConfirmationSkippedMessage(setMessages: SetMessagesFn, confirmationId: string) {
  setMessages((messagesPrev: AnyRecord[]) =>
    messagesPrev.map((msg: AnyRecord) =>
      msg.id === confirmationId
        ? {
            ...msg,
            type: undefined,
            command: undefined,
            confirmationMode: undefined,
            onApprove: undefined,
            onSkip: undefined,
            onAlwaysAllow: undefined,
            message: "Command execution skipped",
            isLoading: false,
            isStreaming: false,
            isComplete: true,
          }
        : msg,
    ),
  );
}

function clearAssistantPlaceholder(setMessages: SetMessagesFn, assistantMessageId: string) {
  setMessages((prev: AnyRecord[]) =>
    prev.filter((candidate) => {
      if (candidate.id !== assistantMessageId) {
        return true;
      }

      const messageText = typeof candidate.message === "string" ? candidate.message.trim() : "";
      const hasRenderableProgress = [
        candidate.toolResults,
        candidate.thoughtSteps,
        candidate.content,
      ].some((value) => Array.isArray(value) && value.length > 0);
      return !(
        !candidate.isUserSubmitted &&
        candidate.isLoading === true &&
        messageText.length === 0 &&
        !hasRenderableProgress
      );
    }),
  );
}

export function startSequentialCommandConfirmations({
  confirmationsToHandle,
  assistantMessageId,
  setMessages,
  onSendMessage,
  markConfirmationPending,
  markResolvedFromKeys,
  saveTerminalAutoApproveRule,
  executeCommandConfirmation,
  terminalRef,
  onOpenTerminal,
  confirmationFlowActiveRef,
  invalidatedConfirmationFlowTokensRef,
  confirmationFlowExecutingRef,
  confirmationExecutionControllerRef,
}: StartSequentialCommandConfirmationsArgs): { success: true; requiresConfirmation: true } {
  const resolvedConfirmationResults: ChatToolResult[] = [];

  // Set as soon as the first card is queued for display and only cleared
  // once the whole chain (including the post-confirmation continuation
  // send) has settled, so a new turn can never overlap with an
  // approved-but-still-executing (or still-continuing) command. The token
  // identifies this specific flow so it can detect being superseded or
  // invalidated (force-end, session switch) instead of blindly clobbering
  // whatever the guard holds by the time this chain settles.
  const { token: flowToken, controller: flowAbortController } = beginConfirmationFlow(
    confirmationFlowActiveRef,
    confirmationExecutionControllerRef,
  );

  const isFlowValid = () =>
    isConfirmationFlowValid(confirmationFlowActiveRef, invalidatedConfirmationFlowTokensRef, flowToken);

  const settleFlow = () =>
    endConfirmationFlowIfCurrent(
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationExecutionControllerRef,
      flowToken,
    );

  const resumeAfterConfirmations = async () => {
    try {
      if (resolvedConfirmationResults.length === 0) {
        return;
      }

      // If this flow was invalidated (force-ended, or the session was
      // switched/deleted/created) while the approved command was still
      // executing, abandon the continuation instead of starting a new
      // turn that could overlap with whatever runs next.
      if (!isFlowValid()) {
        return;
      }

      // Fresh id so the continuation response renders in a new assistant
      // message instead of overwriting the resolved confirmation card.
      const continuationMessageId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? `confirm-resume-${crypto.randomUUID()}`
          : `confirm-resume-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

      await onSendMessage("", true, {
        preserveLastMessage: true,
        continuationMessageId,
        toolResults: resolvedConfirmationResults,
      });
    } finally {
      settleFlow();
    }
  };

  const showConfirmationAtIndex = (index: number) => {
    const confirmation = confirmationsToHandle[index];
    if (!confirmation) {
      return;
    }

    const sourceConfirmationKeys = markConfirmationPending(confirmation);

    const confirmationId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? `confirm-${crypto.randomUUID()}`
        : `confirm-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 11)}`;

    const queueNext = async () => {
      // If this flow was invalidated (force-ended, or the session was
      // switched/deleted/created) while a prior card in the chain was being
      // resolved, stop advancing: don't surface another card and don't
      // resume, since either would risk overlapping with whatever runs next.
      // This is also the moment (right after the previous command's own
      // execution settled, see runApprovedConfirmation's finally) that an
      // invalidated-but-still-executing flow finally releases the guard, so
      // it must call settleFlow() itself since resumeAfterConfirmations
      // (whose finally normally does this) is never reached in this branch.
      if (!isFlowValid()) {
        settleFlow();
        return;
      }

      const nextIndex = index + 1;
      if (nextIndex < confirmationsToHandle.length) {
        showConfirmationAtIndex(nextIndex);
        return;
      }

      await resumeAfterConfirmations();
    };

    const runApprovedConfirmation = async (saveRuleFirst: boolean) => {
      const savedRule = saveRuleFirst
        ? saveTerminalAutoApproveRule(confirmation.command)
        : undefined;

      setConfirmationRunningMessage(setMessages, confirmationId, confirmation.command);

      // Marks the window during which a command is genuinely
      // executing/awaiting output, so invalidateActiveConfirmationFlow knows
      // it must leave the send guard in place until this settles rather than
      // clearing it immediately.
      confirmationFlowExecutingRef.current = true;

      try {
        const execData = await executeCommandConfirmation({
          confirmation,
          terminalRef,
          onOpenTerminal,
          abortSignal: flowAbortController.signal,
        });

        resolvedConfirmationResults.push({
          tool: confirmation.toolName,
          name: confirmation.toolName,
          args: confirmation.toolArgs,
          status: "completed",
          result: execData.result,
        });

        // Skip overwriting the message if this flow was invalidated while
        // the command was executing (e.g. force-end already marked it
        // aborted); only a still-current flow should update it.
        if (!isFlowValid()) {
          return;
        }

        setConfirmationCompletedMessage(
          setMessages,
          confirmationId,
          confirmation,
          execData.result,
          savedRule,
        );
      } catch (error: unknown) {
        console.error("❌ Command execution failed:", error);
        const err = error as AnyRecord;

        resolvedConfirmationResults.push({
          tool: confirmation.toolName,
          name: confirmation.toolName,
          args: confirmation.toolArgs,
          status: "failed",
          result: {
            success: false,
            error: err.message || "Command execution failed",
          },
        });

        // Skip overwriting the message if this flow was invalidated while
        // the command was executing (e.g. force-end already marked it
        // aborted); only a still-current flow should update it.
        if (isFlowValid()) {
          setConfirmationFailedMessage(
            setMessages,
            confirmationId,
            String(err.message || "Command execution failed"),
          );
        }
      } finally {
        // Execution has settled (success, failure, or cancellation) —
        // invalidateActiveConfirmationFlow may now safely clear the guard
        // once queueNext() below determines whether that's still pending.
        confirmationFlowExecutingRef.current = false;
        markResolvedFromKeys(sourceConfirmationKeys);
        await queueNext();
      }
    };

    setMessages((prev: AnyRecord[]) => [
      ...prev,
      {
        id: confirmationId,
        type: "command_confirmation",
        sender: "system",
        command: confirmation.command,
        action: confirmation.action,
        target: confirmation.target,
        confirmationData: confirmation,
        description:
          typeof confirmation.toolArgs?.description === "string"
            ? confirmation.toolArgs.description
            : undefined,
        pendingCount: confirmationsToHandle.length - index,
        onApprove: async () => {
          await runApprovedConfirmation(false);
        },
        onAlwaysAllow: async () => {
          await runApprovedConfirmation(true);
        },
        onSkip: async () => {
          markResolvedFromKeys(sourceConfirmationKeys);

          resolvedConfirmationResults.push({
            tool: confirmation.toolName,
            name: confirmation.toolName,
            args: confirmation.toolArgs,
            status: "completed",
            result: {
              success: true,
              skipped: true,
              output: "Command execution skipped by user",
            },
          });

          // Skip overwriting the message if this flow was invalidated
          // (e.g. force-end already marked it aborted); queueNext() is
          // still called so the (already-invalidated) chain unwinds
          // cleanly without advancing or resuming.
          if (isFlowValid()) {
            setConfirmationSkippedMessage(setMessages, confirmationId);
          }
          await queueNext();
        },
        isUserSubmitted: false,
        isComplete: true,
      },
    ]);
  };

  clearAssistantPlaceholder(setMessages, assistantMessageId);
  showConfirmationAtIndex(0);

  return { success: true, requiresConfirmation: true };
}
