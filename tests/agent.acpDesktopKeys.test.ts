import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { open } from "sqlite";
import sqlite3 from "sqlite3";

import { hydrateDesktopApiKeys, loadDesktopStoredApiKeys } from "../src/agent/acpRuntime";

describe("ACP desktop API key hydration", () => {
  const originalOpenAiKey = process.env.OPENAI_API_KEY;
  const originalDesktopDbPath = process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH;

  afterEach(() => {
    if (originalOpenAiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalOpenAiKey;
    }

    if (originalDesktopDbPath === undefined) {
      delete process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH;
    } else {
      process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH = originalDesktopDbPath;
    }
  });

  it("loads desktop-stored API keys into process.env when ACP starts", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "iris-acp-desktop-keys-"));
    const dbPath = path.join(tempDir, "iris_settings.db");

    try {
      const db = await open({ filename: dbPath, driver: sqlite3.Database });
      await db.exec(`CREATE TABLE app_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`);
      await db.run(
        `INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, datetime('now'))`,
        ["api_keys", JSON.stringify({ OPENAI_API_KEY: "sk-desktop-key" })],
      );
      await db.close();

      delete process.env.OPENAI_API_KEY;
      process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH = dbPath;

      await expect(loadDesktopStoredApiKeys()).resolves.toMatchObject({
        OPENAI_API_KEY: "sk-desktop-key",
      });

      const applied = await hydrateDesktopApiKeys();

      expect(applied).toContain("OPENAI_API_KEY");
      expect(process.env.OPENAI_API_KEY).toBe("sk-desktop-key");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("treats a fresh desktop database with no app_kv table as empty state", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "iris-acp-desktop-keys-empty-"));
    const dbPath = path.join(tempDir, "iris_settings.db");

    try {
      const db = await open({ filename: dbPath, driver: sqlite3.Database });
      await db.close();

      process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH = dbPath;

      await expect(loadDesktopStoredApiKeys()).resolves.toEqual({});
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
