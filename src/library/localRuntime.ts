export const LOCAL_RUNTIME_STORAGE_KEY = "settings.apiKeys";
export const DEFAULT_LOCAL_RUNTIME_BASE_URL = "http://127.0.0.1:11434/v1";
export const DEFAULT_LOCAL_RUNTIME_API_KEY = "ollama";

// Cache for health check results to avoid repeated probes
const HEALTH_CHECK_CACHE = new Map<
  string,
  { result: LocalRuntimeHealthResult; timestamp: number }
>();
const HEALTH_CHECK_TTL_MS = 60000; // Cache for 60 seconds
const HEALTH_CHECK_FAILED_TTL_MS = 5000; // Cache failures for 5 seconds only
const HEALTH_CHECK_TIMEOUT_MS = 500; // Use 500ms timeout for localhost (much faster than 3000ms)

export type LocalRuntimeHealthResult = {
  ok: boolean;
  message: string;
  probeUrl: string;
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
  return `${normalized}/models`;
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
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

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

    const payload = (await res.json().catch(() => ({}))) as { data?: unknown[] };

    return {
      ok: true,
      message: "Connected",
      probeUrl,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Connection failed";
    return {
      ok: false,
      message,
      probeUrl,
    };
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Check local runtime connection with built-in caching to avoid repeated probes.
 * Uses a short TTL (60s for successful, 5s for failed) to prevent latency regressions
 * during repeated chat invocations while still allowing quick error recovery.
 * For localhost connections, uses a 500ms timeout instead of 3000ms.
 */
export const checkLocalRuntimeConnectionCached = async (
  baseUrl: string,
  apiKey?: string,
): Promise<LocalRuntimeHealthResult> => {
  const cacheKey = `${baseUrl}:${apiKey || ""}`;
  const cached = HEALTH_CHECK_CACHE.get(cacheKey);

  // Return cached result if still valid
  if (cached) {
    const age = Date.now() - cached.timestamp;
    const ttl = cached.result.ok ? HEALTH_CHECK_TTL_MS : HEALTH_CHECK_FAILED_TTL_MS;
    if (age < ttl) {
      return cached.result;
    }
  }

  // Cache miss or expired - perform fresh check with reduced timeout
  const result = await checkLocalRuntimeConnection(
    baseUrl,
    apiKey,
    HEALTH_CHECK_TIMEOUT_MS,
  );

  // Cache the result
  HEALTH_CHECK_CACHE.set(cacheKey, { result, timestamp: Date.now() });

  return result;
};
