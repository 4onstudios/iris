import React, { useState } from "react";
import "../styles/SideBar.css";
import {
  Files,
  PullRequest,
  Edit,
  Integrate,
  Settings,
  Send,
  Activity,
} from "../components/icons";
import Menu from "../components/icons/Menu.js";
import Search from "../components/icons/Search.js";
import FileExplorer from "../components/FileExplorer";
import ObservabilityPanel from "../components/ObservabilityPanel";

const Sidebar = () => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState("files");

  const tabs = [
    { id: "files", icon: Files, label: "Files" },
    { id: "menu", icon: Menu, label: "Menu" },
    { id: "search", icon: Search, label: "Search" },
    { id: "observability", icon: Activity, label: "Observability" },
    { id: "source", icon: PullRequest, label: "Source Control" },
    { id: "extensions", icon: Integrate, label: "Extensions" },
    { id: "settings", icon: Settings, label: "Settings" },
  ];

  const renderContent = () => {
    switch (activeTab) {
      case "files":
        return <FileExplorer />;
      case "observability":
        return <ObservabilityPanel />;
      case "menu":
        return (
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
        );
      case "search":
        return (
          <div className="sidebar-content">
            <div className="sidebar-title">SEARCH</div>
            <input
              type="text"
              placeholder="Search files..."
              className="search-input"
            />
          </div>
        );
      case "source":
        return (
          <div className="sidebar-content">
            <div className="sidebar-title">SOURCE CONTROL</div>
            <div className="empty-state">No changes</div>
          </div>
        );
      case "extensions":
        return (
          <div className="sidebar-content">
            <div className="sidebar-title">EXTENSIONS</div>
            <div className="empty-state">No extensions installed</div>
          </div>
        );
      case "settings":
        return (
          <div className="sidebar-content">
            <div className="sidebar-title">SETTINGS</div>
            <div className="settings-list">
              <div className="settings-item">Theme</div>
              <div className="settings-item">Font Size</div>
              <div className="settings-item">Key Bindings</div>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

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
          {renderContent()}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
