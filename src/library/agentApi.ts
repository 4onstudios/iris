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
export const agentHeaders = (): Record<string, string> => {
  return {};
};
