import { CompletionTracker } from "./utils/contextStore";
import type {
  ChatConversationParams,
  ChatConversationResult,
} from "./chat/types";
import {
  buildConversationFromMessages,
  appendToolResultsToConversation,
  appendUserMessage,
  extractToolResults,
  isNewQuestionInput,
} from "./chat/conversationBuilder";
import {
  buildQuestionKnowledgeGraphContext,
  isToolResultsContinuationMessage,
} from "./chat/knowledgeContext";
import { ensureModelRuntimeReady, requestChatCompletion } from "./chat/requestClient";
import { eventBus, Events } from "../library/eventBus";
import { buildTerminalContextAttachment } from "./chat/terminalContext";

export const handleAIConversationWithTools = async (
  params: ChatConversationParams,
): Promise<ChatConversationResult> => {
  const {
    initialMessage,
    modelId,
    filesInContext,
    workspaceRoot,
    workspaceStructure,
    abortSignal,
    newMessages,
    incomingToolResults,
    streamHandlers,
    terminalContext,
  } = params;

  console.group("🤖 AI Conversation with Tool Execution");

  const runtimeCheck = await ensureModelRuntimeReady(modelId);
  if (!runtimeCheck.ok) {
    console.warn("⚠️ Model runtime preflight failed");
    console.groupEnd();
    return {
      success: false,
      error:
        "error" in runtimeCheck
          ? runtimeCheck.error
          : "Failed to validate model runtime.",
    };
  }

  const completionTracker = new CompletionTracker(10);

  const { conversationMessages, previousWasWaitingForInput } =
    buildConversationFromMessages(newMessages);

  const isNewQuestion = isNewQuestionInput(initialMessage);
  const treatAsFreshQuestion = isNewQuestion || !previousWasWaitingForInput;
  if (isNewQuestion) {
    console.log("🆕 Detected new question");
  }

  appendUserMessage(conversationMessages, initialMessage);

  if (Array.isArray(incomingToolResults) && incomingToolResults.length > 0) {
    appendToolResultsToConversation(conversationMessages, incomingToolResults);
  }

  let lastAIResponse = "";
  let iterationCount = 0;
  const maxIterations = 10;

  while (iterationCount < maxIterations) {
    iterationCount += 1;
    completionTracker.incrementIteration();

    const forceCheck = completionTracker.shouldForceCompletion();
    if (forceCheck.shouldForce) {
      const report = completionTracker.generateReport();
      console.groupEnd();
      return {
        success: true,
        response:
          lastAIResponse ||
          `Task incomplete: ${forceCheck.message}\n\n${report}`,
        conversationHistory: conversationMessages,
        forcedCompletion: true,
        completionReason: forceCheck.reason,
        completionReport: report,
      };
    }

    const latestMessage = conversationMessages[conversationMessages.length - 1];
    const currentQuestion = latestMessage?.content || "";
    const currentMessageIsToolResultsContinuation =
      isToolResultsContinuationMessage(latestMessage);

    const relatedFilePaths = (filesInContext || [])
      .map((file) => (typeof file?.path === "string" ? file.path : ""))
      .filter((filePath) => filePath.length > 0);
    const uniqueRelatedFilePaths = Array.from(new Set(relatedFilePaths));

    const questionKnowledgeContext = currentMessageIsToolResultsContinuation
      ? []
      : buildQuestionKnowledgeGraphContext({
          question: currentQuestion,
          relatedFiles: uniqueRelatedFilePaths,
        });

    if (questionKnowledgeContext.length > 0) {
      eventBus.emit(Events.CONTEXT_QUERY, {
        type: "question",
        id: currentQuestion,
        relatedFiles: uniqueRelatedFilePaths,
        maxTokens: 1500,
      });
    }

    const terminalContextAttachment = terminalContext
      ? buildTerminalContextAttachment(terminalContext)
      : null;

    const responseData = await requestChatCompletion({
      message: currentQuestion,
      conversationHistory: conversationMessages,
      modelId,
      filesInContext,
      workspaceRoot,
      workspaceStructure,
      contextSummary: questionKnowledgeContext,
      terminalContext: terminalContextAttachment,
      abortSignal,
      streamHandlers,
    });

    if (!responseData?.success) {
      completionTracker.recordError();
      console.groupEnd();
      return {
        success: false,
        error: responseData?.error || "Unknown error",
      };
    }

    if (responseData.requiresConfirmation === true) {
      console.groupEnd();
      return {
        success: true,
        ...responseData,
      };
    }

    const pendingFromExecutedTools = Array.isArray(responseData.executedToolResults)
      ? responseData.executedToolResults.filter((toolResult: any) => {
          const directStatus =
            typeof toolResult?.status === "string"
              ? toolResult.status.toLowerCase()
              : "";
          const resultPayload =
            toolResult?.result && typeof toolResult.result === "object"
              ? toolResult.result.value && typeof toolResult.result.value === "object"
                ? toolResult.result.value
                : toolResult.result
              : null;
          const nestedStatus =
            typeof resultPayload?.status === "string"
              ? resultPayload.status.toLowerCase()
              : "";

          return (
            directStatus === "pending_confirmation" ||
            nestedStatus === "pending_confirmation"
          );
        })
      : [];

    if (pendingFromExecutedTools.length > 0) {
      const pendingConfirmations = pendingFromExecutedTools
        .map((toolResult: any) => {
          const resultPayload =
            toolResult?.result && typeof toolResult.result === "object"
              ? toolResult.result.value && typeof toolResult.result.value === "object"
                ? toolResult.result.value
                : toolResult.result
              : {};

          return {
            confirmationId:
              typeof resultPayload.confirmationId === "string"
                ? resultPayload.confirmationId
                : undefined,
            command:
              typeof resultPayload.command === "string"
                ? resultPayload.command
                : undefined,
            action:
              typeof resultPayload.action === "string"
                ? resultPayload.action
                : undefined,
            target:
              typeof resultPayload.target === "string"
                ? resultPayload.target
                : undefined,
            toolName:
              typeof toolResult?.name === "string" && toolResult.name.length > 0
                ? toolResult.name
                : "executeCommand",
            toolArgs:
              toolResult?.args && typeof toolResult.args === "object"
                ? toolResult.args
                : {},
          };
        })
        .filter((confirmation: any) =>
          typeof confirmation.command === "string" &&
          confirmation.command.trim().length > 0,
        );

      if (pendingConfirmations.length > 0) {
        console.groupEnd();
        return {
          success: true,
          ...responseData,
          requiresConfirmation: true,
          pendingConfirmations,
        };
      }
    }

    if (typeof responseData.response === "string" && responseData.response.trim().length > 0) {
      lastAIResponse = responseData.response;
    }

    const toolCalls = Array.isArray(responseData.toolCalls)
      ? responseData.toolCalls
      : [];

    if (toolCalls.length === 0) {
      completionTracker.completeTask("Conversation completed successfully");
      conversationMessages.push({
        role: "assistant",
        content: responseData.response || "",
        toolCalls: [],
      });

      console.groupEnd();
      return {
        success: true,
        ...responseData,
        response: responseData.response || lastAIResponse,
        conversationHistory: conversationMessages,
        toolResults:
          Array.isArray(responseData.toolResults) && responseData.toolResults.length > 0
            ? responseData.toolResults
            : extractToolResults(conversationMessages),
      };
    }

    if (!treatAsFreshQuestion) {
      conversationMessages.push({
        role: "assistant",
        content: responseData.response || "",
        toolCalls: [],
      });

      console.groupEnd();
      return {
        success: true,
        ...responseData,
        waitingForUserInput: true,
        response:
          responseData.response ||
          "I found the files. Please clarify what you want me to do next.",
        conversationHistory: conversationMessages,
        toolResults: extractToolResults(conversationMessages),
      };
    }

    // For now, preserve existing UX by returning after server executes tools.
    // Tool execution orchestration remains backend-driven in this phase.
    conversationMessages.push({
      role: "assistant",
      content: responseData.response || "",
      toolCalls,
    });

    if (Array.isArray(responseData.executedToolResults) && responseData.executedToolResults.length > 0) {
      appendToolResultsToConversation(
        conversationMessages,
        responseData.executedToolResults,
      );
      continue;
    }

    console.groupEnd();
    return {
      success: true,
      ...responseData,
      response: responseData.response || lastAIResponse,
      conversationHistory: conversationMessages,
      toolResults: extractToolResults(conversationMessages),
    };
  }

  console.groupEnd();
  return {
    success: true,
    response: lastAIResponse,
    conversationHistory: [],
  };
};
