import { isTauri } from "./tauri";
import { tauriImport } from "./tauriImport";

type TauriInvoke = <T = unknown>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

const DEFAULT_AGENT_PORT = 8080;
let _agentPort: number | null = null;
let _desktopToken: string | null = null;
let _desktopConnectionPromise: Promise<void> | null = null;

const isTauriWebview = (): boolean => {
  if (typeof window === "undefined") return false;

  const protocol = window.location.protocol;
  const hostname = window.location.hostname;
  return (
    hostname === "tauri.localhost" ||
    hostname.endsWith(".tauri.localhost") ||
    protocol === "tauri:"
  );
};

const shouldLogApiResolution = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem("iris.debugApiResolution") === "1";
  } catch {
    return false;
  }
};

/**
 * Resolve a relative API path to a full URL.
 * In browser/dev mode: returns the path as-is (same-origin / webpack proxy).
 * In Tauri desktop mode: returns http://127.0.0.1:<port><path>.
 */
export const resolveApiUrl = (path: string): string => {
  if (typeof window === "undefined") return path;

  const protocol = window.location.protocol;
  const isTauriWebviewHost = isTauriWebview();
  const origin = window.location.origin;

  // IMPORTANT: In tauri dev, the webview URL is often http://localhost:3000.
  // We must still route API calls directly to the sidecar backend port,
  // not to the webpack proxy (which usually targets :8080 and can fail auth).
  if (isTauri() || isTauriWebviewHost) {
    const resolved = `http://127.0.0.1:${_agentPort ?? DEFAULT_AGENT_PORT}${path}`;
    if (shouldLogApiResolution()) {
      console.debug("[agentApi] resolveApiUrl", {
        path,
        origin,
        protocol,
        isTauri: isTauri(),
        isTauriWebviewHost,
        resolved,
      });
    }
    return resolved;
  }

  if ((protocol === "http:" || protocol === "https:") && !isTauriWebviewHost) {
    if (shouldLogApiResolution()) {
      console.debug("[agentApi] resolveApiUrl", {
        path,
        origin,
        protocol,
        isTauri: isTauri(),
        isTauriWebviewHost,
        resolved: path,
      });
    }
    return path;
  }

  if (shouldLogApiResolution()) {
    console.debug("[agentApi] resolveApiUrl", {
      path,
      origin,
      protocol,
      isTauri: isTauri(),
      isTauriWebviewHost,
      resolved: path,
    });
  }

  return path;
};

/**
 * Returns headers that must be included on every request to the agent backend.
 * In Tauri mode this includes the per-launch auth token.
 */

/**
 * Fetch the per-launch desktop connection details from the Tauri invoke bridge
 * and cache them in memory. Only available inside the Tauri webview.
 */
export const initDesktopConnection = async (): Promise<void> => {
  if (!isTauri() && !isTauriWebview()) return;
  if (_desktopToken && _agentPort !== null) return;
  if (_desktopConnectionPromise) return _desktopConnectionPromise;

  _desktopConnectionPromise = (async () => {
    try {
      // Prefer the injected Tauri bridge (withGlobalTauri=true) to avoid
      // dynamic-import chunk failures that can happen in packaged builds.
      const globalInvoke =
        typeof window !== "undefined"
          ? (window as any)?.__TAURI__?.core?.invoke ||
            (window as any)?.__TAURI__?.tauri?.invoke ||
            (window as any)?.__TAURI__?.invoke
          : undefined;

      const invoke: TauriInvoke =
        typeof globalInvoke === "function"
          ? (globalInvoke as TauriInvoke)
          : ((
              await tauriImport("@tauri-apps/api/tauri")
            ) as {
              invoke: TauriInvoke;
            }).invoke;

      const [token, port] = await Promise.all([
        invoke<string>("get_desktop_token"),
        invoke<number>("get_agent_port"),
      ]);

      _desktopToken = typeof token === "string" && token.length > 0 ? token : null;
      _agentPort = typeof port === "number" && Number.isFinite(port) ? port : DEFAULT_AGENT_PORT;
    } catch {
      // Not a desktop build or Tauri IPC unavailable — desktop calls will fall back.
    } finally {
      _desktopConnectionPromise = null;
    }
  })();

  return _desktopConnectionPromise;
};

export const initDesktopToken = async (): Promise<void> => {
  await initDesktopConnection();
};

export const resetDesktopConnection = (): void => {
  _agentPort = null;
  _desktopToken = null;
  _desktopConnectionPromise = null;
};

export const refreshDesktopConnection = async (): Promise<void> => {
  resetDesktopConnection();
  await initDesktopConnection();
};

export const agentHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (_desktopToken) {
    headers["X-Desktop-Token"] = _desktopToken;
  }
  return headers;
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Block until the desktop sidecar backend is reachable and authenticated.
 *
 * The sidecar process is spawned by Tauri, but the webview can mount before
 * the HTTP server has bound its port. This helper refreshes the token/port,
 * probes the backend with an authenticated request, and retries with backoff
 * until the backend responds successfully or the attempt budget is exhausted.
 */
export const waitForDesktopConnection = async (
  options: { maxAttempts?: number; initialDelayMs?: number } = {},
): Promise<void> => {
  if (!isTauri() && !isTauriWebview()) return;

  const { maxAttempts = 10, initialDelayMs = 300 } = options;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await refreshDesktopConnection();

      const headers = agentHeaders();
      if (!headers["X-Desktop-Token"]) {
        throw new Error("Desktop auth token not available");
      }

      const probeUrl = resolveApiUrl("/api/agent/keys");
      const res = await fetch(probeUrl, { headers });
      if (res.ok) {
        return;
      }

      throw new Error(`Backend probe failed: HTTP ${res.status}`);
    } catch (error) {
      const isLastAttempt = attempt === maxAttempts;
      if (isLastAttempt) {
        throw error instanceof Error
          ? error
          : new Error(String(error));
      }
      await sleep(initialDelayMs * attempt);
    }
  }
};
