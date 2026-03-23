import React, { useState, useEffect } from "react";
import { Edit, AiAgent, Close, Lightbulb, Key } from "./icons";
import {
  APP_EDITOR_ZOOM_CONFIG,
  APP_UI_ZOOM_CONFIG,
  uiZoomLevelToScale,
} from "../library/appZoom";
import { isTauri } from "../library/tauri";
import { resolveApiUrl as resolveAgentApiUrl, agentHeaders } from "../library/agentApi";
import axios from "axios";
import "../styles/Settings.css";

// Settings keys
const SETTINGS_KEYS = {
  AUTO_SAVE: "settings.autoSave",
  AUTO_SAVE_DELAY: "settings.autoSaveDelay",
  AGENT_MAX_STEPS: "settings.agentMaxSteps",
};

// API key definitions
const API_KEY_PROVIDERS = [
  {
    id: "OPENAI_API_KEY",
    label: "OpenAI",
    placeholder: "sk-...",
    description: "Required for GPT-4o, GPT-3.5 Turbo, and other OpenAI models",
  },
  {
    id: "ANTHROPIC_API_KEY",
    label: "Anthropic",
    placeholder: "sk-ant-...",
    description: "Required for Claude Opus, Sonnet, and Haiku models",
  },
  {
    id: "GOOGLE_GENERATIVE_AI_API_KEY",
    label: "Google AI",
    placeholder: "AI...",
    description: "Required for Gemini Pro and other Google AI models",
  },
];

const API_KEYS_STORAGE_KEY = "settings.apiKeys";

// Default settings
const DEFAULT_SETTINGS = {
  autoSave: false,
  autoSaveDelay: 2000, // 2 seconds
  agentMaxSteps: 25, // VS Code default
};

// Settings storage
const loadSettings = () => {
  try {
    const autoSave = localStorage.getItem(SETTINGS_KEYS.AUTO_SAVE);
    const autoSaveDelay = localStorage.getItem(SETTINGS_KEYS.AUTO_SAVE_DELAY);
    const agentMaxSteps = localStorage.getItem(SETTINGS_KEYS.AGENT_MAX_STEPS);

    return {
      autoSave:
        autoSave !== null ? JSON.parse(autoSave) : DEFAULT_SETTINGS.autoSave,
      autoSaveDelay:
        autoSaveDelay !== null
          ? parseInt(autoSaveDelay)
          : DEFAULT_SETTINGS.autoSaveDelay,
      agentMaxSteps:
        agentMaxSteps !== null
          ? parseInt(agentMaxSteps)
          : DEFAULT_SETTINGS.agentMaxSteps,
    };
  } catch (err) {
    console.error("Error loading settings:", err);
    return { ...DEFAULT_SETTINGS };
  }
};

const saveSettings = (settings) => {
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
      SETTINGS_KEYS.AGENT_MAX_STEPS,
      settings.agentMaxSteps.toString(),
    );
  } catch (err) {
    console.error("Error saving settings:", err);
  }
};

// Export settings API for use in other components
export const getSettings = loadSettings;

export const getSetting = (key) => {
  const settings = loadSettings();
  return settings[key];
};

export const updateSetting = (key, value) => {
  const settings = loadSettings();
  settings[key] = value;
  saveSettings(settings);
  // Dispatch event for components to listen
  window.dispatchEvent(
    new CustomEvent("settingsChanged", { detail: { key, value, settings } }),
  );
};

// ── API Key helpers ─────────────────────────────────────────────────
const resolveApiUrl = resolveAgentApiUrl;

const loadApiKeys = (): Record<string, string> => {
  try {
    const raw = localStorage.getItem(API_KEYS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const persistApiKeys = (keys: Record<string, string>) => {
  localStorage.setItem(API_KEYS_STORAGE_KEY, JSON.stringify(keys));
};

/** Push saved keys to the backend so process.env gets updated. */
export const syncApiKeysToBackend = async () => {
  const keys = loadApiKeys();
  const nonEmpty = Object.fromEntries(
    Object.entries(keys).filter(([, v]) => v && v.length > 0),
  );
  if (Object.keys(nonEmpty).length === 0) return;
  try {
    await axios.post(resolveApiUrl("/api/agent/keys"), { keys: nonEmpty }, { headers: agentHeaders() });
  } catch (err) {
    console.warn("Failed to sync API keys to backend:", err);
  }
};

const Settings = ({
  isOpen,
  onClose,
  uiZoom = APP_UI_ZOOM_CONFIG.defaultValue,
  editorZoom = APP_EDITOR_ZOOM_CONFIG.defaultValue,
  onUiZoomChange,
  onEditorZoomChange,
}) => {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState("editor");
  const [searchQuery, setSearchQuery] = useState("");
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [keyVisibility, setKeyVisibility] = useState<Record<string, boolean>>({});
  const [keySyncStatus, setKeySyncStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [backendKeyStatus, setBackendKeyStatus] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isOpen) {
      const loaded = loadSettings();
      setSettings(loaded);
      setApiKeys(loadApiKeys());
      // Check which keys the backend already has
      axios
        .get(resolveApiUrl("/api/agent/keys"), { headers: agentHeaders() })
        .then((res) => setBackendKeyStatus(res.data?.keys || {}))
        .catch(() => {});
    }
  }, [isOpen]);

  const handleSettingChange = (key, value) => {
    if (key === "uiZoom") {
      onUiZoomChange?.(value);
      window.dispatchEvent(
        new CustomEvent("settingsChanged", {
          detail: { key, value, settings: { ...settings, uiZoom: value } },
        }),
      );
      return;
    }

    if (key === "editorZoom") {
      onEditorZoomChange?.(value);
      window.dispatchEvent(
        new CustomEvent("settingsChanged", {
          detail: {
            key,
            value,
            settings: { ...settings, editorZoom: value },
          },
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
    onUiZoomChange?.(APP_UI_ZOOM_CONFIG.defaultValue);
    onEditorZoomChange?.(APP_EDITOR_ZOOM_CONFIG.defaultValue);
    window.dispatchEvent(
      new CustomEvent("settingsChanged", {
        detail: {
          settings: {
            ...DEFAULT_SETTINGS,
            uiZoom: APP_UI_ZOOM_CONFIG.defaultValue,
            editorZoom: APP_EDITOR_ZOOM_CONFIG.defaultValue,
          },
        },
      }),
    );
  };

  if (!isOpen) return null;

  const tabs = [
    { id: "editor", label: "Editor", icon: <Edit width={16} height={16} /> },
    {
      id: "agent",
      label: "AI Agent",
      icon: <AiAgent width={16} height={16} />,
    },
    {
      id: "keys",
      label: "API Keys",
      icon: <Key width={16} height={16} />,
    },
  ];

  const filteredSettings = {
    editor: [
      {
        id: "uiZoom",
        label: "Window Zoom Level",
        description: `Adjust the overall app zoom level. 0 = 100%, 1 = 120%, -1 = 83%. Current scale: ${Math.round(
          uiZoomLevelToScale(uiZoom) * 100,
        )}%.`,
        type: "number",
        value: Number(uiZoom.toFixed(2)),
        min: APP_UI_ZOOM_CONFIG.min,
        max: APP_UI_ZOOM_CONFIG.max,
        step: APP_UI_ZOOM_CONFIG.step,
      },
      {
        id: "editorZoom",
        label: "Editor Zoom Level",
        description:
          "Adjust the editor text zoom level. Each step changes editor text sizing by about 10%.",
        type: "number",
        value: editorZoom,
        min: APP_EDITOR_ZOOM_CONFIG.min,
        max: APP_EDITOR_ZOOM_CONFIG.max,
        step: APP_EDITOR_ZOOM_CONFIG.step,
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
    ],
    agent: [
      {
        id: "agentMaxSteps",
        label: "Max Steps",
        description:
          "Maximum number of steps the agent can take (like VS Code Copilot)",
        type: "number",
        value: settings.agentMaxSteps,
        min: 1,
        max: 100,
        step: 1,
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

  const parseNumberSettingValue = (setting, rawValue) => {
    const parsedValue = Number.parseFloat(rawValue);
    if (!Number.isFinite(parsedValue)) {
      return setting.value;
    }

    const allowsFloat =
      Number.isFinite(setting.step) && !Number.isInteger(setting.step);
    const normalizedValue = allowsFloat ? parsedValue : Math.trunc(parsedValue);

    if (Number.isFinite(setting.min) && Number.isFinite(setting.max)) {
      return Math.min(setting.max, Math.max(setting.min, normalizedValue));
    }

    return normalizedValue;
  };

  const renderSetting = (setting) => {
    switch (setting.type) {
      case "toggle":
        return (
          <div key={setting.id} className="setting-item">
            <div className="setting-info">
              <label className="setting-label">{setting.label}</label>
              <p className="setting-description">{setting.description}</p>
            </div>
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={setting.value}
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
                value={setting.value}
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
                  : setting.id === "editorZoom"
                  ? "lvl"
                  : ""}
              </span>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  const handleApiKeyChange = (keyId: string, value: string) => {
    const updated = { ...apiKeys, [keyId]: value };
    setApiKeys(updated);
    persistApiKeys(updated);
    setKeySyncStatus("idle");
  };

  const handleSyncKeys = async () => {
    setKeySyncStatus("saving");
    try {
      const nonEmpty = Object.fromEntries(
        Object.entries(apiKeys).filter(([, v]) => v && v.length > 0),
      );
      await axios.post(resolveApiUrl("/api/agent/keys"), { keys: nonEmpty }, { headers: agentHeaders() });
      setKeySyncStatus("saved");
      // Refresh backend status
      const res = await axios.get(resolveApiUrl("/api/agent/keys"), { headers: agentHeaders() });
      setBackendKeyStatus(res.data?.keys || {});
      setTimeout(() => setKeySyncStatus("idle"), 2000);
    } catch {
      setKeySyncStatus("error");
      setTimeout(() => setKeySyncStatus("idle"), 3000);
    }
  };

  const toggleKeyVisibility = (keyId: string) => {
    setKeyVisibility((prev) => ({ ...prev, [keyId]: !prev[keyId] }));
  };

  const maskKey = (key: string) => {
    if (!key || key.length < 8) return key ? "\u2022".repeat(key.length) : "";
    return key.slice(0, 4) + "\u2022".repeat(Math.min(key.length - 8, 20)) + key.slice(-4);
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
            <Close className="settings-close-icon" width={16} height={16} />
          </button>
        </div>

        {/* Search Bar */}
        <div className="settings-search">
          <input
            type="text"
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
            <button className="settings-reset-btn" onClick={resetToDefaults}>
              Reset to Defaults
            </button>
          </div>

          {/* Main Settings Area */}
          <div className="settings-main">
            <div className="settings-section">
              <h2 className="section-title">
                {tabs.find((t) => t.id === activeTab)?.label}
              </h2>
              {activeTab === "editor" && (
                <p className="settings-shortcut-hint">
                  Use Cmd/Ctrl + +/-/0 for UI + editor zoom, or Cmd/Ctrl + Alt +
                  +/-/0 for editor-only zoom.
                </p>
              )}

              {/* API Keys tab */}
              {activeTab === "keys" ? (
                <div className="settings-list">
                  <p className="settings-shortcut-hint">
                    Enter your API keys below. Keys are stored locally and sent to
                    the backend on save.
                  </p>
                  {API_KEY_PROVIDERS.map((provider) => {
                    const isVisible = keyVisibility[provider.id];
                    const currentValue = apiKeys[provider.id] || "";
                    const isConfigured = backendKeyStatus[provider.id];
                    return (
                      <div key={provider.id} className="setting-item">
                        <div className="setting-info">
                          <label className="setting-label">
                            {provider.label}
                            {isConfigured && (
                              <span className="api-key-status configured" title="Key is active on the server">
                                Active
                              </span>
                            )}
                            {!isConfigured && currentValue && (
                              <span className="api-key-status pending" title="Key saved locally, click Save to activate">
                                Not synced
                              </span>
                            )}
                          </label>
                          <p className="setting-description">
                            {provider.description}
                          </p>
                        </div>
                        <div className="api-key-input-group">
                          <input
                            type={isVisible ? "text" : "password"}
                            value={
                              isVisible ? currentValue : maskKey(currentValue)
                            }
                            placeholder={provider.placeholder}
                            onChange={(e) =>
                              handleApiKeyChange(provider.id, e.target.value)
                            }
                            onFocus={() =>
                              setKeyVisibility((prev) => ({
                                ...prev,
                                [provider.id]: true,
                              }))
                            }
                            onBlur={() =>
                              setKeyVisibility((prev) => ({
                                ...prev,
                                [provider.id]: false,
                              }))
                            }
                            className="setting-text-input"
                            autoComplete="off"
                            spellCheck={false}
                          />
                          <button
                            className="api-key-toggle-btn"
                            onClick={() => toggleKeyVisibility(provider.id)}
                            title={isVisible ? "Hide key" : "Show key"}
                            type="button"
                          >
                            {isVisible ? "Hide" : "Show"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  <div className="api-keys-actions">
                    <button
                      className={`api-keys-save-btn ${
                        keySyncStatus === "saved" ? "saved" : ""
                      } ${
                        keySyncStatus === "error" ? "error" : ""
                      }`}
                      onClick={handleSyncKeys}
                      disabled={keySyncStatus === "saving"}
                    >
                      {keySyncStatus === "saving"
                        ? "Saving..."
                        : keySyncStatus === "saved"
                          ? "Saved \u2713"
                          : keySyncStatus === "error"
                            ? "Failed \u2014 Retry"
                            : "Save & Activate Keys"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="settings-list">
                  {visibleSettings[activeTab]?.map(renderSetting)}
                  {visibleSettings[activeTab]?.length === 0 && (
                    <div className="settings-empty-state">
                      No settings match "{searchQuery}".
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Info Footer */}
            <div className="settings-info-footer">
              <p className="info-text">
                <Lightbulb className="info-icon" width={14} height={14} />{" "}
                Settings are saved automatically and persist across sessions.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Settings;
