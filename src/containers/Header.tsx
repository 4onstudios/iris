import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import useAuth from "../auth/useAuth";
import { eventBus, Events } from "../library/eventBus";
import { isTauri } from "../library/tauri";
import { tauriImport } from "../library/tauriImport";
import {
  getWorkspaceDisplayName,
  getWorkspaceRoot,
  getWorkspaceTree,
} from "../library/workspaceIdentity";

import Button from "../components/Button";
import ThemeToggle from "../components/ThemeToggle";
import {
  AiAgent,
  Gear,
  Menu,
  Terminal,
  Search,
  Logout,
  LayoutMenu,
  LayoutPrimarySidebar,
  LayoutPanel,
  LayoutSecondarySidebar,
  LayoutArrangementDefault,
  LayoutArrangementSwapped,
  LayoutArrangementEditorLeft,
  LayoutArrangementStackedLeft,
} from "../components/icons";
import { ICON_SIZE } from "../library/iconSizes";

import "../styles/Header.css";

export type LayoutArrangement =
  | "sidebar-editor-assistant"
  | "assistant-editor-sidebar"
  | "editor-sidebar-assistant"
  | "sidebar-assistant-editor";

type HeaderProps = {
  isTransparent?: boolean;
  isSidebarVisible?: boolean;
  isPanelVisible?: boolean;
  isSecondarySidebarVisible?: boolean;
  layoutArrangement?: LayoutArrangement;
  onToggleChatBot?: (() => void) | undefined;
  onToggleSidebar?: (() => void) | undefined;
  onToggleTerminal?: (() => void) | undefined;
  onToggleSettings?: (() => void) | undefined;
  onUpdateApp?: (() => void | Promise<void>) | undefined;
  onLayoutArrangementChange?: ((arrangement: LayoutArrangement) => void) | undefined;
};

type QuickOpenFile = {
  name: string;
  path: string;
  /** Workspace-relative path, e.g. src/styles/Header.css */
  relativePath?: string;
};

type WorkspaceNode = {
  type?: string;
  name?: string;
  path?: string;
  children?: WorkspaceNode[];
};

const LeftArrowIcon = ({ className = "" }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    width="14"
    height="14"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <polyline
      points="10 19 3 12 10 5"
      style={{
        fill: "none",
        stroke: "currentColor",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        strokeWidth: 1.75,
      }}
    />
    <line
      x1="3"
      y1="12"
      x2="21"
      y2="12"
      style={{
        fill: "none",
        stroke: "currentColor",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        strokeWidth: 1.75,
      }}
    />
  </svg>
);

type LayoutToggle = {
  id: string;
  label: string;
  title: string;
  Icon: React.FC<{ className?: string; isActive?: boolean }>;
  isActive: boolean;
  action: () => void;
};

type LayoutArrangementOption = {
  arrangement: LayoutArrangement;
  label: string;
  title: string;
  Icon: React.FC<{ className?: string; isActive?: boolean }>;
};

const Header = ({
  isTransparent = false,
  isSidebarVisible = true,
  isPanelVisible = false,
  isSecondarySidebarVisible = false,
  layoutArrangement = "sidebar-editor-assistant",
  onToggleChatBot = undefined,
  onToggleSidebar = undefined,
  onToggleTerminal = undefined,
  onToggleSettings = undefined,
  onUpdateApp = undefined,
  onLayoutArrangementChange = undefined,
}: HeaderProps) => {
  const { isAuthenticated, loginWithRedirect, logout } = useAuth();
  const isDesktopShell = isTauri();
  const isWorkspaceChildWindow = React.useMemo(() => {
    if (!isDesktopShell || typeof window === "undefined") {
      return false;
    }

    const label = (window as { __TAURI_LABEL__?: unknown }).__TAURI_LABEL__;
    return typeof label === "string" && label.startsWith("workspace-");
  }, [isDesktopShell]);
  const [headerSearchQuery, setHeaderSearchQuery] = React.useState("");
  const [isQuickOpenVisible, setIsQuickOpenVisible] = React.useState(false);
  const [highlightedResultIndex, setHighlightedResultIndex] =
    React.useState(0);
  const [navigationState, setNavigationState] = React.useState({
    canBack: false,
    canForward: false,
  });
  const [workspaceFiles, setWorkspaceFiles] = React.useState<QuickOpenFile[]>(
    [],
  );
  const [quickOpenPlaceholder, setQuickOpenPlaceholder] = React.useState(
    getWorkspaceDisplayName(),
  );
  const quickOpenRef = React.useRef<HTMLDivElement | null>(null);
  const quickOpenInputRef = React.useRef<HTMLInputElement | null>(null);
  const dropdownRef = React.useRef<HTMLDivElement | null>(null);
  const [dropdownRect, setDropdownRect] = React.useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const layoutBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const layoutMenuRef = React.useRef<HTMLDivElement | null>(null);
  const [isLayoutMenuOpen, setIsLayoutMenuOpen] = React.useState(false);
  const [layoutMenuRect, setLayoutMenuRect] = React.useState<{
    top: number;
    left: number;
    minWidth: number;
  } | null>(null);

  const layoutToggles = React.useMemo<LayoutToggle[]>(
    () => [
      {
        id: "primary-sidebar",
        label: "Toggle Primary Side Bar",
        title: "Toggle primary side bar (⌘B / Ctrl+B)",
        Icon: LayoutPrimarySidebar,
        isActive: isSidebarVisible,
        action: () => onToggleSidebar?.(),
      },
      {
        id: "panel",
        label: "Toggle Panel",
        title: "Toggle panel (⌘` / Ctrl+`)",
        Icon: LayoutPanel,
        isActive: isPanelVisible,
        action: () => onToggleTerminal?.(),
      },
      {
        id: "secondary-sidebar",
        label: "Toggle Secondary Side Bar",
        title: "Toggle secondary side bar (⌘J / Ctrl+J)",
        Icon: LayoutSecondarySidebar,
        isActive: isSecondarySidebarVisible,
        action: () => onToggleChatBot?.(),
      },
    ],
    [
      isSidebarVisible,
      isPanelVisible,
      isSecondarySidebarVisible,
      onToggleSidebar,
      onToggleTerminal,
      onToggleChatBot,
    ],
  );

  const layoutArrangements = React.useMemo<LayoutArrangementOption[]>(
    () => [
      {
        arrangement: "sidebar-editor-assistant",
        label: "Sidebar — Editor — Assistant",
        title: "Primary sidebar, editor, then assistant",
        Icon: LayoutArrangementDefault,
      },
      {
        arrangement: "assistant-editor-sidebar",
        label: "Assistant — Editor — Sidebar",
        title: "Assistant, editor, then primary sidebar",
        Icon: LayoutArrangementSwapped,
      },
      {
        arrangement: "editor-sidebar-assistant",
        label: "Editor — Sidebar — Assistant",
        title: "Editor first, then primary sidebar and assistant",
        Icon: LayoutArrangementEditorLeft,
      },
      {
        arrangement: "sidebar-assistant-editor",
        label: "Sidebar — Assistant — Editor",
        title: "Primary sidebar, assistant, then editor",
        Icon: LayoutArrangementStackedLeft,
      },
    ],
    [],
  );

  const updateLayoutMenuRect = React.useCallback(() => {
    if (layoutBtnRef.current) {
      const r = layoutBtnRef.current.getBoundingClientRect();
      setLayoutMenuRect({
        top: r.bottom + 6,
        left: r.left,
        minWidth: r.width,
      });
    }
  }, []);

  const updateDropdownRect = React.useCallback(() => {
    if (quickOpenRef.current) {
      const r = quickOpenRef.current.getBoundingClientRect();
      setDropdownRect({ top: r.bottom + 8, left: r.left, width: r.width });
    }
  }, []);

  const refreshWorkspaceFiles = React.useCallback(() => {
    // In Tauri desktop mode use the native command so we get ALL files,
    // not just the 2-level-deep in-memory tree snapshot.
    if (isTauri()) {
      const workspaceRoot = getWorkspaceRoot({ preferDesktopRoot: false });

      if (workspaceRoot) {
        tauriImport("@tauri-apps/api")
          .then(({ invoke }) => {
            type ListResult = {
              files: Array<{ name: string; path: string; relativePath: string }>;
            };
            const typedInvoke = invoke as (
              cmd: string,
              args?: unknown,
            ) => Promise<ListResult>;
            return typedInvoke("list_workspace_files", {
              cwd: workspaceRoot,
            });
          })
          .then((res) => {
            setWorkspaceFiles(
              res.files.map((f) => ({
                name: f.name,
                path: f.path,
                relativePath: f.relativePath,
              })),
            );
          })
          .catch(() => {
            // Fall back to tree walker if the command is unavailable.
            walkTree();
          });
        return;
      }
    }

    walkTree();

    function walkTree() {
      const root = getWorkspaceTree() as WorkspaceNode | undefined;

      if (!root) {
        setWorkspaceFiles([]);
        return;
      }

      const files: QuickOpenFile[] = [];

      const walk = (node: WorkspaceNode | undefined) => {
        if (!node) return;
        if (node.type === "file" && node.path) {
          files.push({
            name:
              node.name ||
              String(node.path).split(/[\\/]/).pop() ||
              String(node.path),
            path: node.path,
            relativePath: undefined,
          });
          return;
        }

        if (Array.isArray(node.children)) {
          node.children.forEach(walk);
        }
      };

      walk(root);
      setWorkspaceFiles(files);
    }
  }, []);

  const maybeRefreshWorkspaceFiles = React.useCallback(() => {
    if (workspaceFiles.length === 0) {
      refreshWorkspaceFiles();
    }
  }, [workspaceFiles.length, refreshWorkspaceFiles]);

  React.useEffect(() => {
    refreshWorkspaceFiles();

    const handleWorkspaceChanged = () => {
      refreshWorkspaceFiles();
      setQuickOpenPlaceholder(getWorkspaceDisplayName());
    };

    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node | null;
      const inSearch = target && quickOpenRef.current?.contains(target);
      const inDropdown = target && dropdownRef.current?.contains(target);
      const inLayoutBtn = target && layoutBtnRef.current?.contains(target);
      const inLayoutMenu = target && layoutMenuRef.current?.contains(target);
      if (!inSearch && !inDropdown) {
        setIsQuickOpenVisible(false);
      }
      if (!inLayoutBtn && !inLayoutMenu) {
        setIsLayoutMenuOpen(false);
      }
    };

    window.addEventListener("workspaceChanged", handleWorkspaceChanged);
    document.addEventListener("mousedown", handleOutsideClick);

    const unsubscribeQuickOpenFocus = eventBus.subscribe(
      Events.FOCUS_FILE_QUICK_OPEN,
      () => {
        updateDropdownRect();
        setIsQuickOpenVisible(true);
        quickOpenInputRef.current?.focus();
        updateDropdownRect(); // re-measure after focus shifts layout
        maybeRefreshWorkspaceFiles();
      },
    );

    return () => {
      window.removeEventListener("workspaceChanged", handleWorkspaceChanged);
      document.removeEventListener("mousedown", handleOutsideClick);
      unsubscribeQuickOpenFocus();
    };
  }, [refreshWorkspaceFiles, maybeRefreshWorkspaceFiles]);

  React.useEffect(() => {
    if (!isDesktopShell) {
      return;
    }

    const unsubscribe = eventBus.subscribe(Events.NAVIGATION_STATE, (data) => {
      if (!data || typeof data !== "object") return;
      const payload = data as { canBack?: boolean; canForward?: boolean };
      setNavigationState({
        canBack: !!payload.canBack,
        canForward: !!payload.canForward,
      });
    });

    setNavigationState({
      canBack: typeof window !== "undefined" && window.history.length > 1,
      canForward: false,
    });

    return () => {
      unsubscribe();
    };
  }, [isDesktopShell]);

  const filteredFiles = React.useMemo(() => {
    const query = headerSearchQuery.trim().toLowerCase();
    const files = workspaceFiles || [];

    if (!query) {
      return files.slice(0, 12);
    }

    const startsWithName: QuickOpenFile[] = [];
    const includesName: QuickOpenFile[] = [];
    const includesPath: QuickOpenFile[] = [];

    files.forEach((file) => {
      const name = String(file.name || "").toLowerCase();
      const path = String(file.path || "").toLowerCase();

      if (name.startsWith(query)) {
        startsWithName.push(file);
      } else if (name.includes(query)) {
        includesName.push(file);
      } else if (path.includes(query)) {
        includesPath.push(file);
      }
    });

    return [...startsWithName, ...includesName, ...includesPath].slice(0, 20);
  }, [headerSearchQuery, workspaceFiles]);

  const onLogout = () => {
    logout({ returnTo: window.location.origin });
  };

  const onLogin = () => {
    loginWithRedirect({
      screen_hint: "signup",
      appState: {
        returnTo: window.location.pathname,
      },
    });
  };

  /** Wrap matched segments in <mark> for highlight display */
  const highlightMatch = (text: string, query: string): React.ReactNode => {
    if (!query) return text;
    const lower = text.toLowerCase();
    const q = query.toLowerCase();
    const idx = lower.indexOf(q);
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="header-result-highlight">{text.slice(idx, idx + q.length)}</mark>
        {text.slice(idx + q.length)}
      </>
    );
  };

  const openQuickFile = (filePath: string) => {
    if (!filePath) return;

    eventBus.emit(Events.OPEN_FILE_BY_PATH, { path: filePath });
    setIsQuickOpenVisible(false);
    setHeaderSearchQuery("");
  };

  const handleQuickOpenFocus = () => {
    updateDropdownRect();
    maybeRefreshWorkspaceFiles();
    setIsQuickOpenVisible(true);
    setHighlightedResultIndex(0);
  };

  useEffect(() => {
    const input = quickOpenInputRef.current;
    if (!isDesktopShell || !input) {
      return;
    }

    const handleSelectStart = (event: Event) => {
      event.preventDefault();
    };

    input.addEventListener("selectstart", handleSelectStart, true);

    return () => {
      input.removeEventListener("selectstart", handleSelectStart, true);
    };
  }, [isDesktopShell]);

  const collapseQuickOpenSelection = (input: HTMLInputElement) => {
    const caretPosition = input.value.length;
    if (input.selectionStart !== caretPosition || input.selectionEnd !== caretPosition) {
      input.setSelectionRange(caretPosition, caretPosition);
    }
  };

  const handleQuickOpenKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIsQuickOpenVisible(true);
      setHighlightedResultIndex((prev) =>
        Math.min(prev + 1, Math.max(filteredFiles.length - 1, 0)),
      );
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedResultIndex((prev) => Math.max(prev - 1, 0));
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setIsQuickOpenVisible(false);
      quickOpenInputRef.current?.blur();
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      const selectedFile = filteredFiles[highlightedResultIndex] || filteredFiles[0];
      if (selectedFile?.path) {
        openQuickFile(selectedFile.path);
      }
    }
  };

  const handleNativeBack = React.useCallback(() => {
    if (typeof window === "undefined") return;
    if (isDesktopShell) {
      eventBus.emit(Events.NAVIGATE_BACK);
      return;
    }
    window.history.back();
  }, [isDesktopShell]);

  const handleNativeForward = React.useCallback(() => {
    if (typeof window === "undefined") return;
    if (isDesktopShell) {
      eventBus.emit(Events.NAVIGATE_FORWARD);
      return;
    }
    window.history.forward();
  }, [isDesktopShell]);

  return (
    <div
      className={`${isTransparent ? "header transparent" : "header"} ${isDesktopShell ? "header-desktop" : "header-web"}`}
      data-tauri-drag-region={isDesktopShell ? "" : undefined}
    >
      <div className="header-left" data-tauri-drag-region>
        <div className="logo">
          <Link to="/">
            <img src="./images/logo.png" />
          </Link>
        </div>
      </div>

      <div className="header-center" data-tauri-drag-region={isDesktopShell ? "" : undefined}>
        {isDesktopShell && (
          <div className="header-desktop-nav" aria-label="Navigation history">
            <button
              className="header-nav-btn"
              type="button"
              onClick={handleNativeBack}
              title="Back"
              aria-label="Back"
              disabled={!navigationState.canBack}
            >
              <LeftArrowIcon />
            </button>
            <button
              className="header-nav-btn"
              type="button"
              onClick={handleNativeForward}
              title="Forward"
              aria-label="Forward"
              disabled={!navigationState.canForward}
            >
              <LeftArrowIcon className="header-nav-icon-forward" />
            </button>
          </div>
        )}
        <div className="header-search" role="search" ref={quickOpenRef}>
          <Search className="header-search-icon" width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
          <input
            type="text"
            ref={quickOpenInputRef}
            value={headerSearchQuery}
            onChange={(e) => {
              setHeaderSearchQuery(e.target.value);
              updateDropdownRect();
              setIsQuickOpenVisible(true);
              setHighlightedResultIndex(0);
            }}
            onFocus={handleQuickOpenFocus}
            onKeyDown={handleQuickOpenKeyDown}
            className="header-search-input"
            placeholder={quickOpenPlaceholder}
            aria-label={`Quick open file in ${quickOpenPlaceholder}`}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
            data-gramm="false"
          />

          {isQuickOpenVisible && dropdownRect && createPortal(
            <div
              ref={dropdownRef}
              className="header-search-results"
              role="listbox"
              style={{
                position: "fixed",
                top: dropdownRect.top,
                left: dropdownRect.left,
                width: dropdownRect.width,
                zIndex: 9999,
              }}
            >
              {filteredFiles.length === 0 ? (
                <div className="header-search-empty">No matching files</div>
              ) : (
                filteredFiles.map((file, index) => (
                  <button
                    key={file.path}
                    className={`header-search-result ${
                      index === highlightedResultIndex ? "active" : ""
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      openQuickFile(file.path);
                    }}
                    onMouseEnter={() => setHighlightedResultIndex(index)}
                    role="option"
                    aria-selected={index === highlightedResultIndex}
                  >
                    <span className="header-search-result-name">
                      {highlightMatch(file.name, headerSearchQuery.trim())}
                    </span>
                    <span className="header-search-result-path">
                      {file.relativePath
                        ? (() => {
                            const parts = file.relativePath.replace(/\\/g, "/").split("/");
                            return parts.length > 1
                              ? parts.slice(0, -1).join("/")
                              : file.relativePath;
                          })()
                        : file.path
                            .replace(/\\/g, "/")
                            .split("/")
                            .slice(0, -1)
                            .slice(-3)
                            .join("/")}
                    </span>
                  </button>
                ))
              )}
            </div>,
            document.body,
          )}
        </div>
      </div>

      {isDesktopShell && layoutToggles.length > 0 && (
        <div className="desktop-layout-controls" aria-label="IDE layout">
          <button
            ref={layoutBtnRef}
            className={`layout-menu-btn ${isLayoutMenuOpen ? "active" : ""}`}
            type="button"
            onClick={() => {
              updateLayoutMenuRect();
              setIsLayoutMenuOpen((open) => !open);
            }}
            title="Customize Layout"
            aria-label="Customize layout"
            aria-haspopup="menu"
            aria-expanded={isLayoutMenuOpen}
          >
            <LayoutMenu />
          </button>
          {isLayoutMenuOpen && layoutMenuRect && createPortal(
            <div
              ref={layoutMenuRef}
              className="layout-menu-dropdown"
              role="menu"
              style={{
                position: "fixed",
                top: layoutMenuRect.top,
                left: layoutMenuRect.left,
                minWidth: layoutMenuRect.minWidth,
                zIndex: 9999,
              }}
            >
              {layoutToggles.map(({ id, label, title, Icon, isActive, action }) => (
                <button
                  key={id}
                  className="layout-menu-item"
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={isActive}
                  title={title}
                  onClick={() => {
                    action();
                    setIsLayoutMenuOpen(false);
                  }}
                >
                  <span className="layout-menu-item-icon">
                    <Icon isActive={isActive} />
                  </span>
                  <span className="layout-menu-item-label">{label}</span>
                </button>
              ))}
              {onLayoutArrangementChange && (
                <>
                  <div className="layout-menu-divider" role="separator" />
                  {layoutArrangements.map(({ arrangement, label, title, Icon }) => (
                <button
                  key={arrangement}
                  className={`layout-menu-item ${layoutArrangement === arrangement ? "active" : ""}`}
                  type="button"
                  role="menuitemcheckbox"
                  title={title}
                  aria-checked={layoutArrangement === arrangement}
                  onClick={() => {
                    onLayoutArrangementChange?.(arrangement);
                    setIsLayoutMenuOpen(false);
                  }}
                >
                  <span className="layout-menu-item-icon">
                    <Icon isActive={layoutArrangement === arrangement} />
                  </span>
                  <span className="layout-menu-item-label">{label}</span>
                </button>
              ))}
                </>
              )}
            </div>,
            document.body,
          )}
        </div>
      )}

      <div className="buttons">
        <div className="desktop-toolbar-left">
          {!isDesktopShell && <ThemeToggle />}
          {!isWorkspaceChildWindow && isDesktopShell && onToggleSidebar && (
            <button
              className="sidebar-toggle-btn"
              onClick={onToggleSidebar}
              title="Toggle primary side bar (⌘B / Ctrl+B)"
              aria-label="Toggle primary side bar"
            >
              <Menu width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          )}
          {!isWorkspaceChildWindow && isDesktopShell && onToggleTerminal && (
            <button
              className="terminal-toggle-btn"
              onClick={onToggleTerminal}
              title="Toggle panel (⌘` / Ctrl+`)"
              aria-label="Toggle panel"
            >
              <Terminal width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          )}
          {!isWorkspaceChildWindow && isDesktopShell && onToggleChatBot && (
            <button
              className="secondary-sidebar-toggle-btn"
              onClick={onToggleChatBot}
              title="Toggle secondary side bar (⌘J / Ctrl+J)"
              aria-label="Toggle secondary side bar"
            >
              <AiAgent width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          )}
          {!isWorkspaceChildWindow && isDesktopShell && onToggleSettings && (
            <button
              className="settings-toggle-btn"
              onClick={onToggleSettings}
              title="Settings (⌘, / Ctrl+,)"
              aria-label="Settings"
            >
              <Gear width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
            </button>
          )}
        </div>
        <div className="desktop-toolbar-right">
          {!isWorkspaceChildWindow && isDesktopShell && onUpdateApp && (
            <button
              className="update-app-btn"
              onClick={onUpdateApp}
              title="Open latest AIRIS release"
              aria-label="Open latest AIRIS release"
            >
              Update
            </button>
          )}
          {!isDesktopShell && (
            <div className="ctaButtons">
              {isAuthenticated ? (
                <button
                  className="logout-icon-btn"
                  onClick={onLogout}
                  title="Logout"
                  aria-label="Logout"
                >
                  <Logout width={ICON_SIZE.section} height={ICON_SIZE.section} />
                </button>
              ) : (
                <>
                  <Button id="signUpButton" isPrimary onClick={onLogin}>
                    Sign up
                  </Button>
                  <Button isPrimary={false} onClick={onLogin}>
                    Log in
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="compactButtons">
        {isAuthenticated ? (
          <button
            className="logout-icon-btn"
            onClick={onLogout}
            title="Logout"
            aria-label="Logout"
          >
            <Logout width={ICON_SIZE.section} height={ICON_SIZE.section} />
          </button>
        ) : (
          <Button isPrimary={false} onClick={onLogin}>
            Log in
          </Button>
        )}
      </div>
    </div>
  );
};

export default Header;
