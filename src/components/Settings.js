import React, { useState, useEffect } from "react";
import { Edit, AiAgent, Close, Lightbulb } from "./icons";
import "../styles/Settings.css";

// Settings keys
const SETTINGS_KEYS = {
  AUTO_SAVE: "settings.autoSave",
  AUTO_SAVE_DELAY: "settings.autoSaveDelay",
  AGENT_MAX_STEPS: "settings.agentMaxSteps",
};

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

const Settings = ({ isOpen, onClose }) => {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState("editor");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (isOpen) {
      const loaded = loadSettings();
      setSettings(loaded);
    }
  }, [isOpen]);

  const handleSettingChange = (key, value) => {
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
    window.dispatchEvent(
      new CustomEvent("settingsChanged", {
        detail: { settings: DEFAULT_SETTINGS },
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
  ];

  const filteredSettings = {
    editor: [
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
                  handleSettingChange(setting.id, parseInt(e.target.value))
                }
                min={setting.min}
                max={setting.max}
                step={setting.step}
                disabled={setting.disabled}
                className="setting-number-input"
              />
              <span className="setting-unit">
                {setting.id === "autoSaveDelay" ? "ms" : ""}
              </span>
            </div>
          </div>
        );

      default:
        return null;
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
              <div className="settings-list">
                {filteredSettings[activeTab]?.map(renderSetting)}
              </div>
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
