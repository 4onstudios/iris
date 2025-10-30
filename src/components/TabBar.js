import React from "react";
import { Exit } from "./icons";
import "../styles/TabBar.css";

const TabBar = ({ openTabs, activeTab, onTabClick, onTabClose }) => {
  if (openTabs.length === 0) {
    return null;
  }

  return (
    <div className="tab-bar">
      {openTabs.map((tab) => (
        <div
          key={tab.path}
          className={`tab ${activeTab === tab.path ? "active" : ""}`}
          onClick={() => onTabClick(tab.path)}
        >
          <span className="tab-name">{tab.name}</span>
          <button
            className="tab-close"
            onClick={(e) => {
              e.stopPropagation();
              onTabClose(tab.path);
            }}
          >
            <Exit width={14} height={14} />
          </button>
        </div>
      ))}
    </div>
  );
};

export default TabBar;
