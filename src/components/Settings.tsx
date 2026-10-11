import React, { useState, useEffect, useCallback } from "react";
import Database from "@tauri-apps/plugin-sql";
import MonacoEditor from "@monaco-editor/react";
import type { Monaco } from "@monaco-editor/react";
import type * as MonacoType from "monaco-editor";
import { Edit, AiAgent, Close, Lightbulb, Key } from "./icons";
import {
  APP_UI_ZOOM_CONFIG,
  APP_ZOOM_STORAGE_KEYS,
  uiZoomLevelToScale,
} from "../library/appZoom";
import { EDITOR_THEME_STORAGE_KEY } from "../library/editorTheme";
import { SKILLS_STORAGE_KEY, useSkillsPreferences } from "../hooks/useSkillsPreferences";
import { ICON_SIZE } from "../library/iconSizes";
import { useTheme } from "../contexts/ThemeContext";
import { THEME_MODES } from "../library/theme";
import { clearDesktopWorkspacePath, clearWindowState } from "../library/desktopWorkspace";
import { isTauri, dialog, shell } from "../library/tauri";
import {
  resolveApiUrl,
  agentHeaders,
  initDesktopConnection,
  refreshDesktopConnection,
} from "../library/agentApi";
import { eventBus, Events } from "../library/eventBus";
import { clearAllDiffs } from "../library/diff";
import {
  checkLocalRuntimeConnection,
  DEFAULT_LOCAL_RUNTIME_API_KEY,
  DEFAULT_LOCAL_RUNTIME_BASE_URL,
  API_KEYS_STORAGE_KEY,
} from "../library/localRuntime";
import {
  MCP_SERVERS_STORAGE_KEY,
  MAX_MCP_SERVERS,
  loadMcpServersFromStorage,
  saveMcpServersToStorage,
  normalizeMcpServerCommandLine,
  sanitizeMcpServer,
  findDuplicateMcpServerNames,
  getMcpAccessToken,
  setMcpAccessToken,
  type McpServerConfig,
} from "../library/mcpSettings";
import { defineMonacoThemes, getThemeName } from "../library/monacoTheme";
import { MONACO_LOADING_SPINNER } from "./MonacoTabEditor";
import { clearLocalChatSessionStorage } from "../library/chatSessionStore";
import {
  parseTerminalAutoApproveRulesJson,
  TERMINAL_AUTO_APPROVE_RULES_STORAGE_KEY,
} from "../terminal/autoApproveSettings";
import {
  DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS,
  loadTerminalAllowOutsideWorkspaceLinks,
  parseTerminalAllowOutsideWorkspaceLinks,
  TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_STORAGE_KEY,
} from "../terminal/linkSettings";
import { getAvailableModels } from "./ModelSelector";
import "../styles/Settings.css";

type SettingsProps = {
  isOpen: boolean;
  onClose: () => void;
  uiZoom?: number;
  onUiZoomChange?: (_value: number) => void;
};

type ThemeOption = {
  value: string;
  label: string;
};

type ThemeGroup = {
  group: string;
  options: ThemeOption[];
};

type SettingItem = {
  id: string;
  label: string;
  description: string;
  type: "toggle" | "number" | "text" | "textarea" | "select";
  value: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  placeholder?: string;
  rows?: number;
  options?: Array<ThemeGroup | ThemeOption>;
};

type AppSettings = {
  autoSave: boolean;
  autoSaveDelay: number;
  editorMouseWheelZoom: boolean;
  agentMaxSteps: number;
  preferredAgentId: string;
  enableSlashCommands: boolean;
  useMastraObservationalMemory: boolean;
  observationalModel: string;
  observationalScope: "resource" | "thread";
  observationMessageTokens: number;
  reflectionObservationTokens: number;
  observationPreviousTokens: number;
  observationalActivateAfterIdle: number;
  observationalActivateOnProviderChange: boolean;
  terminalAutoApproveRulesJson: string;
  terminalAllowOutsideWorkspaceLinks: boolean;
  composerTabSize: number;
  composerInsertSpaces: boolean;
  diffCollapseUnchangedRegions: boolean;
  diffShowMovedBlocks: boolean;
};

type ProviderConfigField = {
  id: string;
  label: string;
  placeholder: string;
  description: string;
  secret?: boolean;
};

type McpServerType = "command" | "http";

type McpInspectState = {
  status: "idle" | "checking" | "ok" | "error";
  message?: string;
  tools?: Array<{ name: string; description?: string }>;
};

// Settings keys
const SETTINGS_KEYS = {
  AUTO_SAVE: "settings.autoSave",
  AUTO_SAVE_DELAY: "settings.autoSaveDelay",
  EDITOR_MOUSE_WHEEL_ZOOM: "settings.editorMouseWheelZoom",
  AGENT_MAX_STEPS: "settings.agentMaxSteps",
  PREFERRED_AGENT_ID: "settings.preferredAgentId",
  ENABLE_SLASH_COMMANDS: "settings.enableSlashCommands",
  USE_MASTRA_OBSERVATIONAL_MEMORY: "settings.useMastraObservationalMemory",
  OBSERVATIONAL_MODEL: "settings.observationalModel",
  OBSERVATIONAL_SCOPE: "settings.observationalScope",
  OBSERVATION_MESSAGE_TOKENS: "settings.observationMessageTokens",
  REFLECTION_OBSERVATION_TOKENS: "settings.reflectionObservationTokens",
  OBSERVATION_PREVIOUS_TOKENS: "settings.observationPreviousTokens",
  OBSERVATIONAL_ACTIVATE_AFTER_IDLE: "settings.observationalActivateAfterIdle",
  OBSERVATIONAL_ACTIVATE_ON_PROVIDER_CHANGE:
    "settings.observationalActivateOnProviderChange",
  TERMINAL_AUTO_APPROVE_RULES_JSON: TERMINAL_AUTO_APPROVE_RULES_STORAGE_KEY,
  TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS:
    TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_STORAGE_KEY,
  COMPOSER_TAB_SIZE: "settings.composerTabSize",
  COMPOSER_INSERT_SPACES: "settings.composerInsertSpaces",
  DIFF_COLLAPSE_UNCHANGED_REGIONS: "settings.diffCollapseUnchangedRegions",
  DIFF_SHOW_MOVED_BLOCKS: "settings.diffShowMovedBlocks",
};

// API key definitions
const API_KEY_PROVIDERS: ProviderConfigField[] = [
  {
    id: "OPENAI_API_KEY",
    label: "OpenAI",
    placeholder: "sk-...",
    description: "Required for OpenAI models; also used by Codex ACP if no Codex API key is set",
    secret: true,
  },
  {
    id: "CODEX_API_KEY",
    label: "Codex API Key",
    placeholder: "sk-...",
    description: "Optional Codex ACP override. Uses the OpenAI key above if blank; stored locally and passed only to Codex ACP.",
    secret: true,
  },
  {
    id: "ANTHROPIC_API_KEY",
    label: "Anthropic",
    placeholder: "sk-ant-...",
    description: "Required for Claude Opus, Sonnet, and Haiku models",
    secret: true,
  },
  {
    id: "GOOGLE_GENERATIVE_AI_API_KEY",
    label: "Google AI",
    placeholder: "AI...",
    description: "Required for Gemini Pro and other Google AI models",
    secret: true,
  },
  {
    id: "OPENROUTER_API_KEY",
    label: "OpenRouter",
    placeholder: "sk-or-...",
    description:
      "Unified key for OpenRouter models (any 'openrouter/...' model slug)",
    secret: true,
  },
  {
    id: "OPENROUTER_BASE_URL",
    label: "OpenRouter Base URL",
    placeholder: "https://openrouter.ai/api/v1",
    description:
      "Optional override for the OpenRouter API endpoint",
    secret: false,
  },
  {
    id: "OLLAMA_BASE_URL",
    label: "Local Model Base URL",
    placeholder: "http://127.0.0.1:11434/v1",
    description:
      "OpenAI-compatible base URL for USB-local runtimes like Ollama",
    secret: false,
  },
  {
    id: "OLLAMA_API_KEY",
    label: "Local Model API Key",
    placeholder: "ollama",
    description:
      "Optional API key for local OpenAI-compatible runtime (defaults to 'ollama')",
    secret: true,
  },
  {
    id: "HF_TOKEN",
    label: "HuggingFace",
    placeholder: "hf_...",
    description:
      "Required for HuggingFace router models (any 'huggingface/...' model slug)",
    secret: true,
  },
];

const LOCAL_RUNTIME_LAST_TESTED_KEY = "settings.localRuntimeLastTestedAt";
const DESKTOP_KEYS_DB_URL = "sqlite:iris_settings.db";
const DESKTOP_KEYS_ROW_KEY = "api_keys";

const hasDesktopInvokeBridge = (): boolean => {
  return isTauri();
};

const normalizeApiKeysRecord = (keys: Record<string, string>): Record<string, string> => {
  return Object.fromEntries(
    Object.entries(keys || {}).map(([key, value]) => [
      key,
      typeof value === "string" ? value.trim() : "",
    ]),
  );
};

const DESKTOP_SYNC_CREDENTIAL_KEYS = new Set([
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "OPENROUTER_API_KEY",
  "HF_TOKEN",
]);

const hasAnyDesktopSyncCredential = (keys: Record<string, string>): boolean =>
  API_KEY_PROVIDERS.some(
    ({ id }) =>
      DESKTOP_SYNC_CREDENTIAL_KEYS.has(id) && (keys[id] || "").trim().length > 0,
  );

const mergeMissingApiKeys = (
  localKeys: Record<string, string>,
  fallbackKeys: Record<string, string>,
): { merged: Record<string, string>; changed: boolean } => {
  const merged = normalizeApiKeysRecord(localKeys);
  let changed = false;

  for (const { id } of API_KEY_PROVIDERS) {
    const localValue = (merged[id] || "").trim();
    const fallbackValue = (fallbackKeys[id] || "").trim();

    if (localValue.length === 0 && fallbackValue.length > 0) {
      merged[id] = fallbackValue;
      changed = true;
    }
  }

  return { merged, changed };
};

const buildApiKeysPayload = (keys: Record<string, string>): Record<string, string> => {
  const normalized = normalizeApiKeysRecord(keys);
  return Object.fromEntries(
    API_KEY_PROVIDERS
      .filter(({ id }) => id !== "CODEX_API_KEY" && Object.prototype.hasOwnProperty.call(normalized, id))
      .map(({ id }) => [id, normalized[id] || ""]),
  );
};

const COLOR_THEME_OPTIONS = [
  {
    group: "Dark Themes",
    options: [
      {
        value: THEME_MODES.dark,
        label: "Dark",
      },
      {
        value: THEME_MODES.prismDark,
        label: "Prism Dark",
      },
      {
        value: THEME_MODES.githubDark,
        label: "GitHub Dark",
      },
      {
        value: THEME_MODES.oneDark,
        label: "One Dark",
      },
      {
        value: THEME_MODES.atomDark,
        label: "Atom Dark",
      },
      {
        value: THEME_MODES.dracula,
        label: "Dracula",
      },
      {
        value: THEME_MODES.okaidia,
        label: "Okaidia",
      },
      {
        value: THEME_MODES.funky,
        label: "Funky",
      },
      {
        value: THEME_MODES.hopscotch,
        label: "Hopscotch",
      },
      {
        value: THEME_MODES.pojoaque,
        label: "Pojoaque",
      },
      {
        value: THEME_MODES.tokyoNight,
        label: "Tokyo Night",
      },
      {
        value: THEME_MODES.twilight,
        label: "Twilight",
      },
      {
        value: THEME_MODES.xonokai,
        label: "Xonokai",
      },
    ],
  },
  {
    group: "Light Themes",
    options: [
      {
        value: THEME_MODES.light,
        label: "Light",
      },
      {
        value: THEME_MODES.quietLight,
        label: "Quiet Light",
      },
      {
        value: THEME_MODES.prismLight,
        label: "Prism Light",
      },
      {
        value: THEME_MODES.coy,
        label: "Coy",
      },
      {
        value: THEME_MODES.solarizedLight,
        label: "Solarized Light",
      },
      {
        value: THEME_MODES.tomorrow,
        label: "Tomorrow",
      },
    ],
  },
];

const CHEAP_OBSERVATIONAL_MODEL_OPTIONS: ThemeOption[] = (() => {
  const cheapModels = getAvailableModels()
    .filter((model) => model.tier <= 2)
    .map((model) => ({
      value: model.id,
      label: `${model.name} (${model.provider})`,
    }));

  // Keep a direct, low-cost default available even if not in the selector list.
  const fallback = {
    value: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash (Google)",
  };

  if (!cheapModels.some((option) => option.value === fallback.value)) {
    cheapModels.unshift(fallback);
  }

  return cheapModels;
})();

const parseStoredInteger = (value: string | null, fallback: number): number => {
  if (value === null) return fallback;

  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

// Default settings
const DEFAULT_SETTINGS = {
  autoSave: false,
  autoSaveDelay: 2000, // 2 seconds
  editorMouseWheelZoom: false,
  agentMaxSteps: 50,
  preferredAgentId: "iris",
  enableSlashCommands: true,
  useMastraObservationalMemory: false,
  observationalModel: "google/gemini-2.5-flash",
  observationalScope: "resource" as "resource" | "thread",
  observationMessageTokens: 4000,
  reflectionObservationTokens: 8000,
  observationPreviousTokens: 0,
  observationalActivateAfterIdle: 0,
  observationalActivateOnProviderChange: true,
  terminalAutoApproveRulesJson: "",
  terminalAllowOutsideWorkspaceLinks:
    DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS,
  composerTabSize: 2,
  composerInsertSpaces: true,
  diffCollapseUnchangedRegions: false,
  diffShowMovedBlocks: false,
};

// Settings storage
const loadSettings = () => {
  try {
    const autoSave = localStorage.getItem(SETTINGS_KEYS.AUTO_SAVE);
    const autoSaveDelay = localStorage.getItem(SETTINGS_KEYS.AUTO_SAVE_DELAY);
    const editorMouseWheelZoom = localStorage.getItem(
      SETTINGS_KEYS.EDITOR_MOUSE_WHEEL_ZOOM,
    );
    const agentMaxSteps = localStorage.getItem(SETTINGS_KEYS.AGENT_MAX_STEPS);
    const preferredAgentId = localStorage.getItem(SETTINGS_KEYS.PREFERRED_AGENT_ID);
    const enableSlashCommands = localStorage.getItem(
      SETTINGS_KEYS.ENABLE_SLASH_COMMANDS,
    );
    const useMastraObservationalMemory = localStorage.getItem(
      SETTINGS_KEYS.USE_MASTRA_OBSERVATIONAL_MEMORY,
    );
    const observationalModel = localStorage.getItem(
      SETTINGS_KEYS.OBSERVATIONAL_MODEL,
    );
    const observationalScope = localStorage.getItem(
      SETTINGS_KEYS.OBSERVATIONAL_SCOPE,
    );
    const observationMessageTokens = localStorage.getItem(
      SETTINGS_KEYS.OBSERVATION_MESSAGE_TOKENS,
    );
    const reflectionObservationTokens = localStorage.getItem(
      SETTINGS_KEYS.REFLECTION_OBSERVATION_TOKENS,
    );
    const observationPreviousTokens = localStorage.getItem(
      SETTINGS_KEYS.OBSERVATION_PREVIOUS_TOKENS,
    );
    const observationalActivateAfterIdle = localStorage.getItem(
      SETTINGS_KEYS.OBSERVATIONAL_ACTIVATE_AFTER_IDLE,
    );
    const observationalActivateOnProviderChange = localStorage.getItem(
      SETTINGS_KEYS.OBSERVATIONAL_ACTIVATE_ON_PROVIDER_CHANGE,
    );
    const terminalAutoApproveRulesJson = localStorage.getItem(
      SETTINGS_KEYS.TERMINAL_AUTO_APPROVE_RULES_JSON,
    );
    const terminalAllowOutsideWorkspaceLinks = localStorage.getItem(
      SETTINGS_KEYS.TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS,
    );
    const composerTabSize = localStorage.getItem(SETTINGS_KEYS.COMPOSER_TAB_SIZE);
    const composerInsertSpaces = localStorage.getItem(
      SETTINGS_KEYS.COMPOSER_INSERT_SPACES,
    );
    const diffCollapseUnchangedRegions = localStorage.getItem(
      SETTINGS_KEYS.DIFF_COLLAPSE_UNCHANGED_REGIONS,
    );
    const diffShowMovedBlocks = localStorage.getItem(
      SETTINGS_KEYS.DIFF_SHOW_MOVED_BLOCKS,
    );

    return {
      autoSave:
        autoSave !== null ? JSON.parse(autoSave) : DEFAULT_SETTINGS.autoSave,
      autoSaveDelay:
        parseStoredInteger(autoSaveDelay, DEFAULT_SETTINGS.autoSaveDelay),
      editorMouseWheelZoom:
        editorMouseWheelZoom !== null
          ? JSON.parse(editorMouseWheelZoom)
          : DEFAULT_SETTINGS.editorMouseWheelZoom,
      agentMaxSteps:
        parseStoredInteger(agentMaxSteps, DEFAULT_SETTINGS.agentMaxSteps),
      preferredAgentId:
        preferredAgentId !== null
          ? preferredAgentId
          : DEFAULT_SETTINGS.preferredAgentId,
      enableSlashCommands:
        enableSlashCommands !== null
          ? JSON.parse(enableSlashCommands)
          : DEFAULT_SETTINGS.enableSlashCommands,
      useMastraObservationalMemory:
        useMastraObservationalMemory !== null
          ? JSON.parse(useMastraObservationalMemory)
          : DEFAULT_SETTINGS.useMastraObservationalMemory,
      observationalModel:
        observationalModel !== null && observationalModel.trim().length > 0
          ? observationalModel.trim()
          : DEFAULT_SETTINGS.observationalModel,
      observationalScope:
        observationalScope === "thread" || observationalScope === "resource"
          ? observationalScope
          : DEFAULT_SETTINGS.observationalScope,
      observationMessageTokens:
        parseStoredInteger(
          observationMessageTokens,
          DEFAULT_SETTINGS.observationMessageTokens,
        ),
      reflectionObservationTokens:
        parseStoredInteger(
          reflectionObservationTokens,
          DEFAULT_SETTINGS.reflectionObservationTokens,
        ),
      observationPreviousTokens:
        parseStoredInteger(
          observationPreviousTokens,
          DEFAULT_SETTINGS.observationPreviousTokens,
        ),
      observationalActivateAfterIdle:
        Math.max(
          0,
          parseStoredInteger(
            observationalActivateAfterIdle,
            DEFAULT_SETTINGS.observationalActivateAfterIdle,
          ),
        ),
      observationalActivateOnProviderChange:
        observationalActivateOnProviderChange !== null
          ? JSON.parse(observationalActivateOnProviderChange)
          : DEFAULT_SETTINGS.observationalActivateOnProviderChange,
      terminalAutoApproveRulesJson:
        terminalAutoApproveRulesJson !== null
          ? terminalAutoApproveRulesJson
          : DEFAULT_SETTINGS.terminalAutoApproveRulesJson,
      terminalAllowOutsideWorkspaceLinks:
        terminalAllowOutsideWorkspaceLinks !== null
          ? parseTerminalAllowOutsideWorkspaceLinks(
              terminalAllowOutsideWorkspaceLinks,
            )
          : loadTerminalAllowOutsideWorkspaceLinks(localStorage),
      composerTabSize:
        parseStoredInteger(composerTabSize, DEFAULT_SETTINGS.composerTabSize),
      composerInsertSpaces:
        composerInsertSpaces !== null
          ? JSON.parse(composerInsertSpaces)
          : DEFAULT_SETTINGS.composerInsertSpaces,
      diffCollapseUnchangedRegions:
        diffCollapseUnchangedRegions !== null
          ? JSON.parse(diffCollapseUnchangedRegions)
          : DEFAULT_SETTINGS.diffCollapseUnchangedRegions,
      diffShowMovedBlocks:
        diffShowMovedBlocks !== null
          ? JSON.parse(diffShowMovedBlocks)
          : DEFAULT_SETTINGS.diffShowMovedBlocks,
    };
  } catch (err) {
    console.error("Error loading settings:", err);
    return { ...DEFAULT_SETTINGS };
  }
};

const saveSettings = (settings: AppSettings) => {
  try {
    localStorage.setItem(
      SETTINGS_KEYS.AUTO_SAVE,
      JSON.stringify(settings.autoSave),
    );
    localStorage.setItem(
      SETTINGS_KEYS.AUTO_SAVE_DELAY,
      settings.autoSaveDelay.toString(),
    );
    localStorage.setItem(
      SETTINGS_KEYS.EDITOR_MOUSE_WHEEL_ZOOM,
      JSON.stringify(settings.editorMouseWheelZoom),
    );
    localStorage.setItem(
      SETTINGS_KEYS.AGENT_MAX_STEPS,
      settings.agentMaxSteps.toString(),
    );
    localStorage.setItem(
      SETTINGS_KEYS.PREFERRED_AGENT_ID,
      settings.preferredAgentId,
    );
    localStorage.setItem(
      SETTINGS_KEYS.ENABLE_SLASH_COMMANDS,
      JSON.stringify(settings.enableSlashCommands),
    );
    localStorage.setItem(
      SETTINGS_KEYS.USE_MASTRA_OBSERVATIONAL_MEMORY,
      JSON.stringify(settings.useMastraObservationalMemory),
    );
    localStorage.setItem(
      SETTINGS_KEYS.OBSERVATIONAL_MODEL,
      settings.observationalModel,
    );
    localStorage.setItem(
      SETTINGS_KEYS.OBSERVATIONAL_SCOPE,
      settings.observationalScope,
    );
    localStorage.setItem(
      SETTINGS_KEYS.OBSERVATION_MESSAGE_TOKENS,
      settings.observationMessageTokens.toString(),
    );
    localStorage.setItem(
      SETTINGS_KEYS.REFLECTION_OBSERVATION_TOKENS,
      settings.reflectionObservationTokens.toString(),
    );
    localStorage.setItem(
      SETTINGS_KEYS.OBSERVATION_PREVIOUS_TOKENS,
      settings.observationPreviousTokens.toString(),
    );
    localStorage.setItem(
      SETTINGS_KEYS.OBSERVATIONAL_ACTIVATE_AFTER_IDLE,
      settings.observationalActivateAfterIdle.toString(),
    );
    localStorage.setItem(
      SETTINGS_KEYS.OBSERVATIONAL_ACTIVATE_ON_PROVIDER_CHANGE,
      JSON.stringify(settings.observationalActivateOnProviderChange),
    );
    localStorage.setItem(
      SETTINGS_KEYS.TERMINAL_AUTO_APPROVE_RULES_JSON,
      settings.terminalAutoApproveRulesJson,
    );
    localStorage.setItem(
      SETTINGS_KEYS.TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS,
      JSON.stringify(settings.terminalAllowOutsideWorkspaceLinks),
    );
    localStorage.setItem(
      SETTINGS_KEYS.COMPOSER_TAB_SIZE,
      settings.composerTabSize.toString(),
    );
    localStorage.setItem(
      SETTINGS_KEYS.COMPOSER_INSERT_SPACES,
      JSON.stringify(settings.composerInsertSpaces),
    );
    localStorage.setItem(
      SETTINGS_KEYS.DIFF_COLLAPSE_UNCHANGED_REGIONS,
      JSON.stringify(settings.diffCollapseUnchangedRegions),
    );
    localStorage.setItem(
      SETTINGS_KEYS.DIFF_SHOW_MOVED_BLOCKS,
      JSON.stringify(settings.diffShowMovedBlocks),
    );
  } catch (err) {
    console.error("Error saving settings:", err);
  }
};

// Export settings API for use in other components
export const getSettings = loadSettings;

export const getSetting = (key: keyof AppSettings) => {
  const settings = loadSettings();
  return settings[key];
};

export const updateSetting = (key: keyof AppSettings, value: AppSettings[keyof AppSettings]) => {
  const settings = loadSettings();
  settings[key] = value as never;
  saveSettings(settings);
  // Dispatch event for components to listen
  window.dispatchEvent(
    new CustomEvent("settingsChanged", { detail: { key, value, settings } }),
  );
};

// ── API Key helpers ─────────────────────────────────────────────────
const loadApiKeys = (): Record<string, string> => {
  try {
    const raw = localStorage.getItem(API_KEYS_STORAGE_KEY);
    return raw ? normalizeApiKeysRecord(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
};

const persistApiKeys = (keys: Record<string, string>) => {
  const normalized = normalizeApiKeysRecord(keys);
  try {
    localStorage.setItem(API_KEYS_STORAGE_KEY, JSON.stringify(normalized));
  } catch (err) {
    console.warn("Failed to persist API keys to local storage:", err);
    throw err;
  }
  if (isTauri()) {
    void persistApiKeysToDesktopDb(normalized);
  }
};

const ensureDesktopKeysTable = async (db: Database): Promise<void> => {
  await db.execute(
    `CREATE TABLE IF NOT EXISTS app_kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
};

const loadApiKeysFromDesktopDb = async (): Promise<Record<string, string> | null> => {
  if (!isTauri() || !hasDesktopInvokeBridge()) return null;

  try {
    const db = await Database.load(DESKTOP_KEYS_DB_URL);
    await ensureDesktopKeysTable(db);
    const rows = await db.select<Array<{ value: string }>>(
      "SELECT value FROM app_kv WHERE key = $1 LIMIT 1",
      [DESKTOP_KEYS_ROW_KEY],
    );

    const raw = rows?.[0]?.value;
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? normalizeApiKeysRecord(parsed as Record<string, string>)
      : {};
  } catch (err) {
    console.warn("Failed to load API keys from desktop database:", err);
    return null;
  }
};

const persistApiKeysToDesktopDb = async (keys: Record<string, string>): Promise<void> => {
  if (!isTauri() || !hasDesktopInvokeBridge()) return;

  try {
    const db = await Database.load(DESKTOP_KEYS_DB_URL);
    await ensureDesktopKeysTable(db);
    await db.execute(
      `INSERT INTO app_kv (key, value, updated_at)
       VALUES ($1, $2, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`,
      [DESKTOP_KEYS_ROW_KEY, JSON.stringify(keys)],
    );
  } catch (err) {
    console.warn("Failed to persist API keys to desktop database:", err);
  }
};

const clearApiKeysInDesktopDb = async (): Promise<void> => {
  if (!isTauri() || !hasDesktopInvokeBridge()) return;

  try {
    const db = await Database.load(DESKTOP_KEYS_DB_URL);
    await ensureDesktopKeysTable(db);
    await db.execute("DELETE FROM app_kv WHERE key = $1", [DESKTOP_KEYS_ROW_KEY]);
  } catch (err) {
    console.warn("Failed to clear API keys from desktop database:", err);
  }
};

const loadLocalRuntimeLastTestedAt = (): string => {
  try {
    return localStorage.getItem(LOCAL_RUNTIME_LAST_TESTED_KEY) || "";
  } catch {
    return "";
  }
};

const persistLocalRuntimeLastTestedAt = (value: string) => {
  try {
    localStorage.setItem(LOCAL_RUNTIME_LAST_TESTED_KEY, value);
  } catch {
    // Ignore storage errors to keep settings usable in restricted contexts.
  }
};

const ensureDesktopAuthHeaders = async (): Promise<Record<string, string>> => {
  if (!hasDesktopInvokeBridge()) {
    return {};
  }

  await initDesktopConnection();
  let headers = agentHeaders();

  if (headers["X-Desktop-Token"]) {
    return headers;
  }

  if (typeof refreshDesktopConnection === "function") {
    await refreshDesktopConnection();
  } else {
    await initDesktopConnection();
  }
  headers = agentHeaders();
  if (headers["X-Desktop-Token"]) {
    return headers;
  }

  return {};
};

const fetchDesktopAgent = async (
  path: string,
  init?: RequestInit,
): Promise<Response> => {
  const execute = async () => {
    const desktopHeaders = await ensureDesktopAuthHeaders();
    return fetch(resolveApiUrl(path), {
      ...init,
      headers: {
        ...(init?.headers || {}),
        ...desktopHeaders,
      },
    });
  };

  let response: Response;
  try {
    response = await execute();
  } catch {
    // Desktop sidecar can be briefly unavailable during startup/reload.
    // Refresh auth/session and retry once before surfacing the error.
    if (typeof refreshDesktopConnection === "function") {
      await refreshDesktopConnection();
    } else {
      await initDesktopConnection();
    }
    response = await execute();
  }
  if (response.status === 403) {
    if (typeof refreshDesktopConnection === "function") {
      await refreshDesktopConnection();
    } else {
      await initDesktopConnection();
    }
    response = await execute();
  }

  return response;
};

const syncApiKeysToBackendWithRetry = async (
  payload: Record<string, string>,
  attempts = 3,
): Promise<void> => {
  let lastError = "Failed to activate API keys";

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      // Ensure desktop auth/session is available for each attempt.
      await ensureDesktopAuthHeaders();

      const syncResponse = await fetchDesktopAgent("/api/agent/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: payload }),
      });

      if (!syncResponse.ok) {
        const body = await syncResponse.json().catch(() => ({}));
        const message =
          typeof body?.error === "string" && body.error.trim().length > 0
            ? body.error
            : `HTTP ${syncResponse.status}`;
        throw new Error(`Key sync failed: ${message}`);
      }

      return;
    } catch (error) {
      const err = error as Error;
      lastError = err.message || "Failed to activate API keys";
      if (attempt < attempts) {
        // Back off between attempts to give the sidecar time to start.
        await new Promise((resolve) => setTimeout(resolve, attempt * 300));
      }
    }
  }

  throw new Error(lastError);
};

/**
 * Push saved keys to the backend so process.env gets updated.
 *
 * This MUST only run in Tauri desktop contexts. In a web deployment the
 * backend is a shared process: posting browser-local keys to /api/agent/keys
 * would mutate process.env for all users, which is a security risk.
 */
export const syncApiKeysToBackend = async () => {
  if (!isTauri()) return;

  let keys = loadApiKeys();

  // Always merge from the shared desktop SQLite database, not just when
  // localStorage is empty. A new workspace window may have a partially
  // populated localStorage (e.g. base URLs copied from a different origin)
  // while the actual API keys live only in the file-based DB that is shared
  // across ALL windows.  Merging unconditionally ensures every window sees
  // the complete set of keys.
  const dbKeys = await loadApiKeysFromDesktopDb();
  if (dbKeys && hasAnyDesktopSyncCredential(dbKeys)) {
    const mergedResult = mergeMissingApiKeys(keys, dbKeys);
    keys = mergedResult.merged;
    // Rehydrate localStorage so subsequent reads (and the Settings panel)
    // see the keys without re-querying the database on every call.
    if (mergedResult.changed) {
      persistApiKeys(keys);
    }
  }

  const payload = buildApiKeysPayload(keys);

  // Use the retry variant so the sync survives transient sidecar startup
  // delays that are common when a new workspace window spawns its own
  // desktop agent process.
  await syncApiKeysToBackendWithRetry(payload, 3);
};

const Settings = ({
  isOpen,
  onClose,
  uiZoom = APP_UI_ZOOM_CONFIG.defaultValue,
  onUiZoomChange,
}: SettingsProps) => {
  const { mode, setMode } = useTheme();
  const { skills, toggleSkill, enableAll, disableAll } = useSkillsPreferences();
  const enabledSkillsCount = skills.filter((skill) => skill.enabled).length;
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState("ide");
  const [searchQuery, setSearchQuery] = useState("");
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [keyVisibility, setKeyVisibility] = useState<Record<string, boolean>>({});
  const [keySyncStatus, setKeySyncStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [keySyncMessage, setKeySyncMessage] = useState("");
  const [backendKeyStatus, setBackendKeyStatus] = useState<Record<string, boolean>>({});
  const [backendKeyStatusState, setBackendKeyStatusState] =
    useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [backendKeyStatusMessage, setBackendKeyStatusMessage] = useState("");
  const [localRuntimeTestStatus, setLocalRuntimeTestStatus] =
    useState<"idle" | "testing" | "ok" | "error">("idle");
  const [localRuntimeTestMessage, setLocalRuntimeTestMessage] = useState("");
  const [localRuntimeLastTestedAt, setLocalRuntimeLastTestedAt] = useState("");
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [mcpInspectById, setMcpInspectById] = useState<Record<string, McpInspectState>>({});
  const [mcpUrlDrafts, setMcpUrlDrafts] = useState<Record<string, string>>({});
  const [mcpHeaderDrafts, setMcpHeaderDrafts] = useState<Record<string, string>>({});
  const mcpConnectionControllers = React.useRef(new Map<string, AbortController>());

  useEffect(() => {
    const controllers = mcpConnectionControllers.current;
    if (!isOpen) {
      setMcpUrlDrafts({});
      setMcpHeaderDrafts({});
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
      setMcpInspectById((prev) =>
        Object.fromEntries(
          Object.entries(prev).map(([id, state]) => [
            id,
            state.status === "checking"
              ? { status: "idle" as const, message: "Connection cancelled.", tools: [] }
              : state,
          ]),
        ),
      );
    }
    return () => {
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
    };
  }, [isOpen]);
  const [isAddMcpDialogOpen, setIsAddMcpDialogOpen] = useState(false);
  const [isClearingLocalData, setIsClearingLocalData] = useState(false);
  const [newMcpName, setNewMcpName] = useState("");
  const [newMcpType, setNewMcpType] = useState<McpServerType>("command");
  const [newMcpCommand, setNewMcpCommand] = useState("");
  const [newMcpUrl, setNewMcpUrl] = useState("");
  const [newMcpAccessToken, setNewMcpAccessToken] = useState("");
  const [newMcpError, setNewMcpError] = useState("");
  const mcpCommandInputRefs = React.useRef<Record<string, HTMLInputElement | null>>({});
  const [mcpViewMode, setMcpViewMode] = useState<"list" | "json">("list");
  const [mcpJsonDraft, setMcpJsonDraft] = useState("");
  const [mcpJsonError, setMcpJsonError] = useState("");
  const mcpJsonFormatTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mcpJsonEditorRef = React.useRef<MonacoType.editor.IStandaloneCodeEditor | null>(null);

  const refreshBackendKeyStatus = async ({
    resyncBeforeFetch = false,
  }: {
    resyncBeforeFetch?: boolean;
  } = {}): Promise<boolean> => {
    if (!isTauri()) return false;

    setBackendKeyStatusState("loading");
    setBackendKeyStatusMessage("");

    const attempts = 3;
    let lastError: string | null = null;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        await initDesktopConnection();

        if (resyncBeforeFetch) {
          await syncApiKeysToBackend();
        }

        const res = await fetchDesktopAgent("/api/agent/keys");

        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          const message =
            typeof body?.error === "string" && body.error.trim().length > 0
              ? body.error
              : `HTTP ${res.status}`;
          throw new Error(message);
        }

        const data = await res.json();
        setBackendKeyStatus(data?.keys || {});
        setBackendKeyStatusState("loaded");
        setBackendKeyStatusMessage("");
        return true;
      } catch (error) {
        const err = error as Error;
        lastError = err.message || "Unknown error";
        if (attempt < attempts) {
          await new Promise((resolve) => setTimeout(resolve, attempt * 250));
          continue;
        }
      }
    }

    setBackendKeyStatusState("error");
    setBackendKeyStatusMessage(
      `Unable to verify backend key activation status (${lastError || "request failed"}). Local keys are still saved on this device. Click Save & Activate Keys to retry backend activation.`,
    );
    return false;
  };

  useEffect(() => {
    if (isOpen) {
      const loaded = loadSettings();
      setSettings(loaded);
      if (isTauri()) {
        const localKeys = loadApiKeys();
        setApiKeys(localKeys);
        void (async () => {
          const dbKeys = await loadApiKeysFromDesktopDb();
          if (!dbKeys) {
            return;
          }

          const mergedResult = mergeMissingApiKeys(localKeys, dbKeys);
          if (mergedResult.changed) {
            setApiKeys(mergedResult.merged);
            persistApiKeys(mergedResult.merged);
            // Keys were recovered from the shared DB — push them to the
            // backend so this window's agent has access immediately,
            // without requiring the user to manually click "Save & Activate".
            void syncApiKeysToBackend().catch((err: unknown) => {
              console.warn("[Settings] Auto-sync of recovered keys failed:", err);
            });
          }
        })();
        setMcpServers(loadMcpServersFromStorage());
        setLocalRuntimeLastTestedAt(loadLocalRuntimeLastTestedAt());
        // Fetch the backend key status. If keys were just recovered from the
        // shared DB they are auto-synced above; here we just read the status.
        void refreshBackendKeyStatus({ resyncBeforeFetch: false });
      }
    }
  }, [isOpen]);

  const persistMcpServers = (nextServers: McpServerConfig[]) => {
    saveMcpServersToStorage(nextServers);
    const persistedServers = loadMcpServersFromStorage();
    setMcpServers(persistedServers);
    window.dispatchEvent(
      new CustomEvent("settingsChanged", {
        detail: { key: "mcpServers", value: persistedServers, settings: { ...settings } },
      }),
    );
  };

  const createMcpServer = (): McpServerConfig => ({
    id:
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    name: "New MCP Server",
    command: "",
    args: [],
    env: {},
    enabled: true,
  });

  const updateMcpServer = (
    serverId: string,
    patch: Partial<McpServerConfig>,
  ) => {
    const updated = mcpServers.map((server) =>
      server.id === serverId ? { ...server, ...patch } : server,
    );
    persistMcpServers(updated);
  };

  const removeMcpServer = (serverId: string) => {
    mcpConnectionControllers.current.get(serverId)?.abort();
    mcpConnectionControllers.current.delete(serverId);
    setMcpUrlDrafts((prev) => {
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
    setMcpHeaderDrafts((prev) => {
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
    persistMcpServers(mcpServers.filter((server) => server.id !== serverId));
    setMcpInspectById((prev) => {
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
  };

  const addMcpServer = (name?: string, command?: string): McpServerConfig => {
    const nextServer = createMcpServer();
    const normalizedName = (name || "").trim();
    if (normalizedName.length > 0) {
      nextServer.name = normalizedName;
    }
    const normalizedCommand = normalizeMcpServerCommandLine(command || "", []);
    if (normalizedCommand.command.length > 0) {
      nextServer.command = normalizedCommand.command;
      nextServer.args = normalizedCommand.args;
    }
    persistMcpServers([...mcpServers, nextServer]);
    setMcpInspectById((prev) => ({
      ...prev,
      [nextServer.id]: {
        status: "idle",
        message: "New server added. Fill command/args, then click Discover Tools.",
        tools: [],
      },
    }));

    setTimeout(() => {
      const commandInput = mcpCommandInputRefs.current[nextServer.id];
      if (commandInput) {
        commandInput.focus();
        commandInput.select();
      }
    }, 0);

    return nextServer;
  };

  const openAddMcpDialog = () => {
    setNewMcpName("");
    setNewMcpType("command");
    setNewMcpCommand("");
    setNewMcpUrl("");
    setNewMcpAccessToken("");
    setNewMcpError("");
    setIsAddMcpDialogOpen(true);
  };

  const confirmAddMcpServer = () => {
    if (newMcpType === "http") {
      const nextServer = createMcpServer();
      nextServer.name = newMcpName.trim() || newMcpUrl.trim() || "New MCP Server";
      const validServer = sanitizeMcpServer({
        ...nextServer,
        url: newMcpUrl,
        headers: setMcpAccessToken({}, newMcpAccessToken),
      }, mcpServers.length);
      if (!validServer) {
        setNewMcpError("Enter a valid HTTP or HTTPS server URL.");
        return;
      }
      persistMcpServers([...mcpServers, validServer]);
      setIsAddMcpDialogOpen(false);
      return;
    }
    const createdServer = addMcpServer(newMcpName, newMcpCommand);
    setIsAddMcpDialogOpen(false);

    if (createdServer.command.trim().length > 0) {
      void inspectMcpServer(createdServer);
    }
  };

  const parseEnvInput = (value: string): Record<string, string> => {
    const lines = value.split("\n").map((line) => line.trim()).filter(Boolean);
    const env: Record<string, string> = {};

    for (const line of lines) {
      const separator = line.indexOf("=");
      if (separator <= 0) continue;
      const key = line.slice(0, separator).trim();
      const val = line.slice(separator + 1).trim();
      if (!key) continue;
      env[key] = val;
    }

    return env;
  };

  const formatEnvInput = (env: Record<string, string>): string =>
    Object.entries(env)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");

  const parseHeadersInput = (value: string): Record<string, string> => {
    const headers: Record<string, string> = {};
    for (const line of value.split("\n").map((entry) => entry.trim()).filter(Boolean)) {
      const separator = line.indexOf(":");
      if (separator <= 0) continue;
      const name = line.slice(0, separator).trim();
      if (name) headers[name] = line.slice(separator + 1).trim();
    }
    return headers;
  };

  const formatHeadersInput = (headers: Record<string, string> = {}): string =>
    Object.entries(headers)
      .map(([name, value]) => `${name}: ${value}`)
      .join("\n");

  const formatCommandLinePart = (value: string): string => {
    if (!/\s/.test(value)) return value;
    if (!value.includes("\"")) return `"${value}"`;
    if (!value.includes("'")) return `'${value}'`;
    return value;
  };

  const formatCommandLine = (server: McpServerConfig): string =>
    [server.command, ...server.args].filter(Boolean).map(formatCommandLinePart).join(" ");

  const updateMcpCommandLine = (serverId: string, value: string) => {
    const normalized = normalizeMcpServerCommandLine(value, []);
    updateMcpServer(serverId, {
      command: normalized.command,
      args: normalized.args,
    });
  };

  // Converts internal server list to the standard MCP configuration JSON shape,
  // used for both the "Edit as JSON" editor and Developer → Edit Config.
  const mcpServersToJson = (servers: McpServerConfig[]): string => {
    const duplicateNames = findDuplicateMcpServerNames(servers);
    if (duplicateNames.length > 0) {
      throw new Error(
        `MCP server names must be unique before exporting to JSON. Duplicate name${duplicateNames.length === 1 ? "" : "s"}: ${duplicateNames.join(", ")}.`,
      );
    }

    const entries = Object.create(null) as Record<string, Record<string, unknown>>;
    for (const server of servers) {
      const key = server.name?.trim() || server.id;
      entries[key] = server.url
        ? {
            url: server.url,
            ...(Object.keys(server.headers || {}).length > 0 ? { headers: server.headers } : {}),
            ...(server.enabled ? {} : { disabled: true }),
          }
        : {
            command: server.command,
            args: server.args,
            ...(Object.keys(server.env).length > 0 ? { env: server.env } : {}),
            ...(server.enabled ? {} : { disabled: true }),
          };
    }
    return JSON.stringify({ mcpServers: entries }, null, 2);
  };

  const jsonToMcpServers = (json: string): McpServerConfig[] => {
    const parsed = JSON.parse(json);
    const rawServers = parsed?.mcpServers;
    if (!rawServers || typeof rawServers !== "object" || Array.isArray(rawServers)) {
      throw new Error("Expected an object with a top-level \"mcpServers\" key.");
    }

    const existingByName = new Map(mcpServers.map((server) => [server.name?.trim(), server]));

    return Object.entries(rawServers as Record<string, unknown>).map(([name, value], index) => {
      const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
      const existing = existingByName.get(name.trim());
      const enabled = raw.enabled !== undefined ? raw.enabled : raw.disabled !== true;
      const sanitized = sanitizeMcpServer(
        {
          id: existing?.id,
          name,
          command: raw.command,
          url: raw.url,
          args: raw.args,
          env: raw.env,
          headers: raw.headers,
          enabled,
        },
        index,
      );
      if (!sanitized) {
        throw new Error(
          `Server "${name}" must define either a command or a valid HTTP(S) URL, but not both.`,
        );
      }
      return sanitized;
    });
  };

  const clearMcpJsonFormatTimer = useCallback(() => {
    if (mcpJsonFormatTimerRef.current) {
      clearTimeout(mcpJsonFormatTimerRef.current);
      mcpJsonFormatTimerRef.current = null;
    }
  }, []);

  const openMcpJsonView = () => {
    clearMcpJsonFormatTimer();
    const duplicateNames = findDuplicateMcpServerNames(mcpServers);
    if (duplicateNames.length > 0) {
      setMcpJsonError(
        `MCP server names must be unique before exporting to JSON. Duplicate name${duplicateNames.length === 1 ? "" : "s"}: ${duplicateNames.join(", ")}.`,
      );
      return;
    }

    setMcpJsonDraft(mcpServersToJson(mcpServers));
    setMcpJsonError("");
    setMcpViewMode("json");
  };

  const applyMcpJsonDraft = () => {
    try {
      clearMcpJsonFormatTimer();
      const nextServers = jsonToMcpServers(mcpJsonDraft);
      if (nextServers.length > MAX_MCP_SERVERS) {
        throw new Error(
          `Too many MCP servers (${nextServers.length}). A maximum of ${MAX_MCP_SERVERS} servers is supported; remove some entries before saving.`,
        );
      }
      const duplicateNames = findDuplicateMcpServerNames(nextServers);
      if (duplicateNames.length > 0) {
        throw new Error(
          `MCP server names must be unique before saving JSON. Duplicate name${duplicateNames.length === 1 ? "" : "s"}: ${duplicateNames.join(", ")}.`,
        );
      }
      persistMcpServers(nextServers);
      setMcpUrlDrafts({});
      setMcpHeaderDrafts({});
      setMcpJsonError("");
      setMcpViewMode("list");
    } catch (error) {
      setMcpJsonError((error as Error).message || "Invalid JSON.");
    }
  };

  // Pretty-prints the given JSON text; returns null (and sets the error
  // state) if it isn't valid JSON yet, e.g. while the user is mid-edit.
  const formatJsonString = (raw: string): string | null => {
    try {
      const parsed = JSON.parse(raw);
      setMcpJsonError("");
      return JSON.stringify(parsed, null, 2);
    } catch (error) {
      setMcpJsonError((error as Error).message || "Invalid JSON.");
      return null;
    }
  };

  const formatMcpJsonDraft = () => {
    clearMcpJsonFormatTimer();
    const formatted = formatJsonString(mcpJsonDraft);
    if (formatted !== null) setMcpJsonDraft(formatted);
  };

  // Auto-formats the JSON editor after 3 minutes of inactivity, mirroring a
  // debounced-format UX (Monaco already gives us live syntax/schema
  // validation via error markers while typing).
  const MCP_JSON_AUTO_FORMAT_DELAY_MS = 3 * 60 * 1000;

  const handleMcpJsonChange = (value: string | undefined) => {
    const nextValue = value ?? "";
    setMcpJsonDraft(nextValue);

    clearMcpJsonFormatTimer();
    mcpJsonFormatTimerRef.current = setTimeout(() => {
      const formatted = formatJsonString(nextValue);
      if (formatted !== null && formatted !== nextValue) {
        setMcpJsonDraft(formatted);
      }
      mcpJsonFormatTimerRef.current = null;
    }, MCP_JSON_AUTO_FORMAT_DELAY_MS);
  };

  useEffect(() => {
    if (activeTab !== "mcp" || mcpViewMode !== "json") {
      clearMcpJsonFormatTimer();
    }
  }, [activeTab, clearMcpJsonFormatTimer, mcpViewMode]);

  useEffect(() => clearMcpJsonFormatTimer, [clearMcpJsonFormatTimer]);

  const handleMcpJsonEditorMount = useCallback(
    (editor: MonacoType.editor.IStandaloneCodeEditor, monacoNs: Monaco) => {
      mcpJsonEditorRef.current = editor;
      defineMonacoThemes(monacoNs);
      monacoNs.editor.setTheme(getThemeName("iris", mode));
    },
    [mode],
  );

  const inspectMcpServer = async (server: McpServerConfig) => {
    if (!isTauri()) return;

    if (!server.url && !server.command.trim()) {
      setMcpInspectById((prev) => ({
        ...prev,
        [server.id]: {
          status: "error",
          message: "Add a valid server URL or command first, then click Connect & Discover Tools.",
          tools: [],
        },
      }));
      return;
    }

    mcpConnectionControllers.current.get(server.id)?.abort();
    const controller = new AbortController();
    mcpConnectionControllers.current.set(server.id, controller);
    const { signal } = controller;
    setMcpInspectById((prev) => ({
      ...prev,
      [server.id]: { status: "checking", message: "Checking server...", tools: [] },
    }));

    try {
      await initDesktopConnection();
      signal.throwIfAborted();
      const response = await fetch(resolveApiUrl("/api/agent/mcp/inspect"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...agentHeaders() },
        body: JSON.stringify({ server }),
        signal,
      });

      const payload = await response.json().catch(() => ({}));
      signal.throwIfAborted();

      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error || `HTTP ${response.status}`);
      }

      const tools = Array.isArray(payload?.tools) ? payload.tools : [];
      setMcpInspectById((prev) => ({
        ...prev,
        [server.id]: {
          status: "ok",
          message: `Connected. Discovered ${tools.length} tool${tools.length === 1 ? "" : "s"}.`,
          tools,
        },
      }));
    } catch (error) {
      if (signal.aborted) return;
      const err = error as Error;
      const rawMessage = err.message || "Failed to connect to MCP server";
      const hasEnoent = /ENOENT/i.test(rawMessage);
      const enoentNpx = hasEnoent && /npx/i.test(rawMessage);
      const enoentUvx = hasEnoent && /uvx|\buv\b/i.test(rawMessage);
      let message = rawMessage;

      if (enoentNpx) {
        message = `${rawMessage}. Try Command as /opt/homebrew/bin/npx or /usr/local/bin/npx.`;
      } else if (enoentUvx) {
        message = `${rawMessage}. Try Command as /opt/homebrew/bin/uvx, /usr/local/bin/uvx, ~/.cargo/bin/uvx, or use uv with args starting with x.`;
      }
      setMcpInspectById((prev) => ({
        ...prev,
        [server.id]: {
          status: "error",
          message,
          tools: [],
        },
      }));
    } finally {
      if (mcpConnectionControllers.current.get(server.id) === controller) {
        mcpConnectionControllers.current.delete(server.id);
      }
    }
  };

  const connectOAuthMcpServer = async (server: McpServerConfig) => {
    if (!isTauri()) return;

    mcpConnectionControllers.current.get(server.id)?.abort();
    const controller = new AbortController();
    mcpConnectionControllers.current.set(server.id, controller);
    const { signal } = controller;
    setMcpInspectById((prev) => ({
      ...prev,
      [server.id]: { status: "checking", message: "Starting secure sign-in...", tools: [] },
    }));

    try {
      await initDesktopConnection();
      signal.throwIfAborted();
      const startResponse = await fetch(resolveApiUrl("/api/agent/mcp/oauth/start"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...agentHeaders() },
        body: JSON.stringify({ server }),
        signal,
      });
      const startPayload = await startResponse.json().catch(() => ({}));
      signal.throwIfAborted();
      if (!startResponse.ok || !startPayload?.success) {
        throw new Error(startPayload?.error || `HTTP ${startResponse.status}`);
      }

      await shell.open(startPayload.authorizationUrl);
      signal.throwIfAborted();
      setMcpInspectById((prev) => ({
        ...prev,
        [server.id]: {
          status: "checking",
          message: `Sign in to ${server.name} in your browser, then return here...`,
          tools: [],
        },
      }));

      const deadline = Date.now() + 4 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        signal.throwIfAborted();
        const statusResponse = await fetch(
          resolveApiUrl(`/api/agent/mcp/oauth/status/${encodeURIComponent(startPayload.flowId)}`),
          { headers: agentHeaders(), cache: "no-store", signal },
        );
        const statusPayload = await statusResponse.json().catch(() => ({}));
        signal.throwIfAborted();
        if (!statusResponse.ok || !statusPayload?.success) {
          throw new Error(statusPayload?.error || `HTTP ${statusResponse.status}`);
        }

        if (statusPayload.status === "error") {
          throw new Error(statusPayload.error || "MCP OAuth connection failed.");
        }
        if (statusPayload.status !== "connected") continue;
        const tools = Array.isArray(statusPayload.tools) ? statusPayload.tools : [];
        setMcpInspectById((prev) => ({
          ...prev,
          [server.id]: {
            status: "ok",
            message: `Connected to ${server.name}. Discovered ${tools.length} tool${tools.length === 1 ? "" : "s"}.`,
            tools,
          },
        }));
        return;
      }

      throw new Error(`${server.name} sign-in timed out. Click Connect & Discover Tools to try again.`);
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      setMcpInspectById((prev) => ({
        ...prev,
        [server.id]: { status: "error", message, tools: [] },
      }));
    } finally {
      if (mcpConnectionControllers.current.get(server.id) === controller) {
        mcpConnectionControllers.current.delete(server.id);
      }
    }
  };

  const cancelMcpConnection = (serverId: string) => {
    mcpConnectionControllers.current.get(serverId)?.abort();
    mcpConnectionControllers.current.delete(serverId);
    setMcpInspectById((prev) => ({
      ...prev,
      [serverId]: { status: "idle", message: "Connection cancelled.", tools: [] },
    }));
  };

  const handleSettingChange = (key: string, value: unknown) => {
    if (key === "colorTheme") {
      setMode(value);
      window.dispatchEvent(
        new CustomEvent("settingsChanged", {
          detail: { key, value, settings: { ...settings, colorTheme: value } },
        }),
      );
      return;
    }

    if (key === "uiZoom") {
      onUiZoomChange?.(value as number);
      window.dispatchEvent(
        new CustomEvent("settingsChanged", {
          detail: { key, value, settings: { ...settings, uiZoom: value } },
        }),
      );
      return;
    }

    const newSettings = { ...settings, [key]: value };
    setSettings(newSettings);
    saveSettings(newSettings);

    // Dispatch event for components to listen
    window.dispatchEvent(
      new CustomEvent("settingsChanged", {
        detail: { key, value, settings: newSettings },
      }),
    );
  };

  const resetToDefaults = () => {
    setSettings(DEFAULT_SETTINGS);
    saveSettings(DEFAULT_SETTINGS);
    setMode(THEME_MODES.dark);
    onUiZoomChange?.(APP_UI_ZOOM_CONFIG.defaultValue);
    window.dispatchEvent(
      new CustomEvent("settingsChanged", {
        detail: {
          key: "editorMouseWheelZoom",
          value: DEFAULT_SETTINGS.editorMouseWheelZoom,
          settings: {
            ...DEFAULT_SETTINGS,
            colorTheme: THEME_MODES.dark,
            uiZoom: APP_UI_ZOOM_CONFIG.defaultValue,
          },
        },
      }),
    );
    window.dispatchEvent(
      new CustomEvent("settingsChanged", {
        detail: {
          settings: {
            ...DEFAULT_SETTINGS,
            colorTheme: THEME_MODES.dark,
            uiZoom: APP_UI_ZOOM_CONFIG.defaultValue,
          },
        },
      }),
    );
  };

  const clearLocalStorageData = async () => {
    if (isClearingLocalData) {
      return;
    }

    const confirmed = await dialog.confirm(
      "Clear all local app data? This removes saved settings, chat history, and local runtime configuration.",
      { title: "Confirm Clear Data" },
    );

    if (!confirmed) {
      return;
    }

    setIsClearingLocalData(true);

    try {
      // Remove only the keys this app owns rather than calling localStorage.clear(),
      // which would also wipe unrelated entries from other tools sharing the same origin.
      const appKeys: string[] = [
        // Settings
        API_KEYS_STORAGE_KEY,
        LOCAL_RUNTIME_LAST_TESTED_KEY,
        SETTINGS_KEYS.AUTO_SAVE,
        SETTINGS_KEYS.AUTO_SAVE_DELAY,
        SETTINGS_KEYS.EDITOR_MOUSE_WHEEL_ZOOM,
        SETTINGS_KEYS.AGENT_MAX_STEPS,
        SETTINGS_KEYS.PREFERRED_AGENT_ID,
        SETTINGS_KEYS.ENABLE_SLASH_COMMANDS,
        SETTINGS_KEYS.USE_MASTRA_OBSERVATIONAL_MEMORY,
        SETTINGS_KEYS.OBSERVATIONAL_MODEL,
        SETTINGS_KEYS.OBSERVATIONAL_SCOPE,
        SETTINGS_KEYS.OBSERVATION_MESSAGE_TOKENS,
        SETTINGS_KEYS.REFLECTION_OBSERVATION_TOKENS,
        SETTINGS_KEYS.OBSERVATION_PREVIOUS_TOKENS,
        SETTINGS_KEYS.OBSERVATIONAL_ACTIVATE_AFTER_IDLE,
        SETTINGS_KEYS.OBSERVATIONAL_ACTIVATE_ON_PROVIDER_CHANGE,
        SETTINGS_KEYS.TERMINAL_AUTO_APPROVE_RULES_JSON,
        SETTINGS_KEYS.TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS,
        SETTINGS_KEYS.COMPOSER_TAB_SIZE,
        SETTINGS_KEYS.COMPOSER_INSERT_SPACES,
        SETTINGS_KEYS.DIFF_COLLAPSE_UNCHANGED_REGIONS,
        SETTINGS_KEYS.DIFF_SHOW_MOVED_BLOCKS,
        // Editor / UI preferences
        EDITOR_THEME_STORAGE_KEY,
        APP_ZOOM_STORAGE_KEYS.global,
        // Skills preferences
        SKILLS_STORAGE_KEY,
        // Chat history and context
        "iris_context_store",
        // Workspace / Tauri
        "tauriDirectoryPath",
      ];

      for (const key of appKeys) {
        localStorage.removeItem(key);
      }

      clearLocalChatSessionStorage();
      await clearApiKeysInDesktopDb();

      localStorage.removeItem(MCP_SERVERS_STORAGE_KEY);

      clearDesktopWorkspacePath();
      clearWindowState(); // Clear all window states for all windows

      eventBus.emit(Events.CLEAR_ALL_TABS);
      clearAllDiffs();

      window.location.reload();
    } catch (err) {
      console.error("Error clearing local storage:", err);
    } finally {
      setIsClearingLocalData(false);
    }
  };

  if (!isOpen) return null;

  const tabs = [
    {
      id: "ide",
      label: "IDE Config",
      icon: <Edit width={ICON_SIZE.control} height={ICON_SIZE.control} />,
    },
    {
      id: "agent",
      label: "AI Agent",
      icon: <AiAgent width={ICON_SIZE.control} height={ICON_SIZE.control} />,
    },
    {
      id: "skills",
      label: "Skills",
      icon: <Lightbulb width={ICON_SIZE.control} height={ICON_SIZE.control} />,
    },
    // API key management is desktop-only — keys are stored locally and synced
    // to the bundled backend via Tauri IPC-authenticated requests.
    ...(isTauri()
      ? [
          {
            id: "keys",
            label: "API Keys",
            icon: <Key width={ICON_SIZE.control} height={ICON_SIZE.control} />,
          },
          {
            id: "mcp",
            label: "MCP",
            icon: <AiAgent width={ICON_SIZE.control} height={ICON_SIZE.control} />,
          },
        ]
      : []),
  ];

  const filteredSettings: Record<string, SettingItem[]> = {
    ide: [
      {
        id: "colorTheme",
        label: "Color Theme",
        description:
          "Choose the workbench color theme for the app, similar to VS Code's color theme picker.",
        type: "select",
        value: mode,
        options: COLOR_THEME_OPTIONS,
      },
      {
        id: "autoSave",
        label: "Auto Save",
        description: "Automatically save files after a delay",
        type: "toggle",
        value: settings.autoSave,
      },
      {
        id: "autoSaveDelay",
        label: "Auto Save Delay (ms)",
        description: "Delay in milliseconds before auto-saving",
        type: "number",
        value: settings.autoSaveDelay,
        min: 500,
        max: 10000,
        step: 500,
        disabled: !settings.autoSave,
      },
      {
        id: "uiZoom",
        label: "Window Zoom Level",
        description:
          `Adjust overall app/workbench zoom. 0 = 100%, 1 = 120%, -1 = 83%. Current scale: ${Math.round(
            uiZoomLevelToScale(uiZoom) * 100,
          )}%. Range: ${APP_UI_ZOOM_CONFIG.min} to ${APP_UI_ZOOM_CONFIG.max}.`,
        type: "number",
        value: Number(uiZoom.toFixed(2)),
        min: APP_UI_ZOOM_CONFIG.min,
        max: APP_UI_ZOOM_CONFIG.max,
        step: APP_UI_ZOOM_CONFIG.step,
      },
      {
        id: "editorMouseWheelZoom",
        label: "Editor Mouse Wheel Zoom",
        description:
          "Enable IDE-style editor zoom with Cmd+wheel on macOS or Ctrl+wheel on Windows/Linux. Affects editor text only.",
        type: "toggle",
        value: settings.editorMouseWheelZoom,
      },
      {
        id: "diffCollapseUnchangedRegions",
        label: "Diff: Collapse Unchanged Regions",
        description:
          "Collapse unchanged regions by default in read-only diff views.",
        type: "toggle",
        value: settings.diffCollapseUnchangedRegions,
      },
      {
        id: "diffShowMovedBlocks",
        label: "Diff: Show Moved Code Blocks",
        description:
          "Highlight moved code blocks in diff views when supported by Monaco.",
        type: "toggle",
        value: settings.diffShowMovedBlocks,
      },
    ],
    agent: [
      {
        id: "agentMaxSteps",
        label: "Max Tool Calls",
        description:
          "Maximum number of tool calls the agent can make before producing an answer",
        type: "number",
        value: settings.agentMaxSteps,
        min: 1,
        max: 100,
        step: 1,
      },
      {
        id: "preferredAgentId",
        label: "Preferred Agent ID",
        description:
          "Preferred runtime agent id for non-ACP chat path. Falls back to 'iris' when unavailable.",
        type: "text",
        value: settings.preferredAgentId,
      },
      {
        id: "enableSlashCommands",
        label: "Enable Slash Commands",
        description:
          "Allow /command input in the composer to run as terminal commands.",
        type: "toggle",
        value: settings.enableSlashCommands,
      },
      {
        id: "terminalAllowOutsideWorkspaceLinks",
        label: "Terminal Links: Allow Outside Workspace",
        description:
          "Allow Cmd/Ctrl+click file links from terminal output to open files outside the active workspace. When enabled, terminal output links can open any absolute path you click.",
        type: "toggle",
        value: settings.terminalAllowOutsideWorkspaceLinks,
      },
      {
        id: "useMastraObservationalMemory",
        label: "Compress Long Chats",
        description:
          "Recommended for long coding sessions and tool-heavy chats. Airis compresses older turns when context gets full, so the model can keep going without the full raw transcript.",
        type: "toggle",
        value: settings.useMastraObservationalMemory,
      },
      {
        id: "observationalModel",
        label: "Observational Model",
        description:
          "Low-cost model used for observational memory reflection.",
        type: "select",
        value: settings.observationalModel,
        options: CHEAP_OBSERVATIONAL_MODEL_OPTIONS.some(
          (option) => option.value === settings.observationalModel,
        )
          ? CHEAP_OBSERVATIONAL_MODEL_OPTIONS
          : [
              {
                value: settings.observationalModel,
                label: `${settings.observationalModel} (current)`,
              },
              ...CHEAP_OBSERVATIONAL_MODEL_OPTIONS,
            ],
      },
      {
        id: "observationalScope",
        label: "Observational Scope",
        description:
          "Scope for memory observations.",
        type: "select",
        value: settings.observationalScope,
        options: [
          { value: "resource", label: "resource" },
          { value: "thread", label: "thread" },
        ],
        disabled: !settings.useMastraObservationalMemory,
      },
      {
        id: "observationMessageTokens",
        label: "Observation Message Tokens",
        description:
          "Token budget per observed message.",
        type: "number",
        value: settings.observationMessageTokens,
        min: 4000,
        max: 200000,
        step: 1000,
        disabled: !settings.useMastraObservationalMemory,
      },
      {
        id: "reflectionObservationTokens",
        label: "Reflection Observation Tokens",
        description:
          "Token budget for reflection summarization.",
        type: "number",
        value: settings.reflectionObservationTokens,
        min: 8000,
        max: 400000,
        step: 1000,
        disabled: !settings.useMastraObservationalMemory,
      },
      {
        id: "observationPreviousTokens",
        label: "Observation Previous Tokens",
        description:
          "Previous observer token carry-over.",
        type: "number",
        value: settings.observationPreviousTokens,
        min: 0,
        max: 100000,
        step: 500,
        disabled: !settings.useMastraObservationalMemory,
      },
      {
        id: "observationalActivateAfterIdle",
        label: "Activate After Idle",
        description:
          "Idle duration trigger value in seconds. Example: 30.",
        type: "number",
        value: settings.observationalActivateAfterIdle,
        min: 0,
        max: 86400,
        step: 1,
        disabled: !settings.useMastraObservationalMemory,
      },
      {
        id: "observationalActivateOnProviderChange",
        label: "Activate On Provider Change",
        description:
          "Enable activation when model/provider changes.",
        type: "toggle",
        value: settings.observationalActivateOnProviderChange,
        disabled: !settings.useMastraObservationalMemory,
      },
      {
        id: "composerInsertSpaces",
        label: "Composer Insert Spaces",
        description:
          "Use spaces for Tab in the chat composer (off = real tab character).",
        type: "toggle",
        value: settings.composerInsertSpaces,
      },
      {
        id: "composerTabSize",
        label: "Composer Tab Size",
        description:
          "Number of spaces inserted when pressing Tab in the composer.",
        type: "number",
        value: settings.composerTabSize,
        min: 1,
        max: 8,
        step: 1,
        disabled: !settings.composerInsertSpaces,
      },
    ],
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleSettings = Object.fromEntries(
    Object.entries(filteredSettings).map(([tabId, items]) => [
      tabId,
      normalizedQuery
        ? items.filter((item) => {
            const haystack = `${item.label} ${item.description}`.toLowerCase();
            return haystack.includes(normalizedQuery);
          })
        : items,
    ]),
  );

  const parseNumberSettingValue = (setting: SettingItem, rawValue: string) => {
    const parsedValue = Number.parseFloat(rawValue);
    if (!Number.isFinite(parsedValue)) {
      return setting.value;
    }

    const allowsFloat =
      Number.isFinite(setting.step) && !Number.isInteger(setting.step);
    const normalizedValue = allowsFloat ? parsedValue : Math.trunc(parsedValue);

    if (Number.isFinite(setting.min) && Number.isFinite(setting.max)) {
      return Math.min(setting.max!, Math.max(setting.min!, normalizedValue));
    }

    return normalizedValue;
  };

  const renderSetting = (setting: SettingItem) => {
    switch (setting.type) {
      case "toggle":
        return (
          <div key={setting.id} className="setting-item">
            <div className="setting-info">
              <label className="setting-label" htmlFor={`setting-toggle-${setting.id}`}>{setting.label}</label>
              <p className="setting-description">{setting.description}</p>
            </div>
            <label className="toggle-switch">
              <input
                id={`setting-toggle-${setting.id}`}
                type="checkbox"
                checked={setting.value as boolean}
                onChange={(e) =>
                  handleSettingChange(setting.id, e.target.checked)
                }
                disabled={setting.disabled}
              />
              <span className="toggle-slider"></span>
            </label>
          </div>
        );

      case "number":
        return (
          <div key={setting.id} className="setting-item">
            <div className="setting-info">
              <label className="setting-label">{setting.label}</label>
              <p className="setting-description">{setting.description}</p>
            </div>
            <div className="setting-input-group">
              <input
                type="number"
                value={setting.value as string | number}
                onChange={(e) =>
                  handleSettingChange(
                    setting.id,
                    parseNumberSettingValue(setting, e.target.value),
                  )
                }
                min={setting.min}
                max={setting.max}
                step={setting.step}
                disabled={setting.disabled}
                className="setting-number-input"
              />
              <span className="setting-unit">
                {setting.id === "autoSaveDelay"
                  ? "ms"
                  : setting.id === "uiZoom"
                  ? "lvl"
                  : ""}
              </span>
            </div>
          </div>
        );

      case "select":
        return (
          <div key={setting.id} className="setting-item">
            <div className="setting-info">
              <label className="setting-label">{setting.label}</label>
              <p className="setting-description">{setting.description}</p>
            </div>
            <div className="setting-input-group">
              <select
                value={setting.value as string | number}
                onChange={(e) => handleSettingChange(setting.id, e.target.value)}
                disabled={setting.disabled}
                className="setting-select-input"
              >
                {(setting.options as Array<ThemeGroup | ThemeOption>).map((item) =>
                  "group" in item ? (
                    <React.Fragment key={(item as ThemeGroup).group}>
                      <option disabled value={`__group__${(item as ThemeGroup).group}`}>
                        {(item as ThemeGroup).group}
                      </option>
                      {(item as ThemeGroup).options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {`  ${option.label}`}
                        </option>
                      ))}
                    </React.Fragment>
                  ) : (
                    <option key={(item as ThemeOption).value} value={(item as ThemeOption).value}>
                      {(item as ThemeOption).label}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>
        );

      case "text":
        return (
          <div key={setting.id} className="setting-item">
            <div className="setting-info">
              <label className="setting-label" htmlFor={`setting-text-${setting.id}`}>{setting.label}</label>
              <p className="setting-description">{setting.description}</p>
            </div>
            <div className="setting-input-group">
              <input
                id={`setting-text-${setting.id}`}
                type="text"
                value={setting.value as string}
                onChange={(e) => handleSettingChange(setting.id, e.target.value)}
                disabled={setting.disabled}
                className="setting-number-input"
              />
            </div>
          </div>
        );

      case "textarea": {
        const ruleParse =
          setting.id === "terminalAutoApproveRulesJson"
            ? parseTerminalAutoApproveRulesJson(String(setting.value || ""))
            : {};

        return (
          <div key={setting.id} className="setting-item setting-item--stacked">
            <div className="setting-info setting-info--stacked">
              <label className="setting-label" htmlFor={`setting-textarea-${setting.id}`}>{setting.label}</label>
              <p className="setting-description">{setting.description}</p>
              {ruleParse.error ? (
                <p className="setting-validation setting-validation--error">
                  Invalid rules JSON: {ruleParse.error}
                </p>
              ) : String(setting.value || "").trim().length > 0 ? (
                <p className="setting-validation setting-validation--ok">
                  Rules JSON is valid and applies to new chat requests.
                </p>
              ) : null}
            </div>
            <div className="setting-input-group setting-input-group--stacked">
              <textarea
                id={`setting-textarea-${setting.id}`}
                value={setting.value as string}
                onChange={(e) => handleSettingChange(setting.id, e.target.value)}
                disabled={setting.disabled}
                className="setting-textarea-input"
                rows={8}
                spellCheck={false}
              />
            </div>
          </div>
        );
      }

      default:
        return null;
    }
  };

  const handleApiKeyChange = (keyId: string, value: string) => {
    const updated = { ...apiKeys, [keyId]: value };
    setApiKeys(updated);
    persistApiKeys(updated);
    setKeySyncStatus("idle");
    setKeySyncMessage("");
    if (keyId === "OLLAMA_BASE_URL" || keyId === "OLLAMA_API_KEY") {
      setLocalRuntimeTestStatus("idle");
      setLocalRuntimeTestMessage("");
    }
  };

  const handleTestLocalRuntime = async () => {
    const baseUrl =
      (apiKeys.OLLAMA_BASE_URL || DEFAULT_LOCAL_RUNTIME_BASE_URL).trim() ||
      DEFAULT_LOCAL_RUNTIME_BASE_URL;
    const apiKey =
      (apiKeys.OLLAMA_API_KEY || DEFAULT_LOCAL_RUNTIME_API_KEY).trim() ||
      DEFAULT_LOCAL_RUNTIME_API_KEY;

    setLocalRuntimeTestStatus("testing");
    setLocalRuntimeTestMessage("Checking local runtime...");

    const result = await checkLocalRuntimeConnection(baseUrl, apiKey, 3000);
    const testedAt = new Date().toISOString();
    setLocalRuntimeLastTestedAt(testedAt);
    persistLocalRuntimeLastTestedAt(testedAt);

    if (result.ok) {
      setLocalRuntimeTestStatus("ok");
      setLocalRuntimeTestMessage(`Connected via ${result.probeUrl}`);
      return;
    }

    setLocalRuntimeTestStatus("error");
    setLocalRuntimeTestMessage(
      `Unable to connect: ${result.message} (${result.probeUrl})`,
    );
  };

  const handleSyncKeys = async () => {
    setKeySyncStatus("saving");
    setKeySyncMessage("");
    let persistedLocally = false;

    try {
      // Always persist locally first so BYOK keys survive even when backend
      // activation fails or is unavailable.
      persistApiKeys(apiKeys);
      persistedLocally = true;

      if (!isTauri()) {
        setKeySyncStatus("saved");
        setKeySyncMessage("Keys saved locally.");
        setTimeout(() => setKeySyncStatus("idle"), 2000);
        setTimeout(() => setKeySyncMessage(""), 2500);
        return;
      }

      // Send all known provider keys. Empty values tell the backend to unset
      // the corresponding env var so a cleared key is actually removed.
      const payload = buildApiKeysPayload(apiKeys);
      await syncApiKeysToBackendWithRetry(payload, 3);

      setKeySyncStatus("saved");
      // Best-effort status refresh for badges/counters; do not block successful
      // activation on global status verification of all providers.
      void refreshBackendKeyStatus();
      setKeySyncMessage("Keys activated and ready to use.");
      setTimeout(() => setKeySyncStatus("idle"), 2000);
      setTimeout(() => setKeySyncMessage(""), 2500);
    } catch (error) {
      const err = error as Error;
      setKeySyncStatus("error");
      if (persistedLocally) {
        const details = err.message || "Failed to activate API keys on backend.";
        setKeySyncMessage(`Keys saved locally on this device, but backend activation failed: ${details}`);
      } else {
        setKeySyncMessage(err.message || "Failed to sync API keys.");
      }
      setTimeout(() => setKeySyncStatus("idle"), 3000);
    }
  };

  const handleRetrySyncKeys = async () => {
    if (!isTauri()) {
      await handleSyncKeys();
      return;
    }
    setKeySyncStatus("saving");
    setKeySyncMessage("");

    const ok = await refreshBackendKeyStatus({ resyncBeforeFetch: true });
    if (ok) {
      setKeySyncStatus("saved");
      setKeySyncMessage("OK");
      setTimeout(() => setKeySyncStatus("idle"), 2000);
      setTimeout(() => setKeySyncMessage(""), 2500);
      return;
    }

    setKeySyncStatus("error");
    setKeySyncMessage("Retry failed. Please click Save & Activate Keys.");
    setTimeout(() => setKeySyncStatus("idle"), 3000);
  };

  const toggleKeyVisibility = (keyId: string) => {
    setKeyVisibility((prev) => ({ ...prev, [keyId]: !prev[keyId] }));
  };

  const backendStatusLoaded = backendKeyStatusState === "loaded";
  const unsyncedKeyCount = backendStatusLoaded
    ? API_KEY_PROVIDERS.filter(({ id }) => {
        if (id === "CODEX_API_KEY") return false;
        const localValue = (apiKeys[id] || "").trim();
        const backendConfigured = Boolean(backendKeyStatus[id]);
        const hasLocalValue = localValue.length > 0;
        return hasLocalValue && !backendConfigured;
      }).length
    : 0;

  const hasUnsyncedKeys = unsyncedKeyCount > 0;

  const renderTabContent = () => {
    switch (activeTab) {
      case "skills":
        return (
          <div className="settings-list">
            <p className="settings-shortcut-hint">
              Toggle agent skills on or off. All skills are enabled by default.
            </p>
            <p className="settings-skills-status">
              Enabled {enabledSkillsCount} of {skills.length} skills
            </p>
            <div className="settings-skills-actions">
              <button className="settings-skills-btn" onClick={enableAll}>
                Enable All
              </button>
              <button className="settings-skills-btn" onClick={disableAll}>
                Disable All
              </button>
            </div>
            {skills.map((skill) => (
              <div key={skill.id} className="setting-item">
                <div className="setting-info">
                  <label className="setting-label" htmlFor={`skill-toggle-${skill.id}`}>{skill.name}</label>
                  <p className="setting-description">{skill.description}</p>
                </div>
                <label className="toggle-switch">
                  <input
                    id={`skill-toggle-${skill.id}`}
                    type="checkbox"
                    checked={skill.enabled}
                    onChange={() => toggleSkill(skill.id)}
                  />
                  <span className="toggle-slider"></span>
                </label>
              </div>
            ))}
          </div>
        );

      case "keys":
        return (
          <div className="settings-list">
            <p className="settings-shortcut-hint">
              Enter provider keys and local runtime config below. Values are
              stored locally and sent to the backend on save.
            </p>
            {API_KEY_PROVIDERS.map((provider) => {
              const isVisible = keyVisibility[provider.id];
              const currentValue = apiKeys[provider.id] || "";
              const hasLocalValue = currentValue.trim().length > 0;
              const isConfigured =
                hasLocalValue &&
                (provider.id === "CODEX_API_KEY" ||
                  (backendStatusLoaded && Boolean(backendKeyStatus[provider.id])));
              const isUnsynced =
                backendStatusLoaded &&
                provider.id !== "CODEX_API_KEY" &&
                hasLocalValue &&
                !backendKeyStatus[provider.id];
              return (
                <div key={provider.id} className="setting-item">
                  <div className="setting-info">
                    <label className="setting-label">
                      {provider.label}
                      {isConfigured && (
                        <span
                          className="api-key-status configured"
                          title={provider.id === "CODEX_API_KEY" ? "Used only by Codex ACP after saving" : "Key is active on the server"}
                        >
                          {provider.id === "CODEX_API_KEY" ? "Codex-only" : "Active"}
                        </span>
                      )}
                      {isUnsynced && (
                        <span
                          className="api-key-status pending"
                          title="Key saved locally, click Sync now to activate"
                        >
                          Not synced
                        </span>
                      )}
                      {isUnsynced && (
                        <button
                          className="api-key-sync-inline-btn"
                          onClick={handleSyncKeys}
                          disabled={keySyncStatus === "saving"}
                          type="button"
                        >
                          {keySyncStatus === "saving" ? "Syncing..." : "Sync now"}
                        </button>
                      )}
                    </label>
                    <p className="setting-description">
                      {provider.description}
                    </p>
                  </div>
                  <div className="api-key-input-group">
                    <input
                      type={provider.secret ? (isVisible ? "text" : "password") : "text"}
                      value={currentValue}
                      placeholder={provider.placeholder}
                      onChange={(e) =>
                        handleApiKeyChange(provider.id, e.target.value)
                      }
                      className="setting-text-input"
                      autoComplete={provider.secret ? "current-password" : "off"}
                      spellCheck={false}
                    />
                    {provider.secret && (
                      <button
                        className="api-key-toggle-btn"
                        onClick={() => toggleKeyVisibility(provider.id)}
                        title={isVisible ? "Hide key" : "Show key"}
                        type="button"
                      >
                        {isVisible ? "Hide" : "Show"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            <div className="api-keys-actions">
              {hasUnsyncedKeys && (
                <span className="api-keys-unsynced-count" role="status" aria-live="polite">
                  {unsyncedKeyCount} unsynced key{unsyncedKeyCount === 1 ? "" : "s"}
                </span>
              )}
              <button
                className={`api-keys-test-btn ${
                  localRuntimeTestStatus === "ok"
                    ? "ok"
                    : localRuntimeTestStatus === "error"
                    ? "error"
                    : ""
                }`}
                onClick={handleTestLocalRuntime}
                disabled={localRuntimeTestStatus === "testing"}
                type="button"
              >
                {localRuntimeTestStatus === "testing"
                  ? "Testing..."
                  : "Test Local Runtime"}
              </button>
              <button
                className={`api-keys-save-btn ${
                  keySyncStatus === "saved" ? "saved" : ""
                } ${
                  keySyncStatus === "error" ? "error" : ""
                }`}
                onClick={keySyncStatus === "error" ? handleRetrySyncKeys : handleSyncKeys}
                disabled={keySyncStatus === "saving"}
                type="button"
              >
                {keySyncStatus === "saving"
                  ? "Saving..."
                  : keySyncStatus === "saved"
                    ? "Saved \u2713"
                    : keySyncStatus === "error"
                      ? "Failed \u2014 Retry"
                      : hasUnsyncedKeys
                        ? `Sync ${unsyncedKeyCount} Unsynced Key${unsyncedKeyCount === 1 ? "" : "s"}`
                        : "Save & Activate Keys"}
              </button>
            </div>
            {backendKeyStatusState === "loading" && (
              <p className="api-runtime-status-message testing">
                Checking key sync status...
              </p>
            )}
            {backendKeyStatusState === "error" && backendKeyStatusMessage && (
              <p className="api-runtime-status-message error">{backendKeyStatusMessage}</p>
            )}
            {keySyncMessage && (
              <p
                className={`api-runtime-status-message ${
                  keySyncStatus === "error" ? "error" : "ok"
                }`}
              >
                {keySyncMessage}
              </p>
            )}
            {localRuntimeTestMessage && (
              <div>
                <p
                  className={`api-runtime-status-message ${
                    localRuntimeTestStatus === "ok" ? "ok" : localRuntimeTestStatus === "testing" ? "testing" : "error"
                  }`}
                >
                  {localRuntimeTestMessage}
                </p>
                {(localRuntimeTestStatus === "ok" || localRuntimeTestStatus === "error") && keySyncStatus === "idle" && (
                  <p className="api-runtime-unsaved-warning">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ display: "inline", marginRight: "6px", verticalAlign: "text-bottom" }}>
                      <path d="M8 1.5L1.5 13.5H14.5L8 1.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                      <circle cx="8" cy="10.5" r="0.8" fill="currentColor" />
                      <rect x="7.4" y="6" width="1.2" height="3.5" rx="0.3" fill="currentColor" />
                    </svg>
                    These values have not been saved. Click &quot;Save &amp; Activate Keys&quot; to apply them.
                  </p>
                )}
              </div>
            )}
            {localRuntimeLastTestedAt && (
              <p className="api-runtime-last-tested">
                Last tested: {new Date(localRuntimeLastTestedAt).toLocaleString()}
              </p>
            )}
          </div>
        );

      case "mcp": {
        const duplicateMcpServerNames = findDuplicateMcpServerNames(mcpServers);
        const duplicateMcpServerNameSet = new Set(duplicateMcpServerNames);

        return (
          <div className="settings-list">
            <p className="settings-shortcut-hint">
              Configure local stdio or remote HTTP MCP servers for agent sessions. Servers are only used when enabled.
            </p>

            <div className="api-keys-actions">
              <div className="mcp-view-toggle" role="group" aria-label="MCP view mode">
                <button
                  type="button"
                  className={`mcp-view-toggle-btn ${mcpViewMode === "list" ? "active" : ""}`}
                  onClick={() => {
                    clearMcpJsonFormatTimer();
                    setMcpViewMode("list");
                  }}
                  aria-pressed={mcpViewMode === "list"}
                >
                  List
                </button>
                <button
                  type="button"
                  className={`mcp-view-toggle-btn ${mcpViewMode === "json" ? "active" : ""}`}
                  onClick={openMcpJsonView}
                  aria-pressed={mcpViewMode === "json"}
                >
                  Edit as JSON
                </button>
              </div>
              {mcpViewMode === "list" && (
                <button className="api-keys-save-btn" type="button" onClick={openAddMcpDialog}>
                  Add MCP Server
                </button>
              )}
            </div>

            {mcpViewMode === "list" && duplicateMcpServerNames.length > 0 && (
              <p className="api-runtime-status-message error" role="alert">
                MCP server names must be unique before editing as JSON. Duplicate name
                {duplicateMcpServerNames.length === 1 ? "" : "s"}:{" "}
                {duplicateMcpServerNames.join(", ")}.
              </p>
            )}

            {mcpViewMode === "json" ? (
              <div className="mcp-json-editor">
                <p className="setting-description">
                  Paste or edit a standard MCP config, including command-based stdio and URL-based HTTP servers, e.g. the same{" "}
                  <code>{"{ \"mcpServers\": { ... } }"}</code> format used by Claude Desktop / VS
                  Code (Developer → Edit Config). Saving here replaces your current MCP server list.
                </p>
                <MonacoEditor
                  height={360}
                  language="json"
                  theme={getThemeName("iris", mode)}
                  value={mcpJsonDraft}
                  onChange={handleMcpJsonChange}
                  onMount={handleMcpJsonEditorMount}
                  className="mcp-json-monaco"
                  options={{
                    minimap: { enabled: false },
                    fontSize: 13,
                    tabSize: 2,
                    insertSpaces: true,
                    scrollBeyondLastLine: false,
                    wordWrap: "on",
                    formatOnPaste: true,
                    lineNumbers: "off",
                  }}
                  loading={MONACO_LOADING_SPINNER}
                />
                {mcpJsonError && <p className="api-runtime-status-message error">{mcpJsonError}</p>}
                <div className="mcp-dialog-actions">
                  <button
                    className="api-keys-test-btn"
                    type="button"
                    onClick={formatMcpJsonDraft}
                    disabled={!mcpJsonDraft.trim()}
                  >
                    Format JSON
                  </button>
                  <button
                    className="settings-danger-btn"
                    type="button"
                    onClick={() => {
                      clearMcpJsonFormatTimer();
                      setMcpViewMode("list");
                      setMcpJsonError("");
                    }}
                  >
                    Cancel
                  </button>
                  <button className="api-keys-save-btn" type="button" onClick={applyMcpJsonDraft}>
                    Save JSON
                  </button>
                </div>
              </div>
            ) : (
              <>
            {mcpServers.length === 0 && (
              <div className="settings-empty-state">No MCP servers configured yet.</div>
            )}

            {mcpServers.map((server) => {
              const inspectState = mcpInspectById[server.id];
              const discoveredTools = inspectState?.tools || [];
              const isChecking = inspectState?.status === "checking";
              const isConnected = inspectState?.status === "ok";
              const hasError = inspectState?.status === "error";
              const isDuplicateName = duplicateMcpServerNameSet.has(server.name.trim());

              return (
                <div key={server.id} className="setting-item mcp-server-item">
                  <div className="setting-info mcp-server-info">
                    <div className="mcp-server-title-row">
                      <label className="setting-label" htmlFor={`mcp-enabled-${server.id}`}>
                        {server.name || "MCP Server"}
                      </label>
                      <span
                        className={`mcp-connection-badge ${
                          isConnected ? "connected" : isChecking ? "checking" : hasError ? "error" : "idle"
                        }`}
                      >
                        {isConnected
                          ? "Connected"
                          : isChecking
                          ? "Checking"
                          : hasError
                          ? "Connection Error"
                          : "Not Checked"}
                      </span>
                    </div>
                    <p className="setting-description">
                      {server.url
                        ? `The selected agent connects to this remote server over ${server.transport === "sse" ? "legacy SSE" : "Streamable HTTP"} when a session starts.`
                        : "Command and arguments are executed locally via stdio. You can either use Command + Args separately, or paste a full command into Command."}
                    </p>
                  </div>

                  <div className="mcp-server-controls">
                    <label className="toggle-switch">
                      <input
                        id={`mcp-enabled-${server.id}`}
                        type="checkbox"
                        checked={server.enabled}
                        onChange={(e) => updateMcpServer(server.id, { enabled: e.target.checked })}
                      />
                      <span className="toggle-slider"></span>
                    </label>

                    <button
                      className="api-keys-test-btn"
                      type="button"
                      onClick={() => void inspectMcpServer(server)}
                      disabled={isChecking}
                    >
                      {isChecking
                        ? "Connecting..."
                        : server.url
                          ? isConnected
                            ? `Reconnect to ${server.name}`
                            : `Connect to ${server.name}`
                          : isConnected
                            ? "Refresh Tools"
                            : "Discover Tools"}
                    </button>

                    {server.url && (
                      <button
                        className="api-keys-test-btn"
                        type="button"
                        onClick={() => void connectOAuthMcpServer(server)}
                        disabled={isChecking}
                      >
                        Sign in with OAuth
                      </button>
                    )}

                    {isChecking && (
                      <button
                        className="settings-danger-btn"
                        type="button"
                        onClick={() => cancelMcpConnection(server.id)}
                      >
                        Cancel
                      </button>
                    )}

                    <button
                      className="settings-danger-btn"
                      type="button"
                      onClick={() => removeMcpServer(server.id)}
                    >
                      Remove
                    </button>
                  </div>

                  <div className="mcp-grid">
                    <input
                      className={`setting-text-input ${isDuplicateName ? "mcp-name-input--error" : ""}`}
                      type="text"
                      value={server.name}
                      placeholder="Server name"
                      onChange={(e) => updateMcpServer(server.id, { name: e.target.value })}
                      aria-invalid={isDuplicateName}
                      aria-describedby={isDuplicateName ? `mcp-name-error-${server.id}` : undefined}
                    />

                    {server.url ? (
                      <>
                        <div className="mcp-dialog-field">
                          <label
                            className="setting-label"
                            htmlFor={`mcp-transport-${server.id}`}
                          >
                            Remote transport
                          </label>
                          <select
                            id={`mcp-transport-${server.id}`}
                            className="setting-select-input"
                            value={server.transport ?? "streamable-http"}
                            onChange={(e) => {
                              const transport =
                                e.target.value === "sse" ? "sse" : "streamable-http";
                              mcpConnectionControllers.current.get(server.id)?.abort();
                              mcpConnectionControllers.current.delete(server.id);
                              updateMcpServer(server.id, { transport });
                              setMcpInspectById((prev) => ({
                                ...prev,
                                [server.id]: {
                                  status: "idle",
                                  message: `Transport updated to ${transport === "sse" ? "legacy SSE" : "Streamable HTTP"}. Connect to discover tools.`,
                                  tools: [],
                                },
                              }));
                            }}
                          >
                            <option value="streamable-http">Streamable HTTP (recommended)</option>
                            <option value="sse">SSE (legacy)</option>
                          </select>
                          <p className="setting-description">
                            Choose SSE only when the server requires the legacy SSE protocol.
                          </p>
                        </div>
                        <input
                          className="setting-text-input"
                          type="url"
                          value={mcpUrlDrafts[server.id] ?? server.url}
                          placeholder="https://example.com/mcp"
                          onChange={(e) => setMcpUrlDrafts((prev) => ({
                            ...prev, [server.id]: e.target.value,
                          }))}
                          onBlur={() => {
                            const draft = mcpUrlDrafts[server.id];
                            if (draft === undefined) return;
                            mcpConnectionControllers.current.get(server.id)?.abort();
                            mcpConnectionControllers.current.delete(server.id);
                            const validServer = sanitizeMcpServer({ ...server, url: draft });
                            if (!validServer) {
                              setMcpInspectById((prev) => ({
                                ...prev,
                                [server.id]: {
                                  status: "error",
                                  message: "Enter a valid HTTP or HTTPS server URL.",
                                  tools: [],
                                },
                              }));
                              return;
                            }
                            updateMcpServer(server.id, { url: validServer.url });
                            setMcpInspectById((prev) => ({
                              ...prev,
                              [server.id]: {
                                status: "idle",
                                message: "Server URL updated. Connect to discover tools.",
                                tools: [],
                              },
                            }));
                            setMcpUrlDrafts((prev) => {
                              const next = { ...prev };
                              delete next[server.id];
                              return next;
                            });
                          }}
                          autoCapitalize="off"
                          autoCorrect="off"
                          autoComplete="url"
                          spellCheck={false}
                        />
                        <textarea
                          className="setting-text-input mcp-env-input"
                          value={mcpHeaderDrafts[server.id] ?? formatHeadersInput(
                            getMcpAccessToken(server.headers)
                              ? setMcpAccessToken(server.headers, "")
                              : server.headers,
                          )}
                          placeholder="HTTP headers, e.g. Authorization: Bearer token"
                          onChange={(e) => setMcpHeaderDrafts((prev) => ({
                            ...prev, [server.id]: e.target.value,
                          }))}
                          onBlur={() => {
                            const draft = mcpHeaderDrafts[server.id];
                            if (draft === undefined) return;
                            const headers = parseHeadersInput(draft);
                            const token = getMcpAccessToken(server.headers);
                            updateMcpServer(server.id, {
                              headers: token ? setMcpAccessToken(headers, token) : headers,
                            });
                            setMcpHeaderDrafts((prev) => {
                              const next = { ...prev };
                              delete next[server.id];
                              return next;
                            });
                          }}
                          spellCheck={false}
                        />
                        <div className="mcp-dialog-field">
                          <label className="setting-label" htmlFor={`mcp-token-${server.id}`}>
                            Access token (optional)
                          </label>
                          <input
                            id={`mcp-token-${server.id}`}
                            className="setting-text-input"
                            type="password"
                            value={getMcpAccessToken(server.headers)}
                            placeholder="Bearer access token"
                            onChange={(e) => updateMcpServer(server.id, {
                              headers: setMcpAccessToken(server.headers, e.target.value),
                            })}
                            autoComplete="off"
                            spellCheck={false}
                          />
                          <p className="setting-description">
                            Sent as an Authorization: Bearer header. Saved locally with this server.
                            Leave blank to sign in with OAuth. Custom authentication headers remain editable above or in JSON.
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <input
                          className="setting-text-input"
                          type="text"
                          value={formatCommandLine(server)}
                          placeholder="Command + args (single line), e.g. uvx blender-mcp"
                          ref={(input) => {
                            mcpCommandInputRefs.current[server.id] = input;
                          }}
                          onChange={(e) => updateMcpCommandLine(server.id, e.target.value)}
                          autoCapitalize="off"
                          autoCorrect="off"
                          autoComplete="off"
                          spellCheck={false}
                        />

                        <textarea
                          className="setting-text-input mcp-env-input"
                          value={formatEnvInput(server.env)}
                          placeholder="ENV_VAR=value (one per line)"
                          onChange={(e) => updateMcpServer(server.id, { env: parseEnvInput(e.target.value) })}
                          spellCheck={false}
                        />
                      </>
                    )}
                  </div>

                  {isDuplicateName && (
                    <p id={`mcp-name-error-${server.id}`} className="mcp-name-error">
                      Server names must be unique to export JSON.
                    </p>
                  )}

                  {inspectState?.message && (
                    <p
                      className={`api-runtime-status-message ${
                        inspectState?.status === "ok"
                          ? "ok"
                          : inspectState?.status === "checking"
                          ? "testing"
                          : "error"
                      }`}
                    >
                      {inspectState?.message}
                    </p>
                  )}

                  {discoveredTools.length > 0 && (
                    <div className="mcp-tools-panel">
                      <div className="mcp-tools-header">
                        <h3 className="mcp-tools-title">Discovered Tools</h3>
                        <span className="mcp-tools-count">
                          {discoveredTools.length} tool{discoveredTools.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <ul className="mcp-tools-list">
                        {discoveredTools.map((tool) => (
                          <li key={`${server.id}-${tool.name}`} className="mcp-tool-item">
                            <span className="mcp-tool-name">{tool.name}</span>
                            {tool.description && (
                              <span className="mcp-tool-description">{tool.description}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}
              </>
            )}
          </div>
        );
      }

      default:
        return (
          <div className="settings-list">
            {visibleSettings[activeTab]?.map(renderSetting)}
            {visibleSettings[activeTab]?.length === 0 && (
              <div className="settings-empty-state">
                No settings match &quot;{searchQuery}&quot;.
              </div>
            )}
          </div>
        );
    }
  };

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="settings-header">
          <h1 className="settings-title">Settings</h1>
          <button
            className="settings-close"
            onClick={onClose}
            title="Close (Esc)"
          >
            <Close className="settings-close-icon" width={ICON_SIZE.control} height={ICON_SIZE.control} />
          </button>
        </div>

        {/* Search Bar */}
        <div className="settings-search">
          <input
            placeholder="Search settings..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="settings-search-input"
          />
        </div>

        <div className="settings-content">
          {/* Sidebar */}
          <div className="settings-sidebar">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                className={`settings-tab ${
                  activeTab === tab.id ? "active" : ""
                }`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="tab-icon">{tab.icon}</span>
                <span className="tab-label">{tab.label}</span>
              </button>
            ))}
            <div className="settings-divider"></div>
            <button
              id="settings-reset-command-btn"
              data-testid="settings-reset-command-btn"
              data-command="settings.reset"
              className="settings-reset-btn"
              onClick={resetToDefaults}
            >
              Reset to Defaults
            </button>
            <button
              id="settings-clear-command-btn"
              data-testid="settings-clear-command-btn"
              data-command="settings.clearLocalStorage"
              className="settings-danger-btn"
              onClick={clearLocalStorageData}
              disabled={isClearingLocalData}
            >
              Clear Local Storage
            </button>
          </div>

          {/* Main Settings Area */}
          <div className="settings-main">
            <div className="settings-section">
              <h2 className="section-title">
                {tabs.find((t) => t.id === activeTab)?.label}
              </h2>
              {activeTab === "ide" && (
                <p className="settings-shortcut-hint">
                  Use Cmd/Ctrl + +/-/0 for app + editor zoom, and Cmd/Ctrl + Alt +
                  +/-/0 for editor-only zoom. Window zoom uses the app/workbench
                  scale curve; editor zoom adjusts code text by 10% per level.
                </p>
              )}

              {renderTabContent()}
            </div>

            {/* Info Footer */}
            <div className="settings-info-footer">
              <p className="info-text">
                <Lightbulb className="info-icon" width={ICON_SIZE.compact} height={ICON_SIZE.compact} />{" "}
                Settings are saved automatically and persist across sessions.
              </p>
            </div>
          </div>
        </div>

        {isAddMcpDialogOpen && (
          <div className="mcp-dialog-backdrop" onClick={() => setIsAddMcpDialogOpen(false)}>
            <div className="mcp-dialog" onClick={(e) => e.stopPropagation()}>
              <h3 className="mcp-dialog-title">Add MCP Server</h3>

              <div className="mcp-dialog-field">
                <label className="setting-label" htmlFor="mcp-dialog-name">Name</label>
                <input
                  id="mcp-dialog-name"
                  className="setting-text-input"
                  type="text"
                  value={newMcpName}
                  placeholder="e.g. Blender MCP"
                  onChange={(e) => setNewMcpName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="mcp-dialog-field">
                <label className="setting-label" htmlFor="mcp-dialog-type">Type</label>
                <select
                  id="mcp-dialog-type"
                  className="setting-select-input"
                  value={newMcpType}
                  onChange={(e) => setNewMcpType(e.target.value as McpServerType)}
                >
                  <option value="command">command</option>
                  <option value="http">HTTP URL</option>
                </select>
                <p className="setting-description">Choose a local stdio process or a remote HTTP endpoint.</p>
              </div>

              {newMcpType === "http" ? (
                <div className="mcp-dialog-field">
                  <label className="setting-label" htmlFor="mcp-dialog-url">Server URL</label>
                  <input
                    id="mcp-dialog-url"
                    className="setting-text-input"
                    type="url"
                    value={newMcpUrl}
                    placeholder="https://example.com/mcp"
                    onChange={(e) => {
                      setNewMcpUrl(e.target.value);
                      setNewMcpError("");
                    }}
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="url"
                    spellCheck={false}
                  />
                  {newMcpError && (
                    <p className="api-runtime-status-message error" role="alert">{newMcpError}</p>
                  )}
                  <label className="setting-label" htmlFor="mcp-dialog-token">
                    Access token (optional)
                  </label>
                  <input
                    id="mcp-dialog-token"
                    className="setting-text-input"
                    type="password"
                    value={newMcpAccessToken}
                    placeholder="Bearer access token"
                    onChange={(e) => setNewMcpAccessToken(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="setting-description">
                    Sent as an Authorization: Bearer header and saved locally. Leave blank for browser OAuth sign-in.
                  </p>
                </div>
              ) : (
                <div className="mcp-dialog-field">
                  <label className="setting-label" htmlFor="mcp-dialog-command">Command to run</label>
                  <input
                    id="mcp-dialog-command"
                    className="setting-text-input"
                    type="text"
                    value={newMcpCommand}
                    placeholder="e.g. npx -y blender-mcp"
                    onChange={(e) => setNewMcpCommand(e.target.value)}
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              )}

              <div className="mcp-dialog-actions">
                <button
                  className="settings-reset-btn"
                  type="button"
                  onClick={() => setIsAddMcpDialogOpen(false)}
                >
                  Cancel
                </button>
                <button
                  className="api-keys-save-btn"
                  type="button"
                  onClick={confirmAddMcpServer}
                >
                  Add
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Settings;
