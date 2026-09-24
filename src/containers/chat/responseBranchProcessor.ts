import type { AnyRecord, ChatToolResult } from "./core";

export type PendingKeepUndoResumeState = {
  active: boolean;
  requestId: string;
  pendingToolResults: ChatToolResult[];
  shouldWaitForNavigation: boolean;
};

export type SuspensionBranchResult = {
  success: true;
  response: string;
  conversationHistory: AnyRecord[];
  usage?: AnyRecord;
  waitingForUserInput: boolean;
  isMaxStepsPrompt: boolean;
  toolResults: ChatToolResult[];
  suspendedTools?: AnyRecord[];
  deferredKeepUndoResume?: boolean;
  pendingKeepUndoResumeState?: PendingKeepUndoResumeState;
};

const getSuspensionPrompt = (firstSuspension: AnyRecord, aiResponse: string): string => {
  const suspendPayload =
    firstSuspension.suspendPayload && typeof firstSuspension.suspendPayload === "object"
      ? firstSuspension.suspendPayload
      : {};

  const fallbackPrompt =
    firstSuspension.name === "submit_plan"
      ? "A plan needs your approval. Reply with approved/rejected and optional feedback."
      : "I need your input before continuing.";

  const suspensionPrompt =
    typeof suspendPayload.question === "string" && suspendPayload.question.trim().length > 0
      ? suspendPayload.question
      : typeof suspendPayload.prompt === "string" && suspendPayload.prompt.trim().length > 0
        ? suspendPayload.prompt
        : typeof suspendPayload.title === "string" && suspendPayload.title.trim().length > 0
          ? `${suspendPayload.title}${
              typeof suspendPayload.plan === "string" && suspendPayload.plan.trim().length > 0
                ? `\n\n${suspendPayload.plan}`
                : ""
            }`
          : fallbackPrompt;

  return typeof aiResponse === "string" && aiResponse.trim().length > 0
    ? aiResponse
    : suspensionPrompt;
};

export const buildSuspensionBranchResult = ({
  aiResponse,
  suspendedTools,
  conversationHistory,
  allExecutedToolResults,
  usage,
  requestId,
  isKeepUndoSuspension,
  shouldWaitForNavigation,
}: {
  aiResponse: string;
  suspendedTools: AnyRecord[];
  conversationHistory: AnyRecord[];
  allExecutedToolResults: ChatToolResult[];
  usage?: AnyRecord;
  requestId: string;
  isKeepUndoSuspension: boolean;
  shouldWaitForNavigation: boolean;
}): SuspensionBranchResult => {
  const firstSuspension = suspendedTools[0] || {};
  const finalSuspensionResponse = getSuspensionPrompt(firstSuspension, aiResponse);

  if (isKeepUndoSuspension) {
    return {
      success: true,
      response: finalSuspensionResponse,
      conversationHistory,
      usage,
      waitingForUserInput: false,
      isMaxStepsPrompt: false,
      suspendedTools,
      toolResults: allExecutedToolResults,
      deferredKeepUndoResume: true,
      pendingKeepUndoResumeState: {
        active: true,
        requestId,
        pendingToolResults: allExecutedToolResults,
        shouldWaitForNavigation,
      },
    };
  }

  conversationHistory.push({
    role: "assistant",
    content: finalSuspensionResponse,
    toolCalls: [],
  });

  return {
    success: true,
    response: finalSuspensionResponse,
    conversationHistory,
    usage,
    waitingForUserInput: true,
    isMaxStepsPrompt: true,
    suspendedTools,
    toolResults: allExecutedToolResults,
  };
};

export const buildMaxStepsBranchResult = ({
  aiResponse,
  conversationHistory,
  allExecutedToolResults,
  usage,
}: {
  aiResponse: string;
  conversationHistory: AnyRecord[];
  allExecutedToolResults: ChatToolResult[];
  usage?: AnyRecord;
}): SuspensionBranchResult => {
  const continueMessage =
    "🤖 **The agent has been working on this task for a while**\n\nI've made good progress, but I hit the step limit before finishing everything. If you want me to keep working, reply `yes` and I'll continue in a new turn from the current context. I may need to re-check or re-run some steps rather than resume the exact pending tool calls.\n\n*Reply 'yes' to keep going, or 'no' to stop here.*";

  return {
    success: true,
    response:
      aiResponse && aiResponse.trim().length > 0
        ? `${aiResponse}\n\n${continueMessage}`
        : continueMessage,
    usage,
    waitingForUserInput: true,
    isMaxStepsPrompt: true,
    conversationHistory,
    toolResults: allExecutedToolResults,
  };
};
