import { resolveApiUrl, agentHeaders } from "./agentApi";
import type { ChatSessionStorageScope } from "./chatSessionStore";

export type AirisConfig = {
  version?: number;
  chatSessions?: {
    storageScope?: ChatSessionStorageScope;
  };
};

const DEFAULT_STORAGE_SCOPE: ChatSessionStorageScope = "workspace";

const normalizeStorageScope = (value: unknown): ChatSessionStorageScope =>
  value === "global" ? "global" : DEFAULT_STORAGE_SCOPE;

export const getChatSessionStorageScopeFromConfig = (
  config: AirisConfig | null | undefined,
): ChatSessionStorageScope => normalizeStorageScope(config?.chatSessions?.storageScope);

export const loadWorkspaceAirisConfig = async (
  workspaceRoot: string | null,
): Promise<AirisConfig | null> => {
  if (!workspaceRoot) {
    return null;
  }

  try {
    const response = await fetch(
      resolveApiUrl(
        `/api/workspace/airis-config?workspaceRoot=${encodeURIComponent(workspaceRoot)}`,
      ),
      {
        method: "GET",
        headers: agentHeaders(),
      },
    );

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as { config?: AirisConfig | null };
    if (!payload || typeof payload !== "object") {
      return null;
    }

    return payload.config || null;
  } catch {
    return null;
  }
};

export const saveWorkspaceAirisConfig = async (
  workspaceRoot: string | null,
  config: Partial<AirisConfig>,
): Promise<AirisConfig | null> => {
  if (!workspaceRoot) {
    return null;
  }

  try {
    const response = await fetch(
      resolveApiUrl(
        `/api/workspace/airis-config?workspaceRoot=${encodeURIComponent(workspaceRoot)}`,
      ),
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...agentHeaders(),
        },
        body: JSON.stringify({ config }),
      },
    );

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as { config?: AirisConfig | null };
    if (!payload || typeof payload !== "object") {
      return null;
    }

    return payload.config || null;
  } catch {
    return null;
  }
};

export const resolveChatSessionStorageScope = async (
  workspaceRoot: string | null,
): Promise<ChatSessionStorageScope> => {
  const config = await loadWorkspaceAirisConfig(workspaceRoot);
  return getChatSessionStorageScopeFromConfig(config);
};
