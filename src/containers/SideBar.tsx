import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import "../styles/SideBar.css";
import { Files, PullRequest, Extensions, Account } from "../components/icons";
import useAuth from "../auth/useAuth";
import Search from "../components/icons/Search";
import FileExplorer from "../components/fileExplorer/Explorer";
import SearchPanel from "../components/SearchPanel";
import ExtensionsPanel from "../components/ExtensionsPanel";
import { eventBus, Events } from "../library/eventBus";
import { openDiffTab } from "../library/diff";
import { isTauri } from "../library/tauri";
import { tauriImport } from "../library/tauriImport";
import { resolveApiUrl } from "../library/agentApi";
import { createBackoffPoller } from "../api/pollWithBackoff";
import { getWorkspaceRoot } from "../library/workspaceIdentity";
import { getSourceDisplayPath } from "../library/sourceControlPath";

type SidebarProps = {
  isExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
};

type SidebarTabId =
  | "files"
  | "search"
  | "source"
  | "extensions"
  | "accounts";

type SourceControlFile = {
  path: string;
  status?: string;
  isNew?: boolean;
  isModified?: boolean;
  isDeleted?: boolean;
  isRenamed?: boolean;
  isStaged?: boolean;
  isUnstaged?: boolean;
};

type SourceToast = {
  kind: "success" | "error";
  message: string;
};

type SourceDiffHunkLine = {
  type?: "context" | "added" | "removed" | "meta";
  content?: string;
};

type SourceDiffHunk = {
  lines?: SourceDiffHunkLine[];
};

const isSidebarTabId = (value: unknown): value is SidebarTabId =>
  value === "files" ||
  value === "search" ||
  value === "source" ||
  value === "extensions" ||
  value === "accounts";

const Sidebar = ({ isExpanded: parentExpanded, onExpandedChange }: SidebarProps) => {
  const { isAuthenticated, loginWithRedirect, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<SidebarTabId>("files");
  const [activityBarHost, setActivityBarHost] = useState<Element | null>(null);
  const [sourceFiles, setSourceFiles] = useState<SourceControlFile[]>([]);
  const [sourceRepoRoot, setSourceRepoRoot] = useState<string>("");
  const [sourceLoading, setSourceLoading] = useState<boolean>(false);
  const [sourceError, setSourceError] = useState<string>("");
  const [sourceToast, setSourceToast] = useState<SourceToast | null>(null);
  const [sourceCommitMessage, setSourceCommitMessage] = useState<string>("");
  const [sourceCommitBusy, setSourceCommitBusy] = useState<boolean>(false);
  const [sourceFilter, setSourceFilter] = useState<string>("");
  const [selectedSourcePath, setSelectedSourcePath] = useState<string>("");
  const [sourceActionBusyByPath, setSourceActionBusyByPath] = useState<Record<string, boolean>>({});
  const sourceFilesRef = useRef<SourceControlFile[]>([]);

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
    try {
      localStorage.setItem(
        "sidebarState",
        JSON.stringify({ expanded: isExpanded, tab: activeTab })
      );
    } catch (err) {
      console.error("Error saving sidebar state to localStorage:", err);
    }
  }, [isExpanded, activeTab]);

  useEffect(() => {
    sourceFilesRef.current = sourceFiles;
  }, [sourceFiles]);

  useEffect(() => {
    if (!sourceToast) {
      return;
    }

    const timer = window.setTimeout(() => {
      setSourceToast(null);
    }, 2200);

    return () => {
      window.clearTimeout(timer);
    };
  }, [sourceToast]);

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

  const getWorkspacePath = useCallback((): string => {
    return getWorkspaceRoot() || "";
  }, []);

  const loadSourceControlStatus = useCallback(async (
    options?: { force?: boolean; background?: boolean },
  ): Promise<boolean> => {
    const force = Boolean(options?.force);
    const background = Boolean(options?.background);
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
      if (!sourceFilesRef.current.length) {
        setSourceFiles([]);
        setSourceRepoRoot("");
      }
      setSourceError("Open a workspace folder to use source control.");
      return true;
    }

    if (!background) {
      setSourceLoading(true);
    }
    setSourceError("");

    try {
      if (isTauri()) {
        const { invoke } = await tauriImport("@tauri-apps/api/tauri");
        const tauriPayload = await invoke(
          "get_git_status",
          { workspacePath },
        ) as { repoRoot?: string; files?: SourceControlFile[] };
        const files = Array.isArray(tauriPayload?.files) ? tauriPayload.files : [];

        setSourceFiles(files);
        setSourceRepoRoot(typeof tauriPayload?.repoRoot === "string" ? tauriPayload.repoRoot : "");
      } else {
        const response = await fetch(
          `${resolveApiUrl("/api/git/status")}?path=${encodeURIComponent(workspacePath)}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          throw new Error(`git status request failed: ${response.status}`);
        }

        const payload = await response.json() as { repoRoot?: string; files?: SourceControlFile[] };
        const files = Array.isArray(payload?.files) ? payload.files : [];
        setSourceFiles(files);
        setSourceRepoRoot(typeof payload?.repoRoot === "string" ? payload.repoRoot : "");
      }

      if (force) {
        setSourceToast({ kind: "success", message: "Source control refreshed" });
      }

      return true;
    } catch {
      setSourceError("Unable to read git status for this workspace.");
      setSourceToast({ kind: "error", message: "Refresh failed" });
      return false;
    } finally {
      if (!background) {
        setSourceLoading(false);
      }
    }
  }, [getWorkspacePath]);

  useEffect(() => {
    void loadSourceControlStatus();
  }, [loadSourceControlStatus]);

  useEffect(() => {
    const poller = createBackoffPoller(
      () => loadSourceControlStatus({ background: true }),
      { intervalMs: 5000, maxIntervalMs: 60000, immediate: false },
    );
    poller.start();

    const unsubscribe = eventBus.subscribe(Events.FILE_SAVE, () => {
      poller.trigger();
    });

    return () => {
      poller.stop();
      unsubscribe();
    };
  }, [loadSourceControlStatus]);

  const runSourceControlAction = useCallback(async (
    action: "stage_git_file" | "unstage_git_file" | "discard_git_file",
    filePath: string,
    options?: { suppressToast?: boolean },
  ) => {
    const workspacePath = getWorkspacePath();
    if (!workspacePath) {
      setSourceError("Open a workspace folder to use source control.");
      return;
    }

    setSourceActionBusyByPath((prev) => ({
      ...prev,
      [filePath]: true,
    }));

    try {
      if (isTauri()) {
        const { invoke } = await tauriImport("@tauri-apps/api/tauri");
        await invoke(action, {
          workspacePath,
          filePath,
        });
      } else {
        const response = await fetch(resolveApiUrl("/api/git/action"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action,
            workspacePath,
            filePath,
          }),
        });

        if (!response.ok) {
          throw new Error(`git action failed: ${response.status}`);
        }
      }

      await loadSourceControlStatus({ background: true });
      if (!options?.suppressToast) {
        const label = action === "stage_git_file"
          ? "Staged file"
          : action === "unstage_git_file"
            ? "Unstaged file"
            : "Discarded changes";
        setSourceToast({ kind: "success", message: label });
      }
    } catch {
      setSourceError("Unable to complete source control action.");
      if (!options?.suppressToast) {
        setSourceToast({ kind: "error", message: "Action failed" });
      }
    } finally {
      setSourceActionBusyByPath((prev) => ({
        ...prev,
        [filePath]: false,
      }));
    }
  }, [getWorkspacePath, loadSourceControlStatus]);

  const runSourceControlCommit = useCallback(async () => {
    const workspacePath = getWorkspacePath();
    const message = sourceCommitMessage.trim();

    if (!workspacePath) {
      setSourceError("Open a workspace folder to use source control.");
      return;
    }

    if (!message) {
      setSourceError("Enter a commit message.");
      return;
    }

    setSourceCommitBusy(true);
    setSourceError("");

    try {
      const response = await fetch(resolveApiUrl("/api/git/commit"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workspacePath,
          message,
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const messageFromServer = typeof payload?.error === "string"
          ? payload.error
          : `git commit failed: ${response.status}`;
        throw new Error(messageFromServer);
      }

      setSourceCommitMessage("");
      await loadSourceControlStatus({ background: true });
      setSourceToast({ kind: "success", message: "Commit created" });
    } catch (error) {
      const err = error as Error;
      setSourceError(err.message || "Unable to create commit.");
      setSourceToast({ kind: "error", message: "Commit failed" });
    } finally {
      setSourceCommitBusy(false);
    }
  }, [getWorkspacePath, loadSourceControlStatus, sourceCommitMessage]);

  const normalizedFilter = sourceFilter.trim().toLowerCase();
  const filteredSourceFiles = sourceFiles.filter((file) => {
    if (!normalizedFilter) {
      return true;
    }

    return file.path.toLowerCase().includes(normalizedFilter);
  });

  const unstagedFiles = filteredSourceFiles.filter((file) => Boolean(file.isUnstaged) || Boolean(file.isNew));
  const stagedFiles = filteredSourceFiles.filter((file) => Boolean(file.isStaged));
  const sourceChangeCount = useMemo(
    () =>
      sourceFiles.filter(
        (file) => Boolean(file.isUnstaged) || Boolean(file.isNew) || Boolean(file.isStaged),
      ).length,
    [sourceFiles],
  );
  const sourceFilesByPath = useMemo(() => {
    const map: Record<string, SourceControlFile> = {};
    filteredSourceFiles.forEach((file) => {
      map[file.path] = file;
    });
    return map;
  }, [filteredSourceFiles]);

  const orderedSourcePaths = useMemo(
    () => [...unstagedFiles, ...stagedFiles].map((file) => file.path),
    [stagedFiles, unstagedFiles],
  );

  useEffect(() => {
    if (!orderedSourcePaths.length) {
      if (selectedSourcePath) {
        setSelectedSourcePath("");
      }
      return;
    }

    if (!selectedSourcePath || !sourceFilesByPath[selectedSourcePath]) {
      setSelectedSourcePath(orderedSourcePaths[0]);
    }
  }, [orderedSourcePaths, selectedSourcePath, sourceFilesByPath]);

  const runBatchSourceControlAction = useCallback(async (
    action: "stage_git_file" | "unstage_git_file",
    files: SourceControlFile[],
  ) => {
    if (files.length === 0) {
      return;
    }

    for (const file of files) {
      // eslint-disable-next-line no-await-in-loop
      await runSourceControlAction(action, file.path, { suppressToast: true });
    }

    setSourceToast({
      kind: "success",
      message: action === "stage_git_file"
        ? `Staged ${files.length} file${files.length > 1 ? "s" : ""}`
        : `Unstaged ${files.length} file${files.length > 1 ? "s" : ""}`,
    });
  }, [runSourceControlAction]);

  const handleSourceListKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!orderedSourcePaths.length) {
      return;
    }

    const currentIndex = Math.max(0, orderedSourcePaths.indexOf(selectedSourcePath));

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const nextIndex = Math.min(orderedSourcePaths.length - 1, currentIndex + 1);
      setSelectedSourcePath(orderedSourcePaths[nextIndex]);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = Math.max(0, currentIndex - 1);
      setSelectedSourcePath(orderedSourcePaths[nextIndex]);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const selectedFile = sourceFilesByPath[selectedSourcePath];
      if (!selectedFile) {
        return;
      }

      void openSourceFile(selectedFile.path);
    }
  }, [orderedSourcePaths, runSourceControlAction, selectedSourcePath, sourceFilesByPath]);

  const splitPathParts = (displayPath: string) => {
    const normalizedPath = displayPath.replace(/\\\\/g, "/");
    const slashIndex = normalizedPath.lastIndexOf("/");

    if (slashIndex <= 0) {
      return {
        fileName: normalizedPath,
        folderPath: "",
      };
    }

    return {
      fileName: normalizedPath.slice(slashIndex + 1),
      folderPath: normalizedPath.slice(0, slashIndex),
    };
  };

  const fetchSourceDiffHunks = useCallback(async (filePath: string): Promise<SourceDiffHunk[]> => {
    if (isTauri()) {
      const { invoke } = await tauriImport("@tauri-apps/api/tauri");
      const payload = await invoke("get_git_file_diff", {
        filePath,
      }) as { hunks?: SourceDiffHunk[] };
      return Array.isArray(payload?.hunks) ? payload.hunks : [];
    }

    const response = await fetch(
      `${resolveApiUrl("/api/git/file-diff")}?path=${encodeURIComponent(filePath)}`,
      { cache: "no-store" },
    );

    if (!response.ok) {
      throw new Error(`git diff request failed: ${response.status}`);
    }

    const payload = await response.json() as { hunks?: SourceDiffHunk[] };
    return Array.isArray(payload?.hunks) ? payload.hunks : [];
  }, []);

  const buildDiffContentsFromHunks = useCallback((hunks: SourceDiffHunk[]) => {
    const originalParts: string[] = [];
    const modifiedParts: string[] = [];

    hunks.forEach((hunk, index) => {
      const originalLines: string[] = [];
      const modifiedLines: string[] = [];

      (hunk.lines || []).forEach((line) => {
        const content = typeof line?.content === "string" ? line.content : "";
        switch (line?.type) {
          case "context":
            originalLines.push(content);
            modifiedLines.push(content);
            break;
          case "removed":
            originalLines.push(content);
            break;
          case "added":
            modifiedLines.push(content);
            break;
          default:
            break;
        }
      });

      if (index > 0) {
        originalParts.push("...");
        modifiedParts.push("...");
      }

      originalParts.push(...originalLines);
      modifiedParts.push(...modifiedLines);
    });

    return {
      originalContent: originalParts.join("\n"),
      modifiedContent: modifiedParts.join("\n"),
    };
  }, []);

  const getSourceOpenPath = useCallback((filePath: string) => {
    // Keep native absolute paths as-is; otherwise resolve against detected repo root.
    if (/^([a-zA-Z]:[\\/]|\\\\|\/)/.test(filePath)) {
      return filePath;
    }

    if (!sourceRepoRoot) {
      return filePath;
    }

    const normalizedRoot = sourceRepoRoot.replace(/[\\/]+$/, "");
    const normalizedPath = filePath.replace(/^[\\/]+/, "");
    return `${normalizedRoot}/${normalizedPath}`;
  }, [sourceRepoRoot]);

  const openSourceFile = useCallback(async (filePath: string) => {
    const resolvedPath = getSourceOpenPath(filePath);

    try {
      const hunks = await fetchSourceDiffHunks(resolvedPath);
      const { originalContent, modifiedContent } = buildDiffContentsFromHunks(hunks);

      openDiffTab({
        filePath: resolvedPath,
        originalContent,
        modifiedContent,
        fileExisted: true,
        readOnly: true,
        source: "source-control",
      });
    } catch {
      setSourceToast({ kind: "error", message: "Unable to open git diff" });
    }
  }, [buildDiffContentsFromHunks, fetchSourceDiffHunks, getSourceOpenPath]);

  const renderSourceList = (files: SourceControlFile[]) => files.map((file) => {
    const statusLabel = file.isNew
      ? "NEW"
      : file.isDeleted
        ? "DEL"
        : file.isRenamed
          ? "REN"
          : "MOD";
    const statusShort = file.isNew
      ? "U"
      : file.isDeleted
        ? "D"
        : file.isRenamed
          ? "R"
          : "M";

    const displayPath = getSourceDisplayPath(file.path, sourceRepoRoot);
    const { fileName, folderPath } = splitPathParts(displayPath);

    const isBusy = Boolean(sourceActionBusyByPath[file.path]);
    const canStage = Boolean(file.isUnstaged) || Boolean(file.isNew);
    const canUnstage = Boolean(file.isStaged);
    const canDiscard = Boolean(file.isUnstaged) || Boolean(file.isNew);

    return (
      <div
        key={file.path}
        className={`source-list-item ${selectedSourcePath === file.path ? "selected" : ""}`}
        onClick={() => {
          setSelectedSourcePath(file.path);
          void openSourceFile(file.path);
        }}
      >
        <div className="source-file-row">
          <div className="source-file-main">
            <span className="source-file-name" title={file.path}>
              {fileName}
            </span>
            {folderPath ? (
              <span className="source-file-folder" title={displayPath}>
                {folderPath}
              </span>
            ) : null}
          </div>
          <span
            className={`source-status-marker status-${statusLabel.toLowerCase()}`}
            title={statusLabel}
          >
            {statusShort}
          </span>
        </div>
        <div className="source-actions">
          <button
            className="source-action-btn"
            disabled={isBusy || !canStage}
            title="Stage"
            aria-label="Stage"
            onClick={(event) => {
              event.stopPropagation();
              void runSourceControlAction("stage_git_file", file.path);
            }}
          >
            +
          </button>
          <button
            className="source-action-btn"
            disabled={isBusy || !canUnstage}
            title="Unstage"
            aria-label="Unstage"
            onClick={(event) => {
              event.stopPropagation();
              void runSourceControlAction("unstage_git_file", file.path);
            }}
          >
            -
          </button>
          <button
            className="source-action-btn danger"
            disabled={isBusy || !canDiscard}
            title="Discard"
            aria-label="Discard"
            onClick={(event) => {
              event.stopPropagation();
              void runSourceControlAction("discard_git_file", file.path);
            }}
          >
            ×
          </button>
        </div>
      </div>
    );
  });

  const tabs: Array<{ id: SidebarTabId; icon: React.ElementType; label: string }> = [
    { id: "files", icon: Files, label: "Explorer" },
    { id: "search", icon: Search, label: "Search" },
    { id: "source", icon: PullRequest, label: "Source Control" },
    { id: "extensions", icon: Extensions, label: "Extensions" },
    { id: "accounts", icon: Account, label: "Accounts" },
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

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    setActivityBarHost(document.getElementById("sidebar-activity-bar-host"));
  }, []);

  const activityBar = (
    <div className="sidebar-icons" role="navigation" aria-label="Sidebar sections">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        const changeCount =
          tab.id === "source" ? sourceChangeCount : 0;
        const badgeLabel = changeCount > 99 ? "99+" : String(changeCount);

        return (
          <button
            key={tab.id}
            onClick={() => handleTabClick(tab.id)}
            className={`icon-button ${isActive ? "active" : ""}`}
            title={
              changeCount > 0
                ? `${tab.label} (${changeCount} change${changeCount === 1 ? "" : "s"})`
                : tab.label
            }
            aria-label={
              changeCount > 0
                ? `${tab.label}, ${changeCount} pending change${changeCount === 1 ? "" : "s"}`
                : tab.label
            }
            aria-pressed={isActive}
          >
            <Icon className="icon-lg" />
            {changeCount > 0 ? (
              <span className="icon-badge" aria-hidden="true">
                {badgeLabel}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="sidebar-container">
      {activityBarHost ? createPortal(activityBar, activityBarHost) : activityBar}
      <div className="sidebar-wrapper">
        {/* Expandable content panel */}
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

          {/* Search Tab */}
          {activeTab === "search" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="search">
              <SearchPanel />
            </div>
          )}

          {/* Source Control Tab */}
          {activeTab === "source" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="source">
              <div className="sidebar-content source-content">
                <div className="sidebar-title source-header-row">
                  <span>SOURCE CONTROL</span>
                  <button
                    className="source-refresh-button"
                    onClick={() => void loadSourceControlStatus({ force: true })}
                    disabled={sourceLoading}
                    title="Refresh source control status"
                  >
                    {sourceLoading ? "Refreshing..." : "Refresh"}
                  </button>
                </div>

                <div className="source-commit-bar">
                  <input
                    className="source-commit-input"
                    type="text"
                    placeholder="Message (⌘Enter to commit on 'main')"
                    value={sourceCommitMessage}
                    onChange={(event) => setSourceCommitMessage(event.target.value)}
                    onKeyDown={(event) => {
                      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                        event.preventDefault();
                        void runSourceControlCommit();
                      }
                    }}
                  />
                  <button
                    className="source-commit-button"
                    disabled={sourceCommitBusy || !sourceCommitMessage.trim()}
                    title="Commit"
                    onClick={() => void runSourceControlCommit()}
                  >
                    {sourceCommitBusy ? "Committing..." : "Commit"}
                  </button>
                </div>

                {sourceToast ? (
                  <div className={`source-toast ${sourceToast.kind === "error" ? "error" : "success"}`}>
                    {sourceToast.message}
                  </div>
                ) : null}

                <div className="source-filter-row">
                  <input
                    className="source-filter-input"
                    type="text"
                    placeholder="Filter changed files"
                    value={sourceFilter}
                    onChange={(event) => setSourceFilter(event.target.value)}
                  />
                </div>

                <div className="source-results">

                {sourceLoading && sourceFiles.length === 0 ? (
                  <div className="empty-state">Checking repository status…</div>
                ) : sourceFiles.length === 0 ? (
                  <div className="empty-state">
                    <div style={{ marginBottom: "8px" }}>No changes</div>
                    <div style={{ fontSize: "var(--app-ui-body-font-size)", opacity: "0.7" }}>
                      Working tree is clean.
                    </div>
                  </div>
                ) : (
                  <div className="source-list-wrap">
                    <div className="source-section-header">
                      <span>CHANGES</span>
                      <div className="source-header-meta">
                        {sourceLoading ? (
                          <span className="source-refresh-inline">Refreshing...</span>
                        ) : null}
                        <span className="source-count-badge">{filteredSourceFiles.length}</span>
                      </div>
                    </div>
                    {sourceError ? (
                      <div className="source-inline-error">{sourceError}</div>
                    ) : null}
                    <div
                      className="source-list"
                      role="listbox"
                      tabIndex={0}
                      onKeyDown={handleSourceListKeyDown}
                      aria-label="Source control file list"
                    >
                      {unstagedFiles.length > 0 ? (
                        <>
                          <div className="source-subsection-header">
                            <span>Unstaged ({unstagedFiles.length})</span>
                            <button
                              className="source-subsection-action"
                              onClick={() => void runBatchSourceControlAction("stage_git_file", unstagedFiles)}
                            >
                              Stage all
                            </button>
                          </div>
                          {renderSourceList(unstagedFiles)}
                        </>
                      ) : null}
                      {stagedFiles.length > 0 ? (
                        <>
                          <div className="source-subsection-header">
                            <span>Staged ({stagedFiles.length})</span>
                            <button
                              className="source-subsection-action"
                              onClick={() => void runBatchSourceControlAction("unstage_git_file", stagedFiles)}
                            >
                              Unstage all
                            </button>
                          </div>
                          {renderSourceList(stagedFiles)}
                        </>
                      ) : null}
                      {filteredSourceFiles.length === 0 ? (
                        <div className="source-empty-filter">No files match this filter.</div>
                      ) : null}
                    </div>
                  </div>
                )}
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

          {/* Accounts Tab */}
          {activeTab === "accounts" && isExpanded && (
            <div className="sidebar-tab-content" data-tab="accounts">
              <div className="sidebar-content accounts-content">
                <div className="sidebar-title">ACCOUNTS</div>
                {isAuthenticated ? (
                  <button
                    className="accounts-action-btn"
                    onClick={() => logout({ returnTo: window.location.origin })}
                    title="Logout"
                  >
                    Logout
                  </button>
                ) : (
                  <div className="accounts-actions">
                    <button
                      className="accounts-action-btn"
                      onClick={() =>
                        loginWithRedirect({
                          screen_hint: "signup",
                          appState: { returnTo: window.location.pathname },
                        })
                      }
                      title="Sign up"
                    >
                      Sign up
                    </button>
                    <button
                      className="accounts-action-btn accounts-action-btn-secondary"
                      onClick={() =>
                        loginWithRedirect({
                          appState: { returnTo: window.location.pathname },
                        })
                      }
                      title="Log in"
                    >
                      Log in
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
