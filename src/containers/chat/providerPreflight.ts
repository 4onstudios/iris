import { agentHeaders, initDesktopConnection, refreshDesktopConnection, resolveApiUrl } from "../../library/agentApi";
import { isTauri } from "../../library/tauri";
import {
  checkLocalRuntimeConnectionCached,
  getLocalRuntimeConfigFromStorage,
  isLocalModelId,
} from "../../library/localRuntime";
import {
  isHuggingFaceModelId,
  isOpenRouterModelId,
} from "./conversationHelpers";

const AHP_STATUS_ATTEMPTS = 3;

const getAhpConnectionStatus = async () => {
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < AHP_STATUS_ATTEMPTS; attempt += 1) {
    try {
      if (attempt === 0) {
        await initDesktopConnection();
      } else {
        await refreshDesktopConnection();
      }
      const response = await fetch(resolveApiUrl("/api/agent/ahp-connection"), {
        headers: agentHeaders(),
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`Failed to check the AHP connection (HTTP ${response.status}).`);
      }
      const status = await response.json();
      if (!status?.success) throw new Error("Failed to check the AHP connection.");
      return status;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Failed to check the AHP connection.");
    }
  }
  throw lastError || new Error("Failed to check the AHP connection.");
};

export const runModelProviderPreflight = async (
  modelId: string,
  agentManagesModel = false,
): Promise<{ success: true } | { success: false; error: string }> => {
  if (agentManagesModel) {
    return { success: true };
  }

  if (isTauri()) {
    try {
      const connection = await getAhpConnectionStatus();
      if (connection?.success && connection?.config) {
        return { success: true };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to check the AHP connection.";
      console.warn("[chat] AHP connection preflight failed:", message);
      return { success: false, error: message };
    }
  }

  if (isLocalModelId(modelId)) {
    const { baseUrl, apiKey } = getLocalRuntimeConfigFromStorage();
    const health = await checkLocalRuntimeConnectionCached(baseUrl, apiKey);

    if (!health.ok) {
      console.warn("⚠️ Local runtime preflight failed", health);
      return {
        success: false,
        error:
          "⚠️ **Local model runtime is unreachable.**\n\n" +
          `Model: ${modelId}\n` +
          `Probe: ${health.probeUrl}\n` +
          `Details: ${health.message}\n\n` +
          "Start your USB local runtime (code-stick launcher), verify the Local Model Base URL in Settings, then try again.",
      };
    }
  }

  if (!isTauri()) {
    return { success: true };
  }

  try {
    await initDesktopConnection();
    const settingsModule = await import("../../components/Settings");
    await settingsModule.syncApiKeysToBackend?.();

    if (isOpenRouterModelId(modelId) || isHuggingFaceModelId(modelId)) {
      const keyStatusRes = await fetch(resolveApiUrl("/api/agent/keys"), {
        headers: agentHeaders(),
      });

      if (keyStatusRes.ok) {
        const keyStatus = await keyStatusRes.json();
        const hasOpenRouterKey = Boolean(keyStatus?.keys?.OPENROUTER_API_KEY);
        const hasHuggingFaceToken = Boolean(keyStatus?.keys?.HF_TOKEN);

        if (isHuggingFaceModelId(modelId) && !hasHuggingFaceToken) {
          throw new Error(
            "HuggingFace token is not synced. Open Settings > API Keys and click Save API Keys.",
          );
        }

        if (isOpenRouterModelId(modelId) && !hasOpenRouterKey) {
          throw new Error(
            "OpenRouter API key is not synced. Open Settings > API Keys and click Save API Keys.",
          );
        }
      }
    }

    return { success: true };
  } catch (syncError) {
    const message =
      syncError instanceof Error
        ? syncError.message
        : "Failed to sync API keys before sending request.";
    console.warn("[chat] API key preflight failed:", message);
    return {
      success: false,
      error: message,
    };
  }
};
