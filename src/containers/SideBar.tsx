import React, { useState, useEffect } from "react";
import "../styles/SideBar.css";
import { Files, PullRequest, Integrate, Activity } from "../components/icons";
import Search from "../components/icons/Search";
import FileExplorer from "../components/FileExplorer";
import ObservabilityPanel from "../components/ObservabilityPanel";
import SearchPanel from "../components/SearchPanel";
import ExtensionsPanel from "../components/ExtensionsPanel";
import { eventBus, Events } from "../library/eventBus";

type SidebarProps = {
  isExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
};

type SidebarTabId =
  | "files"
  | "search"
  | "observability"
  | "source"
  | "extensions";

const isSidebarTabId = (value: unknown): value is SidebarTabId =>
  value === "files" ||
  value === "search" ||
  value === "observability" ||
  value === "source" ||
  value === "extensions";

const Sidebar = ({ isExpanded: parentExpanded, onExpandedChange }: SidebarProps) => {
  const [activeTab, setActiveTab] = useState<SidebarTabId>("files");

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
      if (isSidebarTabId(tab)) {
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

  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.OPEN_SEARCH_PANEL, () => {
      setActiveTab("search");
      setIsExpanded(true);
      if (onExpandedChange) {
        onExpandedChange(true);
      }
    });

    return () => unsubscribe();
  }, [onExpandedChange]);

  const tabs: Array<{ id: SidebarTabId; icon: React.ElementType; label: string }> = [
    { id: "files", icon: Files, label: "Explorer" },
    { id: "search", icon: Search, label: "Search" },
    { id: "observability", icon: Activity, label: "Observability" },
    { id: "source", icon: PullRequest, label: "Source Control" },
    { id: "extensions", icon: Integrate, label: "Extensions" },
  ];

  const handleTabClick = (tabId: SidebarTabId) => {
    let newExpanded;
    if (activeTab === tabId && isExpanded) {
      // Clicking the same active tab collapses sidebar
      newExpanded = false;
    } else if (activeTab === tabId && !isExpanded) {
      // Clicking collapsed active tab expands it
      newExpanded = true;
    } else {
      // Switching to different tab
      setActiveTab(tabId);
      newExpanded = true;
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
              <SearchPanel />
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
              <ExtensionsPanel />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
