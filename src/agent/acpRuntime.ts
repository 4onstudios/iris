import { open } from "sqlite";
import sqlite3 from "sqlite3";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const ALLOWED_KEY_NAMES = new Set([
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "OLLAMA_BASE_URL",
  "OLLAMA_API_KEY",
  "HF_TOKEN",
]);

const hydratedDesktopKeys = new Map<string, string>();

export const reconcileHydratedDesktopApiKeys = (
  storedKeys: Record<string, string> | null,
): void => {
  if (storedKeys === null) return;

  const currentKeys = sanitizeApiKeys(storedKeys);
  for (const [name, hydratedValue] of hydratedDesktopKeys) {
    if (process.env[name] !== hydratedValue || currentKeys[name] !== hydratedValue) {
      if (process.env[name] === hydratedValue) {
        delete process.env[name];
      }
      hydratedDesktopKeys.delete(name);
    }
  }
};

export const sanitizeApiKeys = (
  rawKeys?: Record<string, unknown> | null,
): Record<string, string> => {
  if (!rawKeys || typeof rawKeys !== "object") {
    return {};
  }

  const sanitized: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawKeys)) {
    if (!ALLOWED_KEY_NAMES.has(key)) {
      continue;
    }
    if (!/^[A-Z0-9_]+$/.test(key)) {
      continue;
    }
    if (typeof val !== "string") {
      continue;
    }
    const trimmed = val.trim();
    // Prevent newlines or null control characters in environment variables
    if (trimmed && !/[\r\n\0]/.test(trimmed)) {
      sanitized[key] = trimmed;
    }
  }

  return sanitized;
};

const ensureDesktopKeysTable = async (
  db: Awaited<ReturnType<typeof open>>,
): Promise<void> => {
  await db.exec(`CREATE TABLE IF NOT EXISTS app_kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
};

export const loadDesktopStoredApiKeys = async (): Promise<Record<string, string> | null> => {
  for (const dbPath of getDesktopApiKeysDbCandidates()) {
    try {
      await fs.access(dbPath);
    } catch {
      continue;
    }

    try {
      const db = await open({
        filename: dbPath,
        driver: sqlite3.Database,
      });

      try {
        await ensureDesktopKeysTable(db);

        const row = await db.get<{ value: string }>(
          "SELECT value FROM app_kv WHERE key = ? LIMIT 1",
          ["api_keys"],
        );

        const raw = row?.value;
        if (!raw) {
          return {};
        }

        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object"
          ? (parsed as Record<string, string>)
          : {};
      } finally {
        await db.close();
      }
    } catch (error) {
      console.warn("Failed to load desktop API keys for ACP:", error);
    }
  }

  return null;
};

export const hydrateDesktopApiKeys = async (): Promise<string[]> => {
  const desktopKeys = await loadDesktopStoredApiKeys();
  if (!desktopKeys) {
    return [];
  }

  const applied: string[] = [];
  for (const [name, value] of Object.entries(desktopKeys)) {
    if (!ALLOWED_KEY_NAMES.has(name)) continue;

    const trimmedValue = typeof value === "string" ? value.trim() : "";
    if (!trimmedValue || process.env[name]?.trim()) {
      continue;
    }

    process.env[name] = trimmedValue;
    hydratedDesktopKeys.set(name, trimmedValue);
    applied.push(name);
  }

  if (applied.length > 0) {
    console.log("Loaded desktop API keys for ACP:", applied.join(", "));
  }

  return applied;
};

export const getRequiredRuntimeKeys = (modelId: string): string[] => {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized) {
    return ["OPENAI_API_KEY"];
  }

  if (normalized.startsWith("claude")) {
    return ["ANTHROPIC_API_KEY"];
  }

  if (normalized.startsWith("gemini") || normalized.startsWith("google/")) {
    return ["GOOGLE_GENERATIVE_AI_API_KEY"];
  }

  if (normalized.startsWith("openrouter/")) {
    return ["OPENROUTER_API_KEY"];
  }

  if (normalized.startsWith("huggingface/") || normalized.endsWith(":fireworks-ai")) {
    return ["HF_TOKEN"];
  }

  if (normalized.startsWith("ollama/") || normalized.startsWith("local/")) {
    return [];
  }

  if (normalized.includes("/")) {
    return ["OPENROUTER_API_KEY"];
  }

  if (normalized.startsWith("gpt") || normalized.startsWith("o1") || normalized.startsWith("o3")) {
    return ["OPENAI_API_KEY"];
  }

  return ["OPENAI_API_KEY"];
};

export const assertAcpRuntimeIsConfigured = (modelId: string): void => {
  const requiredKeys = getRequiredRuntimeKeys(modelId);
  for (const keyName of requiredKeys) {
    if (process.env[keyName]?.trim()) {
      return;
    }
  }

  if (requiredKeys.length === 0) {
    return;
  }

  const keyList = requiredKeys.join(" or ");
  throw new Error(
    `ACP model '${modelId}' requires ${keyList}. Set it in Iris Settings or provide it in the environment before running the agent.`,
  );
};

const getDesktopApiKeysDbCandidates = (): string[] => {
  const override = process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH?.trim();
  if (override) {
    return [override];
  }

  const appId = "com.airis.dev";
  const homeDir = os.homedir();

  if (process.platform === "darwin") {
    return [path.join(homeDir, "Library", "Application Support", appId, "iris_settings.db")];
  }

  if (process.platform === "win32") {
    const appDataDir = process.env.APPDATA || path.join(homeDir, "AppData", "Roaming");
    return [path.join(appDataDir, appId, "iris_settings.db")];
  }

  const xdgDataDir = process.env.XDG_DATA_HOME || path.join(homeDir, ".local", "share");
  return [
    path.join(xdgDataDir, appId, "iris_settings.db"),
    path.join(homeDir, ".config", appId, "iris_settings.db"),
  ];
};
