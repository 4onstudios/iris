import React, { useState } from "react";
import "../styles/SideBar.css";
import {
  Files,
  PullRequest,
  Integrate,
  Settings,
  Activity,
} from "../components/icons";
import Search from "../components/icons/Search.js";
import FileExplorer from "../components/FileExplorer";
import ObservabilityPanel from "../components/ObservabilityPanel";

const Sidebar = () => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState("files");

  const tabs = [
    { id: "files", icon: Files, label: "Files" },
    { id: "search", icon: Search, label: "Search" },
    { id: "observability", icon: Activity, label: "Observability" },
    { id: "source", icon: PullRequest, label: "Source Control" },
    { id: "extensions", icon: Integrate, label: "Extensions" },
    { id: "settings", icon: Settings, label: "Settings" },
  ];

  return (
    <div className="sidebar-container">
      <div className="sidebar-wrapper">
        <div className="sidebar-icons">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  if (activeTab === tab.id && isExpanded) {
                    setIsExpanded(false);
                  } else {
                    setActiveTab(tab.id);
                    setIsExpanded(true);
                  }
                }}
                className={`icon-button ${
                  activeTab === tab.id && isExpanded ? "active" : ""
                }`}
                title={tab.label}
              >
                <Icon className="icon-lg" />
              </button>
            );
          })}
        </div>

        <div
          className={`sidebar-panel ${isExpanded ? "expanded" : "collapsed"}`}
        >
          {/* Keep ALL content mounted, just hide what's not active */}

          <div
            style={{
              display: activeTab === "files" ? "block" : "none",
              height: "100%",
            }}
          >
            <FileExplorer />
          </div>

          <div
            style={{
              display: activeTab === "observability" ? "block" : "none",
              height: "100%",
            }}
          >
            <ObservabilityPanel />
          </div>

          <div style={{ display: activeTab === "search" ? "block" : "none" }}>
            <div className="sidebar-content">
              <div className="sidebar-title">SEARCH</div>
              <input
                type="text"
                placeholder="Search files..."
                className="search-input"
              />
            </div>
          </div>

          <div style={{ display: activeTab === "source" ? "block" : "none" }}>
            <div className="sidebar-content">
              <div className="sidebar-title">SOURCE CONTROL</div>
              <div className="empty-state">No changes</div>
            </div>
          </div>

          <div
            style={{ display: activeTab === "extensions" ? "block" : "none" }}
          >
            <div className="sidebar-content">
              <div className="sidebar-title">EXTENSIONS</div>
              <div className="empty-state">No extensions installed</div>
            </div>
          </div>

          <div style={{ display: activeTab === "settings" ? "block" : "none" }}>
            <div className="sidebar-content">
              <div className="sidebar-title">SETTINGS</div>
              <div className="settings-list">
                <div className="settings-item">Theme</div>
                <div className="settings-item">Font Size</div>
                <div className="settings-item">Key Bindings</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
