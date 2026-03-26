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
 * Fetch the per-launch token from the agent server and cache it in memory.
 * Must be called once on startup (in Tauri context only) before any key
 * management requests are made. Safe to call multiple times — no-ops after
 * the first successful fetch.
 */
export const initDesktopToken = async (): Promise<void> => {
  if (_desktopToken) return; // already initialised
  try {
    const res = await fetch(`http://127.0.0.1:${AGENT_PORT}/api/agent/desktop-token`);
    if (res.ok) {
      const data = await res.json();
      _desktopToken = typeof data.token === "string" ? data.token : null;
    }
  } catch {
    // Server not ready yet or not a desktop build — callers handle the
    // resulting 403 gracefully via their own error handling.
  }
};

export const agentHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (_desktopToken) {
    headers["X-Desktop-Token"] = _desktopToken;
  }
  return headers;
};
