import React from "react";
import { Exit } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/TabBar.css";

type TabItem = {
  path: string;
  name?: string;
  isDiff?: boolean;
  isDirty?: boolean;
};

type TabBarProps = {
  openTabs: TabItem[];
  activeTab: string | null;
  // eslint-disable-next-line no-unused-vars
  onTabClick: (path: string) => void;
  // eslint-disable-next-line no-unused-vars
  onTabClose: (path: string) => void;
  onSplit?: (() => void) | undefined;
  isSplitActive?: boolean;
  isFocused?: boolean;
  isRightPane?: boolean;
  onClosePane?: (() => void) | undefined;
};

const SplitEditorIcon = () => (
  <svg width={ICON_SIZE.compact} height={ICON_SIZE.compact} viewBox="0 0 16 16" fill="currentColor">
    <rect x="1" y="1" width="6" height="14" rx="1" opacity="0.7" />
    <rect x="9" y="1" width="6" height="14" rx="1" />
  </svg>
);

const ClosePaneIcon = () => (
  <svg width={ICON_SIZE.compact} height={ICON_SIZE.compact} viewBox="0 0 16 16" fill="currentColor">
    <path
      d="M2 2L14 14M14 2L2 14"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const TabBar = ({
  openTabs,
  activeTab,
  onTabClick,
  onTabClose,
  onSplit = undefined,
  isSplitActive = false,
  isFocused = false,
  isRightPane = false,
  onClosePane = undefined,
}: TabBarProps) => {
  const showEmptyBar = openTabs.length === 0;

  return (
    <div className={`tab-bar-wrapper${isFocused ? " pane-focused" : ""}`}>
      <div className={`tab-bar${showEmptyBar ? " empty" : ""}`}>
        {openTabs.map((tab) => (
          <div
            key={tab.path}
            className={`tab ${activeTab === tab.path ? "active" : ""} ${
              tab.isDiff ? "diff-tab" : ""
            }`}
            onClick={() => onTabClick(tab.path)}
          >
            {tab.isDiff && <span className="tab-diff-icon">⇄</span>}
            <span className="tab-name">{tab.name}</span>
            {tab.isDiff && <span className="tab-badge">Changes</span>}
            <button
              className={`tab-close ${tab.isDirty ? "dirty" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                onTabClose(tab.path);
              }}
              aria-label={`${tab.isDirty ? "Close tab. Tab has unsaved changes" : "Close tab"}${tab.name ? `: ${tab.name}` : ""}`}
              title={tab.isDirty ? "Unsaved changes" : "Close"}
            >
              {tab.isDirty ? (
                <>
                  <span className="tab-unsaved-dot" aria-hidden="true" />
                  <span className="tab-close-icon" aria-hidden="true">
                    <Exit width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
                  </span>
                </>
              ) : (
                <Exit width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
              )}
            </button>
          </div>
        ))}
      </div>
      <div className="tab-bar-actions">
        {!isRightPane && onSplit && (
          <button
            className={`tab-action-btn split-btn${
              isSplitActive ? " active" : ""
            }`}
            onClick={onSplit}
            title={isSplitActive ? "Split editor active" : "Split editor (⌘\\)"}
          >
            <SplitEditorIcon />
          </button>
        )}
        {isRightPane && onClosePane && (
          <button
            className="tab-action-btn close-pane-btn"
            onClick={onClosePane}
            title="Close split editor"
          >
            <ClosePaneIcon />
          </button>
        )}
      </div>
    </div>
  );
};

export default TabBar;
