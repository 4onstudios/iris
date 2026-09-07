import { isTauri, fileSystem as tauriFs } from "./tauri";
import { tauriImport } from "./tauriImport";

const DESKTOP_WORKSPACE_STORAGE_KEY = "tauriDirectoryPath";
const DESKTOP_WORKSPACE_QUERY_KEY = "workspacePath";
const EMPTY_WORKSPACE_QUERY_KEY = "emptyWorkspace";
const DESKTOP_FRESH_WORKSPACE_KEY = "irisDesktopFreshWorkspace";
const EMPTY_WORKSPACE_LAUNCH_KEY = "irisEmptyWorkspaceLaunch";
const WINDOW_ID_STORAGE_KEY = "irisWindowId";

const canUseSessionStorage = () =>
  typeof window !== "undefined" && typeof window.sessionStorage !== "undefined";

const canUseLocalStorage = () =>
  typeof window !== "undefined" && typeof window.localStorage !== "undefined";

export const getDesktopWorkspacePath = (): string | null => {
  if (canUseSessionStorage()) {
    const sessionPath = window.sessionStorage.getItem(
      DESKTOP_WORKSPACE_STORAGE_KEY,
    );
    if (sessionPath) {
      return sessionPath;
    }
  }

  return null;
};

export const setDesktopWorkspacePath = (workspacePath: string) => {
  if (!workspacePath) {
    return;
  }

  if (canUseSessionStorage()) {
    window.sessionStorage.setItem(DESKTOP_WORKSPACE_STORAGE_KEY, workspacePath);
    window.sessionStorage.removeItem(EMPTY_WORKSPACE_LAUNCH_KEY);
  }
};

export const clearDesktopWorkspacePath = () => {
  if (canUseSessionStorage()) {
    window.sessionStorage.removeItem(DESKTOP_WORKSPACE_STORAGE_KEY);
  }
};

export const primeDesktopWorkspaceFromLaunch = () => {
  if (typeof window === "undefined" || !isTauri()) {
    return;
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get(EMPTY_WORKSPACE_QUERY_KEY) === "true") {
    if (canUseSessionStorage()) {
      window.sessionStorage.setItem(EMPTY_WORKSPACE_LAUNCH_KEY, "true");
      window.sessionStorage.setItem(DESKTOP_FRESH_WORKSPACE_KEY, "true");
    }
    params.delete(EMPTY_WORKSPACE_QUERY_KEY);
  }

  const workspacePath = params.get(DESKTOP_WORKSPACE_QUERY_KEY);
  if (!workspacePath && params.toString() === new URLSearchParams(window.location.search).toString()) {
    return;
  }

  if (workspacePath) {
    setDesktopWorkspacePath(workspacePath);
  }

  if (canUseSessionStorage()) {
    window.sessionStorage.setItem(DESKTOP_FRESH_WORKSPACE_KEY, "true");
  }

  params.delete(DESKTOP_WORKSPACE_QUERY_KEY);
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
};

export const consumeFreshDesktopWorkspaceLaunch = (): boolean => {
  if (!canUseSessionStorage()) {
    return false;
  }

  const isFreshLaunch =
    window.sessionStorage.getItem(DESKTOP_FRESH_WORKSPACE_KEY) === "true";
  if (isFreshLaunch) {
    window.sessionStorage.removeItem(DESKTOP_FRESH_WORKSPACE_KEY);
  }

  return isFreshLaunch;
};

export const consumeEmptyWorkspaceLaunch = (): boolean => {
  if (!canUseSessionStorage()) {
    return false;
  }

  const isEmptyLaunch =
    window.sessionStorage.getItem(EMPTY_WORKSPACE_LAUNCH_KEY) === "true";
  if (isEmptyLaunch) {
    window.sessionStorage.removeItem(EMPTY_WORKSPACE_LAUNCH_KEY);
  }

  return isEmptyLaunch;
};

export const hasEmptyWorkspaceLaunch = (): boolean =>
  canUseSessionStorage() &&
  window.sessionStorage.getItem(EMPTY_WORKSPACE_LAUNCH_KEY) === "true";

/**
 * Open a workspace in a desktop window.
 * If the workspace is already open in another window, focuses that window instead.
 * Otherwise, creates a new window.
 */
export const openDesktopWorkspaceWindow = async (
  workspacePath: string,
): Promise<boolean> => {
  if (!isTauri()) {
    return false;
  }

  const trimmedPath = workspacePath.trim();
  if (!trimmedPath) {
    return false;
  }

  // Prefer Rust-side window creation in Tauri v2 so window lifecycle and URL
  // routing are handled by WebviewWindowBuilder.
  try {
    const { invoke } = await tauriImport("@tauri-apps/api/tauri");
    const typedInvoke = invoke as (
      command: string,
      args?: unknown,
    ) => Promise<boolean>;

    console.log("[workspace-launch] Attempting Rust window open:", trimmedPath);
    const openedViaRust = await typedInvoke("open_workspace_window", {
      workspacePath: trimmedPath,
    });

    if (openedViaRust) {
      console.log("[workspace-launch] Rust window open succeeded");
      return true;
    }

    console.warn("[workspace-launch] Rust window open returned false");
    return false;
  } catch (error) {
    console.warn("Rust window open command failed:", error);
    return false;
  }
};

export const openEmptyDesktopWorkspaceWindow = async (): Promise<boolean> => {
  if (!isTauri()) {
    return false;
  }

  try {
    const { invoke } = await tauriImport("@tauri-apps/api/tauri");
    const typedInvoke = invoke as (
      command: string,
      args?: unknown,
    ) => Promise<boolean>;

    return await typedInvoke("open_empty_workspace_window");
  } catch (error) {
    console.warn("Rust empty workspace window command failed:", error);
    return false;
  }
};

/**
 * Open a workspace in a brand new desktop app instance (process).
 * This is used for "Open ... in New Window" semantics where users expect
 * a separate app instance, not just another webview window in the same process.
 */
export const openDesktopWorkspaceInNewInstance = async (
  workspacePath: string,
): Promise<boolean> => {
  if (!isTauri()) {
    return false;
  }

  const trimmedPath = workspacePath.trim();
  if (!trimmedPath) {
    return false;
  }

  try {
    const { invoke } = await tauriImport("@tauri-apps/api/tauri");
    const typedInvoke = invoke as (
      cmd: string,
      args?: unknown,
    ) => Promise<boolean>;

    return await typedInvoke("open_workspace_in_new_instance", {
      workspacePath: trimmedPath,
    });
  } catch (error) {
    console.warn("Failed to open workspace in new instance:", error);
    return false;
  }
};

/**
 * Get a stable, persistent window ID for this window.
 * Used for per-window tab/session persistence that survives app restarts.
 *
 * In Tauri mode: Returns the window's label (stable across app restarts).
 * In web mode: Returns undefined (uses global keys instead).
 *
 * Why window label instead of sessionStorage:
 * sessionStorage is cleared when the window closes, breaking restart recovery.
 * The Tauri window label is stable for the window's lifetime and can be queried
 * from the window API, allowing us to restore per-window state after app restart.
 */
export const getWindowId = (): string | undefined => {
  if (!isTauri()) {
    return undefined;
  }

  // In Tauri mode, use the window label (stable per-window identifier)
  // The label is set when the window is created and survives app restarts
  if (typeof window !== "undefined" && (window as any).__TAURI_LABEL__) {
    return (window as any).__TAURI_LABEL__;
  }

  // Fallback for cases where __TAURI_LABEL__ is not available
  // This should rarely happen, but we generate a new ID in that case
  if (!canUseSessionStorage()) {
    return "default-window";
  }

  let windowId = window.sessionStorage.getItem(WINDOW_ID_STORAGE_KEY);
  if (!windowId) {
    windowId = `window-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 9)}`;
    window.sessionStorage.setItem(WINDOW_ID_STORAGE_KEY, windowId);
  }

  return windowId;
};

/**
 * Clear the sessionStorage fallback ID (useful for cleanup/testing).
 * Note: The primary identifier (window label) cannot be cleared and survives app restarts.
 */
export const clearWindowId = () => {
  if (canUseSessionStorage()) {
    window.sessionStorage.removeItem(WINDOW_ID_STORAGE_KEY);
  }
};

/**
 * Global window registry (stored in localStorage).
 * Maps workspace paths to window IDs to prevent duplicate windows for the same workspace.
 * Format: { "/path/to/workspace": "window-id-string", ... }
 *
 * This is stored globally (not per-window) so all windows can see which workspaces are open.
 */
const WINDOW_REGISTRY_KEY = "irisWindowRegistry";

type WindowRegistry = Record<string, string>; // workspace path -> window ID

const getWindowRegistry = (): WindowRegistry => {
  if (!canUseLocalStorage()) {
    return {};
  }

  try {
    const registry = localStorage.getItem(WINDOW_REGISTRY_KEY);
    return registry ? JSON.parse(registry) : {};
  } catch {
    return {};
  }
};

/**
 * Parse workspace path from CLI args or from configured file associations.
 * Supports:
 * - AIRIS /path/to/workspace
 * - AIRIS --workspace /path/to/workspace
 * - AIRIS file:///path/to/workspace
 */
const normalizeCliValue = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const collectCliStringValues = (input: unknown): string[] => {
  if (Array.isArray(input)) {
    return input
      .map((item) => normalizeCliValue(item))
      .filter((item): item is string => Boolean(item));
  }

  if (input && typeof input === "object") {
    const values: string[] = [];

    Object.values(input as Record<string, unknown>).forEach((value) => {
      if (typeof value === "string") {
        const normalized = normalizeCliValue(value);
        if (normalized) {
          values.push(normalized);
        }
        return;
      }

      if (Array.isArray(value)) {
        values.push(...collectCliStringValues(value));
        return;
      }

      if (value && typeof value === "object") {
        // Tauri CLI often wraps values under { value: ... }
        const wrappedValue = (value as { value?: unknown }).value;
        if (typeof wrappedValue === "string") {
          const normalizedWrappedValue = normalizeCliValue(wrappedValue);
          if (normalizedWrappedValue) {
            values.push(normalizedWrappedValue);
          }
        } else if (Array.isArray(wrappedValue)) {
          values.push(...collectCliStringValues(wrappedValue));
        }

        values.push(...collectCliStringValues(value));
      }
    });

    return values;
  }

  return [];
};

const parseWorkspacePathFromArgs = (args: unknown): string | null => {
  const isLikelyExecutablePath = (value: string): boolean => {
    const normalized = value.replace(/\\/g, "/").toLowerCase();

    if (normalized.includes(".app/contents/macos/")) {
      return true;
    }

    const segments = normalized.split("/").filter(Boolean);
    const leaf = segments[segments.length - 1] || "";

    return (
      leaf === "airis" ||
      leaf === "airis.exe" ||
      leaf === "app" ||
      leaf === "app.exe"
    );
  };

  const values = collectCliStringValues(args)
    .map((value) => value.trim())
    .filter(Boolean)
    .filter((value) => !/^\.?airis$/i.test(value))
    .filter((value) => !isLikelyExecutablePath(value));

  if (values.length === 0) {
    return null;
  }

  const workspaceFlagIndex = values.findIndex(
    (value) => value === "--workspace" || value === "-w",
  );
  if (workspaceFlagIndex >= 0 && values[workspaceFlagIndex + 1]) {
    return values[workspaceFlagIndex + 1];
  }

  for (const value of values) {
    if (value.startsWith("file://")) {
      try {
        return decodeURIComponent(new URL(value).pathname);
      } catch {
        return value.replace(/^file:\/\//, "");
      }
    }
  }

  const likelyPath = [...values].reverse().find((value) => {
    if (value.startsWith("-")) return false;
    return value.includes("/") || value.includes("\\") || /^[A-Za-z]:/.test(value);
  });

  return likelyPath || null;
};

const resolveWorkspaceFromLaunchCandidate = async (
  candidatePath: string,
): Promise<string | null> => {
  const trimmed = candidatePath.trim();
  if (!trimmed) {
    return null;
  }

  try {
    await tauriFs.readDir(trimmed);
    return trimmed;
  } catch {
    // Candidate is likely a file path (e.g., file association); try parent folder.
  }

  const separatorIndex = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (separatorIndex <= 0) {
    return null;
  }

  const parentPath = trimmed.slice(0, separatorIndex);
  if (!parentPath) {
    return null;
  }

  try {
    await tauriFs.readDir(parentPath);
    return parentPath;
  } catch {
    return null;
  }
};

export const primeDesktopWorkspaceFromOsLaunch = async (): Promise<void> => {
  if (!isTauri() || typeof window === "undefined") {
    return;
  }

  // An explicitly empty window must not inherit the process launch arguments.
  // Check before importing the async CLI module so the marker wins races with
  // OS/CLI workspace priming.
  if (hasEmptyWorkspaceLaunch()) {
    return;
  }

  try {
    const cliModule = await tauriImport("@tauri-apps/plugin-cli").catch(() => null);

    const getMatches = (cliModule as { getMatches?: () => Promise<any> } | null)
      ?.getMatches;

    if (typeof getMatches !== "function") {
      return;
    }

    const matches = await getMatches();
    const candidatePath =
      parseWorkspacePathFromArgs(matches?.args) ||
      parseWorkspacePathFromArgs((matches as { argv?: unknown })?.argv) ||
      parseWorkspacePathFromArgs((matches as { raw?: unknown })?.raw);
    const normalizedPath = candidatePath?.trim();

    if (!normalizedPath) {
      return;
    }

    const launchWorkspacePath = await resolveWorkspaceFromLaunchCandidate(normalizedPath);
    if (!launchWorkspacePath) {
      return;
    }

    const isDevMode =
      typeof process !== "undefined" &&
      typeof process.env !== "undefined" &&
      process.env.NODE_ENV !== "production";
    if (isDevMode) {
      console.log("[workspace-launch] Resolved workspace path:", launchWorkspacePath);
    }

    setDesktopWorkspacePath(launchWorkspacePath);

    if (canUseSessionStorage()) {
      window.sessionStorage.setItem(DESKTOP_FRESH_WORKSPACE_KEY, "true");
    }

    const currentUrl = new URL(window.location.href);
    if (!currentUrl.searchParams.get(DESKTOP_WORKSPACE_QUERY_KEY)) {
      currentUrl.searchParams.set(DESKTOP_WORKSPACE_QUERY_KEY, launchWorkspacePath);
      window.history.replaceState(
        window.history.state,
        "",
        `${currentUrl.pathname}?${currentUrl.searchParams.toString()}${currentUrl.hash}`,
      );
    }
  } catch (error) {
    console.warn("Unable to prime desktop workspace from OS launch args:", error);
  }
};

const saveWindowRegistry = (registry: WindowRegistry) => {
  if (!canUseLocalStorage()) {
    return;
  }

  try {
    localStorage.setItem(WINDOW_REGISTRY_KEY, JSON.stringify(registry));
  } catch {
    // Storage full or unavailable
  }
};

/**
 * Check if a workspace is already open in another window.
 * Returns the window ID if found, null otherwise.
 */
export const findExistingWindowForWorkspace = (
  workspacePath: string,
): string | null => {
  if (!workspacePath) {
    return null;
  }

  const normalizedPath = workspacePath.trim();
  const registry = getWindowRegistry();
  return registry[normalizedPath] || null;
};

/**
 * Register the current window with a workspace path.
 * Call this when the window loads a workspace.
 */
export const registerWindowWorkspace = (workspacePath: string): void => {
  if (!workspacePath || !isTauri()) {
    return;
  }

  const normalizedPath = workspacePath.trim();
  const windowId = getWindowId();
  if (!windowId) {
    return;
  }
  const registry = getWindowRegistry();

  registry[normalizedPath] = windowId;
  saveWindowRegistry(registry);

  void tauriImport("@tauri-apps/api/tauri")
    .then(({ invoke }) =>
      invoke("register_workspace_window_for_current_webview", {
        workspacePath: normalizedPath,
      }),
    )
    .catch((error) => {
      console.warn("Unable to register workspace window with desktop host:", error);
    });

  console.log(`📌 Window ${windowId} registered for workspace: ${normalizedPath}`);
};

/**
 * Unregister the current window from its workspace.
 * Call this when the window is closing or changing workspaces.
 */
export const unregisterWindowWorkspace = (workspacePath?: string): void => {
  if (!isTauri()) {
    return;
  }

  void tauriImport("@tauri-apps/api/tauri")
    .then(({ invoke }) => invoke("unregister_workspace_window_for_current_webview"))
    .catch((error) => {
      console.warn("Unable to unregister workspace window from desktop host:", error);
    });

  const pathToUnregister = workspacePath || getDesktopWorkspacePath();
  if (!pathToUnregister) {
    return;
  }

  const normalizedPath = pathToUnregister.trim();
  const registry = getWindowRegistry();
  const windowId = getWindowId();

  // Only unregister if this window is the one registered for this path
  if (registry[normalizedPath] === windowId) {
    delete registry[normalizedPath];
    saveWindowRegistry(registry);
    console.log(`📌 Window ${windowId} unregistered from workspace: ${normalizedPath}`);
  }
};

/**
 * Focus an existing window by label.
 * Requires the window label (returned from openDesktopWorkspaceWindow).
 */
export const focusWindowByLabel = async (
  label: string,
): Promise<boolean> => {
  if (!isTauri()) {
    return false;
  }

  try {
    const { getCurrent } = await tauriImport("@tauri-apps/api/window");
    const allWindows = getCurrent().getAllWindows?.();

    if (!allWindows) {
      return false;
    }

    const targetWindow = allWindows.find(
      (w: { label?: string }) => w.label === label,
    );
    if (!targetWindow) {
      return false;
    }

    await targetWindow.setFocus();
    console.log(`✨ Focused window: ${label}`);
    return true;
  } catch (err) {
    console.warn("Failed to focus window:", err);
    return false;
  }
};

/**
 * Window state persistence for desktop app restart recovery.
 * Stores and restores app state (zoom, UI settings) per window.
 * Format: { "iris_window_state_<windowId>": { uiZoom, editorZoom, ... } }
 */

type WindowState = {
  uiZoom?: number;
  editorZoom?: number;
  isTerminalOpen?: boolean;
  terminalHeight?: number;
  isSidebarVisible?: boolean;
  isSplitView?: boolean;
  // Add more app state as needed
};

/**
 * Save window state to localStorage.
 * Called when window is closing or app state changes.
 */
export const saveWindowState = (
  windowId: string,
  state: Partial<WindowState>,
): void => {
  // Desktop-only feature: no-op in web mode
  if (!isTauri() || !windowId || !canUseLocalStorage()) {
    return;
  }

  try {
    const key = `iris_window_state_${windowId}`;
    const existing = localStorage.getItem(key);
    const currentState: WindowState = existing ? JSON.parse(existing) : {};
    const newState = { ...currentState, ...state };
    localStorage.setItem(key, JSON.stringify(newState));
    console.log(`💾 Saved window state for ${windowId}`);
  } catch {
    // Storage full or unavailable
  }
};

/**
 * Load window state from localStorage.
 * Called on app startup to restore UI state (desktop-only).
 * Returns null in web mode (no-op).
 */
export const loadWindowState = (windowId: string): WindowState | null => {
  // Desktop-only feature: no-op in web mode
  if (!isTauri() || !windowId || !canUseLocalStorage()) {
    return null;
  }

  try {
    const key = `iris_window_state_${windowId}`;
    const state = localStorage.getItem(key);
    if (!state) {
      return null;
    }

    const parsedState = JSON.parse(state) as WindowState;
    console.log(`📂 Loaded window state for ${windowId}`);
    return parsedState;
  } catch {
    return null;
  }
};

/**
 * Clear window state from localStorage.
 * Called when Settings > Clear All Data is clicked.
 */
export const clearWindowState = (windowId?: string): void => {
  // Desktop-only feature: no-op in web mode
  if (!isTauri() || !canUseLocalStorage()) {
    return;
  }

  try {
    if (windowId) {
      const key = `iris_window_state_${windowId}`;
      localStorage.removeItem(key);
      console.log(`🧹 Cleared window state for ${windowId}`);
    } else {
      // Clear all window state entries
      const keys = Object.keys(localStorage);
      keys.forEach((key) => {
        if (key.startsWith("iris_window_state_")) {
          localStorage.removeItem(key);
        }
      });
      console.log("🧹 Cleared all window states");
    }
  } catch {
    // Unavailable
  }
};