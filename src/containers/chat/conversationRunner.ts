import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { ContextStore, CompletionTracker } from "../../agent/utils/contextStore";
import { agentManagesModel } from "../../agent/acpAgentConfig";
import { eventBus, Events } from "../../library/eventBus";
import {
  agentHeaders,
  initDesktopConnection,
  refreshDesktopConnection,
  resolveApiUrl,
} from "../../library/agentApi";
import { getStoredMcpServersForApi } from "../../library/mcpSettings";
import { knowledgeGraph } from "../../library/knowledgeGraph";
import { isTauri } from "../../library/tauri";
import { getModelContextWindow } from "../../components/ModelSelector";
import {
  buildTerminalContextAttachment,
  type TerminalContext,
} from "../../terminal/context";
import { isAbsoluteWorkspacePath } from "../../components/fileExplorer";
import {
  getStoredTerminalAutoApproveRules,
  saveTerminalAutoApproveRule,
} from "../../terminal/autoApproveSettings";
import { getStoredApiKeys } from "../../library/localRuntime";
import { orchestrateAgentSseStream } from "./streamOrchestrator";
import { accumulateContextFromToolResults } from "./contextAccumulator";
import { extractToolResultsFromConversation } from "./conversationHelpers";
import {
  isAssistantAskingForChoice,
  shouldOverrideEmptyToolResponseToClarification,
  shouldRetryEmptyPostToolResponse,
  shouldTreatUserRequestAsAction,
} from "./conversationDecisions";
import {
  extractPendingConfirmationsFromExecutedTools,
  getSuccessfulWorkspaceMutations,
  normalizeAgentResponsePayload,
  normalizeAndDedupeToolResults,
} from "./finalResultProcessor";
import {
  mergeToolResultsIntoLastAssistantMessage,
  patchAssistantMessage,
} from "./messageState";
import {
  buildSuspensionBranchResult,
} from "./responseBranchProcessor";
import { shouldWaitForKeepUndoNavigation } from "./keepUndoResume";
import type { AnyRecord, ChatToolResult } from "./core";
import { isCommandExecutionFailure, startSequentialCommandConfirmations } from "./commandConfirmationFlow";
import type { PendingKeepUndoResumeState } from "./editLifecycleActions";

const isDevelopment = process.env.NODE_ENV !== "production";

const KG_CONTEXT_COMPRESSION_TRIGGER_RATIO = 0.72;
const KG_CONTEXT_COMPRESSION_TARGET_RATIO = 0.58;
const KG_CONTEXT_COMPRESSION_MIN_FILE_TOKENS = 600;
const KG_CONTEXT_COMPRESSION_SUMMARY_LIMIT = 4;
const CONVERSATION_COMPRESSION_TRIGGER_RATIO = 0.9;
const MIN_RECENT_CONVERSATION_MESSAGES = 4;
const DESKTOP_CHAT_RETRY_DELAY_MS = 300;
const MAX_STREAM_RECOVERY_CONTINUATIONS = 1;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const shouldRetryDesktopChatStatus = (status: number): boolean =>
  status === 401 || status === 403 || status === 408 || status === 429 || status === 502 || status === 503 || status === 504;

const shouldRetryDesktopChatError = (error: unknown): boolean => {
  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /failed to fetch|networkerror|network request failed|econnrefused|ecconnreset|socket|timeout/i.test(
    message,
  );
};

const normalizeMutationPathForWorkspace = (
  path: string | null,
  workspaceRoot: string | null,
): string | null => {
  if (typeof path !== "string") {
    return null;
  }

  const trimmedPath = path.trim();
  if (!trimmedPath) {
    return null;
  }

  if (isAbsoluteWorkspacePath(trimmedPath) || !workspaceRoot) {
    return trimmedPath;
  }

  const normalizedRoot = workspaceRoot.replace(/[\\/]+$/, "");
  const relativePath = trimmedPath.replace(/^\.\//, "").replace(/^\//, "");
  return `${normalizedRoot}/${relativePath}`;
};

const emitWorkspaceMutations = (
  mutations: Array<{ tool: string; path: string | null }>,
  workspaceRoot: string | null,
) => {
  for (const mutation of mutations) {
    eventBus.emit(Events.WORKSPACE_FILES_CHANGED, {
      ...mutation,
      path: normalizeMutationPathForWorkspace(mutation.path, workspaceRoot),
    });
  }
};

const parseContextWindowTokens = (label: string): number => {
  const normalized = (label || "").trim().toUpperCase();
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*([KM]?)$/);
  if (!match) {
    return 0;
  }

  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }

  const suffix = match[2];
  if (suffix === "M") {
    return Math.round(value * 1_000_000);
  }
  if (suffix === "K") {
    return Math.round(value * 1_000);
  }
  return Math.round(value);
};

const estimateConversationTokens = (messages: AnyRecord[]): number => {
  let chars = 0;

  for (const message of messages || []) {
    const content = typeof message?.content === "string" ? message.content : "";
    chars += content.length;
  }

  return Math.ceil(chars / 4);
};

const estimateFileTokens = (file: AnyRecord): number => {
  const content = typeof file?.content === "string" ? file.content : "";
  const imageDataUrl =
    typeof file?.imageDataUrl === "string" ? file.imageDataUrl : "";
  const previewUrl =
    typeof file?.previewUrl === "string" ? file.previewUrl : "";
  return Math.ceil(Math.max(content.length, imageDataUrl.length, previewUrl.length) / 4);
};

const compressConversationHistory = ({
  conversationMessages,
  filesInContext,
  modelId,
}: {
  conversationMessages: AnyRecord[];
  filesInContext: AnyRecord[];
  modelId: string;
}): AnyRecord[] => {
  const contextWindowTokens = parseContextWindowTokens(getModelContextWindow(modelId));
  if (!contextWindowTokens) {
    return conversationMessages;
  }

  const fileTokens = filesInContext.reduce(
    (total, file) => total + estimateFileTokens(file),
    0,
  );
  const conversationTokens = estimateConversationTokens(conversationMessages);
  if ((conversationTokens + fileTokens) / contextWindowTokens < CONVERSATION_COMPRESSION_TRIGGER_RATIO) {
    return conversationMessages;
  }

  const conversationBudget = Math.max(
    0,
    Math.floor(contextWindowTokens * KG_CONTEXT_COMPRESSION_TARGET_RATIO) - fileTokens,
  );
  if (conversationBudget <= 0) {
    return [];
  }

  const recentMessages: AnyRecord[] = [];
  let retainedTokens = 0;

  for (let index = conversationMessages.length - 1; index >= 0; index -= 1) {
    const message = conversationMessages[index];
    const messageTokens = estimateConversationTokens([message]);
    if (
      recentMessages.length >= MIN_RECENT_CONVERSATION_MESSAGES &&
      retainedTokens + messageTokens > conversationBudget
    ) {
      break;
    }
    recentMessages.unshift(message);
    retainedTokens += messageTokens;
  }

  return recentMessages;
};

const buildKnowledgeGraphFileSummary = (filePath: string): { id: string; preview: string } | null => {
  const fileNode = knowledgeGraph.nodes.get(filePath);
  if (!fileNode) {
    return null;
  }

  const relatedNodes = Array.from(knowledgeGraph.nodes.values()).filter(
    (node) => node.metadata?.filePath === filePath,
  );

  const componentNames = relatedNodes
    .filter((node) => node.type !== "import")
    .map((node) => String(node.metadata?.name || node.id.split(":").pop() || ""))
    .filter((name) => name.length > 0)
    .slice(0, KG_CONTEXT_COMPRESSION_SUMMARY_LIMIT);

  const importNames = relatedNodes
    .filter((node) => node.type === "import")
    .map((node) => String(node.metadata?.name || node.id.split(":").pop() || ""))
    .filter((name) => name.length > 0)
    .slice(0, KG_CONTEXT_COMPRESSION_SUMMARY_LIMIT);

  const preview = [
    `file=${String(fileNode.metadata?.name || filePath.split("/").pop() || filePath)}`,
    `language=${String(fileNode.metadata?.language || "unknown")}`,
    `tokens=${fileNode.tokenCount}`,
    `components=${componentNames.join(", ") || "none"}`,
    `imports=${importNames.join(", ") || "none"}`,
  ].join(" | ");

  return {
    id: `knowledge_graph_file:${filePath}`,
    preview,
  };
};

const compressFilesWithKnowledgeGraph = ({
  filesInContext,
  conversationMessages,
  modelId,
  currentFilePath,
}: {
  filesInContext: AnyRecord[];
  conversationMessages: AnyRecord[];
  modelId: string;
  currentFilePath?: string;
}): {
  filesInContext: AnyRecord[];
  contextSummaryEntries: Array<{ id: string; preview: string }>;
} => {
  const contextWindowTokens = parseContextWindowTokens(getModelContextWindow(modelId));
  if (!contextWindowTokens) {
    return { filesInContext, contextSummaryEntries: [] };
  }

  const conversationTokens = estimateConversationTokens(conversationMessages);
  const fileTokens = filesInContext.reduce((sum, file) => sum + estimateFileTokens(file), 0);
  let totalEstimatedTokens = conversationTokens + fileTokens;

  if (totalEstimatedTokens / contextWindowTokens < KG_CONTEXT_COMPRESSION_TRIGGER_RATIO) {
    return { filesInContext, contextSummaryEntries: [] };
  }

  const targetTokens = Math.floor(contextWindowTokens * KG_CONTEXT_COMPRESSION_TARGET_RATIO);
  const compressedFiles = [...filesInContext];
  const contextSummaryEntries: Array<{ id: string; preview: string }> = [];

  const candidates = compressedFiles
    .map((file, index) => ({ file, index, tokens: estimateFileTokens(file) }))
    .filter(({ file, tokens }) => {
      const filePath = typeof file?.path === "string" ? file.path : "";
      return (
        typeof file?.content === "string" &&
        file.content.length > 0 &&
        filePath.length > 0 &&
        filePath !== currentFilePath &&
        tokens >= KG_CONTEXT_COMPRESSION_MIN_FILE_TOKENS
      );
    })
    .sort((a, b) => b.tokens - a.tokens);

  for (const candidate of candidates) {
    if (totalEstimatedTokens <= targetTokens) {
      break;
    }

    const filePath = String(candidate.file.path || "");
    const summary = buildKnowledgeGraphFileSummary(filePath);
    if (!summary) {
      continue;
    }

    compressedFiles[candidate.index] = {
      ...candidate.file,
      content: null,
      skippedReason: "compressed_by_knowledge_graph",
      compressedByKnowledgeGraph: true,
    };
    contextSummaryEntries.push(summary);
    totalEstimatedTokens -= candidate.tokens;
  }

  return {
    filesInContext: compressedFiles,
    contextSummaryEntries,
  };
};

const compactContextPayloads = ({
  filesInContext,
  conversationMessages,
  modelId,
  currentFilePath,
  contextSummaryEntries,
}: {
  filesInContext: AnyRecord[];
  conversationMessages: AnyRecord[];
  modelId: string;
  currentFilePath?: string;
  contextSummaryEntries: Array<{ id: string; preview: string }>;
}): {
  filesInContext: AnyRecord[];
  contextSummaryEntries: Array<{ id: string; preview: string }>;
} => {
  const contextWindowTokens = parseContextWindowTokens(getModelContextWindow(modelId));
  if (!contextWindowTokens) {
    return { filesInContext, contextSummaryEntries };
  }

  const targetTokens = Math.floor(contextWindowTokens * KG_CONTEXT_COMPRESSION_TARGET_RATIO);
  let totalEstimatedTokens =
    estimateConversationTokens(conversationMessages) +
    filesInContext.reduce((sum, file) => sum + estimateFileTokens(file), 0);

  if (totalEstimatedTokens <= targetTokens) {
    return { filesInContext, contextSummaryEntries };
  }

  const compactedFiles = [...filesInContext];
  const summaries = [...contextSummaryEntries];
  const allCandidates = compactedFiles
    .map((file, index) => ({ file, index, tokens: estimateFileTokens(file) }))
    .filter(({ file, tokens }) => {
      const filePath = typeof file?.path === "string" ? file.path : "";
      return tokens > 0 && filePath.length > 0;
    })
    .sort((a, b) => b.tokens - a.tokens);

  // Preserve active editing context when possible, but allow it as a final
  // budget safety valve if no other compaction can bring payload under target.
  const candidates = [
    ...allCandidates.filter(({ file }) => file.path !== currentFilePath),
    ...allCandidates.filter(({ file }) => file.path === currentFilePath),
  ];

  for (const candidate of candidates) {
    if (totalEstimatedTokens <= targetTokens) {
      break;
    }

    const filePath = String(candidate.file.path ?? "");
    const fileName = String(candidate.file.name ?? filePath.split(/[\\/]/).pop() ?? filePath);
    const fileType = String(candidate.file.type ?? "unknown");
    compactedFiles[candidate.index] = {
      ...candidate.file,
      content: null,
      imageDataUrl: undefined,
      previewUrl: undefined,
      skippedReason: "compressed_to_preserve_context_budget",
      compressedToPreserveContextBudget: true,
    };
    summaries.push({
      id: `context_file:${filePath}`,
      preview: `file=${fileName} | type=${fileType} | payload=compressed to preserve context budget`,
    });
    totalEstimatedTokens -= candidate.tokens;
  }

  return { filesInContext: compactedFiles, contextSummaryEntries: summaries };
};

type RunConversationLoopParams<T extends AnyRecord> = {
  initialMessage: string;
  chatSessionId: string | null;
  modelId: string;
  agentId?: string;
  filesInContext: AnyRecord[];
  workspaceRoot: string | null;
  workspaceStructure: AnyRecord | null;
  abortSignal: AbortSignal;
  setMessages: Dispatch<SetStateAction<T[]>>;
  conversationMessages: AnyRecord[];
  previousWasWaitingForInput: boolean;
  terminalContext?: TerminalContext;
  currentFilePath?: string;
  buildQuestionKnowledgeContext: (args: {
    question: string;
    anchorId?: string;
    relatedFiles: string[];
  }) => Array<{ id: string; preview: string }>;
  enabledSkillIds?: string[];
  contextStore: ContextStore | null;
  completionTracker: CompletionTracker;
  onSendMessage: (
    message: string,
    isRegeneration?: boolean,
    options?: {
      preserveLastMessage?: boolean;
      continuationMessageId?: string;
      toolResults?: ChatToolResult[];
    },
  ) => Promise<unknown>;
  newMessages: T[];
  assistantMessageId: string;
  pendingKeepUndoResumeRef: MutableRefObject<PendingKeepUndoResumeState | null>;
  terminalRef?: any;
  onOpenTerminal?: () => void;
  approvalMode: "Default Approvals" | "Bypass Approvals" | "Autopilot (Preview)";
  executeCommandConfirmation: (args: {
    confirmation: AnyRecord;
    terminalRef?: any;
    onOpenTerminal?: () => void;
    abortSignal?: AbortSignal;
    chatSessionId?: string | null;
    onCommand?: (e: any) => void;
  }) => Promise<{ result: AnyRecord }>;
  filterUnseenConfirmations: (confirmations: AnyRecord[]) => AnyRecord[];
  markConfirmationPending: (confirmation: AnyRecord) => string[];
  markResolvedFromKeys: (keys: string[]) => void;
  clearPendingFromKeys: (keys: string[]) => void;
  // 0 when no confirmation flow is active; otherwise the token identifying
  // the currently active flow (see commandConfirmationFlow.ts).
  confirmationFlowActiveRef: MutableRefObject<number>;
  invalidatedConfirmationFlowTokensRef: MutableRefObject<Set<number>>;
  confirmationFlowExecutingRef: MutableRefObject<boolean>;
  confirmationExecutionControllerRef: MutableRefObject<AbortController | null>;
  notifyConfirmationFlowChanged: () => void;
};

export async function runConversationLoop<T extends AnyRecord>({
  initialMessage,
  chatSessionId,
  modelId,
  agentId,
  filesInContext,
  workspaceRoot,
  workspaceStructure,
  abortSignal,
  setMessages,
  conversationMessages,
  previousWasWaitingForInput,
  terminalContext,
  currentFilePath,
  buildQuestionKnowledgeContext,
  enabledSkillIds,
  contextStore,
  completionTracker,
  onSendMessage,
  newMessages,
  assistantMessageId,
  pendingKeepUndoResumeRef,
  terminalRef,
  onOpenTerminal,
  approvalMode,
  executeCommandConfirmation,
  filterUnseenConfirmations,
  markConfirmationPending,
  markResolvedFromKeys,
  clearPendingFromKeys,
  confirmationFlowActiveRef,
  invalidatedConfirmationFlowTokensRef,
  confirmationFlowExecutingRef,
  confirmationExecutionControllerRef,
  notifyConfirmationFlowChanged,
}: RunConversationLoopParams<T>): Promise<AnyRecord> {
  let continueLoop = true;
  let emptyPostToolResponseRetries = 0;
  let streamRecoveryContinuationAttempts = 0;
  let lastAIResponse = "";
  let latestUsage: AnyRecord | undefined;
  const allExecutedToolResults: ChatToolResult[] = [];
  let totalToolCallsUsed = 0;
  let activeRunId: string | null = null;
  let replayAfterSequenceCursor = 0;

  while (continueLoop) {
    const iterationStatus = completionTracker.incrementIteration();
    console.log(
      `\n🔄 Iteration ${iterationStatus.current}/${iterationStatus.max} (${iterationStatus.remaining} remaining)`,
    );

    const forceCheck = completionTracker.shouldForceCompletion();
    if (forceCheck.shouldForce) {
      console.warn(`⚠️ Force completion: ${forceCheck.reason}`);
      console.warn(forceCheck.message);

      const report = completionTracker.generateReport();
      console.groupEnd();

      return {
        success: true,
        response:
          lastAIResponse ||
          `Task incomplete: ${forceCheck.message}\n\n${report}`,
        conversationHistory: conversationMessages,
        usage: latestUsage,
        forcedCompletion: true,
        completionReason: forceCheck.reason,
        completionReport: report,
      };
    }

    console.log("📤 Sending request to /api/agent/chat");

    if (isDevelopment) {
      console.log("📋 Request payload:", {
        message: conversationMessages[conversationMessages.length - 1].content,
        conversationHistory: conversationMessages,
        modelId,
        filesInContext: filesInContext?.length || 0,
        workspaceRoot,
        isTauri: isTauri(),
      });
    } else {
      console.log("📋 Request metadata:", {
        messageLength:
          conversationMessages[conversationMessages.length - 1].content?.length,
        historyCount: conversationMessages.length,
        modelId,
        filesCount: filesInContext?.length || 0,
        isTauri: isTauri(),
      });
    }

    try {
      let contextSummary = null;
      if (contextStore && contextStore.size() > 0) {
        const allContexts = contextStore.getAllContexts();
        contextSummary = allContexts.map((ctx) => ({
          id: ctx.id,
          preview: ctx.content.substring(0, 200),
          timestamp: ctx.timestamp,
        }));
      }

      const currentQuestion = conversationMessages[conversationMessages.length - 1]?.content || "";
      const currentMessageIsToolResultsContinuation =
        conversationMessages[conversationMessages.length - 1]?.role === "user" &&
        conversationMessages[conversationMessages.length - 1]?.continuationType === "tool_results";
      const relatedFilePaths = (filesInContext || [])
        .map((file) => (typeof file?.path === "string" ? file.path : ""))
        .filter((filePath) => filePath.length > 0);

      if (currentFilePath) {
        relatedFilePaths.push(currentFilePath);
      }

      const uniqueRelatedFilePaths = Array.from(new Set(relatedFilePaths));
      const questionKnowledgeContext = currentMessageIsToolResultsContinuation
        ? []
        : buildQuestionKnowledgeContext({
            question: currentQuestion,
            anchorId: currentFilePath,
            relatedFiles: uniqueRelatedFilePaths,
          });

      // Agents that pick their own model (e.g. Codex) expose no usable context
      // window here, so the hidden Iris selection must not drive compaction: a
      // small selection would needlessly truncate and a large one would overrun.
      // An empty id makes getModelContextWindow return nothing, which leaves the
      // payload uncompacted and lets the agent manage its own budget.
      const contextModelId = agentManagesModel(agentId || "iris") ? "" : modelId;

      const {
        filesInContext: compressedFilesInContext,
        contextSummaryEntries: compressedFileContextSummary,
      } = compressFilesWithKnowledgeGraph({
        filesInContext,
        conversationMessages,
        modelId: contextModelId,
        currentFilePath,
      });

      const compactedContext = compactContextPayloads({
        filesInContext: compressedFilesInContext,
        conversationMessages,
        modelId: contextModelId,
        currentFilePath,
        contextSummaryEntries: compressedFileContextSummary,
      });
      const compressedConversationHistory = compressConversationHistory({
        conversationMessages,
        filesInContext: compactedContext.filesInContext,
        modelId: contextModelId,
      });

      if (compactedContext.contextSummaryEntries.length > 0) {
        contextSummary = [...(contextSummary ?? []), ...compactedContext.contextSummaryEntries];
      }

      if (questionKnowledgeContext.length > 0) {
        eventBus.emit(Events.CONTEXT_QUERY, {
          type: "question",
          id: currentQuestion,
          relatedFiles: uniqueRelatedFilePaths,
          maxTokens: 1500,
        });

        contextSummary = [...(contextSummary ?? []), ...questionKnowledgeContext];
      }

      if (isTauri()) {
        await initDesktopConnection();
      }

      const apiUrl = resolveApiUrl("/api/agent/chat");

      let maxSteps = 50;
      let enableSlashCommands = true;
      let useMastraObservationalMemory = false;
      let observationalModel = "google/gemini-2.5-flash";
      let observationalScope: "resource" | "thread" = "resource";
      let observationMessageTokens = 4000;
      let reflectionObservationTokens = 8000;
      let observationPreviousTokens = 0;
      let observationalActivateAfterIdleSeconds = 0;
      let observationalActivateOnProviderChange = true;
      try {
        const savedMaxSteps = localStorage.getItem("settings.agentMaxSteps");
        if (savedMaxSteps) {
          const parsed = Number.parseInt(savedMaxSteps, 10);
          if (Number.isFinite(parsed)) {
            maxSteps = parsed;
          }
        }

        const savedEnableSlashCommands = localStorage.getItem(
          "settings.enableSlashCommands",
        );
        if (savedEnableSlashCommands !== null) {
          enableSlashCommands = JSON.parse(savedEnableSlashCommands);
        }

        const savedUseMastraObservationalMemory = localStorage.getItem(
          "settings.useMastraObservationalMemory",
        );
        if (savedUseMastraObservationalMemory !== null) {
          useMastraObservationalMemory = JSON.parse(savedUseMastraObservationalMemory);
        }

        const savedObservationalModel = localStorage.getItem(
          "settings.observationalModel",
        );
        if (savedObservationalModel && savedObservationalModel.trim().length > 0) {
          observationalModel = savedObservationalModel.trim();
        }

        const savedObservationalScope = localStorage.getItem(
          "settings.observationalScope",
        );
        if (savedObservationalScope === "thread" || savedObservationalScope === "resource") {
          observationalScope = savedObservationalScope;
        }

        const savedObservationMessageTokens = localStorage.getItem(
          "settings.observationMessageTokens",
        );
        if (savedObservationMessageTokens) {
          const parsed = parseInt(savedObservationMessageTokens, 10);
          if (Number.isFinite(parsed)) {
            observationMessageTokens = parsed;
          }
        }

        const savedReflectionObservationTokens = localStorage.getItem(
          "settings.reflectionObservationTokens",
        );
        if (savedReflectionObservationTokens) {
          const parsed = parseInt(savedReflectionObservationTokens, 10);
          if (Number.isFinite(parsed)) {
            reflectionObservationTokens = parsed;
          }
        }

        const savedObservationPreviousTokens = localStorage.getItem(
          "settings.observationPreviousTokens",
        );
        if (savedObservationPreviousTokens) {
          const parsed = parseInt(savedObservationPreviousTokens, 10);
          if (Number.isFinite(parsed)) {
            observationPreviousTokens = parsed;
          }
        }

        const savedObservationalActivateAfterIdle = localStorage.getItem(
          "settings.observationalActivateAfterIdle",
        );
        if (savedObservationalActivateAfterIdle !== null) {
          const parsed = parseInt(savedObservationalActivateAfterIdle, 10);
          if (Number.isFinite(parsed) && parsed >= 0) {
            observationalActivateAfterIdleSeconds = parsed;
          }
        }

        const savedObservationalActivateOnProviderChange = localStorage.getItem(
          "settings.observationalActivateOnProviderChange",
        );
        if (savedObservationalActivateOnProviderChange !== null) {
          observationalActivateOnProviderChange = JSON.parse(
            savedObservationalActivateOnProviderChange,
          );
        }
      } catch (err) {
        console.warn("Could not load agentMaxSteps setting:", err);
      }

      const maxToolCalls = Math.max(1, Math.min(100, Math.floor(maxSteps)));
      maxSteps = maxToolCalls;

      const isDesktop = isTauri();
      const requestPayload = {
        message: conversationMessages[conversationMessages.length - 1].content,
        chatSessionId: chatSessionId || undefined,
        agentId: agentId || "iris",
        useAcp: true,
        runId: activeRunId || undefined,
        conversationHistory: compressedConversationHistory,
        modelId: agentManagesModel(agentId || "iris") ? undefined : modelId,
        filesInContext: compactedContext.filesInContext,
        workspaceRoot,
        workspaceStructure,
        isTauri: isDesktop,
        contextSummary,
        terminalContext: terminalContext
          ? buildTerminalContextAttachment(terminalContext)
          : null,
        maxSteps,
        enableSlashCommands,
        useMastraObservationalMemory,
        observationalMemorySettings: {
          model: observationalModel,
          scope: observationalScope,
          observationMessageTokens,
          reflectionObservationTokens,
          observationPreviousTokens,
          activateAfterIdle:
            observationalActivateAfterIdleSeconds > 0
              ? `${observationalActivateAfterIdleSeconds}s`
              : "",
          activateOnProviderChange: observationalActivateOnProviderChange,
        },
        enabledSkills: enabledSkillIds,
        approvalMode,
        mcpServers: getStoredMcpServersForApi(),
        terminalAutoApproveRules: getStoredTerminalAutoApproveRules(),
        apiKeys: getStoredApiKeys(),
        stream: true,
      };

      const fetchChatResponse = async (): Promise<Response> => {
        const isDesktop = isTauri();
        const maxAttempts = isDesktop ? 2 : 1;
        let lastError: unknown;

        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          if (abortSignal.aborted) {
            throw new Error("Request aborted");
          }

          try {
            const response = await fetch(apiUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json", ...agentHeaders() },
              body: JSON.stringify(requestPayload),
              signal: abortSignal,
            });

            if (
              isDesktop &&
              attempt < maxAttempts &&
              shouldRetryDesktopChatStatus(response.status)
            ) {
              await refreshDesktopConnection();
              await sleep(DESKTOP_CHAT_RETRY_DELAY_MS * attempt);
              continue;
            }

            return response;
          } catch (error) {
            lastError = error;
            if (
              !isDesktop ||
              attempt >= maxAttempts ||
              !shouldRetryDesktopChatError(error)
            ) {
              throw error;
            }
            await refreshDesktopConnection();
            await sleep(DESKTOP_CHAT_RETRY_DELAY_MS * attempt);
          }
        }

        throw lastError instanceof Error
          ? lastError
          : new Error("Chat request failed");
      };

      const _agentRes = await fetchChatResponse();

      const contentType = _agentRes.headers.get("content-type") || "";
      const isSse = contentType.includes("text/event-stream");

      let responseData: AnyRecord = {};
      let usedLiveSseRendering = false;

      if (isSse && _agentRes.body) {
        usedLiveSseRendering = true;
        responseData = await orchestrateAgentSseStream<T>({
          agentResponse: _agentRes,
          setMessages,
          assistantMessageId,
          runIdHint: activeRunId || undefined,
          replayAfterSequenceHint: replayAfterSequenceCursor,
        });
      } else {
        responseData = await _agentRes.json().catch(() => ({}));
      }

      if (typeof responseData?.runId === "string" && responseData.runId.trim().length > 0) {
        activeRunId = responseData.runId.trim();
      }

      if (
        typeof responseData?.replayAfterSequence === "number" &&
        Number.isFinite(responseData.replayAfterSequence)
      ) {
        replayAfterSequenceCursor = Math.max(
          replayAfterSequenceCursor,
          Math.floor(responseData.replayAfterSequence),
        );
      }

      const response = { status: _agentRes.status, data: responseData as AnyRecord };

      if (!_agentRes.ok) {
        const errorText =
          response.data?.error ||
          response.data?.message ||
          response.data?.details ||
          "";
        const isQuotaError =
          (_agentRes.status === 429 && response.data?.errorCode === "insufficient_quota") ||
          /insufficient_quota|exceeded your current quota|quota/i.test(String(errorText));
        const isRateLimitError =
          (_agentRes.status === 429 && response.data?.errorCode === "rate_limit_exceeded") ||
          /rate_limit|rate limit|too many requests/i.test(String(errorText));

        if (_agentRes.status === 413) {
          return {
            success: false,
            error: "⚠️ **Payload too large.** Remove some files from context. The AI will use tools to read files as needed.",
          };
        }

        return {
          success: false,
          error: isQuotaError
            ? "⚠️ API quota exceeded. Please check your plan and billing details, then try again."
            : isRateLimitError
              ? "⚠️ OpenRouter rate limit reached. Please wait a moment and try again, or switch models/providers."
              : response.data?.error || `HTTP error ${_agentRes.status}`,
        };
      }

      if (isDevelopment) {
        console.log("📥 Raw API Response:", {
          status: response.status,
          success: response.data.success,
          hasResponse: !!response.data.response,
          hasToolCalls: !!response.data.toolCalls,
          toolCallsLength: response.data.toolCalls?.length || 0,
          fullData: response.data,
        });
      } else {
        console.log("📥 API Response:", {
          status: response.status,
          success: response.data.success,
          hasToolCalls: !!response.data.toolCalls,
          toolCallsLength: response.data.toolCalls?.length || 0,
        });
      }

      if (!response.data.success) {
        console.error("❌ API call failed:", response.data.error);
        completionTracker.recordError();

        return {
          success: false,
          error: response.data.error || "Unknown error",
        };
      }

      const handlePendingConfirmations = async (confirmations: AnyRecord[]) => {
        if (!Array.isArray(confirmations) || confirmations.length === 0) {
          return null;
        }

        const confirmationsToHandle = filterUnseenConfirmations(confirmations);

        if (confirmationsToHandle.length === 0) {
          return {
            success: true,
            requiresConfirmation: false,
            response: "",
          };
        }

        if (abortSignal.aborted) {
          // The parent run was stopped (or its session/flow invalidated)
          // while this response was in flight. Starting a new sequential
          // confirmation flow here would show a live, approvable card
          // after the stop — approving it could still execute the
          // command. Resolve these confirmations as seen without ever
          // creating the flow, mirroring markResolvedFromKeys usage
          // elsewhere so they can't re-trigger on a later response.
          confirmationsToHandle.forEach((confirmation) => {
            const confirmationKeys = markConfirmationPending(confirmation);
            markResolvedFromKeys(confirmationKeys);
          });
          return {
            success: true,
            requiresConfirmation: false,
            response: "",
          };
        }

        if (approvalMode !== "Default Approvals") {
          const autoExecutedToolResults: ChatToolResult[] = [];
          let failedApprovals = 0;

          for (const confirmation of confirmationsToHandle) {
            const confirmationKeys = markConfirmationPending(confirmation);

            try {
              const execData = await executeCommandConfirmation({
                confirmation,
                terminalRef,
                onOpenTerminal,
                abortSignal,
                chatSessionId,
                onCommand: (e) => {
                  e.preventDefault();
                },
              });
              const executionFailed = isCommandExecutionFailure(execData.result);
              if (executionFailed) {
                failedApprovals++;
              }
              autoExecutedToolResults.push({
                tool: confirmation.toolName,
                name: confirmation.toolName,
                args: confirmation.toolArgs,
                status: executionFailed ? "failed" : "completed",
                result: execData.result,
              });
              markResolvedFromKeys(confirmationKeys);
            } catch (error) {
              if (
                abortSignal.aborted ||
                (error instanceof Error && error.name === "AbortError")
              ) {
                markResolvedFromKeys(confirmationKeys);
                throw error;
              }

              failedApprovals++;
              autoExecutedToolResults.push({
                tool: confirmation.toolName,
                name: confirmation.toolName,
                args: confirmation.toolArgs,
                status: "failed",
                result: {
                  success: false,
                  error: (error as Error).message,
                },
              });
              markResolvedFromKeys(confirmationKeys);
            } finally {
              clearPendingFromKeys(confirmationKeys);
            }
          }

          accumulateContextFromToolResults(contextStore, autoExecutedToolResults);

          const successfulCount = confirmationsToHandle.length - failedApprovals;
          const autoModeLabel =
            approvalMode === "Autopilot (Preview)"
              ? "Autopilot (Preview)"
              : "Bypass Approvals";
          const summary =
            `⚡ ${autoModeLabel} auto-approved ${confirmationsToHandle.length} command` +
            `${confirmationsToHandle.length === 1 ? "" : "s"}. ` +
            `${successfulCount} executed, ${failedApprovals} failed.`;

          return {
            success: true,
            response: summary,
            toolResults: autoExecutedToolResults,
          };
        }

        return startSequentialCommandConfirmations({
          confirmationsToHandle,
          assistantMessageId,
          setMessages: setMessages as Dispatch<SetStateAction<AnyRecord[]>>,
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
        });
      };

      if (response.data.requiresConfirmation) {
        const confirmations = response.data.pendingConfirmations || [];
        const handled = await handlePendingConfirmations(confirmations);
        if (handled) {
          return handled;
        }
      }

      const pendingFromExecutedTools = extractPendingConfirmationsFromExecutedTools(
        response.data.executedToolResults || [],
      );
      if (pendingFromExecutedTools.length > 0) {
        const handled = await handlePendingConfirmations(pendingFromExecutedTools);
        if (handled) {
          return handled;
        }
      }

      let {
        aiResponse,
        normalizedThoughtSteps,
        suspendedTools,
        toolCalls,
        executedToolResults,
        autoFixAttempted,
        autoFixFailureCount,
        reflectionAttemptCount,
        gitSafety,
        usage,
        maxStepsReached,
        stepsUsed,
        maxStepsLimit,
        toolCallsUsed,
      } = normalizeAgentResponsePayload(response.data, maxSteps);
      const normalizedExecutedToolResults = normalizeAndDedupeToolResults(executedToolResults);
      const currentTurnToolCallsUsed =
        toolCallsUsed ?? normalizedExecutedToolResults.length;
      totalToolCallsUsed = Math.min(
        maxToolCalls,
        totalToolCallsUsed + currentTurnToolCallsUsed,
      );
      emitWorkspaceMutations(
        getSuccessfulWorkspaceMutations(normalizedExecutedToolResults),
        workspaceRoot,
      );
      const streamRecovery =
        response.data?.streamRecovery === "timeout-recovered" ||
        response.data?.streamRecovery === "partial-recovered"
          ? (response.data.streamRecovery as "timeout-recovered" | "partial-recovered")
          : undefined;

      if (usage && typeof usage === "object") {
        latestUsage = usage;
      }

      if (aiResponse && aiResponse.trim().length > 0) {
        completionTracker.recordAction("response");
      }
      if (toolCalls && toolCalls.length > 0) {
        completionTracker.recordAction(`tools:${toolCalls.length}`);
      }

      const displayResponse = typeof aiResponse === "string" ? aiResponse : "";

      if (displayResponse && displayResponse.trim().length > 0) {
        lastAIResponse = displayResponse;
      }

      console.log("💬 AI Response:", aiResponse?.substring(0, 100) + "...");
      console.log("🔧 Tool Calls Count:", toolCalls?.length || 0);
      console.log("🔧 Tool Calls Details:", toolCalls);
      console.log("⏸️ Suspended tools:", suspendedTools?.length || 0);
      console.log("🔧 Executed Tool Results:", executedToolResults?.length || 0);
      console.log(`📊 Steps: ${stepsUsed}/${maxStepsLimit} - Max reached: ${maxStepsReached}`);
      console.log(`🔧 Tool calls: ${totalToolCallsUsed}/${maxToolCalls}`);

      if (usedLiveSseRendering) {
        setMessages((prev) => {
          const updated = [...prev];
          const assistantIndex = assistantMessageId
            ? updated.findIndex((message) => message.id === assistantMessageId)
            : updated.length - 1;
          if (assistantIndex < 0 || updated[assistantIndex].isUserSubmitted) {
            return prev;
          }

          const existingThoughtSteps = updated[assistantIndex].thoughtSteps || [];
          const finalThoughtSteps =
            normalizedThoughtSteps.length > 0
              ? normalizedThoughtSteps
              : existingThoughtSteps;

          updated[assistantIndex] = {
            ...updated[assistantIndex],
            message: displayResponse || updated[assistantIndex].message,
            thoughtSteps: finalThoughtSteps,
            usage: latestUsage,
            autoFixAttempted,
            autoFixFailureCount,
            reflectionAttemptCount,
            gitSafety,
            isComplete: true,
            isLoading: false,
            isStreaming: false,
          };
          return updated;
        });
      }

      setMessages((prev) => {
        const updated = [...prev];
        const assistantIndex = assistantMessageId
          ? updated.findIndex((message) => message.id === assistantMessageId)
          : updated.length - 1;
        if (assistantIndex >= 0 && !updated[assistantIndex].isUserSubmitted) {
          updated[assistantIndex] = {
            ...updated[assistantIndex],
            autoFixAttempted,
            autoFixFailureCount,
            reflectionAttemptCount,
            gitSafety,
          };
        }
        return updated;
      });

      if (suspendedTools && suspendedTools.length > 0) {
        const firstSuspension = suspendedTools[0] || {};
        const isKeepUndoSuspension =
          /keep|undo|pending edit|review edit|chat editing/.test(
            [
              typeof firstSuspension?.name === "string" ? firstSuspension.name.toLowerCase() : "",
              typeof firstSuspension?.suspendPayload?.question === "string"
                ? firstSuspension.suspendPayload.question.toLowerCase()
                : "",
              typeof firstSuspension?.suspendPayload?.prompt === "string"
                ? firstSuspension.suspendPayload.prompt.toLowerCase()
                : "",
              typeof firstSuspension?.suspendPayload?.title === "string"
                ? firstSuspension.suspendPayload.title.toLowerCase()
                : "",
            ].join(" "),
          );
        if (isKeepUndoSuspension) {
          const keepUndoResult = buildSuspensionBranchResult({
            aiResponse,
            suspendedTools,
            conversationHistory: conversationMessages,
            allExecutedToolResults,
            usage: latestUsage,
            requestId: assistantMessageId,
            isKeepUndoSuspension: true,
            shouldWaitForNavigation: shouldWaitForKeepUndoNavigation(firstSuspension),
          });

          // The parent run may have been stopped (or its session switched
          // away from) in the gap between the response arriving and this
          // branch running — the earlier abortSignal.aborted check above
          // only covers the pending-confirmation path, not this one.
          // Writing the ref here regardless would let its waiter
          // (waitForKeepUndoNavigationAndResume) resume this continuation
          // later into a stopped or already-switched-away session, since
          // onStopGeneration only clears the ref for races it wins, not
          // ones that land after this check. Skip the write entirely when
          // aborted so there is nothing left for the waiter to resume.
          pendingKeepUndoResumeRef.current = abortSignal.aborted
            ? null
            : keepUndoResult.pendingKeepUndoResumeState || null;
          return keepUndoResult;
        }

        completionTracker.completeTask("Waiting for explicit user input");
        console.groupEnd();

        return buildSuspensionBranchResult({
          aiResponse,
          suspendedTools,
          conversationHistory: conversationMessages,
          allExecutedToolResults,
          usage: latestUsage,
          requestId: assistantMessageId,
          isKeepUndoSuspension: false,
          shouldWaitForNavigation: false,
        });
      }

      if (executedToolResults && executedToolResults.length > 0) {
        if (isDevelopment) {
          console.log("📊 Processing executed tool results for UI updates", {
            count: executedToolResults.length,
          });
        }

        if (isDevelopment && normalizedExecutedToolResults.length !== executedToolResults.length) {
          console.log("🧪 toolResults normalized during stream", {
            rawCount: executedToolResults.length,
            normalizedCount: normalizedExecutedToolResults.length,
          });
        }

        allExecutedToolResults.push(...normalizedExecutedToolResults);

        setMessages((prev) => {
          const updated = mergeToolResultsIntoLastAssistantMessage(
            prev,
            executedToolResults,
            normalizeAndDedupeToolResults,
            assistantMessageId,
          );
          if (isDevelopment) {
            const assistantMessage =
              (assistantMessageId
                ? updated.find((message) => message.id === assistantMessageId)
                : undefined) || updated[updated.length - 1];
            console.log("📊 Set tool results on assistant message", {
              count: Array.isArray(assistantMessage?.toolResults)
                ? assistantMessage.toolResults.length
                : 0,
            });
          }
          return updated;
        });
      }

      if (toolCalls && toolCalls.length > 8) {
        console.warn(
          "⚠️ AI requested",
          toolCalls.length,
          "tools - this may indicate looping",
        );
      }

      const previousMessage = conversationMessages[conversationMessages.length - 1];
      const previousHadToolResults =
        previousMessage?.role === "user" && previousMessage?.continuationType === "tool_results";

      let needsUserClarification = false;
      const userWantsToAct = shouldTreatUserRequestAsAction(initialMessage);

      console.log("🎯 userWantsToAct:", userWantsToAct, "for message:", initialMessage);

      if (
        shouldOverrideEmptyToolResponseToClarification({
          previousWasWaitingForInput,
          userWantsToAct,
          previousHadToolResults,
          toolCalls,
          aiResponse,
        })
      ) {
        console.warn(
          "⚠️ Agent returned tool calls with no text after tool results - treating as clarification needed",
        );
        aiResponse =
          "I found the files. Please let me know which one you'd like me to focus on, or provide more details about what you'd like to do.";
        lastAIResponse = aiResponse;
        toolCalls.length = 0;
        console.log("🔧 Cleared tool calls - waiting for user clarification");

        conversationMessages.push({
          role: "assistant",
          content: aiResponse,
          toolCalls: [],
        });
      }

      if (!usedLiveSseRendering) {
        setMessages((prev) =>
          patchAssistantMessage(prev, {
            message: displayResponse,
            thoughtSteps: normalizedThoughtSteps,
            usage: latestUsage,
            autoFixAttempted,
            autoFixFailureCount,
            reflectionAttemptCount,
            gitSafety,
            isComplete: false,
            isLoading: false,
            isStreaming: false,
          }, assistantMessageId),
        );
      }

      const askingForChoice = isAssistantAskingForChoice({
        needsUserClarification,
        userWantsToAct,
        aiResponse,
      });

      console.log(
        "❓ isAskingForChoice:",
        askingForChoice,
        "needsUserClarification:",
        needsUserClarification,
        "userWantsToAct:",
        userWantsToAct,
      );

      // If a streamed response was partially recovered (timeout or interrupted done frame),
      // issue one guarded continuation turn so long-running tasks can finish naturally.
      if (
        streamRecovery &&
        streamRecoveryContinuationAttempts < MAX_STREAM_RECOVERY_CONTINUATIONS &&
        !askingForChoice &&
        (!suspendedTools || suspendedTools.length === 0) &&
        (!toolCalls || toolCalls.length === 0) &&
        !maxStepsReached
      ) {
        streamRecoveryContinuationAttempts += 1;

        conversationMessages.push({
          role: "assistant",
          content: aiResponse,
          toolCalls: [],
        });

        conversationMessages.push({
          role: "user",
          content:
            "The previous response stream was interrupted. Continue exactly where you left off and finish the task. Do not repeat content already provided unless required.",
        });

        setMessages((prev) => {
          const updated = [...prev];
          const assistantIndex = assistantMessageId
            ? updated.findIndex((message) => message.id === assistantMessageId)
            : updated.length - 1;
          if (assistantIndex < 0 || updated[assistantIndex].isUserSubmitted) {
            return prev;
          }
          updated[assistantIndex] = {
            ...updated[assistantIndex],
            isComplete: false,
            isLoading: true,
            isStreaming: false,
          };
          return updated;
        });

        console.warn(
          `⚠️ Stream recovery (${streamRecovery}) detected. Triggering automatic continuation attempt ${streamRecoveryContinuationAttempts}/${MAX_STREAM_RECOVERY_CONTINUATIONS}.`,
        );

        continue;
      }

      if (!toolCalls || toolCalls.length === 0) {
        const hasAnyAiText = typeof aiResponse === "string" && aiResponse.trim().length > 0;

        if (
          shouldRetryEmptyPostToolResponse({
            hasAnyAiText,
            previousHadToolResults,
            emptyPostToolResponseRetries,
          })
        ) {
          emptyPostToolResponseRetries += 1;

          conversationMessages.push({
            role: "user",
            content:
              "Please provide the final answer to the original user question using the available tool results. Respond directly and do not call additional tools unless absolutely necessary.",
          });

          // Re-open the assistant message so the retry stream can render live
          // (stream renders skip messages marked complete).
          setMessages((prev) => {
            const updated = [...prev];
            const assistantIndex = assistantMessageId
              ? updated.findIndex((message) => message.id === assistantMessageId)
              : updated.length - 1;
            if (assistantIndex < 0 || updated[assistantIndex].isUserSubmitted) {
              return prev;
            }
            updated[assistantIndex] = {
              ...updated[assistantIndex],
              isComplete: false,
              isLoading: true,
              isStreaming: false,
            };
            return updated;
          });

          console.warn(
            "⚠️ Empty post-tool assistant text detected. Triggering one retry for a direct final answer.",
          );

          continue;
        }

        console.log("✅ No tool calls - conversation complete");
        completionTracker.completeTask("Conversation completed successfully");

        conversationMessages.push({
          role: "assistant",
          content: aiResponse,
          toolCalls: [],
        });

        continueLoop = false;
        const finalReport = completionTracker.generateReport();
        console.log("📊 Completion Report:\n", finalReport);
        console.log("📊 All executed tool results:", allExecutedToolResults.length);
        console.groupEnd();

        return {
          success: true,
          response: aiResponse,
          conversationHistory: conversationMessages,
          usage: latestUsage,
          waitingForUserInput: needsUserClarification,
          completionReport: finalReport,
          toolResults: allExecutedToolResults,
          ...(streamRecovery ? { streamRecovery } : {}),
        };
      }

      if (askingForChoice && aiResponse && aiResponse.trim().length > 0) {
        console.log("❓ Agent is asking for user input - stopping auto-execution");
        console.log("🔧 Tool calls will be held until user responds");

        conversationMessages.push({
          role: "assistant",
          content: aiResponse,
          toolCalls: [],
        });

        continueLoop = false;
        console.groupEnd();
        return {
          success: true,
          response: aiResponse,
          conversationHistory: conversationMessages,
          usage: latestUsage,
          waitingForUserInput: true,
          toolResults: extractToolResultsFromConversation(conversationMessages),
          ...(streamRecovery ? { streamRecovery } : {}),
        };
      }

      conversationMessages.push({
        role: "assistant",
        content: aiResponse,
        toolCalls: toolCalls,
      });

      setMessages((prev) =>
        patchAssistantMessage(prev, {
          message: aiResponse,
          thoughtSteps: normalizedThoughtSteps,
          usage: latestUsage,
          isComplete: true,
          isLoading: false,
          isStreaming: false,
        }, assistantMessageId),
      );

      console.groupEnd();
      return {
        success: true,
        response: aiResponse,
        conversationHistory: conversationMessages,
        usage: latestUsage,
        toolResults: allExecutedToolResults,
        ...(streamRecovery ? { streamRecovery } : {}),
      };
    } catch (error: unknown) {
      const err = error as AnyRecord;
      if (
        abortSignal.aborted ||
        err.name === "AbortError" ||
        err.name === "CanceledError"
      ) {
        throw error;
      }

      console.error("❌ Error in conversation loop:", error);
      console.error("🔍 Error details:");
      console.error("  - error.message:", err.message);
      console.error("  - error.stack:", err.stack);
      console.error("  - error.response:", err.response?.data);
      console.groupEnd();
      return {
        success: false,
        error: err.message,
      };
    }
  }

  console.groupEnd();

  return {
    success: true,
    response: lastAIResponse,
    conversationHistory: conversationMessages,
    usage: latestUsage,
  };
}
