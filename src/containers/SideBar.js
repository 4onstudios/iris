import React, { useState, useEffect } from "react";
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

const Sidebar = ({ isExpanded: parentExpanded, onExpandedChange }) => {
  const [activeTab, setActiveTab] = useState("files");
  const [previousTab, setPreviousTab] = useState(null);

  // Initialize state: use parentExpanded if provided, otherwise use localStorage or default
  const [isExpanded, setIsExpanded] = useState(() => {
    if (parentExpanded !== undefined) {
      return parentExpanded;
    }
    const savedState = localStorage.getItem("sidebarState");
    if (savedState) {
      const { expanded } = JSON.parse(savedState);
      return expanded;
    }
    return true;
  });

  // Load saved tab from localStorage on mount
  useEffect(() => {
    const savedState = localStorage.getItem("sidebarState");
    if (savedState) {
      const { tab } = JSON.parse(savedState);
      if (tab) {
        setActiveTab(tab);
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(
      "sidebarState",
      JSON.stringify({ expanded: isExpanded, tab: activeTab })
    );
  }, [isExpanded, activeTab]);

  const tabs = [
    { id: "files", icon: Files, label: "Explorer" },
    { id: "search", icon: Search, label: "Search" },
    { id: "observability", icon: Activity, label: "Observability" },
    { id: "source", icon: PullRequest, label: "Source Control" },
    { id: "extensions", icon: Integrate, label: "Extensions" },
    { id: "settings", icon: Settings, label: "Settings" },
  ];

  const handleTabClick = (tabId) => {
    let newExpanded;
    if (activeTab === tabId && isExpanded) {
      // Clicking the same active tab collapses sidebar
      newExpanded = false;
      setPreviousTab(tabId);
    } else if (activeTab === tabId && !isExpanded) {
      // Clicking collapsed active tab expands it
      newExpanded = true;
    } else {
      // Switching to different tab
      setActiveTab(tabId);
      newExpanded = true;
      setPreviousTab(activeTab);
    }

    setIsExpanded(newExpanded);
    // Notify parent of state change
    if (onExpandedChange) {
      onExpandedChange(newExpanded);
    }
  };

  return (
    <div className="sidebar-container">
      <div className="sidebar-wrapper">
        {/* Icon Bar */}
        <div className="sidebar-icons">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id && isExpanded;

            return (
              <button
                key={tab.id}
                onClick={() => handleTabClick(tab.id)}
                className={`icon-button ${isActive ? "active" : ""}`}
                title={tab.label}
                aria-label={tab.label}
                aria-pressed={isActive}
              >
                <Icon className="icon-lg" />
              </button>
            );
          })}
        </div>

        {/* Expandable Panel */}
        <div
          className={`sidebar-panel ${isExpanded ? "expanded" : "collapsed"}`}
          role="complementary"
          aria-label="Sidebar content"
        >
          {/* Files Tab */}
          {activeTab === "files" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="files">
              <FileExplorer />
            </div>
          )}

          {/* Observability Tab */}
          {activeTab === "observability" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="observability">
              <ObservabilityPanel />
            </div>
          )}

          {/* Search Tab */}
          {activeTab === "search" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="search">
              <div className="sidebar-content">
                <div className="sidebar-title">SEARCH</div>
                <input
                  type="text"
                  placeholder="Search files..."
                  className="search-input"
                  autoFocus
                />
                <div className="empty-state" style={{ marginTop: "16px" }}>
                  No results
                </div>
              </div>
            </div>
          )}

          {/* Source Control Tab */}
          {activeTab === "source" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="source">
              <div className="sidebar-content">
                <div className="sidebar-title">SOURCE CONTROL</div>
                <div className="empty-state">
                  <div style={{ marginBottom: "8px" }}>No changes</div>
                  <div style={{ fontSize: "12px", opacity: "0.7" }}>
                    Initialize a repository to start tracking changes
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Extensions Tab */}
          {activeTab === "extensions" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="extensions">
              <div className="sidebar-content">
                <div className="sidebar-title">EXTENSIONS</div>
                <div className="empty-state">
                  <div style={{ marginBottom: "8px" }}>
                    No extensions installed
                  </div>
                  <div style={{ fontSize: "12px", opacity: "0.7" }}>
                    Browse the extension marketplace
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Settings Tab */}
          {activeTab === "settings" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="settings">
              <div className="sidebar-content">
                <div className="sidebar-title">SETTINGS</div>
                <div className="settings-list">
                  <div className="settings-item">
                    <div className="settings-item-label">Theme</div>
                    <div className="settings-item-description">
                      Choose your color theme
                    </div>
                  </div>
                  <div className="settings-item">
                    <div className="settings-item-label">Font Size</div>
                    <div className="settings-item-description">
                      Adjust editor font size
                    </div>
                  </div>
                  <div className="settings-item">
                    <div className="settings-item-label">Key Bindings</div>
                    <div className="settings-item-description">
                      Customize keyboard shortcuts
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
