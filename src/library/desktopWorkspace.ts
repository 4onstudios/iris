import { isTauri } from "./tauri";
import { tauriImport } from "./tauriImport";

const DESKTOP_WORKSPACE_STORAGE_KEY = "tauriDirectoryPath";
const DESKTOP_WORKSPACE_QUERY_KEY = "workspacePath";
const DESKTOP_FRESH_WORKSPACE_KEY = "irisDesktopFreshWorkspace";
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

  if (!canUseLocalStorage()) {
    return null;
  }

  const legacyPath = window.localStorage.getItem(DESKTOP_WORKSPACE_STORAGE_KEY);
  if (legacyPath && canUseSessionStorage()) {
    window.sessionStorage.setItem(DESKTOP_WORKSPACE_STORAGE_KEY, legacyPath);
  }

  return legacyPath;
};

export const setDesktopWorkspacePath = (workspacePath: string) => {
  if (!workspacePath || !canUseSessionStorage()) {
    return;
  }

  window.sessionStorage.setItem(DESKTOP_WORKSPACE_STORAGE_KEY, workspacePath);
};

export const clearDesktopWorkspacePath = () => {
  if (canUseSessionStorage()) {
    window.sessionStorage.removeItem(DESKTOP_WORKSPACE_STORAGE_KEY);
  }

  if (canUseLocalStorage()) {
    window.localStorage.removeItem(DESKTOP_WORKSPACE_STORAGE_KEY);
  }
};

export const primeDesktopWorkspaceFromLaunch = () => {
  if (typeof window === "undefined" || !isTauri()) {
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const workspacePath = params.get(DESKTOP_WORKSPACE_QUERY_KEY);
  if (!workspacePath) {
    return;
  }

  setDesktopWorkspacePath(workspacePath);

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

  // Check if this workspace is already open in another window
  const existingWindowId = findExistingWindowForWorkspace(trimmedPath);
  if (existingWindowId) {
    console.log(
      `✨ Workspace already open in window ${existingWindowId}, focusing it...`,
    );
    // In Tauri v1, we can't directly focus by window ID
    // The next best thing is to log this and let the user manually switch
    // In a future upgrade to Tauri v2, we could use WebviewWindowExt::set_focus()
    // For now, we'll still open a new window but warn the user
    // TODO: When upgrading Tauri, implement window focusing via IPC
  }

  const { WebviewWindow } = await tauriImport("@tauri-apps/api/window");
  const folderName =
    trimmedPath.split(/[\\/]/).filter(Boolean).pop() || "Workspace";
  const query = new URLSearchParams({
    [DESKTOP_WORKSPACE_QUERY_KEY]: trimmedPath,
  });
  const label = `workspace-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  return await new Promise<boolean>((resolve) => {
    const nextWindow = new WebviewWindow(label, {
      url: `/?${query.toString()}`,
      title: `AIRIS - ${folderName}`,
      center: true,
      width: 1400,
      height: 900,
      minWidth: 1024,
      minHeight: 680,
      resizable: true,
      fullscreen: false,
      titleBarStyle: "Overlay",
      hiddenTitle: true,
      fileDropEnabled: false,
    });

    let settled = false;
    const finish = (result: boolean, error?: unknown) => {
      if (settled) {
        return;
      }

      settled = true;
      if (result) {
        resolve(true);
        return;
      }

      console.warn(
        "Failed to open workspace window:",
        error instanceof Error ? error.message : String(error),
      );
      resolve(false);
    };

    nextWindow.once("tauri://created", () => finish(true));
    nextWindow.once("tauri://error", (event) => finish(false, event.payload));
  });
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
  const registry = getWindowRegistry();

  registry[normalizedPath] = windowId;
  saveWindowRegistry(registry);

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

    const targetWindow = allWindows.find((w) => w.label === label);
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