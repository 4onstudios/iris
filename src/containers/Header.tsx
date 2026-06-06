import React from "react";
import { Link } from "react-router-dom";
import useAuth from "../auth/useAuth";
import { eventBus, Events } from "../library/eventBus";
import { isTauri } from "../library/tauri";
import { tauriImport } from "../library/tauriImport";

import Button from "../components/Button";
import ThemeToggle from "../components/ThemeToggle";
import {
  AiAgent,
  Terminal,
  Settings,
  Search,
  Logout,
} from "../components/icons";
import { ICON_SIZE } from "../library/iconSizes";

import "../styles/Header.css";

type HeaderProps = {
  isTransparent?: boolean;
  onToggleChatBot?: (() => void) | undefined;
  onToggleSidebar?: (() => void) | undefined;
  onToggleTerminal?: (() => void) | undefined;
  onToggleSettings?: (() => void) | undefined;
  onUpdateApp?: (() => void | Promise<void>) | undefined;
};

type QuickOpenFile = {
  name: string;
  path: string;
};

type WorkspaceNode = {
  type?: string;
  name?: string;
  path?: string;
  children?: WorkspaceNode[];
};

const Header = ({
  isTransparent = false,
  onToggleChatBot = undefined,
  onToggleSidebar = undefined,
  onToggleTerminal = undefined,
  onToggleSettings = undefined,
  onUpdateApp = undefined,
}: HeaderProps) => {
  const { isAuthenticated, loginWithRedirect, logout } = useAuth();
  const isDesktopShell = isTauri();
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
  const quickOpenRef = React.useRef<HTMLDivElement | null>(null);
  const quickOpenInputRef = React.useRef<HTMLInputElement | null>(null);
  const dragStartTimerRef = React.useRef<number | null>(null);

  const refreshWorkspaceFiles = React.useCallback(() => {
    const root = (window.workspaceStructure ||
      window.tauriWorkspaceStructure) as WorkspaceNode | undefined;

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
        });
        return;
      }

      if (Array.isArray(node.children)) {
        node.children.forEach(walk);
      }
    };

    walk(root);
    setWorkspaceFiles(files);
  }, []);

  React.useEffect(() => {
    refreshWorkspaceFiles();

    const handleWorkspaceChanged = () => {
      refreshWorkspaceFiles();
    };

    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !quickOpenRef.current?.contains(target)) {
        setIsQuickOpenVisible(false);
      }
    };

    window.addEventListener("workspaceChanged", handleWorkspaceChanged);
    document.addEventListener("mousedown", handleOutsideClick);

    const unsubscribeQuickOpenFocus = eventBus.subscribe(
      Events.FOCUS_FILE_QUICK_OPEN,
      () => {
        setIsQuickOpenVisible(true);
        refreshWorkspaceFiles();
        requestAnimationFrame(() => {
          quickOpenInputRef.current?.focus();
          quickOpenInputRef.current?.select();
        });
      },
    );

    return () => {
      window.removeEventListener("workspaceChanged", handleWorkspaceChanged);
      document.removeEventListener("mousedown", handleOutsideClick);
      unsubscribeQuickOpenFocus();
    };
  }, [refreshWorkspaceFiles]);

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

  const workspacePlaceholder = React.useMemo(() => {
    const root = (window.workspaceStructure ||
      window.tauriWorkspaceStructure) as WorkspaceNode | undefined;

    const pathCandidate =
      (typeof root?.path === "string" && root.path) ||
      (typeof root?.name === "string" && root.name) ||
      (typeof window.workspaceRoot === "string" && window.workspaceRoot) ||
      "";

    const normalized = String(pathCandidate).trim();
    if (!normalized) {
      return "Workspace";
    }

    const segments = normalized.split(/[\\/]/).filter(Boolean);
    return segments[segments.length - 1] || "Workspace";
  }, [workspaceFiles]);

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

  const openQuickFile = (filePath: string) => {
    if (!filePath) return;

    eventBus.emit(Events.OPEN_FILE_BY_PATH, { path: filePath });
    setIsQuickOpenVisible(false);
    setHeaderSearchQuery("");
  };

  const handleQuickOpenFocus = () => {
    refreshWorkspaceFiles();
    setIsQuickOpenVisible(true);
    setHighlightedResultIndex(0);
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

  const handleHeaderMouseDownCapture = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!isDesktopShell) return;
      if (event.button !== 0) return;

      const target = event.target as HTMLElement | null;
      if (!target) return;

      // Ignore interactive controls; only treat titlebar chrome as draggable/maximizable.
      const interactiveAncestor = target.closest(
        "button, input, textarea, select, a, [role='listbox'], [role='option']",
      );
      if (interactiveAncestor) {
        return;
      }

      if (dragStartTimerRef.current !== null) {
        window.clearTimeout(dragStartTimerRef.current);
        dragStartTimerRef.current = null;
      }

      void tauriImport("@tauri-apps/api/window")
        .then(({ appWindow }) => {
          // Delay drag start so a second click can convert this into double-click maximize.
          dragStartTimerRef.current = window.setTimeout(() => {
            void appWindow.startDragging();
            dragStartTimerRef.current = null;
          }, 320);
          return Promise.resolve();
        })
        .catch(() => {
          // no-op in non-Tauri or when API is unavailable
        });
    },
    [isDesktopShell],
  );

  const handleHeaderDoubleClickCapture = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!isDesktopShell) return;

      const target = event.target as HTMLElement | null;
      if (!target) return;

      const interactiveAncestor = target.closest(
        "button, input, textarea, select, a, [role='listbox'], [role='option']",
      );
      if (interactiveAncestor) {
        return;
      }

      if (dragStartTimerRef.current !== null) {
        window.clearTimeout(dragStartTimerRef.current);
        dragStartTimerRef.current = null;
      }

      void tauriImport("@tauri-apps/api/window")
        .then(async ({ appWindow }) => {
          const maximized = await appWindow.isMaximized();
          if (maximized) {
            await appWindow.unmaximize();
            return;
          }

          await appWindow.maximize();
        })
        .catch(() => {
          // no-op in non-Tauri or when API is unavailable
        });
    },
    [isDesktopShell],
  );

  React.useEffect(() => {
    return () => {
      if (dragStartTimerRef.current !== null) {
        window.clearTimeout(dragStartTimerRef.current);
        dragStartTimerRef.current = null;
      }
    };
  }, []);

  return (
    <div
      className={`${isTransparent ? "header transparent" : "header"} ${isDesktopShell ? "header-desktop" : "header-web"}`}
      onMouseDownCapture={handleHeaderMouseDownCapture}
      onDoubleClickCapture={handleHeaderDoubleClickCapture}
    >
      <div className="header-left">
        <div className="logo">
          <Link to="/">
            <img src="./images/logo.png" />
          </Link>
        </div>
      </div>

      <div className="header-center">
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
              ←
            </button>
            <button
              className="header-nav-btn"
              type="button"
              onClick={handleNativeForward}
              title="Forward"
              aria-label="Forward"
              disabled={!navigationState.canForward}
            >
              →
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
              setIsQuickOpenVisible(true);
              setHighlightedResultIndex(0);
            }}
            onFocus={handleQuickOpenFocus}
            onKeyDown={handleQuickOpenKeyDown}
            className="header-search-input"
            placeholder={isDesktopShell ? workspacePlaceholder : "Quick Open File"}
            aria-label="Quick open file"
          />

          {isQuickOpenVisible && (
            <div className="header-search-results" role="listbox">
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
                    <span className="header-search-result-name">{file.name}</span>
                    <span className="header-search-result-path">{file.path}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div className="buttons">
        <div className="linkButtons">
          {!isDesktopShell && <ThemeToggle />}
          {onToggleSettings && (
            <button
              className="settings-toggle-btn"
              onClick={onToggleSettings}
              title="Settings (⌘, / Ctrl+,)"
            >
              <Settings width={ICON_SIZE.section} height={ICON_SIZE.section} />
            </button>
          )}
          {onToggleTerminal && (
            <button
              className="terminal-toggle-btn"
              onClick={onToggleTerminal}
              title="Toggle Terminal (⌘` / Ctrl+`)"
            >
              <Terminal width={ICON_SIZE.section} height={ICON_SIZE.section} />
            </button>
          )}
          {onUpdateApp && (
            <button
              className="update-app-btn"
              onClick={onUpdateApp}
              title="Open latest AIRIS release"
            >
              Update
            </button>
          )}
        </div>
        {onToggleChatBot && (
          <div
            className="code-agent-btn"
            onClick={onToggleChatBot}
            title="Toggle AI Assistant (⌘J / Ctrl+J)"
          >
            <AiAgent width={ICON_SIZE.section} height={ICON_SIZE.section} />
          </div>
        )}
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
              {!isDesktopShell && (
                <>
                  <Button id="signUpButton" isPrimary onClick={onLogin}>
                    Sign up
                  </Button>
                  <Button isPrimary={false} onClick={onLogin}>
                    Log in
                  </Button>
                </>
              )}
            </>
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
