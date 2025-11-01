import React, { useState } from "react";
import "../styles/SideBar.css";
import {
  Files,
  PullRequest,
  Edit,
  Integrate,
  Settings,
  Send,
} from "../components/icons";
import Menu from "../components/icons/Menu.js";
import Search from "../components/icons/Search.js";
import FileExplorer from "../components/FileExplorer";

const Sidebar = ({ isOpen }) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState("files");

  const tabs = [
    { id: "files", icon: Files, label: "Files" },
    { id: "menu", icon: Menu, label: "Menu" },
    { id: "search", icon: Search, label: "Search" },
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
                className={`icon-button ${activeTab === tab.id && isExpanded ? "active" : ""
                  }`}
                title={tab.label}
              >
                <Icon className="icon-lg" />
              </button>
            );
          })}
        </div>

        <div className={`sidebar-panel ${isExpanded ? "expanded" : "collapsed"}`}>
          {/* Keep ALL content mounted, just hide what's not active */}

          <div style={{ display: activeTab === "files" ? "block" : "none" }}>
            <FileExplorer />
          </div>

          <div style={{ display: activeTab === "menu" ? "block" : "none" }}>
            <div className="sidebar-content">
              <div className="sidebar-title">MENU</div>
              <div className="file-list">
                <div className="file-item">
                  <PullRequest className="icon-sm" />
                  <Edit className="icon-md" />
                  <span className="file-name">src</span>
                </div>
                <div className="file-item file-item-nested">
                  <Integrate className="icon-md" />
                  <span className="file-name">App.js</span>
                </div>
                <div className="file-item file-item-nested">
                  <Send className="icon-md" />
                  <span className="file-name">index.js</span>
                </div>
                <div className="file-item">
                  <Settings className="icon-md" />
                  <span className="file-name">package.json</span>
                </div>
              </div>
            </div>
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

          <div style={{ display: activeTab === "extensions" ? "block" : "none" }}>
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