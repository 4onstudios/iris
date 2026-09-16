import React, {
  useState,
  useContext,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
} from "react";
import { FileContext } from "../../routes/App";
import { useWorkspace } from "../../contexts/WorkspaceContext";
import "../../styles/FileExplorer.css";
import {
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearPersistedData,
  saveFileHandle,
} from "../../library/fileSystemDB";
import { isTauri, fileSystem as tauriFS, dialog } from "../../library/tauri";
import { ICON_SIZE } from "../../library/iconSizes";
import {
  getFileConfig,
  getFolderConfig,
  isBinaryPreviewFile,
  isImageFile,
  resolveFileViewerType,
} from "../../library/fileTypes";
import {
  getFileOpenErrorMessage,
  getWorkspaceBoundaryErrorMessage,
  getWorkspaceSelectionErrorMessage,
} from "../../library/fileOpenErrors";
import {
  clearDesktopWorkspacePath,
  hasEmptyWorkspaceLaunch,
  getDesktopWorkspacePath,
  openDesktopWorkspaceInNewInstance,
  openDesktopWorkspaceWindow,
  setDesktopWorkspacePath,
} from "../../library/desktopWorkspace";
import {
  saveRecentWorkspace,
  getRecentWorkspaces,
  noteRecentWorkspaceOnDesktop,
  workspacePathExists,
} from "../../library/workspaceRecents";
import { tauriPath } from "../../library/tauri";
import { Folder, FolderOpen, ChevronRight, Refresh } from "../icons";
import ExplorerTree from "./ExplorerTree";
import { tauriImport } from "../../library/tauriImport";
import { eventBus, Events } from "../../library/eventBus";
import {
  isPathWithinHomeDirectory,
  isPathWithinRoot,
} from "../../library/workspaceAccess";
import { resolveApiUrl } from "../../library/agentApi";
import { createBackoffPoller } from "../../api/pollWithBackoff";
import {
  getErrorMessage,
  isTauriDirectoryEntry,
  resolveTauriEntryPath,
  type TauriDirectoryEntry,
} from "../../library/fileInteractionCore";
import {
  type CachedHandle,
  type ContextMenuState,
  type ExplorerNode,
  type OpenFileOptions,
  loadExpandedFoldersFromStorage,
  applyFolderChildrenUpdates,
  collectLoadedFolderPaths,
  DEFAULT_REFRESH_CONCURRENCY,
  coalesceWorkspaceRefreshRequests,
  findClosestKnownFolderPath,
  findFolderByPath,
  getParentDirectoryPath,
  getDirectoryHandleForWorkspacePath,
  getOrCreateDirectoryHandle,
  getWorkspaceChildPath,
  mapWithConcurrency,
  normalizePathForLookup,
  RefreshGenerationTracker,
  resolvePathWithinWorkspace,
  resolveRefreshPathForChange,
  updateFolderChildren,
} from "./index";

const Explorer = () => {
  const isTauriApp = isTauri();
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [contextMenuPosition, setContextMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  // Load expanded folders from localStorage
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    loadExpandedFoldersFromStorage,
  );
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileStructure, setFileStructure] = useState<ExplorerNode | null>(null);
  const [directoryHandle, setDirectoryHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [directoryPath, setDirectoryPath] = useState<string | null>(null);
  const [fileHandleCache, setFileHandleCache] = useState<Record<string, CachedHandle>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [gitStatusByPath, setGitStatusByPath] = useState<
    Record<string, { isNew: boolean; isModified: boolean }>
  >({});
  const refreshGenerationTrackerRef = useRef(new RefreshGenerationTracker());
  const pendingWorkspaceRefreshesRef = useRef<
    Array<{ changedPath?: string; changedTool: string | null; isRecursive: boolean }>
  >([]);

  //I added this for the inline new file and folder addition
  const [newFileParentPath, setNewFileParentPath] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState("");
  const newFileInputRef = useRef<HTMLInputElement | null>(null);
  const [newFolderParentPath, setNewFolderParentPath] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const newFolderInputRef = useRef<HTMLInputElement | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [osPlatform, setOsPlatform] = useState<string>("");
  const [isFileMenuOpen, setIsFileMenuOpen] = useState(false);
  const [recentWorkspaces, setRecentWorkspaces] = useState<
    Array<{ id: number; path: string; name: string | null; last_opened: number }>
  >([]);

  useEffect(() => {
    if (!isTauriApp) return;

    let active = true;

    void (async () => {
      try {
        const osApi = await tauriImport("@tauri-apps/api/os");
        const platformFn = (osApi as { platform?: () => Promise<string> } | undefined)?.platform;

        if (typeof platformFn !== "function") {
          return;
        }

        const detected = await platformFn();
        if (active) {
          setOsPlatform(detected);
        }
      } catch {
        // Ignore platform detection failures in tests/non-Tauri environments.
      }
    })();

    return () => {
      active = false;
    };
  }, [isTauriApp]);

  useEffect(() => {
    if (renamingPath && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingPath]);

  const { openFile, openFileAsPreview, closeAllTabs, dirtyByPath = {} } =
    useContext(FileContext) as {
      openFile: (...args: unknown[]) => void;
      openFileAsPreview?: (...args: unknown[]) => void;
      closeAllTabs?: () => void;
      dirtyByPath?: Record<string, boolean>;
    };
  const { updateWorkspace } = useWorkspace();
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const workspaceRefreshDebounceRef = useRef<number | null>(null);
  const fileOpenRequestRef = useRef(0);
  const invalidateWorkspaceRefreshes = useCallback((): number => {
    if (workspaceRefreshDebounceRef.current !== null) {
      window.clearTimeout(workspaceRefreshDebounceRef.current);
      workspaceRefreshDebounceRef.current = null;
    }
    pendingWorkspaceRefreshesRef.current = [];
    return refreshGenerationTrackerRef.current.invalidateWorkspace();
  }, []);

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

  const ensureTauriWorkspaceSelectionAllowed = async (
    targetPath: string,
  ): Promise<boolean> => {
    const homePath = await tauriPath.homeDir();
    if (!homePath) {
      return true;
    }

    if (isPathWithinHomeDirectory(targetPath, homePath)) {
      return true;
    }

    alert(getWorkspaceSelectionErrorMessage());
    return false;
  };

  const isWithinActiveWorkspace = (targetPath: string): boolean => {
    if (!directoryPath) {
      return true;
    }

    return isPathWithinRoot(targetPath, directoryPath);
  };

  const expandAncestorsForFilePath = useCallback((targetFilePath: string) => {
    if (!fileStructure || !targetFilePath) {
      return;
    }

    const normalizeForMatch = (value: string): string =>
      normalizePathForLookup(value).replace(/\/+$/, "").toLowerCase();

    const isPathMatch = (target: string, candidate: string): boolean => {
      if (!target || !candidate) {
        return false;
      }

      return (
        target === candidate ||
        target.endsWith(`/${candidate}`) ||
        candidate.endsWith(`/${target}`)
      );
    };

    const normalizedTarget = normalizeForMatch(targetFilePath);
    const stack: Array<{ node: ExplorerNode; ancestorFolders: string[] }> = [
      { node: fileStructure, ancestorFolders: [] },
    ];

    let matchingAncestors: string[] | null = null;

    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) {
        continue;
      }

      const { node, ancestorFolders } = current;
      const nextAncestors = node.type === "folder"
        ? [...ancestorFolders, node.path]
        : ancestorFolders;

      if (node.type === "file" && isPathMatch(normalizedTarget, normalizeForMatch(node.path))) {
        matchingAncestors = ancestorFolders;
        break;
      }

      if (!Array.isArray(node.children)) {
        continue;
      }

      for (const child of node.children) {
        stack.push({ node: child, ancestorFolders: nextAncestors });
      }
    }

    if (!matchingAncestors || matchingAncestors.length === 0) {
      return;
    }

    setExpandedFolders((prev) => {
      const next = new Set(prev);
      let changed = false;

      for (const folderPath of matchingAncestors) {
        if (!next.has(folderPath)) {
          next.add(folderPath);
          changed = true;
        }
      }

      if (!changed) {
        return prev;
      }

      try {
        localStorage.setItem("expandedFolders", JSON.stringify([...next]));
      } catch (err) {
        console.error("Error saving expanded folders to localStorage:", err);
      }
      return next;
    });
  }, [fileStructure]);

  const refreshGitStatuses = useCallback(async (): Promise<boolean> => {
    const workspacePath = directoryPath || fileStructure?.path;
    if (!workspacePath) {
      setGitStatusByPath({});
      return true;
    }

    try {
      let payload: {
        files?: Array<{ path?: string; isNew?: boolean; isModified?: boolean }>;
      } = {};

      if (isTauriApp) {
        const { invoke } = await tauriImport("@tauri-apps/api/tauri");
        payload = await invoke("get_git_status", {
          workspacePath,
        }) as {
          files?: Array<{ path?: string; isNew?: boolean; isModified?: boolean }>;
        };
      } else {
        const response = await fetch(
          `${resolveApiUrl("/api/git/status")}?path=${encodeURIComponent(workspacePath)}`,
          { cache: "no-store" },
        );

        if (!response.ok) {
          throw new Error(`git status request failed: ${response.status}`);
        }

        payload = await response.json() as {
          files?: Array<{ path?: string; isNew?: boolean; isModified?: boolean }>;
        };
      }

      const nextState: Record<string, { isNew: boolean; isModified: boolean }> = {};

      const files = Array.isArray(payload?.files) ? payload.files : [];
      files.forEach((item: any) => {
        const filePath = typeof item?.path === "string" ? item.path : "";
        if (!filePath) {
          return;
        }

        const isNew = Boolean(item?.isNew);
        const isModified = Boolean(item?.isModified) || isNew;

        nextState[filePath] = { isNew, isModified };
      });

      setGitStatusByPath(nextState);
      return true;
    } catch {
      setGitStatusByPath({});
      return false;
    }
  }, [directoryPath, fileStructure?.path, isTauriApp]);

  useEffect(() => {
    void refreshGitStatuses();

    if (!isTauriApp) {
      return;
    }

    const poller = createBackoffPoller(refreshGitStatuses, {
      intervalMs: 5000,
      maxIntervalMs: 60000,
      immediate: false,
    });
    poller.start();

    const unsubscribe = eventBus.subscribe(Events.FILE_SAVE, () => {
      poller.trigger();
    });

    return () => {
      poller.stop();
      unsubscribe();
    };
  }, [isTauriApp, refreshGitStatuses]);

  // Folders to ignore
  const IGNORE_FOLDERS = [
    "node_modules",
    ".git",
  ];

  const iterateDirectoryHandles = async function* (
    handle: FileSystemDirectoryHandle,
  ): AsyncGenerator<FileSystemHandle> {
    const candidate = handle as unknown as {
      values?: () => AsyncIterable<FileSystemHandle>;
      entries?: () => AsyncIterable<[string, FileSystemHandle]>;
    };

    if (candidate.values) {
      for await (const entry of candidate.values()) {
        yield entry;
      }
      return;
    }

    if (candidate.entries) {
      for await (const [, entry] of candidate.entries()) {
        yield entry;
      }
    }
  };

  const isDirectoryHandle = (
    handle: FileSystemHandle,
  ): handle is FileSystemDirectoryHandle => handle.kind === "directory";

  // Cleanup blob URLs on unmount
  useEffect(() => {
    return () => {
      if (window.blobUrls) {
        console.log(`🧹 Cleaning up ${window.blobUrls.size} blob URLs`);
        window.blobUrls.forEach((url) => {
          URL.revokeObjectURL(url);
        });
        window.blobUrls.clear();
      }
    };
  }, []);

  // Listen for file selection events from tab switching
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.FILE_SELECT, (filePath: unknown) => {
      console.log(`📍 FILE_SELECT event received: ${filePath}`);
      if (typeof filePath === "string") {
        expandAncestorsForFilePath(filePath);
        setSelectedFile(filePath);
      }
    });

    return unsubscribe;
  }, [expandAncestorsForFilePath]);

  useEffect(() => {
    const loadPreviousFolder = async () => {
      if (isTauriApp) {
        if (hasEmptyWorkspaceLaunch()) {
          clearDesktopWorkspacePath();
          return;
        }

        const savedPath = getDesktopWorkspacePath();
        console.log("Tauri saved path:", savedPath);

        if (savedPath) {
          console.log("✅ Restoring Tauri folder:", savedPath);
          if (await ensureTauriWorkspaceSelectionAllowed(savedPath)) {
            await loadTauriFolder(savedPath);
          } else {
            clearDesktopWorkspacePath();
          }
        } else {
          // Fallback to SQLite recent workspaces when no in-memory launch path exists.
          // This covers full app relaunch and restart scenarios.
          try {
            const { getMostRecentWorkspacePath, removeRecentWorkspace } = await import(
              "../../library/workspaceRecents"
            );
            const recentPath = await getMostRecentWorkspacePath();
            if (recentPath) {
              const exists = await workspacePathExists(recentPath);
              if (!exists) {
                await removeRecentWorkspace(recentPath);
                return;
              }

              if (await ensureTauriWorkspaceSelectionAllowed(recentPath)) {
                await loadTauriFolder(recentPath);
                return;
              }
            }
          } catch (error) {
            console.warn("Unable to restore recent workspace:", error);
          }

          console.log("❌ No saved Tauri folder");
        }

        return;
      }

      const dirHandle = await loadDirectoryHandle();
      console.log("Web directory handle:", dirHandle);

      if (!dirHandle) {
        console.log("❌ No previous web folder found");
        console.groupEnd();
        return;
      }

      try {
        // Safari doesn't support queryPermission, so check if it exists
        if (typeof dirHandle.queryPermission === "function") {
          const permission = await dirHandle.queryPermission({
            mode: "readwrite",
          });
          console.log("Permission status:", permission);

          if (permission === "granted") {
            console.log(
              "✅ Permission granted, restoring folder:",
              dirHandle.name,
            );
            setDirectoryHandle(dirHandle);
            setFileStructure({
              name: dirHandle.name,
              path: dirHandle.name,
              type: "folder",
              children: [],
            });
            // Merge saved expanded folders with root
            const savedSet = loadExpandedFoldersFromStorage();
            savedSet.add(dirHandle.name);
            setExpandedFolders(savedSet);
            setIsLoading(true);
            setLoadingMessage(`Loading "${dirHandle.name}"...`);
            await loadFolderFromHandle(dirHandle);
          } else {
            console.log(
              "❌ Permission not granted - user needs to re-select folder",
            );
            // Don't request permission here as it requires user activation
            // User will need to click "Open Folder" button again
          }
        } else {
          // Safari fallback: try to load directly
          console.log(
            "⚠️ queryPermission not supported (Safari), attempting direct load",
          );
          try {
            setDirectoryHandle(dirHandle);
            setFileStructure({
              name: dirHandle.name,
              path: dirHandle.name,
              type: "folder",
              children: [],
            });
            // Merge saved expanded folders with root
            const savedSet = loadExpandedFoldersFromStorage();
            savedSet.add(dirHandle.name);
            setExpandedFolders(savedSet);
            setIsLoading(true);
            setLoadingMessage(`Loading "${dirHandle.name}"...`);
            await loadFolderFromHandle(dirHandle);
          } catch (loadErr) {
            console.log(
              "❌ Safari: Cannot restore previous folder, user needs to re-select",
            );
            console.error("Failed to restore folder handle:", loadErr);
          }
        }
      } catch (err) {
        console.error("❌ Error loading previous folder:", err);
      }

      console.groupEnd();
    };

    const timer = setTimeout(loadPreviousFolder, 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleContextMenu = (
    e: React.MouseEvent,
    path: string,
    name: string,
    isFolder: boolean,
  ) => {
    e.preventDefault();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      path: path,
      name,
      isFolder: isFolder,
    });
  };

  const isMarkdownFilename = (filename: string): boolean =>
    /\.(md|markdown|mdx)$/i.test(filename);

  const isSvgFilename = (filename: string): boolean =>
    /\.svg$/i.test(filename);

  const shouldTreatAsBinaryPreview = (filename: string): boolean =>
    isBinaryPreviewFile(filename) && !isSvgFilename(filename);

  const mapRustTreeToExplorerNodes = (entries: TauriDirectoryEntry[]): ExplorerNode[] => {
    const mapped = entries.map((entry) => {
      const isDirectory = isTauriDirectoryEntry(entry);
      const entryPath = resolveTauriEntryPath("", entry);
      const rawChildren = Array.isArray(entry.children)
        ? (entry.children as TauriDirectoryEntry[])
        : [];
      const children = rawChildren.length > 0
        ? mapRustTreeToExplorerNodes(rawChildren)
        : [];

      return {
        name: entry.name,
        path: entryPath,
        type: isDirectory ? "folder" : "file",
        children: isDirectory ? children : undefined,
        _needsLoad: isDirectory
          ? Boolean(entry.hasChildren) && children.length === 0
          : undefined,
      } as ExplorerNode;
    });

    mapped.sort((a, b) => {
      if (a.type === b.type) return a.name.localeCompare(b.name);
      return a.type === "folder" ? -1 : 1;
    });

    return mapped;
  };

  const loadTauriFolder = async (folderPath: string) => {
    // console.group("📂 loadTauriFolder");
    // console.log("🎯 Target path:", folderPath);

    try {
      const workspaceEpoch = invalidateWorkspaceRefreshes();
      setIsLoading(true);
      setLoadingMessage(`Scanning "${folderPath}"...`);
      setDirectoryPath(folderPath);

      // Clear file handle cache for new workspace
      setFileHandleCache({});

      let fileCount = 0;
      let folderCount = 0;

      if (isTauriApp) {
        const { invoke } = await tauriImport("@tauri-apps/api/tauri");
        type ListWorkspaceTreeCommand = (
          command: "list_workspace_tree",
          args: { cwd: string; maxDepth: number },
        ) => Promise<TauriDirectoryEntry[]>;

        const listWorkspaceTree = invoke as ListWorkspaceTreeCommand;

        const startTime = Date.now();
        const entries = await listWorkspaceTree("list_workspace_tree", {
          cwd: folderPath,
          maxDepth: 2,
        });

        const children = mapRustTreeToExplorerNodes(entries);

        const countNodes = (nodes: ExplorerNode[]) => {
          for (const node of nodes) {
            if (node.type === "folder") {
              folderCount += 1;
              if (Array.isArray(node.children) && node.children.length > 0) {
                countNodes(node.children);
              }
            } else {
              fileCount += 1;
            }
          }
        };
        countNodes(children);

        const scanTime = ((Date.now() - startTime) / 1000).toFixed(1);
        const folderName = folderPath.split(/[/\\]/).pop() || folderPath;

        if (!refreshGenerationTrackerRef.current.isWorkspaceCurrent(workspaceEpoch)) {
          return;
        }

        updateWorkspace(folderPath, folderName);
        window.workspaceRoot = folderPath;

        const rootStructure = {
          name: folderName,
          path: folderPath,
          type: "folder" as const,
          children,
        };

        setFileStructure(rootStructure);
        window.workspaceStructure = rootStructure;
        window.tauriWorkspaceStructure = rootStructure;

        const savedSet = loadExpandedFoldersFromStorage();
        savedSet.add(folderPath);
        setExpandedFolders(savedSet);
        setLoadingMessage(
          `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`,
        );

        setDesktopWorkspacePath(folderPath);
        await saveRecentWorkspace(folderPath);
        await noteRecentWorkspaceOnDesktop(folderPath);
        window.dispatchEvent(
          new CustomEvent("workspaceChanged", {
            detail: { path: folderPath },
          }),
        );

        setTimeout(() => setIsLoading(false), 1200);
        return;
      }

      const readDirectory = async (path: string, depth = 0): Promise<ExplorerNode[]> => {
        try {
          const entries = (await tauriFS.readDir(path)) as TauriDirectoryEntry[];
          // console.log(`✅ Found ${entries.length} entries`);

          const children: ExplorerNode[] = [];

          for (const entry of entries) {
            const entryPath = resolveTauriEntryPath(path, entry);
            const isDirectory = isTauriDirectoryEntry(entry);

            // Skip ignored folders
            if (IGNORE_FOLDERS.includes(entry.name) && isDirectory) {
              console.log(`⏭️ Skipping: ${entry.name}`);
              continue;
            }

            if (isDirectory) {
              // It's a FOLDER
              folderCount++;
              console.log(`  📁 ${entry.name}`);

              if (depth < 2) {
                // Deep scan
                const subChildren = await readDirectory(entryPath, depth + 1);
                children.push({
                  name: entry.name,
                  path: entryPath,
                  type: "folder",
                  children: subChildren,
                });
              } else {
                // Lazy load
                children.push({
                  name: entry.name,
                  path: entryPath,
                  type: "folder",
                  children: [],
                  _needsLoad: true,
                });
              }

              if ((folderCount + fileCount) % 100 === 0) {
                setLoadingMessage(
                  `Scanning...\n${folderCount} folders, ${fileCount} files`,
                );
              }
            } else {
              // It's a FILE (no children property)
              fileCount++;
              console.log(`  📄 ${entry.name}`);

              children.push({
                name: entry.name,
                path: entryPath,
                type: "file",
              });

              if ((folderCount + fileCount) % 100 === 0) {
                setLoadingMessage(
                  `Scanning...\n${folderCount} folders, ${fileCount} files`,
                );
              }
            }
          }

          const sorted = children.sort((a, b) => {
            if (a.type === b.type) return a.name.localeCompare(b.name);
            return a.type === "folder" ? -1 : 1;
          });

          // console.log(`✅ Returning ${sorted.length} children`);

          return sorted;
        } catch (err) {
          const errorMessage = getErrorMessage(err);

          if (
            errorMessage.includes("path not allowed on the configured scope")
          ) {
            console.warn("⏭️ Skipping out-of-scope path:", path);
          } else {
            console.error("❌ Error reading:", path, err);
          }

          return [];
        }
      };

      console.log("🚀 Starting scan...");
      const startTime = Date.now();

      const children = await readDirectory(folderPath, 0);

      const scanTime = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`⏱️ Complete in ${scanTime}s`);
      console.log(`📊 ${folderCount} folders, ${fileCount} files`);

      const folderName = folderPath.split(/[/\\]/).pop() || folderPath;

      if (!refreshGenerationTrackerRef.current.isWorkspaceCurrent(workspaceEpoch)) {
        return;
      }

      updateWorkspace(folderPath, folderName);
      window.workspaceRoot = folderPath;

      const rootStructure = {
        name: folderName,
        path: folderPath,
        type: "folder" as const,
        children,
      };

      console.log(`🌳 Root: ${rootStructure.children.length} children`);

      setFileStructure(rootStructure);
      window.workspaceStructure = rootStructure;
      window.tauriWorkspaceStructure = rootStructure;

      // Merge saved expanded folders with root
      const savedSet = loadExpandedFoldersFromStorage();
      savedSet.add(folderPath);
      setExpandedFolders(savedSet);
      setLoadingMessage(
        `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`,
      );

      setDesktopWorkspacePath(folderPath);
      await saveRecentWorkspace(folderPath);
      await noteRecentWorkspaceOnDesktop(folderPath);

      // Dispatch custom event for same-tab components (more efficient than polling)
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: folderPath },
        }),
      );

      console.log("✅ Complete");
      console.groupEnd();

      setTimeout(() => setIsLoading(false), 1200);
    } catch (err) {
      console.error("❌ Fatal error:", err);
      if (err instanceof Error) {
        console.error("Stack:", err.stack);
      }
      setLoadingMessage("❌ Error loading folder");
      setTimeout(() => setIsLoading(false), 2000);
      console.groupEnd();
    }
  };

  const toggleFolder = async (path: string) => {
    console.group("🔄 toggleFolder");
    console.log("📍 Path:", path);

    const newExpanded = new Set(expandedFolders);

    if (newExpanded.has(path)) {
      console.log("❌ Collapsing");
      newExpanded.delete(path);
      setExpandedFolders(newExpanded);
      // Save to localStorage
      try {
        localStorage.setItem("expandedFolders", JSON.stringify([...newExpanded]));
      } catch (err) {
        console.error("Error saving expanded folders to localStorage:", err);
      }
      console.groupEnd();
      return;
    }

    console.log("✅ Expanding");
    newExpanded.add(path);
    setExpandedFolders(newExpanded);
    // Save to localStorage
    try {
      localStorage.setItem("expandedFolders", JSON.stringify([...newExpanded]));
    } catch (err) {
      console.error("Error saving expanded folders to localStorage:", err);
    }

    // Find folder
    const findFolder = (
      node: ExplorerNode | null,
      targetPath: string,
    ): ExplorerNode | null => {
      if (!node) return null;
      if (node.path === targetPath) return node;
      if (node.children) {
        for (const child of node.children) {
          const found = findFolder(child, targetPath);
          if (found) return found;
        }
      }
      return null;
    };

    const folder = findFolder(fileStructure, path);

    if (!folder) {
      console.error("❌ Folder not found!");
      console.groupEnd();
      return;
    }

    console.log("📁 Found:", folder.name);

    // Lazy load if needed
    if (folder._needsLoad) {
      console.log("🔄 Lazy loading...");

      try {
        let entries: ExplorerNode[] = [];

        if (isTauriApp) {
          console.log("🖥️ Using Rust workspace dir list");

          const { invoke } = await tauriImport("@tauri-apps/api/tauri");
          type ListWorkspaceDirCommand = (
            command: "list_workspace_dir",
            args: { path: string },
          ) => Promise<TauriDirectoryEntry[]>;

          const listWorkspaceDir = invoke as ListWorkspaceDirCommand;
          const dirEntries = await listWorkspaceDir("list_workspace_dir", { path });
          console.log(`✅ Got ${dirEntries.length} entries`);

          entries = mapRustTreeToExplorerNodes(dirEntries);
        } else if (folder._handle) {
          // Web mode
          for await (const entry of iterateDirectoryHandles(folder._handle)) {
            if (isDirectoryHandle(entry) && IGNORE_FOLDERS.includes(entry.name)) {
              continue;
            }

            const fullPath = `${path}/${entry.name}`;

            if (isDirectoryHandle(entry)) {
              entries.push({
                name: entry.name,
                path: fullPath,
                type: "folder",
                children: [],
                _needsLoad: true,
                _handle: entry,
              });
            } else {
              entries.push({
                name: entry.name,
                path: fullPath,
                type: "file",
              });
            }
          }
        }

        // Sort
        entries.sort((a, b) => {
          if (a.type === b.type) return a.name.localeCompare(b.name);
          return a.type === "folder" ? -1 : 1;
        });

        console.log(`✅ Loaded ${entries.length} items`);

        // Update tree
        const updateFolderInTree = (node: ExplorerNode): ExplorerNode => {
          if (node.path === path) {
            return {
              ...node,
              children: entries,
              _needsLoad: false,
              _handle: undefined,
            };
          }
          if (node.children) {
            return {
              ...node,
              children: node.children.map(updateFolderInTree),
            };
          }
          return node;
        };

        setFileStructure((prev) => {
          if (!prev) return prev;
          const updated = updateFolderInTree(prev);
          window.workspaceStructure = updated;
          if (isTauriApp) window.tauriWorkspaceStructure = updated;
          return updated;
        });

        console.log("✅ Updated");
      } catch (err) {
        console.error("❌ Error:", err);
      }
    }

    console.groupEnd();
  };

  const handleFileClick = async (file: ExplorerNode, options?: OpenFileOptions) => {
    if (
      isTauriApp &&
      file.path &&
      !options?.allowOutsideWorkspace &&
      !isWithinActiveWorkspace(file.path)
    ) {
      alert(getWorkspaceBoundaryErrorMessage(file.name));
      return;
    }

    setSelectedFile(file.path);
    const openRequestId = ++fileOpenRequestRef.current;

    try {
      let content: string | null = null;
      let fileHandle: any;

      if (isTauriApp) {
        if (!file.path) {
          console.error("❌ File path missing!");
          alert("Error: File path is undefined");
          return;
        }

        try {
          // Don't read previewable binary filefffs as text
          if (shouldTreatAsBinaryPreview(file.name)) {
            content = null;
          } else {
            const textContent = await tauriFS.readFile(file.path);
            content = textContent;
            console.log(`✅ Read ${textContent.length} chars from ${file.path}`);
            console.log(`   First 80 chars: ${textContent.substring(0, 80)}`);
            console.log(
              `   Content identity: ${typeof textContent} (${textContent.constructor.name
              })`,
            );
          }

          fileHandle = {
            path: file.path,
            isTauri: true,
          };
        } catch (readErr) {
          console.error("❌ Read failed:", readErr);
          alert(getFileOpenErrorMessage(readErr, file.name));
          return;
        }
      } else if (fileHandleCache[file.path] instanceof File) {
        // Safari
        // Safari mode
        const cachedFile = fileHandleCache[file.path] as File;
        if (shouldTreatAsBinaryPreview(file.name)) {
          content = null;
        } else {
          const textContent = await cachedFile.text();
          content = textContent;
          console.log(`✅ Read ${textContent.length} chars`);
        }

        fileHandle = cachedFile;
      } else if (directoryHandle) {
        // Web mode
        const getFileHandleFromPath = async (
          rootHandle: FileSystemDirectoryHandle,
          filePath: string,
        ): Promise<FileSystemFileHandle> => {
          const parts = filePath.split("/");
          let currentHandle = rootHandle;

          for (let i = 0; i < parts.length - 1; i++) {
            currentHandle = await currentHandle.getDirectoryHandle(parts[i]);
          }

          const fileName = parts[parts.length - 1];
          return await currentHandle.getFileHandle(fileName);
        };

        try {
          fileHandle = await getFileHandleFromPath(directoryHandle, file.path);

          const permission = await fileHandle.queryPermission({ mode: "read" });

          if (permission !== "granted") {
            const newPermission = await fileHandle.requestPermission({
              mode: "read",
            });
            if (newPermission !== "granted") {
              alert("Permission denied");
              return;
            }
          }

          const fileData = await fileHandle.getFile();

          // Don't read previewable binary files as text
          if (shouldTreatAsBinaryPreview(file.name)) {
            content = null;
          } else {
            const textContent = await fileData.text();
            content = textContent;
            console.log(`✅ Read ${textContent.length} chars`);
          }

          await saveFileHandle(file.path, fileHandle);
        } catch (handleError) {
          console.error("❌ File handle error:", handleError);

          // Attempt automatic restoration before showing error
          console.log("🔄 Attempting automatic handle restoration...");

          try {
            // Try to reload the directory handle from IndexedDB
            const restoredHandle = await loadDirectoryHandle();

            if (restoredHandle) {
              console.log("✅ Directory handle restored from IndexedDB");

              // Request permission if needed
              let permission = "granted";
              if (typeof restoredHandle.queryPermission === "function") {
                permission = await restoredHandle.queryPermission({
                  mode: "readwrite",
                });

                if (permission !== "granted") {
                  permission = await restoredHandle.requestPermission({
                    mode: "readwrite",
                  });
                }
              }

              if (permission === "granted") {
                // Retry getting the file handle with restored directory handle
                fileHandle = await getFileHandleFromPath(
                  restoredHandle,
                  file.path,
                );
                const fileData = await fileHandle.getFile();

                if (shouldTreatAsBinaryPreview(file.name)) {
                  content = null;
                } else {
                  const textContent = await fileData.text();
                  content = textContent;
                  console.log(
                    `✅ Read ${textContent.length} chars after restoration`,
                  );
                }

                // Update the directory handle state
                setDirectoryHandle(restoredHandle);
                await saveFileHandle(file.path, fileHandle);

                console.log("✅ File handle successfully restored and read");
              } else {
                throw new Error("Permission denied after restoration attempt");
              }
            } else {
              throw new Error("No directory handle available for restoration");
            }
          } catch (restorationError) {
            console.error("❌ Restoration failed:", restorationError);
            alert(
              `File not found: ${file.name}\n\nThis can happen after restarting the app. Please reopen the folder to refresh file access.`,
            );
            return;
          }
        }
      } else {
        throw new Error("No directory handle");
      }

      // File reads are asynchronous. Do not let an earlier click replace the
      // editor with its result after the user has selected another file.
      if (openRequestId !== fileOpenRequestRef.current) {
        return;
      }

      const fileConfig = getFileConfig(file.name);
      const fileViewerType = resolveFileViewerType(file.name);

      const openFileHandler =
        options?.openInPreviewTab && typeof openFileAsPreview === "function"
          ? openFileAsPreview
          : openFile;

      // Handle previewable binary files differently
      if (shouldTreatAsBinaryPreview(file.name)) {
        let previewUrl: string | null = null;

        if (isTauriApp) {
          try {
            const { readFile } = await tauriImport("@tauri-apps/plugin-fs");
            const data = await readFile(file.path);
            const binary = data instanceof Uint8Array ? data : new Uint8Array(data);
            previewUrl = URL.createObjectURL(new Blob([binary]));
            if (!window.blobUrls) {
              window.blobUrls = new Set();
            }
            window.blobUrls.add(previewUrl);
          } catch (error) {
            console.warn("[file-explorer] Failed to read Tauri preview file:", error);
            previewUrl = null;
          }
        }

        const blobUrl =
          typeof previewUrl === "string" && previewUrl.startsWith("blob:")
            ? previewUrl
            : null;

        openFileHandler({
          name: file.name,
          path: file.path,
          content: previewUrl,
          handle: fileHandle,
          language: fileConfig.language,
          fileType: fileConfig,
          type: fileViewerType,
          isImage: isImageFile(file.name),
          imageUrl: isImageFile(file.name) ? previewUrl : null,
          previewUrl,
          blobUrl,
        }, options);
      } else {
        openFileHandler({
          name: file.name,
          path: file.path,
          content: content,
          handle: fileHandle,
          language: fileConfig.language,
          fileType: fileConfig,
          type: fileViewerType,
        }, options);
      }

      console.log("✅ Opened");
    } catch (err) {
      console.error("❌ Error:", err);
      alert(getFileOpenErrorMessage(err, file.name));
    }
  };

  const refreshCurrentFolder = async () => {
    console.log("🔄 Refreshing current folder...");

    if (isTauriApp) {
      const targetPath = directoryPath || fileStructure?.path || getDesktopWorkspacePath();

      if (!targetPath) {
        alert("No folder is currently open");
        return;
      }

      if (!(await ensureTauriWorkspaceSelectionAllowed(targetPath))) {
        return;
      }

      await loadTauriFolder(targetPath);
      return;
    }

    let targetHandle = directoryHandle;

    if (!targetHandle) {
      const persistedHandle = await loadDirectoryHandle();
      if (persistedHandle) {
        targetHandle = persistedHandle;
        setDirectoryHandle(persistedHandle);
      }
    }

    if (!targetHandle) {
      alert("No folder is currently open");
      return;
    }

    if (typeof targetHandle.queryPermission === "function") {
      let permission = await targetHandle.queryPermission({ mode: "readwrite" });

      if (
        permission !== "granted" &&
        typeof targetHandle.requestPermission === "function"
      ) {
        permission = await targetHandle.requestPermission({ mode: "readwrite" });
      }

      if (permission !== "granted") {
        alert("Folder access is not granted. Please open the folder again.");
        return;
      }
    }

    await loadFolderFromHandle(targetHandle);
  };

  const refreshRecentWorkspaceMenu = useCallback(async () => {
    if (!isTauriApp) {
      setRecentWorkspaces([]);
      return;
    }

    const recents = await getRecentWorkspaces(8);
    setRecentWorkspaces(recents);
  }, [isTauriApp]);

  useEffect(() => {
    if (!isTauriApp) {
      return;
    }

    void refreshRecentWorkspaceMenu();
    const handleWorkspaceChanged = () => {
      void refreshRecentWorkspaceMenu();
    };

    window.addEventListener("workspaceChanged", handleWorkspaceChanged);
    return () => {
      window.removeEventListener("workspaceChanged", handleWorkspaceChanged);
    };
  }, [isTauriApp, refreshRecentWorkspaceMenu]);

  const fileLookupIndex = useMemo(() => {
    const byExactPath = new Map<string, ExplorerNode>();
    const byNormalizedPath = new Map<string, ExplorerNode>();
    const suffixCandidates = new Map<string, ExplorerNode[]>();
    const basenameCandidates = new Map<string, ExplorerNode[]>();

    const addCandidate = (
      candidateMap: Map<string, ExplorerNode[]>,
      key: string,
      node: ExplorerNode,
    ) => {
      const existing = candidateMap.get(key);
      if (existing) {
        existing.push(node);
        return;
      }

      candidateMap.set(key, [node]);
    };

    const stack: ExplorerNode[] = fileStructure ? [fileStructure] : [];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) {
        continue;
      }

      if (current.type === "file") {
        byExactPath.set(current.path, current);

        const normalizedPath = normalizePathForLookup(current.path).toLowerCase();
        byNormalizedPath.set(normalizedPath, current);

        const segments = normalizedPath.split("/").filter(Boolean);
        for (let depth = 2; depth <= Math.min(5, segments.length); depth += 1) {
          const suffix = segments.slice(-depth).join("/");
          addCandidate(suffixCandidates, suffix, current);
        }

        const basename = segments[segments.length - 1];
        if (basename) {
          addCandidate(basenameCandidates, basename, current);
        }
      }

      if (Array.isArray(current.children)) {
        for (const child of current.children) {
          stack.push(child);
        }
      }
    }

    const byUniqueSuffix = new Map<string, ExplorerNode>();
    for (const [suffix, candidates] of suffixCandidates.entries()) {
      if (candidates.length === 1) {
        byUniqueSuffix.set(suffix, candidates[0]);
      }
    }

    const byUniqueBasename = new Map<string, ExplorerNode>();
    for (const [basename, candidates] of basenameCandidates.entries()) {
      if (candidates.length === 1) {
        byUniqueBasename.set(basename, candidates[0]);
      }
    }

    return {
      byExactPath,
      byNormalizedPath,
      byUniqueSuffix,
      byUniqueBasename,
    };
  }, [fileStructure]);

  useEffect(() => {
    const resolveFileNode = (candidatePath: string): ExplorerNode | null => {
      if (!candidatePath) {
        return null;
      }

      const directMatch = fileLookupIndex.byExactPath.get(candidatePath);
      if (directMatch) {
        return directMatch;
      }

      const normalizedPath = normalizePathForLookup(candidatePath).toLowerCase();
      const normalizedMatch = fileLookupIndex.byNormalizedPath.get(normalizedPath);
      if (normalizedMatch) {
        return normalizedMatch;
      }

      const targetSegments = normalizedPath.split("/").filter(Boolean);
      for (let depth = Math.min(targetSegments.length, 5); depth >= 2; depth -= 1) {
        const suffix = targetSegments.slice(-depth).join("/");
        const suffixMatch = fileLookupIndex.byUniqueSuffix.get(suffix);
        if (suffixMatch) {
          return suffixMatch;
        }
      }

      const basename = targetSegments[targetSegments.length - 1];
      if (!basename) {
        return null;
      }

      return fileLookupIndex.byUniqueBasename.get(basename) || null;
    };

    const unsubscribe = eventBus.subscribe(Events.OPEN_FILE_BY_PATH, (payload) => {
      const typedPayload = payload as
        | { path?: string; allowOutsideWorkspace?: boolean; openInNewTab?: boolean }
        | undefined;
      const rawTargetPath = typedPayload?.path;
      const allowOutsideWorkspace = Boolean(typedPayload?.allowOutsideWorkspace);
      const openInNewTab = Boolean(typedPayload?.openInNewTab);
      if (!rawTargetPath) return;

      const targetPath = resolvePathWithinWorkspace({
        targetPath: rawTargetPath,
        directoryPath,
        fileStructurePath: fileStructure?.path,
        desktopWorkspacePath: getDesktopWorkspacePath(),
      });

      const matchingFile =
        resolveFileNode(targetPath) ||
        resolveFileNode(rawTargetPath);
      if (matchingFile) {
        handleFileClick(matchingFile, {
          openInNewTab,
          allowOutsideWorkspace,
        });
        return;
      }

      if (isTauriApp) {
        const fileName = targetPath.split(/[\\/]/).pop() || targetPath;
        if (!allowOutsideWorkspace && !isWithinActiveWorkspace(targetPath)) {
          alert(getWorkspaceBoundaryErrorMessage(fileName));
          return;
        }

        handleFileClick({
          name: fileName,
          path: targetPath,
          type: "file" as const,
        }, {
          openInNewTab,
          allowOutsideWorkspace,
        });
      }
    });

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directoryPath, fileStructure, fileLookupIndex, isTauriApp]);

  const closeWorkspace = useCallback(() => {
    if (!isTauriApp) {
      return;
    }

    if (closeAllTabs) {
      closeAllTabs();
    }
    eventBus.emit(Events.CHAT_CLEAR);
    invalidateWorkspaceRefreshes();
    updateWorkspace(null, null);
    setIsLoading(false);
    setLoadingMessage("");
    clearDesktopWorkspacePath();
    setDirectoryPath(null);
    setDirectoryHandle(null);
    setFileStructure(null);
    setSelectedFile(null);
    setFileHandleCache({});
    setGitStatusByPath({});
    window.workspaceStructure = null;
    window.tauriWorkspaceStructure = null;
    window.workspaceRoot = undefined;
    window.dispatchEvent(
      new CustomEvent("workspaceChanged", {
        detail: { path: null },
      }),
    );
  }, [isTauriApp, closeAllTabs, invalidateWorkspaceRefreshes, updateWorkspace]);

  useEffect(() => {
    const unsubscribeOpenWorkspacePath = eventBus.subscribe(
      Events.OPEN_WORKSPACE_PATH,
      (payload) => {
        const workspacePath =
          payload && typeof payload === "object"
            ? (payload as { path?: string }).path
            : undefined;

        if (!workspacePath || !isTauriApp) {
          return;
        }

        void (async () => {
          if (!(await ensureTauriWorkspaceSelectionAllowed(workspacePath))) {
            return;
          }

          if (closeAllTabs) {
            closeAllTabs();
          }
          eventBus.emit(Events.CHAT_CLEAR);
          await loadTauriFolder(workspacePath);
        })();
      },
    );

    const unsubscribeCloseWorkspace = eventBus.subscribe(
      Events.CLOSE_WORKSPACE,
      () => {
        closeWorkspace();
      },
    );

    const unsubscribeOpenWorkspaceDialog = eventBus.subscribe(
      Events.OPEN_WORKSPACE_DIALOG,
      () => {
        void handleFolderSelect();
      },
    );

    return () => {
      unsubscribeOpenWorkspacePath();
      unsubscribeCloseWorkspace();
      unsubscribeOpenWorkspaceDialog();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTauriApp, closeAllTabs, closeWorkspace, updateWorkspace]);

  const handleFolderSelect = async (
    event?: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (isTauriApp) {
      try {
        const initialFolder =
          directoryPath || fileStructure?.path || getDesktopWorkspacePath() || undefined;

        const selected = await dialog.open({
          directory: true,
          multiple: false,
          title: "Select Folder",
          defaultPath: initialFolder,
          canCreateDirectories: false,
          fileAccessMode: "scoped",
          recursive: true,
        });

        if (selected && typeof selected === "string") {
          if (!(await ensureTauriWorkspaceSelectionAllowed(selected))) {
            return;
          }

          const currentWorkspacePath =
            directoryPath || fileStructure?.path || getDesktopWorkspacePath() || null;
          const hasWorkspaceOpenInCurrentWindow =
            typeof currentWorkspacePath === "string" &&
            currentWorkspacePath.trim().length > 0;

          if (!hasWorkspaceOpenInCurrentWindow) {
            // Reuse the current window when it has no workspace loaded yet.
            if (closeAllTabs) {
              closeAllTabs();
            }
            await loadTauriFolder(selected);
            return;
          }

          const openedInNewWindow = await openDesktopWorkspaceWindow(selected);
          if (openedInNewWindow) {
            return;
          }

          const openedInNewInstance = await openDesktopWorkspaceInNewInstance(selected);
          if (openedInNewInstance) {
            return;
          }

          alert("Could not open the workspace in a new window.");
        }
      } catch (err) {
        console.error("Error:", err);
        alert(
          "Error opening folder: " +
          (getErrorMessage(err) || "Unknown error"),
        );
      }
      return;
    }

    if (event && event.target && event.target.files) {
      const files = Array.from(event.target.files);
      if (files.length === 0) return;
      await loadFolderFromFiles(files);
      return;
    }

    try {
      if (!window.showDirectoryPicker) {
        alert("Your browser doesn't support the File System Access API.");
        if (folderInputRef.current) {
          folderInputRef.current.click();
        }
        return;
      }

      const dirHandle = await window.showDirectoryPicker({
        mode: "readwrite",
      });

      if (fileStructure) {
        // Close all open tabs when opening new folder
        if (closeAllTabs) {
          closeAllTabs();
        }
        eventBus.emit(Events.CHAT_CLEAR);
        updateWorkspace(null, null);
        await new Promise((resolve) => setTimeout(resolve, 100));
        await clearPersistedData();
        localStorage.removeItem("openTabs");
        localStorage.removeItem("activeTab");
        invalidateWorkspaceRefreshes();
        window.workspaceStructure = null;
        window.directoryHandle = null;
        setFileStructure(null);
        // Clear file handle cache for new workspace
        setFileHandleCache({});
      }

      await saveDirectoryHandle(dirHandle);
      await loadFolderFromHandle(dirHandle);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        console.error("Error:", err);
        alert(`Error: ${getErrorMessage(err) || "Unknown error"}`);
        if (folderInputRef.current) {
          folderInputRef.current.click();
        }
      }
    }
  };

  const openWorkspaceInCurrentWindow = async (workspacePath: string) => {
    if (!isTauriApp) {
      return;
    }

    if (!(await ensureTauriWorkspaceSelectionAllowed(workspacePath))) {
      return;
    }

    if (closeAllTabs) {
      closeAllTabs();
    }
    eventBus.emit(Events.CHAT_CLEAR);
    await loadTauriFolder(workspacePath);
  };

  const openFolderInNewWindow = async () => {
    if (!isTauriApp) {
      return;
    }

    const initialFolder =
      directoryPath || fileStructure?.path || getDesktopWorkspacePath() || undefined;

    const selected = await dialog.open({
      directory: true,
      multiple: false,
      title: "Select Folder",
      defaultPath: initialFolder,
      canCreateDirectories: false,
      fileAccessMode: "scoped",
      recursive: true,
    });

    if (!selected || typeof selected !== "string") {
      return;
    }

    if (!(await ensureTauriWorkspaceSelectionAllowed(selected))) {
      return;
    }

    const opened = await openDesktopWorkspaceWindow(selected);
    if (opened) {
      return;
    }

    alert("Could not open the workspace in a new window.");
  };

  const openExternalUrl = async (url: string) => {
    const shell = await tauriImport("@tauri-apps/api/shell");
    const open = (shell as { open?: (target: string) => Promise<void> }).open;
    if (typeof open !== "function") {
      throw new Error("The desktop shell plugin is unavailable.");
    }
    await open(url);
  };

  const loadFolderFromHandle = async (dirHandle: FileSystemDirectoryHandle) => {
    let fileCount = 0;
    let folderCount = 0;
    const workspaceEpoch = invalidateWorkspaceRefreshes();

    setIsLoading(true);
    setLoadingMessage(`Scanning "${dirHandle.name}"...`);
    setDirectoryHandle(dirHandle);

    // Clear file handle cache for new workspace
    setFileHandleCache({});

    updateWorkspace(`/workspace/${dirHandle.name}`, dirHandle.name);

    const readDirectory = async (
      handle: FileSystemDirectoryHandle,
      parentPath = "",
      depth = 0,
    ): Promise<ExplorerNode[]> => {
      const entries: ExplorerNode[] = [];
      const shouldDeepScan = depth < 2;

      for await (const entry of iterateDirectoryHandles(handle)) {
        if (isDirectoryHandle(entry) && IGNORE_FOLDERS.includes(entry.name)) {
          continue;
        }

        const fullPath = parentPath
          ? `${parentPath}/${entry.name}`
          : entry.name;

        if (isDirectoryHandle(entry)) {
          folderCount++;

          if (shouldDeepScan) {
            const children = await readDirectory(entry, fullPath, depth + 1);
            entries.push({
              name: entry.name,
              path: fullPath,
              type: "folder",
              children,
            });
          } else {
            entries.push({
              name: entry.name,
              path: fullPath,
              type: "folder",
              children: [],
              _needsLoad: true,
              _handle: entry as FileSystemDirectoryHandle,
            });
          }
        } else if (entry.kind === "file") {
          fileCount++;
          entries.push({
            name: entry.name,
            path: fullPath,
            type: "file",
          });
        }
      }

      return entries.sort((a, b) => {
        if (a.type === b.type) return a.name.localeCompare(b.name);
        return a.type === "folder" ? -1 : 1;
      });
    };

    const start = Date.now();
    const rootItems = await readDirectory(dirHandle);
    const scanTime = ((Date.now() - start) / 1000).toFixed(1);

    const rootStructure = {
      name: dirHandle.name,
      path: dirHandle.name,
      type: "folder" as const,
      children: rootItems,
    };

    if (!refreshGenerationTrackerRef.current.isWorkspaceCurrent(workspaceEpoch)) {
      return;
    }

    window.workspaceStructure = rootStructure;
    window.directoryHandle = dirHandle;

    // Keep App-level workspace state in sync for web mode (same as Tauri flow).
    window.dispatchEvent(
      new CustomEvent("workspaceChanged", {
        detail: { path: rootStructure.path },
      }),
    );

    setFileStructure(rootStructure);
    // Merge saved expanded folders with root
    const savedSet = loadExpandedFoldersFromStorage();
    savedSet.add(rootStructure.path);
    setExpandedFolders(savedSet);

    setLoadingMessage(
      `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`,
    );

    setTimeout(() => setIsLoading(false), 1200);
  };

  const loadFolderFromFiles = async (files: File[]) => {
    void files;
    // Safari fallback implementation (unchanged)
    // ... (keep existing implementation)
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, file: ExplorerNode) => {
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("application/json", JSON.stringify(file));
    e.dataTransfer.setData("text/plain", file.path);
  };

  const renderFileTree = (node: ExplorerNode, level = 0): React.ReactNode => {
    const getNodeStatus = (targetNode: ExplorerNode) => {
      if (targetNode.type === "file") {
        const isDirty = Boolean(dirtyByPath[targetNode.path]);
        const gitStatus = gitStatusByPath[targetNode.path];
        const isNew = Boolean(gitStatus?.isNew);
        const isModified = Boolean(gitStatus?.isModified) || isNew;

        return { isDirty, isNew, isModified };
      }

      const descendants: ExplorerNode[] = [];
      const stack = [...(targetNode.children || [])];
      while (stack.length > 0) {
        const current = stack.pop();
        if (!current) continue;
        descendants.push(current);
        if (current.type === "folder" && current.children?.length) {
          stack.push(...current.children);
        }
      }

      const hasDirtyFromLoaded = descendants.some(
        (entry) => entry.type === "file" && dirtyByPath[entry.path],
      );
      const hasNewFromLoaded = descendants.some(
        (entry) => entry.type === "file" && gitStatusByPath[entry.path]?.isNew,
      );
      const hasModifiedFromLoaded = descendants.some(
        (entry) => entry.type === "file" && gitStatusByPath[entry.path]?.isModified,
      );

      const normalizedPrefix = targetNode.path.replace(/\\/g, "/");
      const folderPrefix = `${normalizedPrefix}/`;

      const hasDirtyFromKnownPaths = Object.entries(dirtyByPath).some(
        ([filePath, isDirty]) =>
          Boolean(isDirty) &&
          filePath.replace(/\\/g, "/").startsWith(folderPrefix),
      );

      const hasNewFromKnownPaths = Object.entries(gitStatusByPath).some(
        ([filePath, status]) =>
          Boolean(status?.isNew) &&
          filePath.replace(/\\/g, "/").startsWith(folderPrefix),
      );

      const hasModifiedFromKnownPaths = Object.entries(gitStatusByPath).some(
        ([filePath, status]) =>
          Boolean(status?.isModified) &&
          filePath.replace(/\\/g, "/").startsWith(folderPrefix),
      );

      const isDirty = hasDirtyFromLoaded || hasDirtyFromKnownPaths;
      const isNew = hasNewFromLoaded || hasNewFromKnownPaths;
      const isModified = hasModifiedFromLoaded || hasModifiedFromKnownPaths || isNew;

      return { isDirty, isNew, isModified };
    };

    if (node.type === "file") {
      // ✅ CRITICAL: Ensure we're passing the full node with path
      if (!node.path) {
        console.error("❌ CRITICAL: File node missing path!", node);
      }

      const fileConfig = getFileConfig(node.name);

      return (
        <div
          key={node.path || node.name}
          className={`file-item ${selectedFile === node.path ? "selected" : ""
            }`}
          style={{ paddingLeft: `${level * 10 + 4}px` }}
          onClick={() => {
            handleFileClick(node);
          }}
          onContextMenu={(e) => handleContextMenu(e, node.path, node.name, false)}
          draggable="true"
          onDragStart={(e) => handleDragStart(e, node)}
        >
          <span className="file-icon" style={{ color: fileConfig.color }}>
            {(() => {
              const Icon = fileConfig.icon;
              return fileConfig.iconSource ? (
                <img src={fileConfig.iconSource} alt="" />
              ) : (
                <Icon width={ICON_SIZE.compact} height={ICON_SIZE.compact} color={fileConfig.color} />
              );
            })()}
          </span>
          {renamingPath === node.path ? (
            <input
              ref={renameInputRef}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmRename();
                if (e.key === "Escape") { setRenamingPath(null); setRenameValue(""); }
              }}
              onBlur={() => { setRenamingPath(null); setRenameValue(""); }}
              className="inline-input"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span className="file-name">{node.name}</span>
          )}
          {(() => {
            const status = getNodeStatus(node);

            if (status.isDirty) {
              return <span className="file-status-badge dirty" title="Unsaved changes">●</span>;
            }

            if (status.isNew) {
              return <span className="file-status-badge new" title="New file">U</span>;
            }

            if (status.isModified) {
              return <span className="file-status-badge modified" title="Modified">M</span>;
            }

            return null;
          })()}
        </div>
      );
    }

    const isExpanded = expandedFolders.has(node.path);
    const FolderIcon = isExpanded ? FolderOpen : Folder;
    const folderConfig = getFolderConfig(node.name, isExpanded);
    const isLoading = node._needsLoad && isExpanded;
    const folderStatus = getNodeStatus(node);

    return (
      <div key={node.path} className="folder-container">
        <div
          className="folder-item"
          style={{ paddingLeft: `${level * 10 + 4}px` }}
          onClick={() => {
            toggleFolder(node.path);
          }}
          onContextMenu={(e) => handleContextMenu(e, node.path, node.name, true)}
        >
          <ChevronRight
            className={`folder-chevron ${isExpanded ? "expanded" : ""}`}
            width={16}
            height={16}
          />
          {folderConfig.iconSource ? (
            <img className="folder-icon folder-icon-image" src={folderConfig.iconSource} alt="" />
          ) : (
            <FolderIcon className="folder-icon" width={ICON_SIZE.control} height={ICON_SIZE.control} color={folderConfig.color} />
          )}
          <span className="folder-name">
            {renamingPath === node.path ? (
              <input
                ref={renameInputRef}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") confirmRename();
                  if (e.key === "Escape") { setRenamingPath(null); setRenameValue(""); }
                }}
                onBlur={() => { setRenamingPath(null); setRenameValue(""); }}
                className="inline-input"
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <>
                {node.name}
                {isLoading && (
                  <span className="loading-indicator" aria-hidden="true">
                    <svg viewBox="0 0 16 16" focusable="false">
                      <path
                        d="M4 2h8v2c0 1.5-.86 2.87-2.22 3.53L8.9 8l.88.47C11.14 9.13 12 10.5 12 12v2H4v-2c0-1.5.86-2.87 2.22-3.53L7.1 8l-.88-.47C4.86 6.87 4 5.5 4 4V2Zm1.5 1.5V4c0 .95.55 1.83 1.42 2.27L8 6.83l1.08-.56A2.56 2.56 0 0 0 10.5 4v-.5h-5Zm5 9V12c0-.95-.55-1.83-1.42-2.27L8 9.17l-1.08.56A2.56 2.56 0 0 0 5.5 12v.5h5Z"
                        fill="currentColor"
                      />
                    </svg>
                  </span>
                )}
              </>
            )}
          </span>
          {folderStatus.isDirty ? (
            <span className="file-status-badge dirty" title="Contains unsaved changes">●</span>
          ) : folderStatus.isNew ? (
            <span className="file-status-badge new" title="Contains new files">U</span>
          ) : folderStatus.isModified ? (
            <span className="file-status-badge modified" title="Contains modified files">M</span>
          ) : null}
        </div>
        {isExpanded && node.children && !node._needsLoad && (
          <div className="folder-children">
            {node.path === newFileParentPath && (
              <input
                ref={newFileInputRef}
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") confirmNewFile();
                  if (e.key === "Escape") { setNewFileParentPath(null); setNewFileName(""); }
                }}
                onBlur={() => { setNewFileParentPath(null); setNewFileName(""); }}
                placeholder="filename.ts"
                style={{ marginLeft: "50px" }}
                className="inline-input"
              />
            )}
            {node.path === newFolderParentPath && (
              <input
                ref={newFolderInputRef}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") confirmNewFolder();
                  if (e.key === "Escape") { setNewFolderParentPath(null); setNewFolderName(""); }
                }}
                onBlur={() => { setNewFolderParentPath(null); setNewFolderName(""); }}
                placeholder="folder-name"
                style={{ marginLeft: "50px" }}
                className="inline-input"
              />
            )}

            {node.children.length === 0 &&
              node.path !== newFileParentPath &&
              node.path !== newFolderParentPath && (
                <div style={{ paddingLeft: `${10 + 4}px` }}>
                  <span className="empty-folder-text"></span>
                </div>
              )}

            {node.children.map((child) => {
              if (!child.path) {
                console.error("❌ RENDERING CHILD WITHOUT PATH:", {
                  parent: node.name,
                  child: child.name,
                  childObj: child,
                });
              }
              return renderFileTree(child, level + 1);
            })}
          </div>
        )}
        {isExpanded &&
          node.children &&
          node.children.length === 0 &&
          !node._needsLoad && (
            <div
              className="empty-folder"
              style={{ paddingLeft: `${(level + 1) * 10 + 4}px` }}
            >
              <span className="empty-folder-text"></span>
            </div>
          )}
      </div>
    );
  };

  const isFileSystemAccessSupported = "showDirectoryPicker" in window;
  const openFolderLabel = isTauriApp
    ? "Open Folder"
    : isFileSystemAccessSupported
      ? "Open Folder"
      : "Open Folder (File Input)";

  const triggerOpenFolder = useCallback(() => {
    void handleFolderSelect();
  }, [handleFolderSelect]);

  const refreshFileStructure = useCallback(async () => {
    invalidateWorkspaceRefreshes();

    if (isTauriApp && directoryPath) {
      await loadTauriFolder(directoryPath);
      return;
    }

    if (directoryHandle) {
      await loadFolderFromHandle(directoryHandle);
    }
  }, [
    directoryHandle,
    directoryPath,
    invalidateWorkspaceRefreshes,
    isTauriApp,
  ]);

  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.REFRESH_WORKSPACE, () => {
      void refreshFileStructure();
    });

    return unsubscribe;
  }, [refreshFileStructure]);

  type FolderLoadResult =
    | { ok: true; children: ExplorerNode[] }
    | { ok: false; error: unknown };
  type FolderRefreshResult = "updated" | "missing" | "failed" | "stale";

  const loadFolderChildren = useCallback(async (
    folderPath: string,
  ): Promise<FolderLoadResult> => {
    if (isTauriApp) {
      try {
        const { invoke } = await tauriImport("@tauri-apps/api/tauri");
        type ListWorkspaceDirCommand = (
          command: "list_workspace_dir",
          args: { path: string },
        ) => Promise<TauriDirectoryEntry[]>;

        const listWorkspaceDir = invoke as ListWorkspaceDirCommand;
        const dirEntries = await listWorkspaceDir("list_workspace_dir", { path: folderPath });
        return { ok: true, children: mapRustTreeToExplorerNodes(dirEntries) };
      } catch (error) {
        return { ok: false, error };
      }
    }

    if (!directoryHandle || !fileStructure?.path) {
      return {
        ok: false,
        error: new Error("No directory handle is available for the active workspace"),
      };
    }

    try {
      const targetHandle = await getDirectoryHandleForWorkspacePath(
        directoryHandle,
        folderPath,
        fileStructure.path,
      );

      const entries: ExplorerNode[] = [];
      for await (const entry of iterateDirectoryHandles(targetHandle)) {
        if (isDirectoryHandle(entry) && IGNORE_FOLDERS.includes(entry.name)) {
          continue;
        }

        const childPath = getWorkspaceChildPath(
          folderPath,
          fileStructure.path,
          entry.name,
        );

        if (isDirectoryHandle(entry)) {
          entries.push({
            name: entry.name,
            path: childPath,
            type: "folder",
            children: [],
            _needsLoad: true,
            _handle: entry,
          });
        } else {
          entries.push({
            name: entry.name,
            path: childPath,
            type: "file",
          });
        }
      }

      entries.sort((a, b) => {
        if (a.type === b.type) return a.name.localeCompare(b.name);
        return a.type === "folder" ? -1 : 1;
      });

      return { ok: true, children: entries };
    } catch (error) {
      return { ok: false, error };
    }
  }, [directoryHandle, fileStructure?.path, isTauriApp]);

  const refreshFolderBranch = useCallback(async (
    folderPath: string,
    newlyCreatedEmptyChildPath?: string,
  ): Promise<FolderRefreshResult> => {
    const refreshGeneration = refreshGenerationTrackerRef.current.start(folderPath);
    if (!findFolderByPath(fileStructure, folderPath)) {
      return "missing";
    }

    const result = await loadFolderChildren(folderPath);
    if (result.ok === false) {
      console.error(`Failed to refresh folder "${folderPath}":`, result.error);
      return "failed";
    }

    if (!refreshGenerationTrackerRef.current.isCurrent(refreshGeneration)) {
      return "stale";
    }

    setFileStructure((prev) => {
      if (!refreshGenerationTrackerRef.current.isCurrent(refreshGeneration)) {
        return prev;
      }

      if (!prev) {
        return prev;
      }

      const updated = updateFolderChildren(
        prev,
        folderPath,
        result.children,
        newlyCreatedEmptyChildPath,
      );
      if (updated !== prev) {
        window.workspaceStructure = updated;
        if (isTauriApp) {
          window.tauriWorkspaceStructure = updated;
        }
      }

      return updated;
    });

    return "updated";
  }, [fileStructure, isTauriApp, loadFolderChildren]);

  /**
   * Re-reads every already-loaded folder under `rootPath` and reconciles the
   * results in a single state update. Unlike a full rebuild this keeps lazy
   * folders lazy and preserves expanded descendants, while still dropping
   * entries that disappeared on disk (e.g. deleted from the terminal).
   */
  const refreshLoadedSubtree = useCallback(async (
    rootPath: string,
  ): Promise<FolderRefreshResult> => {
    const refreshGeneration = refreshGenerationTrackerRef.current.start(rootPath);
    const folderPaths = collectLoadedFolderPaths(fileStructure, rootPath);
    if (folderPaths.length === 0) {
      return "missing";
    }

    // Bounded concurrency: a large workspace can have hundreds or thousands
    // of already-loaded folders, and firing a native read for every one of
    // them at once after each terminal command causes I/O spikes and UI
    // latency. Process them in limited-size batches instead.
    const loaded = await mapWithConcurrency(
      folderPaths,
      DEFAULT_REFRESH_CONCURRENCY,
      async (folderPath) => ({
        folderPath,
        result: await loadFolderChildren(folderPath),
      }),
    );

    const updates: Array<{ folderPath: string; children: ExplorerNode[] }> = [];
    for (const entry of loaded) {
      const { folderPath, result } = entry;
      if (result.ok === false) {
        // The subtree root must be readable; descendant failures are expected
        // when that descendant is exactly what was just removed, and refreshing
        // its parent already prunes it.
        if (folderPath === folderPaths[0]) {
          console.error(`Failed to refresh folder "${folderPath}":`, result.error);
          return "failed";
        }
        continue;
      }

      updates.push({ folderPath, children: result.children });
    }

    if (!refreshGenerationTrackerRef.current.isCurrent(refreshGeneration)) {
      return "stale";
    }

    setFileStructure((prev) => {
      if (!refreshGenerationTrackerRef.current.isCurrent(refreshGeneration)) {
        return prev;
      }

      if (!prev) {
        return prev;
      }

      // Apply every folder's refreshed listing in a single tree traversal
      // instead of once per folder: `refreshLoadedSubtree` is meant for
      // workspaces with hundreds/thousands of loaded folders, and re-walking
      // the whole tree per folder would make this O(loaded folders x total
      // nodes) and stall the UI.
      const updatesByPath = new Map(
        updates.map(({ folderPath, children }) => [
          normalizePathForLookup(folderPath).replace(/\/+$/, ""),
          { children },
        ]),
      );
      const next = applyFolderChildrenUpdates(prev, updatesByPath);

      if (next !== prev) {
        window.workspaceStructure = next;
        if (isTauriApp) {
          window.tauriWorkspaceStructure = next;
        }
      }

      return next;
    });

    return "updated";
  }, [fileStructure, isTauriApp, loadFolderChildren]);

  const workspaceRefreshContextRef = useRef({
    directoryHandle,
    directoryPath,
    fileStructure,
    refreshFileStructure,
    refreshFolderBranch,
    refreshLoadedSubtree,
  });
  workspaceRefreshContextRef.current = {
    directoryHandle,
    directoryPath,
    fileStructure,
    refreshFileStructure,
    refreshFolderBranch,
    refreshLoadedSubtree,
  };

  useEffect(() => {
    const scheduleWorkspaceRefresh = (
      payload: unknown,
      fallbackTool: string | null = null,
    ) => {
      const currentContext = workspaceRefreshContextRef.current;
      if (
        !currentContext.fileStructure &&
        !currentContext.directoryPath &&
        !currentContext.directoryHandle
      ) {
        return;
      }

      const details = payload && typeof payload === "object"
        ? (payload as { path?: unknown; tool?: unknown; recursive?: unknown })
        : undefined;
      const changedPath = details?.path;
      const changedTool =
        typeof details?.tool === "string" ? details.tool : fallbackTool;
      // Signals from sources that cannot name the affected file (e.g. an
      // arbitrary terminal command) only identify a directory to re-scan.
      const isRecursive = details?.recursive === true;

      if (
        typeof changedPath === "string" &&
        changedPath.trim().length > 0 &&
        currentContext.directoryPath &&
        !isPathWithinRoot(changedPath, currentContext.directoryPath)
      ) {
        return;
      }

      pendingWorkspaceRefreshesRef.current.push({
        changedPath:
          typeof changedPath === "string" && changedPath.trim().length > 0
            ? changedPath
            : undefined,
        changedTool,
        isRecursive,
      });

      if (workspaceRefreshDebounceRef.current) {
        window.clearTimeout(workspaceRefreshDebounceRef.current);
      }

      workspaceRefreshDebounceRef.current = window.setTimeout(() => {
        workspaceRefreshDebounceRef.current = null;
        const pendingRefreshes = pendingWorkspaceRefreshesRef.current;
        pendingWorkspaceRefreshesRef.current = [];
        const latestContext = workspaceRefreshContextRef.current;

        const refreshRequests = coalesceWorkspaceRefreshRequests(
          pendingRefreshes.map(({
            changedPath: pendingChangedPath,
            changedTool: pendingChangedTool,
            isRecursive: pendingIsRecursive,
          }) => {
            if (!pendingChangedPath) {
              return { path: null, recursive: true };
            }

            if (pendingIsRecursive) {
              return {
                path:
                  findClosestKnownFolderPath(
                    resolvePathWithinWorkspace({
                      targetPath: pendingChangedPath,
                      directoryPath: latestContext.directoryPath,
                      fileStructurePath: latestContext.fileStructure?.path,
                      desktopWorkspacePath: getDesktopWorkspacePath(),
                    }),
                    latestContext.fileStructure,
                  ) || latestContext.fileStructure?.path || null,
                recursive: true,
              };
            }

            return {
              path: resolveRefreshPathForChange({
                changedPath: pendingChangedPath,
                changedTool: pendingChangedTool,
                directoryPath: latestContext.directoryPath,
                fileStructurePath: latestContext.fileStructure?.path,
                desktopWorkspacePath: getDesktopWorkspacePath(),
                fileStructure: latestContext.fileStructure,
              }),
              recursive: false,
            };
          }),
        );

        void (async () => {
          for (const request of refreshRequests) {
            if (!request.path) {
              await latestContext.refreshFileStructure();
              continue;
            }

            const refreshResult = request.recursive
              ? await latestContext.refreshLoadedSubtree(request.path)
              : await latestContext.refreshFolderBranch(request.path);
            if (refreshResult === "missing") {
              await latestContext.refreshFileStructure();
            }
          }
        })();
      }, 300);
    };

    const unsubscribeWorkspaceChanges = eventBus.subscribe(
      Events.WORKSPACE_FILES_CHANGED,
      (payload) => scheduleWorkspaceRefresh(payload),
    );
    const unsubscribeFileSaves = eventBus.subscribe(
      Events.FILE_SAVE,
      (payload) => scheduleWorkspaceRefresh(payload, "saveFile"),
    );

    return () => {
      unsubscribeWorkspaceChanges();
      unsubscribeFileSaves();
      if (workspaceRefreshDebounceRef.current) {
        window.clearTimeout(workspaceRefreshDebounceRef.current);
        workspaceRefreshDebounceRef.current = null;
      }
      pendingWorkspaceRefreshesRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (newFileParentPath && newFileInputRef.current) {
      newFileInputRef.current.focus();
    }
  }, [newFileParentPath]);

  useEffect(() => {
    if (newFolderParentPath && newFolderInputRef.current) {
      newFolderInputRef.current.focus();
    }
  }, [newFolderParentPath]);

  const confirmNewFile = async () => {
    if (!newFileName.trim() || !newFileParentPath) return;

    const newFilePath = isTauriApp
      ? `${newFileParentPath}/${newFileName.trim()}`
      : getWorkspaceChildPath(
          newFileParentPath,
          fileStructure?.path || "",
          newFileName.trim(),
        );

    if (isTauriApp) {
      const { writeTextFile } = await tauriImport("@tauri-apps/plugin-fs");
      await writeTextFile(newFilePath, "");
    } else if (directoryHandle && fileStructure?.path) {
      const parentHandle = await getDirectoryHandleForWorkspacePath(
        directoryHandle,
        newFileParentPath,
        fileStructure.path,
      );
      await parentHandle.getFileHandle(newFileName.trim(), { create: true });
    }

    setNewFileParentPath(null);
    setNewFileName("");

    // Refresh only the parent folder's branch so newly created files show up
    // immediately without collapsing/resetting sibling folders that were
    // lazily loaded beyond the initial tree depth.
    const refreshResult = await refreshFolderBranch(newFileParentPath);
    if (refreshResult === "missing") {
      await refreshFileStructure();
    }
  };

  const handleCreateNewFile = async (folderPath: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      next.add(folderPath);
      return next;
    });
    setNewFileParentPath(folderPath);
    setNewFileName("");
    setContextMenu(null);
  };

  const confirmNewFolder = async () => {
    if (!newFolderName.trim() || !newFolderParentPath) return;

    const newFolderPath = isTauriApp
      ? `${newFolderParentPath}/${newFolderName.trim()}`
      : getWorkspaceChildPath(
          newFolderParentPath,
          fileStructure?.path || "",
          newFolderName.trim(),
        );
    let createdEmptyFolder = false;

    if (isTauriApp) {
      const { mkdir } = await tauriImport("@tauri-apps/plugin-fs");
      await mkdir(newFolderPath);
      createdEmptyFolder = true;
    } else if (directoryHandle && fileStructure?.path) {
      const parentHandle = await getDirectoryHandleForWorkspacePath(
        directoryHandle,
        newFolderParentPath,
        fileStructure.path,
      );
      const result = await getOrCreateDirectoryHandle(
        parentHandle,
        newFolderName.trim(),
      );
      createdEmptyFolder = result.created;
    }

    setNewFolderParentPath(null);
    setNewFolderName("");

    // Refresh only the parent folder's branch so the newly created folder
    // shows up immediately without collapsing sibling folders elsewhere in
    // the tree that were lazily loaded beyond the initial tree depth.
    const refreshResult = await refreshFolderBranch(
      newFolderParentPath,
      createdEmptyFolder ? newFolderPath : undefined,
    );
    if (refreshResult === "missing") {
      await refreshFileStructure();
      return;
    }

    if (refreshResult === "updated" && createdEmptyFolder) {
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        next.add(newFolderPath);
        try {
          localStorage.setItem("expandedFolders", JSON.stringify([...next]));
        } catch (err) {
          console.error("Error saving expanded folders to localStorage:", err);
        }
        return next;
      });
    }
  };

  const handleCreateNewFolder = (folderPath: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      next.add(folderPath);
      return next;
    });
    setNewFolderParentPath(folderPath);
    setNewFolderName("");
    setContextMenu(null);
  };

  const handleDeleteFile = async (filePath: string, isFolder: boolean) => {
    if (!confirm(`Delete ${filePath}?`)) return;

    if (isTauriApp) {
      const { remove } = await tauriImport("@tauri-apps/plugin-fs");
      await remove(filePath, { recursive: isFolder });

      // Refresh only the parent branch so sibling folders keep the descendants
      // the user already expanded.
      const parentPath = getParentDirectoryPath(
        filePath,
        directoryPath || fileStructure?.path || null,
      );
      const refreshResult = parentPath
        ? await refreshFolderBranch(parentPath)
        : "missing";
      if (refreshResult === "missing") {
        await refreshFileStructure();
      }
    } else {
      alert("Deletion is only supported in the desktop application.");
      return;
    }
  };

  const moveExplorerNode = async (sourcePath: string, destinationFolderPath: string) => {
    const normalizedSource = normalizePathForLookup(sourcePath).replace(/\/+$/, "");
    const normalizedDestination = normalizePathForLookup(destinationFolderPath).replace(/\/+$/, "");

    if (!normalizedSource || !normalizedDestination) {
      return;
    }

    const sourceName = normalizedSource.split("/").pop();
    if (!sourceName) {
      return;
    }

    if (fileStructure?.path && normalizedSource === normalizePathForLookup(fileStructure.path)) {
      return;
    }

    const sourceParentIndex = normalizedSource.lastIndexOf("/");
    const sourceParent = sourceParentIndex > 0 ? normalizedSource.slice(0, sourceParentIndex) : "";
    if (sourceParent === normalizedDestination) {
      return;
    }

    if (normalizedDestination === normalizedSource || normalizedDestination.startsWith(`${normalizedSource}/`)) {
      return;
    }

    const targetPath = `${normalizedDestination}/${sourceName}`;
    if (targetPath === normalizedSource) {
      return;
    }

    if (!isTauriApp) {
      alert("Drag-and-drop move is only supported in the desktop application.");
      return;
    }

    try {
      const { rename } = await tauriImport("@tauri-apps/plugin-fs");
      await rename(sourcePath, targetPath);

      // Only the branch the node left and the branch it joined changed, so
      // refresh those instead of rebuilding the bounded-depth tree and losing
      // every lazily loaded descendant elsewhere.
      const sourceParentPath = getParentDirectoryPath(
        sourcePath,
        fileStructure?.path ?? null,
      );
      const results = [
        sourceParentPath ? await refreshFolderBranch(sourceParentPath) : "missing",
        await refreshFolderBranch(destinationFolderPath),
      ];
      if (results.includes("missing")) {
        await refreshFileStructure();
      }
    } catch (error) {
      console.error("Move failed:", error);
      alert(`Failed to move ${sourceName}`);
    }
  };

  const confirmRename = async () => {
    if (!renameValue.trim() || !renamingPath) return;

    const oldName = renamingPath.split(/[\\/]/).pop() || "";
    if (renameValue.trim() === oldName) {
      setRenamingPath(null);
      setRenameValue("");
      return;
    }

    const parentPath = renamingPath.substring(0, renamingPath.length - oldName.length - 1);
    const newPath = parentPath ? `${parentPath}/${renameValue.trim()}` : renameValue.trim();

    if (isTauriApp) {
      const { rename } = await tauriImport("@tauri-apps/plugin-fs");
      await rename(renamingPath, newPath);

      // A rename stays inside the same folder, so refreshing that one branch is
      // enough and keeps loaded descendants elsewhere in the tree intact.
      const renameParentPath = getParentDirectoryPath(
        renamingPath,
        fileStructure?.path ?? null,
      );
      const refreshResult = renameParentPath
        ? await refreshFolderBranch(renameParentPath)
        : "missing";
      if (refreshResult === "missing") {
        await refreshFileStructure();
      }
    } else {
      alert("Rename is only supported in the desktop application.");
    }

    setRenamingPath(null);
    setRenameValue("");
  };

  const handleRename = (oldPath: string, isFolder: boolean) => {
    const oldName = oldPath.split(/[\\/]/).pop() || "";
    setRenamingPath(oldPath);
    setRenameValue(oldName); // pre-fill with current name
    setContextMenu(null);
  };


  const handleCopyPath = (filePath: string) => {
    navigator.clipboard.writeText(filePath).catch(() => {
      prompt("Copy this path:", filePath);
    });
  };

  const handleRevealInFinder = async (filePath: string) => {
    if (!isTauriApp) return;

    try {
      const { invoke } = await tauriImport("@tauri-apps/api/tauri");
      await invoke("reveal_in_finder", { path: filePath });
    } catch {
      // fallback — try the new Tauri v2 shell path first, then v1
      try {
        const shell = await tauriImport("@tauri-apps/plugin-shell");
        const parentPath = filePath.substring(0, filePath.lastIndexOf("/")) || filePath;
        await shell.open(parentPath);
      } catch {
        try {
          const { open } = await tauriImport("@tauri-apps/api/shell");
          const parentPath = filePath.substring(0, filePath.lastIndexOf("/")) || filePath;
          await open(parentPath);
        } catch (err) {
          console.error("Reveal failed:", err);
        }
      }
    }
  };

  // Close context menu when clicking outside
  useEffect(() => {
    if (!contextMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [contextMenu]);

  const renderContextMenu = (): React.ReactNode => {
    if (!contextMenu) return null;

    return (
      <div
        ref={contextMenuRef}
        className="context-menu"
        style={{
          position: "fixed",
          top: `${contextMenuPosition?.y ?? contextMenu.y}px`,
          left: `${contextMenuPosition?.x ?? contextMenu.x}px`,
        }}
      >
        {contextMenu.isFolder && (
          <>
            <div className="context-menu-item" onClick={() => { handleCreateNewFile(contextMenu.path); setContextMenu(null); }}>
              New File
            </div>
            <div className="context-menu-item" onClick={() => { handleCreateNewFolder(contextMenu.path); setContextMenu(null); }}>
              New Folder
            </div>
            <hr style={{ margin: "5px 0" }} />
          </>
        )}
        {!contextMenu.isFolder && (
          <>
            <div className="context-menu-item" onClick={() => {
              void handleFileClick({ name: contextMenu.name, path: contextMenu.path, type: "file" }, { openInNewTab: true });
              setContextMenu(null);
            }}>
              Open to the Side
            </div>
            {(isMarkdownFilename(contextMenu.name) || isSvgFilename(contextMenu.name)) && (
              <div className="context-menu-item" onClick={() => {
                void handleFileClick({ name: contextMenu.name, path: contextMenu.path, type: "file" }, { openInPreviewTab: true });
                setContextMenu(null);
              }}>
                {isSvgFilename(contextMenu.name) ? "Open SVG Preview" : "Open Markdown Preview"}
              </div>
            )}
            <hr style={{ margin: "5px 0" }} />
          </>
        )}
        <div className="context-menu-item" onClick={() => { void handleRename(contextMenu.path, contextMenu.isFolder); setContextMenu(null); }}>
          Rename
        </div>
        <div className="context-menu-item" onClick={() => { handleCopyPath(contextMenu.path); setContextMenu(null); }}>
          Copy Path
        </div>
        {isTauriApp && (
          <div className="context-menu-item" onClick={() => { void handleRevealInFinder(contextMenu.path); setContextMenu(null); }}>
            Reveal in Finder
          </div>
        )}
        <hr style={{ margin: "5px 0" }} />
        <div className="context-menu-item context-menu-item--danger"
          onClick={() => {
            void handleDeleteFile(contextMenu.path, contextMenu.isFolder);
            setContextMenu(null);
          }}>
          Delete
        </div>
      </div>
    );
  };

  useEffect(() => {
    if (!isFileMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(e.target as Node)) {
        setIsFileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isFileMenuOpen]);

  const rootWorkspacePath =
    directoryPath || getDesktopWorkspacePath() || fileStructure?.path || null;

  useEffect(() => {
    const unsubscribeNewFile = eventBus.subscribe(Events.NEW_FILE, () => {
      if (rootWorkspacePath) {
        handleCreateNewFile(rootWorkspacePath);
      }
    });
    const unsubscribeNewFolder = eventBus.subscribe(Events.NEW_FOLDER, () => {
      if (rootWorkspacePath) {
        handleCreateNewFolder(rootWorkspacePath);
      }
    });

    return () => {
      unsubscribeNewFile();
      unsubscribeNewFolder();
    };
  }, [rootWorkspacePath]);

  return (
    <div className="file-explorer">
      {renderContextMenu()}
      <div className="file-explorer-header">
        <span className="file-explorer-title">EXPLORER</span>

        <div className="file-explorer-buttons">
          {isTauriApp && (
            <div className="explorer-file-menu" ref={fileMenuRef}>
              <button
                className="explorer-file-menu-btn"
                onClick={() => setIsFileMenuOpen((prev) => !prev)}
                title="File menu"
                aria-label="File menu"
                type="button"
              >
                File ▾
              </button>

              {isFileMenuOpen && (
                <div className="explorer-file-menu-list" role="menu">
                  <button
                    className="explorer-file-menu-item"
                    type="button"
                    disabled={!rootWorkspacePath}
                    onClick={() => {
                      if (rootWorkspacePath) {
                        handleCreateNewFile(rootWorkspacePath);
                      }
                      setIsFileMenuOpen(false);
                    }}
                  >
                    New File
                  </button>
                  <button
                    className="explorer-file-menu-item"
                    type="button"
                    disabled={!rootWorkspacePath}
                    onClick={() => {
                      if (rootWorkspacePath) {
                        handleCreateNewFolder(rootWorkspacePath);
                      }
                      setIsFileMenuOpen(false);
                    }}
                  >
                    New Folder
                  </button>
                  <div className="explorer-file-menu-divider" />
                  <button
                    className="explorer-file-menu-item"
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      void handleFolderSelect();
                    }}
                  >
                    Open Folder…
                  </button>
                  <button
                    className="explorer-file-menu-item"
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      void openFolderInNewWindow();
                    }}
                  >
                    Open Folder in New Window…
                  </button>
                  <div className="explorer-file-menu-divider" />
                  <div className="explorer-file-menu-section-title">Open Recent</div>
                  {recentWorkspaces.length === 0 ? (
                    <div className="explorer-file-menu-empty">No recent workspaces</div>
                  ) : (
                    recentWorkspaces.map((workspace) => (
                      <button
                        key={`${workspace.id}-${workspace.path}`}
                        className="explorer-file-menu-item"
                        type="button"
                        title={workspace.path}
                        onClick={() => {
                          setIsFileMenuOpen(false);
                          void openWorkspaceInCurrentWindow(workspace.path);
                        }}
                      >
                        {workspace.name || workspace.path}
                      </button>
                    ))
                  )}
                  <div className="explorer-file-menu-divider" />
                  <button
                    className="explorer-file-menu-item"
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      closeWorkspace();
                    }}
                  >
                    Close Workspace
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            className="refresh-btn"
            onClick={refreshCurrentFolder}
            title="Refresh folder"
            disabled={isLoading}
          >
            <Refresh width={ICON_SIZE.control} height={ICON_SIZE.control} />
          </button>
          <button
            className="open-folder-btn"
            onClick={triggerOpenFolder}
            title={openFolderLabel}
            aria-label={openFolderLabel}
            disabled={isLoading}
          >
            <Folder width={ICON_SIZE.control} height={ICON_SIZE.control} />
          </button>
        </div>

        <input
          ref={folderInputRef}
          type="file"
          webkitdirectory=""
          multiple
          onChange={handleFolderSelect}
          style={{ display: "none" }}
        />
      </div>

      <div
        className={`file-tree ${isLoading ? "is-loading" : ""}`.trim()}
        aria-busy={isLoading}
        aria-label={isLoading ? loadingMessage : undefined}
      >
        {fileStructure ? (
          <ExplorerTree
            rootNode={fileStructure}
            selectedFile={selectedFile}
            expandedFolders={expandedFolders}
            dirtyByPath={dirtyByPath}
            gitStatusByPath={gitStatusByPath}
            renamingPath={renamingPath}
            renameValue={renameValue}
            onRenameValueChange={setRenameValue}
            onConfirmRename={() => {
              void confirmRename();
            }}
            onCancelRename={() => {
              setRenamingPath(null);
              setRenameValue("");
            }}
            newFileParentPath={newFileParentPath}
            newFileName={newFileName}
            onNewFileNameChange={setNewFileName}
            onConfirmNewFile={() => {
              void confirmNewFile();
            }}
            onCancelNewFile={() => {
              setNewFileParentPath(null);
              setNewFileName("");
            }}
            newFolderParentPath={newFolderParentPath}
            newFolderName={newFolderName}
            onNewFolderNameChange={setNewFolderName}
            onConfirmNewFolder={() => {
              void confirmNewFolder();
            }}
            onCancelNewFolder={() => {
              setNewFolderParentPath(null);
              setNewFolderName("");
            }}
            onMoveItem={async (sourcePath, destinationFolderPath) => {
              await moveExplorerNode(sourcePath, destinationFolderPath);
            }}
            onSelectPath={(path) => {
              setSelectedFile(path);
            }}
            onExternalFileDragStart={(e, file) => {
              handleDragStart(e, file);
            }}
            onToggleFolder={(path) => {
              void toggleFolder(path);
            }}
            onOpenFile={(node) => {
              void handleFileClick(node);
            }}
            onContextMenu={handleContextMenu}
          />
        ) : (
          <div className="empty-folder-state">
            <p>No folder opened</p>
            <button
              className="open-folder-link"
              onClick={triggerOpenFolder}
              title={openFolderLabel}
              aria-label={openFolderLabel}
              disabled={isLoading}
            >
              {openFolderLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default Explorer;
