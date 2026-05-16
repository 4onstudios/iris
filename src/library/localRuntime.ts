export const LOCAL_RUNTIME_STORAGE_KEY = "settings.apiKeys";
export const DEFAULT_LOCAL_RUNTIME_BASE_URL = "http://127.0.0.1:11434/v1";
export const DEFAULT_LOCAL_RUNTIME_API_KEY = "ollama";

export type LocalRuntimeHealthResult = {
  ok: boolean;
  message: string;
  probeUrl: string;
  version?: string;
};

export const isLocalModelId = (modelId: string): boolean =>
  modelId.startsWith("ollama/") || modelId.startsWith("local/");

const trimTrailingSlash = (value: string): string => value.replace(/\/$/, "");

const normalizeBaseUrl = (value?: string): string => {
  const trimmed = (value || "").trim();
  if (!trimmed) return DEFAULT_LOCAL_RUNTIME_BASE_URL;
  return trimTrailingSlash(trimmed);
};

const buildProbeUrl = (baseUrl: string): string => {
  const normalized = normalizeBaseUrl(baseUrl);
  const withoutV1 = normalized.replace(/\/v1$/, "");
  return `${withoutV1}/api/version`;
};

export const getLocalRuntimeConfigFromStorage = (): {
  baseUrl: string;
  apiKey: string;
} => {
  if (typeof window === "undefined") {
    return {
      baseUrl: DEFAULT_LOCAL_RUNTIME_BASE_URL,
      apiKey: DEFAULT_LOCAL_RUNTIME_API_KEY,
    };
  }

  try {
    const raw = localStorage.getItem(LOCAL_RUNTIME_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      baseUrl: normalizeBaseUrl(parsed?.OLLAMA_BASE_URL),
      apiKey: (parsed?.OLLAMA_API_KEY || DEFAULT_LOCAL_RUNTIME_API_KEY).trim(),
    };
  } catch {
    return {
      baseUrl: DEFAULT_LOCAL_RUNTIME_BASE_URL,
      apiKey: DEFAULT_LOCAL_RUNTIME_API_KEY,
    };
  }
};

export const checkLocalRuntimeConnection = async (
  baseUrl: string,
  apiKey?: string,
  timeoutMs = 3000,
): Promise<LocalRuntimeHealthResult> => {
  const probeUrl = buildProbeUrl(baseUrl);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {};
    if (apiKey && apiKey.trim().length > 0) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }

    const res = await fetch(probeUrl, {
      method: "GET",
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        message: `Runtime responded with HTTP ${res.status}`,
        probeUrl,
      };
    }

    const payload = (await res.json().catch(() => ({}))) as { version?: string };

    return {
      ok: true,
      message: "Connected",
      probeUrl,
      version: payload?.version,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Connection failed";
    return {
      ok: false,
      message,
      probeUrl,
    };
  } finally {
    window.clearTimeout(timeout);
  }
};
