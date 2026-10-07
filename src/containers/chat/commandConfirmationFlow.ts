import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { AnyRecord, ChatToolResult } from "./core";

type SetMessagesFn = Dispatch<SetStateAction<AnyRecord[]>>;

export const isCommandExecutionFailure = (result: { success?: boolean; exitCode?: number }): boolean =>
  result.success === false || (typeof result.exitCode === "number" && result.exitCode !== 0);

type OnSendMessageFn = (
  message: string,
  isRegeneration?: boolean,
  options?: {
    preserveLastMessage?: boolean;
    continuationMessageId?: string;
    toolResults?: ChatToolResult[];
    continuationGuard?: () => boolean;
    abortSignal?: AbortSignal;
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
  chatSessionId?: string | null;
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
  chatSessionId?: string | null;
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
  // Called immediately after confirmationFlowActiveRef.current actually
  // changes. confirmationFlowActiveRef is a plain ref, so mutating it does
  // not itself schedule a render — callers that read it for `disabled`
  // props (or similar) need a real state update to know to recompute. This
  // is purely a "something changed" signal (e.g. a version counter bump);
  // it carries no payload.
  notifyConfirmationFlowChanged: () => void;
};

// Monotonically increasing seed used to mint unique flow tokens. Kept at
// module scope (rather than threaded through as a ref) since uniqueness,
// not per-component isolation, is all that's required here.
let confirmationFlowTokenSeed = 0;

// Canonical "is a confirmation flow currently holding the send guard?"
// check. confirmationFlowActiveRef.current is 0 when no flow is active and
// a nonzero token otherwise (see beginConfirmationFlow). This is the single
// definition every consumer (render-time `disabled` derivations, queue
// drain effects, send guards) should call — duplicating `Boolean(ref.current)`
// ad hoc in multiple files is exactly what let a fix in one place (adding
// the guard to a render path) miss updating another place that reads the
// same ref (an effect's dependency array), reintroducing the same bug in a
// new spot. Centralizing the check here doesn't by itself fix the "ref
// mutation doesn't schedule a render/rerun effects" problem — callers still
// need to depend on confirmationFlowVersion (bumped by
// notifyConfirmationFlowChanged) wherever this is read outside of a plain
// event-handler callback — but it does mean there is exactly one place that
// defines what "active" means.
export function isConfirmationFlowGuardActive(
  confirmationFlowActiveRef: MutableRefObject<number>,
): boolean {
  return confirmationFlowActiveRef.current !== 0;
}

// Discards any queued prompts and resets the selected-queue-item index back
// to the start. Termination paths (force-end, session switch, clear-chat)
// must call both setters together — a prompt queued before the flow
// appeared would otherwise survive the reset and the queue-drain effect
// could still send it (with a stale chatSessionId or into an abandoned
// turn) once the flow's guard clears. Centralizing the pair here means a
// future termination path only has to call one function instead of
// separately remembering (and easily forgetting) to reset the index too.
export function resetQueuedPrompts(
  setQueuedPrompts: Dispatch<SetStateAction<string[]>>,
  setActiveQueuedPromptIndex: Dispatch<SetStateAction<number>>,
): void {
  setQueuedPrompts([]);
  setActiveQueuedPromptIndex(0);
}

function beginConfirmationFlow(
  confirmationFlowActiveRef: MutableRefObject<number>,
  confirmationExecutionControllerRef: MutableRefObject<AbortController | null>,
  notifyConfirmationFlowChanged: () => void,
): { token: number; controller: AbortController } {
  confirmationFlowTokenSeed += 1;
  const token = confirmationFlowTokenSeed;
  confirmationFlowActiveRef.current = token;
  const controller = new AbortController();
  confirmationExecutionControllerRef.current = controller;
  notifyConfirmationFlowChanged();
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
  notifyConfirmationFlowChanged: () => void,
): void {
  invalidatedConfirmationFlowTokensRef.current.delete(token);
  if (confirmationFlowActiveRef.current === token) {
    confirmationFlowActiveRef.current = 0;
    confirmationExecutionControllerRef.current = null;
    notifyConfirmationFlowChanged();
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
  notifyConfirmationFlowChanged: () => void,
): void {
  const activeToken = confirmationFlowActiveRef.current;
  if (activeToken === 0) {
    return;
  }

  invalidatedConfirmationFlowTokensRef.current.add(activeToken);

  if (!confirmationFlowExecutingRef.current) {
    invalidatedConfirmationFlowTokensRef.current.delete(activeToken);
    confirmationFlowActiveRef.current = 0;
    notifyConfirmationFlowChanged();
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
            // Defensively clear the confirmation card markers here rather
            // than relying solely on setConfirmationRunningMessage having
            // already done so: activeCommandConfirmation's backwards scan
            // treats any message with type "command_confirmation" and an
            // onApprove/onSkip function as still pending, so a terminal
            // (completed) message must never be reachable through either
            // path without also clearing these fields itself.
            type: undefined,
            confirmationMode: undefined,
            onApprove: undefined,
            onSkip: undefined,
            onAlwaysAllow: undefined,
            message: `**Command:** \`${confirmation.command}\`\n\n${
              savedRule
                ? savedRule.strategy === "narrow"
                  ? `Always allow rule saved as \`${savedRule.ruleKey}\`. `
                  : "Always allow rule saved. "
                : ""
            }Command ${isCommandExecutionFailure(execResult) ? "failed" : "completed"}.${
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
            // See setConfirmationCompletedMessage above for why these are
            // cleared defensively here too.
            type: undefined,
            confirmationMode: undefined,
            onApprove: undefined,
            onSkip: undefined,
            onAlwaysAllow: undefined,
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

// Finalizes any confirmation-related message that's still pending approval
// or still shown as "running" — used by termination paths (force-end,
// session-switch failure, clear-chat) that don't have a specific
// confirmationId to target but still need to guarantee
// activeCommandConfirmation's backwards scan can never find a stale,
// still-clickable card afterwards.
export function cancelDanglingConfirmationMessages(
  setMessages: SetMessagesFn,
  reason: string,
  // Every card shown by startSequentialCommandConfirmations first calls
  // markConfirmationPending, which is only ever undone by the card's own
  // onApprove/onSkip/onAlwaysAllow closures calling markResolvedFromKeys.
  // Those closures never fire for a card cancelled here, so without this
  // callback the pending-confirmation registry keeps a stale entry forever
  // and filterUnseenConfirmations silently dedupes away a later identical
  // command/tool call, never showing another approval card for it. Pass
  // the registry's markResolved (or an equivalent keyed on the raw
  // confirmation object) so cancelled cards get the same cleanup their
  // normal resolution path would have done.
  markConfirmationResolved?: (confirmation: AnyRecord) => void,
): void {
  setMessages((prev: AnyRecord[]) =>
    prev.map((msg: AnyRecord) => {
      const isPendingCard =
        msg.type === "command_confirmation" &&
        (typeof msg.onApprove === "function" || typeof msg.onSkip === "function");
      const isRunningCommand =
        msg.type !== "command_confirmation" &&
        typeof msg.command === "string" &&
        msg.command.trim().length > 0 &&
        (msg.isLoading === true || msg.isStreaming === true) &&
        msg.isComplete !== true;

      if (!isPendingCard && !isRunningCommand) {
        return msg;
      }

      if (isPendingCard && typeof markConfirmationResolved === "function") {
        // Question-mode confirmations never went through
        // markConfirmationPending in the first place (no confirmationData),
        // so this is a harmless no-op for them; command confirmations carry
        // the original raw confirmation object here so the exact same
        // dedupe keys markConfirmationPending computed can be resolved.
        markConfirmationResolved(msg.confirmationData ?? msg);
      }

      return {
        ...msg,
        type: undefined,
        confirmationMode: undefined,
        onApprove: undefined,
        onSkip: undefined,
        onAlwaysAllow: undefined,
        message: reason,
        isLoading: false,
        isStreaming: false,
        isComplete: true,
      };
    }),
  );
}

const isPendingConfirmationToolResult = (toolResult: AnyRecord): boolean => {
  const directStatus =
    typeof toolResult?.status === "string" ? toolResult.status.toLowerCase() : "";
  const resultPayload =
    toolResult?.result && typeof toolResult.result === "object"
      ? (toolResult.result as AnyRecord).value &&
        typeof (toolResult.result as AnyRecord).value === "object"
        ? ((toolResult.result as AnyRecord).value as AnyRecord)
        : (toolResult.result as AnyRecord)
      : null;
  const nestedStatus =
    typeof resultPayload?.status === "string" ? resultPayload.status.toLowerCase() : "";

  return directStatus === "pending_confirmation" || nestedStatus === "pending_confirmation";
};

function clearAssistantPlaceholder(setMessages: SetMessagesFn, assistantMessageId: string) {
  setMessages((prev: AnyRecord[]) =>
    prev.reduce<AnyRecord[]>((next, candidate) => {
      if (candidate.id !== assistantMessageId || candidate.isUserSubmitted) {
        next.push(candidate);
        return next;
      }

      const messageText = typeof candidate.message === "string" ? candidate.message.trim() : "";
      // The suspended tool call is represented by the confirmation card itself,
      // so it must not count as progress worth keeping the placeholder for.
      const renderableToolResults = Array.isArray(candidate.toolResults)
        ? (candidate.toolResults as AnyRecord[]).filter(
            (toolResult) => !isPendingConfirmationToolResult(toolResult),
          )
        : [];
      const hasRenderableProgress =
        renderableToolResults.length > 0 ||
        [candidate.thoughtSteps, candidate.content].some(
          (value) => Array.isArray(value) && value.length > 0,
        );

      if (candidate.isLoading === true && messageText.length === 0 && !hasRenderableProgress) {
        return next;
      }

      // The turn stopped to wait for this confirmation and the continuation
      // renders in a fresh message, so anything kept here must stop showing
      // the active "Thinking…" streaming state.
      next.push(
        candidate.isLoading === true || candidate.isStreaming === true
          ? { ...candidate, isLoading: false, isStreaming: false }
          : candidate,
      );
      return next;
    }, []),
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
  chatSessionId,
  confirmationFlowActiveRef,
  invalidatedConfirmationFlowTokensRef,
  confirmationFlowExecutingRef,
  confirmationExecutionControllerRef,
  notifyConfirmationFlowChanged,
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
    notifyConfirmationFlowChanged,
  );

  const isFlowValid = () =>
    isConfirmationFlowValid(confirmationFlowActiveRef, invalidatedConfirmationFlowTokensRef, flowToken);

  const settleFlow = () =>
    endConfirmationFlowIfCurrent(
      confirmationFlowActiveRef,
      invalidatedConfirmationFlowTokensRef,
      confirmationExecutionControllerRef,
      flowToken,
      notifyConfirmationFlowChanged,
    );

  const finishExecutionWindow = () => {
    confirmationFlowExecutingRef.current = false;
    if (!isFlowValid()) {
      settleFlow();
    }
  };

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
        continuationGuard: isFlowValid,
        abortSignal: flowAbortController.signal,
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
      // React may not have committed the state update that removes an
      // invalidated card yet, so its old click handler can still fire briefly.
      // Re-check flow ownership before changing the card or launching work.
      if (!isFlowValid()) {
        return;
      }

      // setConfirmationRunningMessage (which clears this card's type/handlers
      // so activeCommandConfirmation's scan can't re-find it) and the
      // executing-window flag below both need to run before anything that
      // could throw, so a localStorage quota/security exception from saving
      // an "Always Allow" rule can't leave the composer permanently blocked
      // with a still-clickable but already-committed-to card. The rule save
      // is therefore inside this same try/finally as the execution itself,
      // rather than running unguarded beforehand.
      setConfirmationRunningMessage(setMessages, confirmationId, confirmation.command);

      // Marks the window during which a command is genuinely
      // executing/awaiting output, so invalidateActiveConfirmationFlow knows
      // it must leave the send guard in place until this settles rather than
      // clearing it immediately.
      confirmationFlowExecutingRef.current = true;

      let savedRule: { ruleKey: string; strategy: "exact" | "narrow" } | undefined;

      try {
        if (saveRuleFirst) {
          try {
            savedRule = saveTerminalAutoApproveRule(confirmation.command);
          } catch (saveError: unknown) {
            console.error("❌ Failed to save always-allow rule:", saveError);
            // Fall through to still execute the approved command — only the
            // rule persistence failed, not the approval itself.
          }
        }

        const execData = await executeCommandConfirmation({
          confirmation,
          terminalRef,
          onOpenTerminal,
          abortSignal: flowAbortController.signal,
          chatSessionId,
        });

        resolvedConfirmationResults.push({
          tool: confirmation.toolName,
          name: confirmation.toolName,
          args: confirmation.toolArgs,
          status: isCommandExecutionFailure(execData.result) ? "failed" : "completed",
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
        markResolvedFromKeys(sourceConfirmationKeys);
        try {
          // Keep the busy flag set through queueNext: for the final card this
          // includes the async continuation send, so a session transition
          // cannot release the guard before that continuation has registered
          // and settled. If another approval card is queued, queueNext returns
          // synchronously after displaying it and the flag becomes false,
          // allowing that merely-pending card to be invalidated immediately.
          await queueNext();
        } finally {
          finishExecutionWindow();
        }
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
          if (!isFlowValid()) {
            return;
          }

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
          confirmationFlowExecutingRef.current = true;
          try {
            await queueNext();
          } finally {
            finishExecutionWindow();
          }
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
