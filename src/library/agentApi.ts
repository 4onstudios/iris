import { isTauri } from "./tauri";

const AGENT_PORT = 8080;

/**
 * Resolve a relative API path to a full URL.
 * In browser/dev mode: returns the path as-is (same-origin / webpack proxy).
 * In Tauri desktop mode: returns http://127.0.0.1:<port><path>.
 */
export const resolveApiUrl = (path: string): string => {
  if (typeof window === "undefined") return path;

  const protocol = window.location.protocol;
  const hostname = window.location.hostname;
  const isTauriWebviewHost =
    hostname === "tauri.localhost" ||
    hostname.endsWith(".tauri.localhost") ||
    protocol === "tauri:";

  if ((protocol === "http:" || protocol === "https:") && !isTauriWebviewHost) {
    return path;
  }

  if (isTauri() || isTauriWebviewHost) {
    return `http://127.0.0.1:${AGENT_PORT}${path}`;
  }

  return path;
};

/**
 * Returns headers that must be included on every request to the agent backend.
 * In Tauri mode this includes the per-launch auth token.
 */

// Per-launch desktop token, fetched once from the local server at startup.
let _desktopToken: string | null = null;

/**
 * Fetch the per-launch token from the Tauri invoke bridge and cache it.
 * Only available inside the Tauri webview — no HTTP roundtrip required.
 * Must be called once on startup before any key-management requests.
 * Safe to call multiple times — no-ops after the first successful fetch.
 */
export const initDesktopToken = async (): Promise<void> => {
  if (_desktopToken) return; // already initialised
  try {
    const { invoke } = await import("@tauri-apps/api/tauri");
    const token = await invoke<string>("get_desktop_token");
    _desktopToken = typeof token === "string" && token.length > 0 ? token : null;
  } catch {
    // Not a desktop build or Tauri IPC unavailable — key sync will be skipped.
  }
};

export const agentHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (_desktopToken) {
    headers["X-Desktop-Token"] = _desktopToken;
  }
  return headers;
};
