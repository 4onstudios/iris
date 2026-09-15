import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Exit } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import { getFileConfig } from "../library/fileTypes";
import "../styles/TabBar.css";

type TabItem = {
  path: string;
  name?: string;
  isDiff?: boolean;
  isDirty?: boolean;
  isPreview?: boolean;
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
  // eslint-disable-next-line no-unused-vars
  onOpenAsPreview?: (path: string) => void;
  // eslint-disable-next-line no-unused-vars
  onCloseOtherTabs?: (path: string) => void;
  // eslint-disable-next-line no-unused-vars
  onCloseTabsToRight?: (path: string) => void;
  // eslint-disable-next-line no-unused-vars
  onAddFileToChat?: (path: string) => void;
};

type TabContextMenuState = {
  x: number;
  y: number;
  tabPath: string;
  previewType: "none" | "markdown" | "svg";
  isPreview: boolean;
  isRelease: boolean;
  isDiff: boolean;
  isExtension: boolean;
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
  onOpenAsPreview = undefined,
  onCloseOtherTabs = undefined,
  onCloseTabsToRight = undefined,
  onAddFileToChat = undefined,
}: TabBarProps) => {
  const showEmptyBar = openTabs.length === 0;
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(
    null,
  );
  const [contextMenuPosition, setContextMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const activeTabIndex = activeTab
    ? openTabs.findIndex((tab) => tab.path === activeTab)
    : -1;

  // Whenever the active tab changes (e.g. a file is selected in the file
  // explorer that already has an open tab), scroll that tab into view so
  // the user is navigated to it instead of it staying hidden off-screen.
  // The tab list is included because restoration sets the active path before
  // the tabs themselves render, so the first pass finds no ref to scroll.
  useEffect(() => {
    if (!activeTab) {
      return;
    }

    const tabElement = tabRefs.current.get(activeTab);
    if (typeof tabElement?.scrollIntoView === "function") {
      tabElement.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [activeTab, activeTabIndex, openTabs.length]);

  useLayoutEffect(() => {
    if (!contextMenu) {
      setContextMenuPosition(null);
      return;
    }

    const menuElement = contextMenuRef.current;
    if (!menuElement) {
      return;
    }

    const EDGE_PADDING_PX = 8;
    const { width, height } = menuElement.getBoundingClientRect();
    const maxX = Math.max(EDGE_PADDING_PX, window.innerWidth - width - EDGE_PADDING_PX);
    const maxY = Math.max(EDGE_PADDING_PX, window.innerHeight - height - EDGE_PADDING_PX);
    const nextX = Math.min(Math.max(contextMenu.x, EDGE_PADDING_PX), maxX);
    const nextY = Math.min(Math.max(contextMenu.y, EDGE_PADDING_PX), maxY);

    if (!contextMenuPosition || contextMenuPosition.x !== nextX || contextMenuPosition.y !== nextY) {
      setContextMenuPosition({ x: nextX, y: nextY });
    }
  }, [contextMenu, contextMenuPosition]);

  useEffect(() => {
    if (!contextMenu) {
      return undefined;
    }

    const isEventInsideMenu = (target: EventTarget | null): boolean => {
      const menuElement = contextMenuRef.current;
      return !!(menuElement && target instanceof Node && menuElement.contains(target));
    };

    const handleWindowPointerEvent = (event: MouseEvent) => {
      if (isEventInsideMenu(event.target)) {
        return;
      }

      setContextMenu(null);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setContextMenu(null);
      }
    };

    window.addEventListener("click", handleWindowPointerEvent, { capture: true });
    window.addEventListener("contextmenu", handleWindowPointerEvent, { capture: true });
    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("click", handleWindowPointerEvent, { capture: true });
      window.removeEventListener("contextmenu", handleWindowPointerEvent, { capture: true });
      window.removeEventListener("keydown", handleEscape);
    };
  }, [contextMenu]);

  const getPreviewType = (tab: TabItem): "none" | "markdown" | "svg" => {
    const target = tab.name || tab.path || "";
    if (/\.svg$/i.test(target)) {
      return "svg";
    }

    if (/\.(md|markdown|mdx)$/i.test(target)) {
      return "markdown";
    }

    return "none";
  };

  return (
    <div className={`tab-bar-wrapper tab-base-root${isFocused ? " pane-focused" : ""}`}>
      <div className={`tab-bar tab-base-strip${showEmptyBar ? " empty" : ""}`} role="tablist" aria-label="Open files">
        {openTabs.map((tab) => {
          const fileConfig = getFileConfig(tab.name || tab.path);
          const FileIcon = fileConfig.icon;

          return (
            <div
            key={tab.path}
            ref={(el) => {
              if (el) {
                tabRefs.current.set(tab.path, el);
              } else {
                tabRefs.current.delete(tab.path);
              }
            }}
            className={`tab tab-base-item ${activeTab === tab.path ? "active" : ""} ${
              tab.isDiff ? "diff-tab" : ""
            }`}
            role="tab"
            aria-selected={activeTab === tab.path}
            aria-label={tab.name ? `Open file ${tab.name}` : "Open file"}
            tabIndex={0}
            title={tab.name || tab.path}
            onClick={() => onTabClick(tab.path)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onTabClick(tab.path);
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setContextMenu({
                x: event.clientX,
                y: event.clientY,
                tabPath: tab.path,
                previewType: getPreviewType(tab),
                isPreview: Boolean(tab.isPreview),
                isRelease: tab.path.startsWith("release://"),
                isDiff: Boolean(tab.isDiff) || tab.path.startsWith("diff://"),
                isExtension: tab.path.startsWith("extension://"),
              });
            }}
          >
            <span className="tab-file-icon" style={{ color: fileConfig.color }} aria-hidden="true">
              {fileConfig.iconSource ? (
                <img src={fileConfig.iconSource} alt="" />
              ) : (
                <FileIcon width={ICON_SIZE.compact} height={ICON_SIZE.compact} color={fileConfig.color} />
              )}
            </span>
            {tab.isDiff && <span className="tab-diff-icon">⇄</span>}
            <span className="tab-name" title={tab.name || tab.path}>{tab.name}</span>
            {tab.isDiff && <span className="tab-badge">Changes</span>}
            {tab.isPreview && <span className="tab-badge tab-badge-preview">Preview</span>}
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
          );
        })}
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
      {contextMenu &&
        createPortal(
          <div
            ref={contextMenuRef}
            className="tab-context-menu"
            style={{
              top: `${contextMenuPosition?.y ?? contextMenu.y}px`,
              left: `${contextMenuPosition?.x ?? contextMenu.x}px`,
            }}
            onClick={(event) => event.stopPropagation()}
          >
            {(() => {
              const tabIndex = openTabs.findIndex((tab) => tab.path === contextMenu.tabPath);
              const canCloseOthers = tabIndex !== -1 && openTabs.length > 1;
              const canCloseRight = tabIndex !== -1 && tabIndex < openTabs.length - 1;

              return (
                <>
                  {contextMenu.previewType !== "none" &&
                    !contextMenu.isPreview &&
                    !contextMenu.isDiff &&
                    onOpenAsPreview && (
                    <button
                      className="tab-context-menu-item"
                      onClick={() => {
                        onOpenAsPreview(contextMenu.tabPath);
                        setContextMenu(null);
                      }}
                    >
                      {contextMenu.previewType === "svg"
                        ? "Open SVG Preview"
                        : "Open Markdown Preview"}
                    </button>
                  )}
                  {!contextMenu.isPreview &&
                    !contextMenu.isDiff &&
                    !contextMenu.isRelease &&
                    !contextMenu.isExtension &&
                    onAddFileToChat && (
                      <button
                        className="tab-context-menu-item"
                        onClick={() => {
                          onAddFileToChat(contextMenu.tabPath);
                          setContextMenu(null);
                        }}
                      >
                        Add File to Chat
                      </button>
                    )}
                  {onCloseOtherTabs && (
                    <button
                      className="tab-context-menu-item"
                      onClick={() => {
                        onCloseOtherTabs(contextMenu.tabPath);
                        setContextMenu(null);
                      }}
                      disabled={!canCloseOthers}
                    >
                      Close Other Tabs
                    </button>
                  )}
                  {onCloseTabsToRight && (
                    <button
                      className="tab-context-menu-item"
                      onClick={() => {
                        onCloseTabsToRight(contextMenu.tabPath);
                        setContextMenu(null);
                      }}
                      disabled={!canCloseRight}
                    >
                      Close Tabs to the Right
                    </button>
                  )}
                </>
              );
            })()}
            <button
              className="tab-context-menu-item"
              onClick={() => {
                onTabClose(contextMenu.tabPath);
                setContextMenu(null);
              }}
            >
              Close Tab
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
};

export default TabBar;
