import { isTauri } from "../../library/tauri";
import {
  resolveApiUrl,
  agentHeaders,
  initDesktopConnection,
} from "../../library/agentApi";
import {
  checkLocalRuntimeConnectionCached,
  getLocalRuntimeConfigFromStorage,
  isLocalModelId,
} from "../../library/localRuntime";
import { getEnabledMcpServersFromStorage } from "../../library/mcpSettings";
import { consumeAgentChatSse } from "../../containers/utils/chatSseStream";
import type { SseResponseLike } from "../../containers/utils/chatSseStream";
import type { AnyRecord } from "./types";
import type { ChatStreamHandlers } from "./types";

const isHuggingFaceModel = (candidateModelId: string): boolean => {
  const normalized = (candidateModelId || "").toLowerCase();
  if (!normalized) return false;
  if (normalized.startsWith("huggingface/")) return true;
  return normalized.endsWith(":fireworks-ai");
};

const isOpenRouterModel = (candidateModelId: string): boolean => {
  const normalized = (candidateModelId || "").toLowerCase();
  if (!normalized) return false;
  if (normalized.startsWith("openrouter/")) return true;
  if (!normalized.includes("/")) return false;
  if (isHuggingFaceModel(normalized)) return false;
  if (normalized.startsWith("google/")) return false;
  if (normalized.startsWith("ollama/")) return false;
  if (normalized.startsWith("local/")) return false;
  return true;
};

const SSE_READ_TIMEOUT_DESKTOP_MS = 180_000;
const SSE_READ_TIMEOUT_WEB_MS = 45_000;

export const ensureModelRuntimeReady = async (
  modelId: string,
): Promise<{ ok: true } | { ok: false; error: string }> => {
  if (isLocalModelId(modelId)) {
    const { baseUrl, apiKey } = getLocalRuntimeConfigFromStorage();
    const health = await checkLocalRuntimeConnectionCached(baseUrl, apiKey);

    if (!health.ok) {
      return {
        ok: false,
        error:
          "⚠️ **Local model runtime is unreachable.**\n\n" +
          `Model: ${modelId}\n` +
          `Probe: ${health.probeUrl}\n` +
          `Details: ${health.message}\n\n` +
          "Start your USB local runtime (code-stick launcher), verify the Local Model Base URL in Settings, then try again.",
      };
    }
  }

  if (isTauri()) {
    try {
      await initDesktopConnection();
      const settingsModule = await import("../../components/Settings");
      await settingsModule.syncApiKeysToBackend?.();

      if (isOpenRouterModel(modelId) || isHuggingFaceModel(modelId)) {
        const keyStatusRes = await fetch(resolveApiUrl("/api/agent/keys"), {
          headers: agentHeaders(),
        });
        if (keyStatusRes.ok) {
          const keyStatus = await keyStatusRes.json();
          const hasOpenRouterKey = Boolean(keyStatus?.keys?.OPENROUTER_API_KEY);
          const hasHuggingFaceToken = Boolean(keyStatus?.keys?.HF_TOKEN);

          if (isHuggingFaceModel(modelId) && !hasHuggingFaceToken) {
            throw new Error(
              "HuggingFace token is not synced. Open Settings > API Keys and click Save API Keys.",
            );
          }

          if (isOpenRouterModel(modelId) && !hasOpenRouterKey) {
            throw new Error(
              "OpenRouter API key is not synced. Open Settings > API Keys and click Save API Keys.",
            );
          }
        }
      }
    } catch (syncError) {
      const message =
        syncError instanceof Error
          ? syncError.message
          : "Failed to sync API keys before sending request.";
      return {
        ok: false,
        error: message,
      };
    }
  }

  return { ok: true };
};

export const requestChatCompletion = async ({
  message,
  conversationHistory,
  modelId,
  filesInContext,
  workspaceRoot,
  workspaceStructure,
  contextSummary,
  terminalContext,
  abortSignal,
  streamHandlers,
}: {
  message: string;
  conversationHistory: AnyRecord[];
  modelId: string;
  filesInContext: AnyRecord[];
  workspaceRoot: string | null;
  workspaceStructure: AnyRecord | null;
  contextSummary?: Array<{ id: string; preview: string }> | null;
  terminalContext?: AnyRecord | null;
  abortSignal: AbortSignal;
  streamHandlers?: ChatStreamHandlers;
}): Promise<AnyRecord> => {
  if (isTauri()) {
    await initDesktopConnection();
  }

  const apiUrl = resolveApiUrl("/api/agent/chat");

  let maxSteps = 25;
  let enableSlashCommands = true;
  let preferredAgentId = "iris";
  try {
    const savedMaxSteps = localStorage.getItem("settings.agentMaxSteps");
    if (savedMaxSteps) {
      maxSteps = parseInt(savedMaxSteps);
    }

    const savedEnableSlashCommands = localStorage.getItem(
      "settings.enableSlashCommands",
    );
    if (savedEnableSlashCommands !== null) {
      enableSlashCommands = JSON.parse(savedEnableSlashCommands);
    }

    const savedPreferredAgentId = localStorage.getItem("settings.preferredAgentId");
    if (savedPreferredAgentId !== null) {
      preferredAgentId = savedPreferredAgentId.trim() || "iris";
    }
  } catch (err) {
    console.warn("Could not load agentMaxSteps setting:", err);
  }

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...agentHeaders() },
    body: JSON.stringify({
      message,
      conversationHistory,
      modelId,
      filesInContext,
      workspaceRoot,
      workspaceStructure,
      isTauri: isTauri(),
      contextSummary: contextSummary ?? null,
      terminalContext: terminalContext ?? null,
      maxSteps,
      enableSlashCommands,
      preferredAgentId,
      mcpServers: getEnabledMcpServersFromStorage(),
      stream: true,
    }),
    signal: abortSignal,
  });

  const contentType = response.headers.get("content-type") || "";
  const isSse = contentType.includes("text/event-stream");

  let responseData: AnyRecord = {};
  if (isSse && response.body) {
    const readTimeoutMs = isTauri()
      ? SSE_READ_TIMEOUT_DESKTOP_MS
      : SSE_READ_TIMEOUT_WEB_MS;

    responseData = await consumeAgentChatSse(response as SseResponseLike, {
      onThoughtDelta: streamHandlers?.onThoughtDelta,
      onTextDelta: streamHandlers?.onTextDelta,
      onToolCall: streamHandlers?.onToolCall,
      onToolResult: streamHandlers?.onToolResult,
    }, {
      readTimeoutMs,
    });
  } else {
    responseData = await response.json().catch(() => ({}));
  }

  if (!response.ok) {
    const errorText =
      responseData?.error || responseData?.message || responseData?.details || "";
    const isQuotaError =
      (response.status === 429 &&
        responseData?.errorCode === "insufficient_quota") ||
      /insufficient_quota|exceeded your current quota|quota/i.test(
        String(errorText),
      );

    if (response.status === 413) {
      return {
        success: false,
        error:
          "⚠️ **Payload too large.** Remove some files from context. The AI will use tools to read files as needed.",
      };
    }

    return {
      success: false,
      error: isQuotaError
        ? "⚠️ API quota exceeded. Please check your plan and billing details, then try again."
        : responseData?.error || `HTTP error ${response.status}`,
    };
  }

  return responseData;
};
