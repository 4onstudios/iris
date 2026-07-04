import type { Dispatch, SetStateAction } from "react";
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
  setMessages: SetMessagesFn;
  onSendMessage: OnSendMessageFn;
  markConfirmationPending: (confirmation: AnyRecord) => string[];
  markResolvedFromKeys: (keys: string[]) => void;
  saveTerminalAutoApproveRule: SaveAutoApproveRuleFn;
  executeCommandConfirmation: ExecuteCommandConfirmationFn;
  terminalRef?: any;
  onOpenTerminal?: () => void;
};

function setConfirmationRunningMessage(
  setMessages: SetMessagesFn,
  confirmationId: string,
  command: string,
  savedRule?: { ruleKey: string; strategy: "exact" | "narrow" },
) {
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
            message: `Running command: \`${command}\`${
              savedRule
                ? `\n\n${
                    savedRule.strategy === "narrow"
                      ? `Auto-approve rule saved: \`${savedRule.ruleKey}\``
                      : "Auto-approve rule saved."
                  }`
                : ""
            }`,
            isLoading: true,
            isStreaming: false,
            isComplete: false,
          }
        : msg,
    ),
  );
}

function extractCommandOutput(execResult: AnyRecord): string {
  const candidates = [
    execResult?.output,
    execResult?.content,
    execResult?.text,
    execResult?.stdout,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return "";
}

function setConfirmationCompletedMessage(
  setMessages: SetMessagesFn,
  confirmationId: string,
  confirmation: AnyRecord,
  execResult: AnyRecord,
  savedRule?: { ruleKey: string; strategy: "exact" | "narrow" },
) {
  const exitCode = execResult?.exitCode;
  const output = extractCommandOutput(execResult);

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
            }${output ? `\n\n**Output:**\n\`\`\`\n${output}\n\`\`\`` : ""}`,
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

function clearTrailingAssistantPlaceholders(setMessages: SetMessagesFn) {
  setMessages((prev: AnyRecord[]) => {
    const next = [...prev];
    for (let i = next.length - 1; i >= 0; i -= 1) {
      const candidate = next[i];
      const messageText = typeof candidate.message === "string" ? candidate.message.trim() : "";
      const isEmptyAssistantPlaceholder =
        !candidate.isUserSubmitted &&
        candidate.isLoading === true &&
        candidate.isStreaming !== true &&
        messageText.length === 0;

      if (isEmptyAssistantPlaceholder) {
        next.splice(i, 1);
      }

      if (!isEmptyAssistantPlaceholder) {
        break;
      }
    }
    return next;
  });
}

export function startSequentialCommandConfirmations({
  confirmationsToHandle,
  setMessages,
  onSendMessage,
  markConfirmationPending,
  markResolvedFromKeys,
  saveTerminalAutoApproveRule,
  executeCommandConfirmation,
  terminalRef,
  onOpenTerminal,
}: StartSequentialCommandConfirmationsArgs): { success: true; requiresConfirmation: true } {
  const resolvedConfirmationResults: ChatToolResult[] = [];

  const resumeAfterConfirmations = async (_continuationMessageId?: string) => {
    if (resolvedConfirmationResults.length === 0) {
      return;
    }

    await onSendMessage("", true, {
      preserveLastMessage: true,
      toolResults: resolvedConfirmationResults,
    });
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

    const queueNext = async (continuationMessageId?: string) => {
      const nextIndex = index + 1;
      if (nextIndex < confirmationsToHandle.length) {
        showConfirmationAtIndex(nextIndex);
        return;
      }

      await resumeAfterConfirmations(continuationMessageId);
    };

    const runApprovedConfirmation = async (saveRuleFirst: boolean) => {
      const savedRule = saveRuleFirst
        ? saveTerminalAutoApproveRule(confirmation.command)
        : undefined;

      setConfirmationRunningMessage(setMessages, confirmationId, confirmation.command, savedRule);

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

        setConfirmationFailedMessage(
          setMessages,
          confirmationId,
          String(err.message || "Command execution failed"),
        );
      } finally {
        markResolvedFromKeys(sourceConfirmationKeys);
        await queueNext(confirmationId);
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
        onSkip: () => {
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

          setConfirmationSkippedMessage(setMessages, confirmationId);
          void queueNext(confirmationId);
        },
        isUserSubmitted: false,
        isComplete: true,
      },
    ]);
  };

  clearTrailingAssistantPlaceholders(setMessages);
  showConfirmationAtIndex(0);

  return { success: true, requiresConfirmation: true };
}
