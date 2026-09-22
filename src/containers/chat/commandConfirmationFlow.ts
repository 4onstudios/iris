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
};

// Monotonically increasing seed used to mint unique flow tokens. Kept at
// module scope (rather than threaded through as a ref) since uniqueness,
// not per-component isolation, is all that's required here.
let confirmationFlowTokenSeed = 0;

function beginConfirmationFlow(
  confirmationFlowActiveRef: MutableRefObject<number>,
): number {
  confirmationFlowTokenSeed += 1;
  const token = confirmationFlowTokenSeed;
  confirmationFlowActiveRef.current = token;
  return token;
}

function isConfirmationFlowCurrent(
  confirmationFlowActiveRef: MutableRefObject<number>,
  token: number,
): boolean {
  return confirmationFlowActiveRef.current === token;
}

// Only clears the guard if it still belongs to this flow. If the guard was
// already reassigned to a newer flow (or invalidated by force-end/session
// switch), leave it untouched so this stale flow can't clobber it.
function endConfirmationFlowIfCurrent(
  confirmationFlowActiveRef: MutableRefObject<number>,
  token: number,
): void {
  if (confirmationFlowActiveRef.current === token) {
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
}: StartSequentialCommandConfirmationsArgs): { success: true; requiresConfirmation: true } {
  const resolvedConfirmationResults: ChatToolResult[] = [];

  // Set as soon as the first card is queued for display and only cleared
  // once the whole chain (including the post-confirmation continuation
  // send) has settled, so a new turn can never overlap with an
  // approved-but-still-executing (or still-continuing) command. The token
  // identifies this specific flow so it can detect being superseded or
  // invalidated (force-end, session switch) instead of blindly clobbering
  // whatever the guard holds by the time this chain settles.
  const flowToken = beginConfirmationFlow(confirmationFlowActiveRef);

  const resumeAfterConfirmations = async () => {
    try {
      if (resolvedConfirmationResults.length === 0) {
        return;
      }

      // If this flow was invalidated (force-ended, or the session was
      // switched/deleted/created) while the approved command was still
      // executing, abandon the continuation instead of starting a new
      // turn that could overlap with whatever runs next.
      if (!isConfirmationFlowCurrent(confirmationFlowActiveRef, flowToken)) {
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
      endConfirmationFlowIfCurrent(confirmationFlowActiveRef, flowToken);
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
      if (!isConfirmationFlowCurrent(confirmationFlowActiveRef, flowToken)) {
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

      try {
        const execData = await executeCommandConfirmation({
          confirmation,
          terminalRef,
          onOpenTerminal,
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
        if (!isConfirmationFlowCurrent(confirmationFlowActiveRef, flowToken)) {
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
        if (isConfirmationFlowCurrent(confirmationFlowActiveRef, flowToken)) {
          setConfirmationFailedMessage(
            setMessages,
            confirmationId,
            String(err.message || "Command execution failed"),
          );
        }
      } finally {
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
          if (isConfirmationFlowCurrent(confirmationFlowActiveRef, flowToken)) {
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
