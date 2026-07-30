import Database from "@tauri-apps/plugin-sql";
import { isTauri, fileSystem as tauriFs } from "./tauri";
import { tauriImport } from "./tauriImport";

const WORKSPACES_DB_URL = "sqlite:iris_workspaces.db";
const WORKSPACES_TABLE_SQL = `CREATE TABLE IF NOT EXISTS workspaces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT UNIQUE NOT NULL,
  name TEXT,
  last_opened INTEGER NOT NULL
)`;

export type RecentWorkspace = {
  id: number;
  path: string;
  name: string | null;
  last_opened: number;
};

const hasDesktopInvokeBridge = (): boolean => {
  if (typeof window === "undefined") return false;
  const tauriGlobal = (window as any).__TAURI__;
  const invoke =
    tauriGlobal?.core?.invoke ||
    tauriGlobal?.tauri?.invoke ||
    tauriGlobal?.invoke;
  return typeof invoke === "function";
};

const getWorkspaceName = (workspacePath: string): string => {
  const segments = workspacePath.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] || workspacePath;
};

const ensureWorkspacesTable = async (db: Database): Promise<void> => {
  await db.execute(WORKSPACES_TABLE_SQL);
};

const canUseWorkspaceDb = (): boolean => isTauri() && hasDesktopInvokeBridge();

export const saveRecentWorkspace = async (workspacePath: string): Promise<void> => {
  const normalizedPath = workspacePath.trim();
  if (!normalizedPath || !canUseWorkspaceDb()) {
    return;
  }

  try {
    const db = await Database.load(WORKSPACES_DB_URL);
    await ensureWorkspacesTable(db);
    await db.execute(
      `INSERT INTO workspaces (path, name, last_opened)
       VALUES ($1, $2, $3)
       ON CONFLICT(path) DO UPDATE SET
         name = excluded.name,
         last_opened = excluded.last_opened`,
      [normalizedPath, getWorkspaceName(normalizedPath), Date.now()],
    );
  } catch (error) {
    console.warn("Failed to save recent workspace:", error);
  }
};

export const getRecentWorkspaces = async (limit = 10): Promise<RecentWorkspace[]> => {
  if (!canUseWorkspaceDb()) {
    return [];
  }

  try {
    const db = await Database.load(WORKSPACES_DB_URL);
    await ensureWorkspacesTable(db);
    const rows = await db.select<RecentWorkspace[]>(
      `SELECT id, path, name, last_opened
       FROM workspaces
       ORDER BY last_opened DESC
       LIMIT $1`,
      [Math.max(1, limit)],
    );

    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    console.warn("Failed to load recent workspaces:", error);
    return [];
  }
};

export const getMostRecentWorkspacePath = async (): Promise<string | null> => {
  const recents = await getRecentWorkspaces(1);
  return recents[0]?.path || null;
};

export const workspacePathExists = async (workspacePath: string): Promise<boolean> => {
  const normalizedPath = workspacePath.trim();
  if (!normalizedPath) {
    return false;
  }

  try {
    return await tauriFs.exists(normalizedPath);
  } catch {
    return false;
  }
};

export const removeRecentWorkspace = async (workspacePath: string): Promise<void> => {
  const normalizedPath = workspacePath.trim();
  if (!normalizedPath || !canUseWorkspaceDb()) {
    return;
  }

  try {
    const db = await Database.load(WORKSPACES_DB_URL);
    await ensureWorkspacesTable(db);
    await db.execute("DELETE FROM workspaces WHERE path = $1", [normalizedPath]);
  } catch (error) {
    console.warn("Failed to remove recent workspace:", error);
  }
};

/**
 * Register a workspace with the desktop's native recent-documents list so it
 * appears in the macOS Dock menu (like VS Code's recent workspaces).
 *
 * This is a no-op in web mode or if the Tauri invoke bridge is unavailable.
 */
export const noteRecentWorkspaceOnDesktop = async (
  workspacePath: string,
): Promise<void> => {
  const normalizedPath = workspacePath.trim();
  if (!normalizedPath || !isTauri() || !hasDesktopInvokeBridge()) {
    return;
  }

  try {
    const { invoke } = await tauriImport("@tauri-apps/api/tauri");
    const typedInvoke = invoke as (_cmd: string, _args?: unknown) => Promise<boolean>;
    await typedInvoke("note_recent_workspace", {
      workspacePath: normalizedPath,
    });
  } catch (error) {
    console.warn("Failed to note recent workspace on desktop:", error);
  }
};
