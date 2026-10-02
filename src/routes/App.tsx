import React, {
  useState,
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  lazy,
  Suspense,
} from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import { invoke } from "@tauri-apps/api/core";

import withAuth from "../auth/withAuth";
import Header, { LayoutArrangement } from "../containers/Header";
import CodeEditor, {
  detectLanguageFromFilename,
} from "../containers/CodeEditor";
import ChatBot from "../containers/ChatBot";
import TabBar from "../components/TabBar";
import NativeMenuEventBridge from "../components/NativeMenuEventBridge";
import ResizablePanel from "../components/ResizablePanel";
import GitDiffEditor from "../components/GitDiffEditor";
import DiffEditor from "../components/DiffEditor";
import {
  saveOpenTabs,
  loadOpenTabs,
  loadAllFileHandles,
  saveFileHandle,
  loadDirectoryHandle,
  clearOpenTabsState,
} from "../library/fileSystemDB";
import {
  saveFileWithFeedback,
  isFileWritable,
  deleteFileViaServer,
  writeFileViaServer,
} from "../library/fileOperations";

import {
  DEFAULT_LANGUAGE,
} from "../library/constants";
import { withRouter, updateDirtyByPathForContent } from "../library/utilities";
import {
  createDiffSession,
  getNextActiveDiffHunkId,
  resolveDiffHunk,
} from "../library/diff";

import { codeEditOpenAI } from "../api/chatgpt";
import { codeEditClaude } from "../api/anthropic";

import { AgentProvider } from "../contexts/AgentContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import {
  useFileTracking,
} from "../library/telemetryHooks";
import { tauriImport } from "../library/tauriImport";
import { eventBus, Events } from "../library/eventBus";
import { isTauri } from "../library/tauri";
import {
  isBinaryPreviewFile,
  isImageFile,
  resolveFileViewerType,
} from "../library/fileTypes";
import { useKnowledgeGraph } from "../library/useKnowledgeGraph";
import { globalOpenedDiffs } from "../containers/ChatMessage";
import {
  clearDiffDedupKeysForFile,
  removeDiffTabEntry,
  removeFileDiffStateEntry,
  resolveDiffTabContents,
  shouldOpenDiffTab,
} from "../library/diff";
import {
  createAcceptCloseDiffPayload,
  createUndoCloseDiffPayload,
} from "../library/diff";
import {
  setOpenDiffTabHandler,
  setCloseDiffTabHandler,
  setClearAllDiffsHandler,
} from "../library/diff";
import {
  isDiffTabPath,
} from "../library/diff";
import { resolveCloseDiffTabNavigation } from "../library/diff";
import { persistUndoToDisk } from "./undoPersistence";
import {
  APP_ZOOM_STORAGE_KEYS,
  editorZoomLevelToScale,
  getStoredUiZoom,
  markZoomTransitionActive,
  uiZoomLevelToScale,
} from "../library/appZoom";
import {
  getWorkspaceSummaryFromRoot,
  shouldShowEmptyWorkspaceState,
} from "../library/workspaceSummary";
import { getWorkspaceRoot, getWorkspaceTree } from "../library/workspaceIdentity";
import {
  getIrisExtensionRuntime,
  initializeIrisExtensionRuntime,
  mountIrisExtensionRuntime,
  onIrisExtensionRuntime,
} from "../extensions/irisRuntime";
import { hasWritableFileTab } from "../library/monacoFileUri";
import ExtensionTerminalView from "../extensions/ExtensionTerminalView";
import type { Terminal as ExtensionTerminal } from "@4onstudios/iris-extensions";
import { useMonaco, type Monaco } from "@monaco-editor/react";
import type * as MonacoType from "monaco-editor";
import { gitBlameProvider, type BlameInfo } from "../library/gitBlame";
import {
  buildReleaseTagCandidates,
  buildReleaseNotesMarkdown,
  buildReleaseNotesTabPath,
  isSameReleaseVersion,
  isReleaseNotesTabPath,
  normalizeVersionTag,
  RELEASE_NOTES_STORAGE_KEY,
} from "../library/releaseNotes";
import {
  buildExtensionTabMarkdown,
  getExtensionTabPath,
  isExtensionTabPath,
  type ExtensionAddon,
} from "../addons/extensions";
import {
  consumeFreshDesktopWorkspaceLaunch,
  getWindowId,
  registerWindowWorkspace,
  unregisterWindowWorkspace,
  loadWindowState,
  saveWindowState,
} from "../library/desktopWorkspace";
import {
  createAppKeydownHandler,
  createNativeNavKeydownHandler,
  createNativeNavMouseHandler,
} from "../library/shortcuts/appShortcuts";
import { ICON_SIZE } from "../library/iconSizes";
import type { TerminalBridgeHandle } from "../terminal/bridge";

import "../styles/App.css";
import "../styles/ImagePreview.css";
import Sidebar from "../containers/SideBar";
import IrisLogo from "../components/IrisLogo";
import StatusFooter from "../components/StatusFooter";

const APP_VERSION = process.env.APP_VERSION || "0.18.0";

// Create context for file operations
export const FileContext = createContext<any>(null);

const LazyTerminalPanel = lazy(() => import("../terminal/TerminalPanel"));
const LazySettings = lazy(() => import("../components/Settings"));
const LATEST_RELEASE_URL = "https://github.com/osimuka/iris/releases/latest";
const GITHUB_RELEASES_API = "https://api.github.com/repos/osimuka/iris/releases";

type AppTab = {
  name?: string;
  path: string;
  type?: string;
  isDiff?: boolean;
  blobUrl?: string | null;
  handle?: any;
  [key: string]: any;
};

type ImageZoomControls = {
  zoomIn: () => void;
  zoomOut: () => void;
  resetTransform: () => void;
};

type SplitRatioBounds = {
  rect: DOMRect;
  dividerWidth: number;
  availableWidth: number;
  minRatio: number;
  maxRatio: number;
};

type OpenFileOptions = {
  preferMarkdownPreview?: boolean;
};

type OpenDiffTabPayload = {
  filePath?: string;
  originalContent?: string;
  modifiedContent?: string;
  defaultContent?: string;
  fileExisted?: boolean;
  readOnly?: boolean;
  source?: string;
  session?: any;
  onAccept?: (() => void) | undefined;
  onReject?: (() => void) | undefined;
};

const MARKDOWN_PREVIEW_PREFIX = "preview://";

const getMarkdownPreviewTabPath = (sourcePath: string): string =>
  `${MARKDOWN_PREVIEW_PREFIX}${sourcePath}`;

const getMarkdownPreviewSourcePath = (path: string): string =>
  path.startsWith(MARKDOWN_PREVIEW_PREFIX)
    ? path.slice(MARKDOWN_PREVIEW_PREFIX.length)
    : path;

const isMarkdownPreviewTabPath = (path?: string | null): boolean =>
  typeof path === "string" && path.startsWith(MARKDOWN_PREVIEW_PREFIX);

const isMarkdownPreviewSource = (nameOrPath?: string | null): boolean =>
  typeof nameOrPath === "string" && /\.(md|markdown|mdx)$/i.test(nameOrPath);

const hasSvgExtension = (nameOrPath?: string | null): boolean =>
  typeof nameOrPath === "string" && /\.svg$/i.test(nameOrPath);

const isSvgPreviewSource = (nameOrPath?: string | null): boolean =>
  hasSvgExtension(nameOrPath);

const isSvgFile = (nameOrPath?: string | null): boolean =>
  hasSvgExtension(nameOrPath);

const isSessionOnlyTabPath = (path?: string | null): boolean =>
  typeof path === "string" &&
  (path.startsWith("diff://") ||
    isReleaseNotesTabPath(path) ||
    isMarkdownPreviewTabPath(path) ||
    isExtensionTabPath(path));

const getWorkspaceSummary = () =>
  getWorkspaceSummaryFromRoot(getWorkspaceTree());

const isLikelyEmbeddableHtmlUrl = (url?: string): boolean => {
  if (!url) {
    return false;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol === "file:") {
      return true;
    }

    if (typeof window !== "undefined" && parsed.origin === window.location.origin) {
      return true;
    }

    return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  } catch {
    return false;
  }
};

type AppState = {
  language: {
    label: string;
    value: string;
    compilerId: number | null;
    mode: null;
  };
  code: string[];
  errorMessage: string;
  diffs: any[];
  selectedModel: string;
  waitingForDebug: boolean;
  waitingForSuggestedChanges: boolean;
  suggestedMessages: any[];
  waitingForDiffResolution: boolean;
  isRateLimited: boolean;
};
const registerBlobUrl = (url: string) => {
  if (!url) return;
  if (!window.blobUrls) window.blobUrls = new Set();
  window.blobUrls.add(url);
};

const revokeBlobUrl = (url: string | null | undefined) => {
  const blobUrl = toBlobObjectUrl(url);
  if (!blobUrl) return;

  URL.revokeObjectURL(blobUrl);
  if (window.blobUrls) {
    window.blobUrls.delete(blobUrl);
  }
};

const cleanupBlobUrlsForTabs = (tabs: AppTab[], source: string) => {
  tabs.forEach((tab) => {
    if (!toBlobObjectUrl(tab.blobUrl)) {
      return;
    }

    console.log(
      `🧹 Revoking blob URL for ${tab.name || tab.path} (${source})`,
    );
    revokeBlobUrl(tab.blobUrl);
  });
};

const toBlobObjectUrl = (value: unknown): string | null =>
  typeof value === "string" && value.startsWith("blob:") ? value : null;

const getErrorMessage = (err: unknown): string => {
  if (err instanceof Error) {
    return err.message;
  }

  return String(err);
};

const getClientWorkspaceRoot = (): string | undefined => {
  return getWorkspaceRoot({ allowVirtualRoot: false });
};

const showEditorNotification = (message: string) => {
  eventBus.emit(Events.EDITOR_ALERT, { message });
};

const toLocalPathFromFileUrl = (fileUrl: string): string | null => {
  try {
    const parsed = new URL(fileUrl);
    if (parsed.protocol !== "file:") {
      return null;
    }

    return decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
};

const getTauriPreviewUrl = async (filePath: string): Promise<string> => {
  const normalizedPath = filePath.trim();
  if (!normalizedPath) {
    return "";
  }

  try {
    const { readBinaryFile } = await tauriImport("@tauri-apps/api/fs");
    const data = await readBinaryFile(normalizedPath);
    const binary = data instanceof Uint8Array ? data : new Uint8Array(data);
    const blobUrl = URL.createObjectURL(new Blob([binary]));
    registerBlobUrl(blobUrl);
    return blobUrl;
  } catch (error) {
    console.warn("[image-preview] Failed to read Tauri binary preview:", error);
  }

  return "";
};

const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

const isImagePreviewDebugEnabled =
  typeof process !== "undefined" &&
  typeof process.env !== "undefined" &&
  process.env.NODE_ENV !== "production";

const imagePreviewDebugLog = (...args: unknown[]) => {
  if (isImagePreviewDebugEnabled) {
    console.log(...args);
  }
};

const imagePreviewDebugWarn = (...args: unknown[]) => {
  if (isImagePreviewDebugEnabled) {
    console.warn(...args);
  }
};

const imagePreviewDebugError = (...args: unknown[]) => {
  if (isImagePreviewDebugEnabled) {
    console.error(...args);
  }
};

const collectImagePreviewCandidates = async (file: any): Promise<string[]> => {
  const seen = new Set<string>();
  const candidates: string[] = [];
  const localPathCandidates: string[] = [];
  const isTauriDesktop =
    typeof window !== "undefined" && Boolean((window as any).__TAURI__);

  const isValidUrl = (url: string): boolean => {
    // Must have a scheme (http:, https:, blob:, data:, etc.)
    return URL_SCHEME_RE.test(url);
  };

  const addCandidate = (value: unknown) => {
    if (typeof value !== "string") {
      return;
    }

    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) {
      return;
    }

    // Never pass file:// URLs directly to img src. Convert in Tauri, skip elsewhere.
    if (trimmed.startsWith("file://")) {
      const localPath = toLocalPathFromFileUrl(trimmed);
      if (localPath && isTauriDesktop) {
        localPathCandidates.push(localPath);
      }
      return;
    }

    // If it's already a valid URL with a scheme (blob:, http:, https:, etc.), use it
    if (isValidUrl(trimmed)) {
      seen.add(trimmed);
      candidates.push(trimmed);
      imagePreviewDebugLog(`[image-preview] Accepted URL with scheme: ${trimmed}`);
      return;
    }

    // No scheme: must be a bare filesystem path
    if (isTauriDesktop) {
      localPathCandidates.push(trimmed);
    } else {
      // Not in Tauri - don't add bare paths at all
      imagePreviewDebugWarn(`[image-preview] Skipping bare path (Tauri not available): ${trimmed}`);
    }
  };

  imagePreviewDebugLog("[image-preview] Processing file:", {
    name: file?.name,
    path: file?.path,
    imageUrl: file?.imageUrl,
    previewUrl: file?.previewUrl,
    isTauriDesktop,
  });

  addCandidate(file?.imageUrl);
  addCandidate(file?.previewUrl);
  addCandidate(file?.path);

  // Only resolve local filesystem paths if no direct URL candidate exists.
  if (!candidates.length && isTauriDesktop) {
    for (const localPath of localPathCandidates) {
      const previewUrl = await getTauriPreviewUrl(localPath);
      if (previewUrl && isValidUrl(previewUrl) && !seen.has(previewUrl)) {
        seen.add(previewUrl);
        candidates.push(previewUrl);
      }
    }
  }

  imagePreviewDebugLog(`[image-preview] Generated ${candidates.length} candidate URLs:`, candidates);
  return candidates;
};

const ImagePreviewAsset = ({ file }: { file: any }) => {
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [hasLoadError, setHasLoadError] = useState(false);
  const [candidateUrls, setCandidateUrls] = useState<string[]>([]);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(true);

  useEffect(() => {
    let mounted = true;
    setIsLoadingCandidates(true);
    setCandidateIndex(0);
    setHasLoadError(false);

    collectImagePreviewCandidates(file).then((urls) => {
      if (!mounted) return;

      imagePreviewDebugLog(`[image-preview] Rendering image for ${file?.name}:`, {
        path: file?.path,
        imageUrl: file?.imageUrl,
        previewUrl: file?.previewUrl,
        candidates: urls,
        isTauri: isTauri()
      });

      setCandidateUrls(urls);
      setIsLoadingCandidates(false);
    }).catch((error) => {
      if (!mounted) return;
      imagePreviewDebugError("[image-preview] Failed to collect candidates:", error);
      setCandidateUrls([]);
      setIsLoadingCandidates(false);
      setHasLoadError(true);
    });

    return () => {
      mounted = false;
    };
  }, [file?.imageUrl, file?.previewUrl, file?.path]);

  const currentSrc = candidateUrls[candidateIndex] ?? "";

  const handleImageError = useCallback(() => {
    imagePreviewDebugWarn(`[image-preview] Failed to load candidate ${candidateIndex}: ${currentSrc}`);
    setCandidateIndex((prev) => {
      const next = prev + 1;
      if (next < candidateUrls.length) {
        return next;
      }

      setHasLoadError(true);
      return prev;
    });
  }, [candidateUrls.length, candidateIndex, currentSrc]);

  const canRenderImage = Boolean(currentSrc) && !hasLoadError && !isLoadingCandidates;

  return (
    <div className="image-preview-stage">
      {isLoadingCandidates ? (
        <div className="image-preview-hint">Loading image...</div>
      ) : null}
      {canRenderImage ? (
        <img
          src={currentSrc}
          alt={file.name}
          className="image-preview-image"
          onLoad={() => setHasLoadError(false)}
          onError={handleImageError}
        />
      ) : null}
      {!isLoadingCandidates && (hasLoadError || !candidateUrls.length) ? (
        <div className="image-preview-error" style={{ display: "block" }}>
          <p>Unable to display image</p>
          <p>{file.name}</p>
        </div>
      ) : null}
    </div>
  );
};

const App = (props: any) => {
  const [state, setState] = useState<AppState>({
    language: DEFAULT_LANGUAGE,
    code: [""],
    errorMessage: "",
    diffs: [],
    selectedModel: "gpt-3.5-turbo",
    waitingForDebug: false,
    waitingForSuggestedChanges: false,
    suggestedMessages: [],
    waitingForDiffResolution: false,
    isRateLimited: false,
  });

  const [persistedData] = useState(() => {
    return consumeFreshDesktopWorkspaceLaunch()
      ? { openTabs: [], activeTab: null }
      : loadOpenTabs(isTauri() ? getWindowId() : undefined);
  });
  const [openTabs, setOpenTabs] = useState<AppTab[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [fileContents, setFileContents] = useState<Record<string, string>>({});
  const [dirtyByPath, setDirtyByPath] = useState<Record<string, boolean>>({});
  const [fileHandles, setFileHandles] = useState<Record<string, any>>({});
  const activeSplitDragCleanupRef = useRef<
    (() => void) | null
  >(null);
  const [isSidebarVisible, setIsSidebarVisible] = useState(true);
  const [isSidebarPanelExpanded, setIsSidebarPanelExpanded] = useState(true);
  const [isChatBotVisible, setIsChatBotVisible] = useState(true);
  const [isChatFullscreen, setIsChatFullscreen] = useState(false);
  const [currentFile, setCurrentFile] = useState<any>(null);
  // Cursor info is stored in a ref, NOT state, to avoid re-rendering the
  // entire app (including ChatBot) on every cursor movement in the editor.
  const cursorInfoRef = useRef<any>(null);
  const setCursorInfo = useCallback((info: any) => {
    cursorInfoRef.current = info;
  }, []);
  // Only consider regular tabs (not diff tabs) for restoration
  const [isRestoringFiles, setIsRestoringFiles] = useState(
    persistedData.openTabs &&
    persistedData.openTabs.filter(
      (t) => !isSessionOnlyTabPath(t.path),
    ).length > 0,
  );
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [terminalHeight, setTerminalHeight] = useState(250);
  const [layoutArrangement, setLayoutArrangement] = useState<LayoutArrangement>(
    () => {
      const stored = window.localStorage.getItem("iris.layoutArrangement");
      if (
        stored === "sidebar-editor-assistant" ||
        stored === "assistant-editor-sidebar" ||
        stored === "editor-sidebar-assistant" ||
        stored === "sidebar-assistant-editor"
      ) {
        return stored;
      }
      return "sidebar-editor-assistant";
    },
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // Resolve zoom synchronously from the per-window override (desktop only)
  // when present, falling back to the shared global value — matching the
  // pre-mount CSS bootstrap in index.tsx so first paint and initial React
  // state never disagree (previously a post-mount effect could restore a
  // different per-window zoom, causing a visible jump shortly after start).
  const [uiZoom, setUiZoom] = useState(() =>
    getStoredUiZoom(isTauri() ? getWindowId() : undefined),
  );
  const [editorZoom, setEditorZoom] = useState(() =>
    getStoredUiZoom(isTauri() ? getWindowId() : undefined),
  );
  const setGlobalZoom = useCallback<React.Dispatch<React.SetStateAction<number>>>((value) => {
    setUiZoom(value);
    setEditorZoom(value);
  }, []);
  const [lspStatus, setLspStatus] = useState<"off" | "loading" | "ready" | "error">("off");
  const [lspStatusMessage, setLspStatusMessage] = useState("");
  const [lspLanguage, setLspLanguage] = useState("");

  // Editor footer state
  const [gitBranch, setGitBranch] = useState<string | null>(null);
  const { updateCurrentFile, workspaceRoot: contextWorkspaceRoot } = useWorkspace();
  const [editorCursorPosition, setEditorCursorPosition] = useState({ line: 1, col: 1 });
  const [editorGitBlame, setEditorGitBlame] = useState<BlameInfo | null>(null);
  const [editorSelectionInfo, setEditorSelectionInfo] = useState({ chars: 0, lines: 0 });
  const [editorTotalLines, setEditorTotalLines] = useState(0);
  const [editorOvertypeMode, setEditorOvertypeMode] = useState(false);
  const [editorWordWrap, setEditorWordWrap] = useState<"on" | "off">("off");
  const [editorRenderWhitespace, setEditorRenderWhitespace] = useState<"none" | "selection" | "all">("none");
  const [editorTabSize, setEditorTabSize] = useState(2);
  const [editorInsertSpaces, setEditorInsertSpaces] = useState(true);
  const [editorFormatOnSave, setEditorFormatOnSave] = useState(false);
  const [editorAutoSave, setEditorAutoSave] = useState(false);
  const [editorShowRuler, setEditorShowRuler] = useState(false);
  const [editorShowLanguageDropdown, setEditorShowLanguageDropdown] = useState(false);
  const [editorShowTabSizeDropdown, setEditorShowTabSizeDropdown] = useState(false);
  const [editorShowMarkdownPreview, setEditorShowMarkdownPreview] = useState(false);
  const [editorShowSvgPreview, setEditorShowSvgPreview] = useState(false);

  const terminalRef = useRef<TerminalBridgeHandle | null>(null);
  const [extensionTerminal, setExtensionTerminal] = useState<ExtensionTerminal | undefined>();
  const extensionMonaco = useMonaco();
  const extensionEditorsRef = useRef(
    new Map<MonacoType.editor.IStandaloneCodeEditor, Monaco>(),
  );
  useEffect(() => {
    let dispose: { dispose(): void } | undefined;
    const attach = () => {
      dispose?.dispose();
      const running = getIrisExtensionRuntime();
      if (running) {
        dispose = running.terminalPort.onDidShow((terminal) => {
          setExtensionTerminal(terminal);
          if (terminal) setIsTerminalOpen(true);
        });
      } else setExtensionTerminal(undefined);
    };
    attach();
    const unsubscribe = onIrisExtensionRuntime(attach);
    return () => { unsubscribe(); dispose?.dispose(); };
  }, []);
  useEffect(() => () => {
    void getIrisExtensionRuntime()?.dispose();
  }, []);
  const diffSessionVersionRef = useRef<Record<string, number>>({});

  // Stable callbacks for ChatBot — inline arrows would create a new reference
  // on every App render and defeat ChatBot's React.memo.
  const handleHideChatBot = useCallback(() => {
    setIsChatBotVisible(false);
    setIsChatFullscreen(false);
  }, []);
  const handleToggleChatFullscreen = useCallback(() => {
    setIsChatFullscreen((prev) => !prev);
  }, []);
  const handleOpenTerminalFromChat = useCallback(() => {
    setIsTerminalOpen(true);
  }, []);

  // Split editor state
  const [isSplitView, setIsSplitView] = useState(false);
  const [rightPaneTabs, setRightPaneTabs] = useState<AppTab[]>([]);
  const [rightPaneActiveTab, setRightPaneActiveTab] = useState<string | null>(
    null,
  );
  const [rightPaneState, setRightPaneState] = useState<{
    language: AppState["language"];
    code: string[];
    diffs: any[];
  }>({
    language: DEFAULT_LANGUAGE,
    code: [""],
    diffs: [],
  });
  const [rightPaneCurrentFile, setRightPaneCurrentFile] = useState<any>(null);
  const [focusedPane, setFocusedPane] = useState("left");
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [splitRatioAccessibilityBounds, setSplitRatioAccessibilityBounds] =
    useState({ minRatio: 0.2, maxRatio: 0.8 });
  const rightPaneIsSwitchingRef = useRef(false);
  const isSplitViewRef = useRef(false);
  const focusedPaneRef = useRef("left");
  const rightPaneCurrentFileRef = useRef<any>(rightPaneCurrentFile);
  const rightPaneTabsRef = useRef<AppTab[]>([]);
  const leftImageZoomControlsRef = useRef<ImageZoomControls | null>(null);
  const rightImageZoomControlsRef = useRef<ImageZoomControls | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const splitDragBoundsRef = useRef<SplitRatioBounds | null>(null);
  const splitRatioRef = useRef(splitRatio);
  const pendingSplitRatioRef = useRef<number | null>(null);
  const splitRatioFrameRef = useRef<number | null>(null);

  useEffect(() => {
    splitRatioRef.current = splitRatio;
  }, [splitRatio]);

  // Diff tabs state - stores diff data for each diff tab
  const [diffTabs, setDiffTabs] = useState<Record<string, any>>({});
  const [diffStatus, setDiffStatus] = useState<Record<string, any>>({}); // Track accepted status
  const [workspaceSummary, setWorkspaceSummary] = useState(() =>
    getWorkspaceSummary(),
  );

  const pendingDiffChanges = useMemo(
    () =>
      Object.values(diffTabs)
        .filter((entry: any) => entry && entry.resolved !== true)
        .map((entry: any) => {
          const session = entry.session;
          return {
            filePath: entry.filePath,
            diff: entry.diffContent || session?.diffContent || "",
            linesAdded: entry.linesAdded ?? session?.linesAdded ?? 0,
            linesRemoved: entry.linesRemoved ?? session?.linesRemoved ?? 0,
            oldContent: entry.originalContent ?? session?.originalContent ?? "",
            newContent: entry.modifiedContent ?? session?.modifiedContent ?? "",
            fileExisted: entry.fileExisted !== false,
          };
        }),
    [diffTabs],
  );

  // Track original file contents
  const [originalContents, setOriginalContents] = useState<Record<string, any>>(
    {},
  );

  // Track when to emit FILE_LOADED after content is rendered (avoids race conditions)
  const [pendingFileLoadedPath, setPendingFileLoadedPath] = useState<
    string | null
  >(null);

  // VS Code style: Diffs are session-only, no persistence
  // Clear diff state on app load for clean slate
  useEffect(() => {
    console.log(
      "🧹 App loaded - starting with clean diff state (VS Code style)",
    );
    setDiffTabs({});
    setDiffStatus({});

    // CRITICAL: Also clear any diff tabs that might have been persisted
    setOpenTabs((prev) =>
      prev.filter((tab) => !tab.path?.startsWith("diff://")),
    );

    // Sync locally-stored API keys to the backend on app start.
    // Only runs in Tauri desktop builds. Wait until the sidecar backend is
    // reachable and authenticated before pushing keys; the webview can mount
    // before the sidecar has bound its port.
    if (isTauri()) {
      const syncWithRetry = async (maxAttempts = 5) => {
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          try {
            const { waitForDesktopConnection } = await import("../library/agentApi");
            await waitForDesktopConnection({ maxAttempts: 10, initialDelayMs: 300 });
            const mod = await import("../components/Settings");
            await mod.syncApiKeysToBackend?.();
            return;
          } catch (err) {
            console.warn(`[startup] API key sync attempt ${attempt}/${maxAttempts} failed:`, err);
            if (attempt < maxAttempts) {
              await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
            }
          }
        }
      };
      void syncWithRetry();
    }
  }, []);

  // Register this window's workspace on mount, unregister on unmount
  // This enables window reuse detection (e.g., preventing duplicate windows for same workspace)
  // Also load and restore window state (zoom, UI settings) from previous session (desktop only)
  useEffect(() => {
    const currentWorkspace = getWorkspaceRoot({ allowVirtualRoot: false });

    if (isTauri()) {
      const windowId = getWindowId();
      if (currentWorkspace) {
        registerWindowWorkspace(currentWorkspace);
      }

      // Restore window state from previous session.
      // Note: zoom is intentionally NOT restored here — it's already resolved
      // synchronously in useState initializers above (and in index.tsx's
      // pre-mount bootstrap) so it's correct on first paint. Restoring it
      // again here in a post-mount effect would cause a second, visible jump.
      if (windowId) {
        const resolvedWindowId: string = windowId;
        const windowState = loadWindowState(resolvedWindowId);
        if (windowState) {
          if (typeof windowState.isTerminalOpen === "boolean") {
            setIsTerminalOpen(windowState.isTerminalOpen);
          }
          if (typeof windowState.terminalHeight === "number") {
            setTerminalHeight(windowState.terminalHeight);
          }
          if (typeof windowState.isSidebarVisible === "boolean") {
            setIsSidebarVisible(windowState.isSidebarVisible);
          }
          if (typeof windowState.isSplitView === "boolean") {
            setIsSplitView(windowState.isSplitView);
          }
        }
      }
    }

    return () => {
      // Unregister without argument so it uses the current workspace path at cleanup time,
      // not the one captured at mount. This handles workspace changes during window lifetime.
      unregisterWindowWorkspace();
    };
  }, []);

  useEffect(() => {
    const workspacePath = contextWorkspaceRoot || getClientWorkspaceRoot();
    if (!workspacePath) { setGitBranch(null); return; }

    const readGitBranch = async () => {
      try {
        const headPath = `${workspacePath.replace(/\/+$/, "")}/.git/HEAD`;
        let content: string | null = null;

        if (isTauri()) {
          const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
          content = await readTextFile(headPath);
        } else if (typeof window !== "undefined" && window.directoryHandle) {
          const parts = ".git/HEAD".split("/");
          let dir: any = window.directoryHandle;
          for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
          const file = await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
          content = await file.text();
        }

        if (content?.startsWith("ref: refs/heads/")) {
          setGitBranch(content.replace("ref: refs/heads/", "").trim());
        } else {
          setGitBranch(null);
        }
      } catch {
        setGitBranch(null);
      }
    };

    readGitBranch();
    const interval = setInterval(readGitBranch, 5000);
    return () => clearInterval(interval);
  }, [contextWorkspaceRoot]);

  useEffect(() => {
    try {
      window.localStorage.setItem(APP_ZOOM_STORAGE_KEYS.global, String(uiZoom));
    } catch (err) {
      console.error("Error saving zoom level to localStorage:", err);
    }
    markZoomTransitionActive();
    document.documentElement.style.setProperty(
      "--app-ui-zoom",
      String(uiZoomLevelToScale(uiZoom)),
    );
    document.documentElement.style.setProperty(
      "--app-editor-zoom",
      String(editorZoomLevelToScale(editorZoom)),
    );
  }, [editorZoom, uiZoom]);

  useEffect(() => {
    try {
      window.localStorage.setItem("iris.layoutArrangement", layoutArrangement);
    } catch (err) {
      console.error("Error saving layout arrangement to localStorage:", err);
    }
  }, [layoutArrangement]);

  // Save window state (zoom, UI settings) for restoration on next app launch (desktop only)
  useEffect(() => {
    if (isTauri()) {
      const windowId = getWindowId();
      if (windowId) {
        const resolvedWindowId: string = windowId;
        saveWindowState(resolvedWindowId, {
          uiZoom,
          editorZoom,
          isTerminalOpen,
          terminalHeight,
          isSidebarVisible,
          isSplitView,
        });
      }
    }
  }, [uiZoom, editorZoom, isTerminalOpen, terminalHeight, isSidebarVisible, isSplitView]);

  // originalContents is session-only (not persisted to localStorage)
  // This prevents false diffs when reloading the app

  // Telemetry hooks
  const { trackFileOpen, trackFileClose, trackCodeChange } = useFileTracking();
  // Knowledge graph integration
  const { parseFile } = useKnowledgeGraph();

  // Ref to track current file content without triggering re-renders
  const fileContentsRef = useRef<Record<string, string>>(fileContents);
  const originalContentsRef = useRef<Record<string, any>>(originalContents);
  const diffTabsRef = useRef<Record<string, any>>(diffTabs);
  const currentFileRef = useRef<any>(currentFile);
  const openTabsRef = useRef<AppTab[]>(openTabs);
  const isRateLimitedRef = useRef(state.isRateLimited);
  const activeTabRef = useRef<string | null>(activeTab);
  const isSwitchingTabRef = useRef(false); // Flag to prevent auto-save on tab switch
  const savingInProgressRef = useRef<Record<string, boolean>>({}); // Track files currently being saved
  const diffResolutionInFlightRef = useRef<Record<string, boolean>>({}); // Prevent duplicate concurrent diff resolve/revert
  const closeDiffTabHandlerRef = useRef<
    (data: unknown) => Promise<void> | void
  >(() => { });
  const suppressPendingDiffOpenUntilRef = useRef<Record<string, number>>({}); // Temporary guard to avoid transient diff reopen loops
  const recentResolvedDiffRef = useRef<
    Record<string, { until: number; baselineContent?: string }>
  >({}); // Guard duplicate OPEN_DIFF_TAB for the just-resolved file state
  const fileWatcherIntervalRef = useRef<NodeJS.Timeout | null>(null); // File system watcher interval
  const workspaceIdentityRef = useRef<{
    rootPath: string | null;
    directoryHandle: FileSystemDirectoryHandle | null;
  }>({ rootPath: null, directoryHandle: null });
  const workspaceChangeVersionRef = useRef(0);
  const tabNavigationHistoryRef = useRef<string[]>([]);
  const tabNavigationIndexRef = useRef<number>(-1);
  const suppressTabNavigationRecordRef = useRef(false);

  const emitNavigationState = useCallback(() => {
    const history = tabNavigationHistoryRef.current;
    const index = tabNavigationIndexRef.current;
    const hasTabBack = index > 0;
    const hasWindowBack =
      typeof window !== "undefined" && window.history.length > 1;
    const canBack = hasTabBack || hasWindowBack;
    const canForward = index >= 0 && index < history.length - 1;

    eventBus.emit(Events.NAVIGATION_STATE, { canBack, canForward });
  }, []);

  // Keep refs in sync with state
  useEffect(() => {
    fileContentsRef.current = fileContents;
  }, [fileContents]);

  useEffect(() => {
    originalContentsRef.current = originalContents;
  }, [originalContents]);

  useEffect(() => {
    diffTabsRef.current = diffTabs;
  }, [diffTabs]);

  useEffect(() => {
    openTabsRef.current = openTabs;
  }, [openTabs]);
  useEffect(() => {
    isRateLimitedRef.current = state.isRateLimited;
  }, [state.isRateLimited]);

  // Keep split view refs in sync
  useEffect(() => {
    isSplitViewRef.current = isSplitView;
  }, [isSplitView]);

  useEffect(() => {
    focusedPaneRef.current = focusedPane;
  }, [focusedPane]);

  useEffect(() => {
    rightPaneTabsRef.current = rightPaneTabs;
  }, [rightPaneTabs]);

  useEffect(() => {
    rightPaneCurrentFileRef.current = rightPaneCurrentFile;
  }, [rightPaneCurrentFile]);

  // Listen for file contents requests from SearchPanel (uses ref to avoid recreating subscription)
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(
      Events.REQUEST_FILE_CONTENTS,
      (data) => {
        if (!data || typeof data !== "object") {
          return;
        }
        const { requestId } = data as { requestId?: string };
        if (!requestId) {
          return;
        }
        // Include request ID in response to match with the requesting search
        // Use ref to access current fileContents without recreating subscription
        eventBus.emit(Events.FILE_CONTENTS_RESPONSE, {
          id: requestId,
          contents: fileContentsRef.current,
        });
      },
    );

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []); // Empty dependency array - subscription created once

  useEffect(() => {
    currentFileRef.current = currentFile;

    // Emit FILE_LOADED for tab switches (when file is already loaded)
    // Skip if there's a pending deferred emission (new file being opened)
    if (currentFile?.path && !pendingFileLoadedPath) {
      eventBus.emit(Events.FILE_LOADED, { filePath: currentFile.path });
    }
  }, [currentFile, pendingFileLoadedPath]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Defensive rehydrate: if a real file tab is active but editor state is a
  // transient empty buffer, restore content from in-memory file contents.
  useEffect(() => {
    if (!activeTab || isDiffTabPath(activeTab)) {
      return;
    }

    const activeOpenTab = openTabsRef.current.find((tab) => tab.path === activeTab);
    if (!activeOpenTab || isDiffTabPath(activeOpenTab.path)) {
      return;
    }

    const isEditorTransientlyEmpty = state.code.length === 1 && state.code[0] === "";
    if (!isEditorTransientlyEmpty) {
      return;
    }

    const restoredContent = fileContentsRef.current[activeTab];
    if (typeof restoredContent !== "string" || restoredContent.length === 0) {
      return;
    }

    setState((prevState) => ({
      ...prevState,
      language: detectLanguageFromFilename(activeOpenTab.name || activeTab),
      code: restoredContent.split("\n"),
    }));

    if (!currentFileRef.current || currentFileRef.current.path !== activeTab) {
      setCurrentFile(activeOpenTab);
      currentFileRef.current = activeOpenTab;
    }
  }, [activeTab, state.code]);

  // Keep the status bar aligned with the saved and unsaved contents of the active file.
  const [gitBlameRevision, setGitBlameRevision] = useState(0);
  useEffect(() => {
    if (!activeTab || isDiffTabPath(activeTab)) {
      setEditorGitBlame(null);
      return;
    }

    gitBlameProvider.invalidate(activeTab);
    setEditorGitBlame(null);
    setGitBlameRevision((revision) => revision + 1);
  }, [activeTab, state.code]);

  useEffect(() => {
    const filePath = activeTab;
    const line = editorCursorPosition.line;

    if (!filePath || isDiffTabPath(filePath)) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      gitBlameProvider
        .blameLine(filePath, line)
        .then((blame) => {
          if (cancelled) {
            return;
          }
          setEditorGitBlame(blame);
        })
        .catch(() => {
          if (!cancelled) {
            setEditorGitBlame(null);
          }
        });
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, editorCursorPosition.line, gitBlameRevision]);

  useEffect(() => {
    if (!activeTab) {
      emitNavigationState();
      return;
    }

    if (suppressTabNavigationRecordRef.current) {
      suppressTabNavigationRecordRef.current = false;
      return;
    }

    const history = tabNavigationHistoryRef.current;
    const currentIndex = tabNavigationIndexRef.current;

    if (currentIndex >= 0 && history[currentIndex] === activeTab) {
      return;
    }

    const nextHistory =
      currentIndex >= 0 ? history.slice(0, currentIndex + 1) : [];
    nextHistory.push(activeTab);

    const boundedHistory = nextHistory.slice(-200);
    tabNavigationHistoryRef.current = boundedHistory;
    tabNavigationIndexRef.current = boundedHistory.length - 1;
    emitNavigationState();
  }, [activeTab, emitNavigationState]);

  useEffect(() => {
    const stepTabNavigation = (direction: -1 | 1): boolean => {
      const history = tabNavigationHistoryRef.current;
      if (!history.length) {
        return false;
      }

      let nextIndex = tabNavigationIndexRef.current + direction;

      while (nextIndex >= 0 && nextIndex < history.length) {
        const candidatePath = history[nextIndex];
        const isOpen = openTabsRef.current.some((tab) => tab.path === candidatePath);

        if (isOpen) {
          suppressTabNavigationRecordRef.current = true;
          tabNavigationIndexRef.current = nextIndex;
          setActiveTab(candidatePath);
          return true;
        }

        nextIndex += direction;
      }

      return false;
    };

    const unsubscribeBack = eventBus.subscribe(Events.NAVIGATE_BACK, () => {
      const didNavigateTabHistory = stepTabNavigation(-1);
      if (!didNavigateTabHistory && typeof window !== "undefined") {
        window.history.back();
      }
      emitNavigationState();
    });

    const unsubscribeForward = eventBus.subscribe(Events.NAVIGATE_FORWARD, () => {
      const didNavigateTabHistory = stepTabNavigation(1);
      if (!didNavigateTabHistory && typeof window !== "undefined") {
        window.history.forward();
      }
      emitNavigationState();
    });

    return () => {
      unsubscribeBack();
      unsubscribeForward();
    };
  }, [emitNavigationState]);

  useEffect(() => {
    if (!isTauri()) {
      return;
    }

    const handleNativeNavShortcuts = createNativeNavKeydownHandler({
      navigateBack: () => eventBus.emit(Events.NAVIGATE_BACK),
      navigateForward: () => eventBus.emit(Events.NAVIGATE_FORWARD),
    });

    const handleMouseNavButtons = createNativeNavMouseHandler({
      navigateBack: () => eventBus.emit(Events.NAVIGATE_BACK),
      navigateForward: () => eventBus.emit(Events.NAVIGATE_FORWARD),
    });

    window.addEventListener("keydown", handleNativeNavShortcuts);
    window.addEventListener("mouseup", handleMouseNavButtons);

    return () => {
      window.removeEventListener("keydown", handleNativeNavShortcuts);
      window.removeEventListener("mouseup", handleMouseNavButtons);
    };
  }, []);

  useEffect(() => {
    emitNavigationState();
  }, [openTabs, activeTab, emitNavigationState]);

  useEffect(() => {
    const refreshWorkspaceSummary = () => {
      const root = getWorkspaceTree() as {
        path?: string;
        children?: Array<{ type?: string; path?: string; children?: unknown[] }>;
      } | null;
      const summary = getWorkspaceSummary();
      setWorkspaceSummary(summary);

      const nextWorkspaceRoot =
        root && typeof root.path === "string" ? root.path : null;
      const nextDirectoryHandle =
        (window.directoryHandle as FileSystemDirectoryHandle | undefined) ||
        null;
      const previousIdentity = workspaceIdentityRef.current;
      const hasRootPathIdentityChanged =
        previousIdentity.rootPath !== nextWorkspaceRoot;
      const hasDirectoryHandleIdentityChanged =
        previousIdentity.directoryHandle !== nextDirectoryHandle;
      const hasWorkspaceChanged =
        hasRootPathIdentityChanged || hasDirectoryHandleIdentityChanged;

      workspaceIdentityRef.current = {
        rootPath: nextWorkspaceRoot,
        directoryHandle: nextDirectoryHandle,
      };

      if (hasWorkspaceChanged) {
        workspaceChangeVersionRef.current += 1;
        setIsRestoringFiles(false);

        // Unregister from old workspace, register with new one
        // Use previousIdentity.rootPath because setDesktopWorkspacePath() already updated
        // the stored workspace to nextWorkspaceRoot, so reading current workspace would
        // return the new one, leaving the old one registered.
        if (previousIdentity.rootPath) {
          unregisterWindowWorkspace(previousIdentity.rootPath);
        }
        if (nextWorkspaceRoot) {
          registerWindowWorkspace(nextWorkspaceRoot);
        }

        clearOpenTabsState(isTauri() ? getWindowId() : undefined);
        cleanupBlobUrlsForTabs(openTabsRef.current, "workspace change");
        cleanupBlobUrlsForTabs(rightPaneTabsRef.current, "workspace change");
        setOpenTabs([]);
        setActiveTab(null);
        tabNavigationHistoryRef.current = [];
        tabNavigationIndexRef.current = -1;
        suppressTabNavigationRecordRef.current = false;
        emitNavigationState();
        setCurrentFile(null);
        setFileContents({});
        setFileHandles({});
        setOriginalContents({});
        setRightPaneTabs([]);
        setRightPaneActiveTab(null);
        setRightPaneCurrentFile(null);
        setRightPaneState({
          language: DEFAULT_LANGUAGE,
          code: [""],
          diffs: [],
        });
        setDiffTabs({});
        setDiffStatus({});
        setPendingFileLoadedPath(null);
        globalOpenedDiffs.clear();
        diffSessionVersionRef.current = {};
        savingInProgressRef.current = {};
        diffResolutionInFlightRef.current = {};
        setState((prevState) => ({
          ...prevState,
          code: [""],
          diffs: [],
        }));
      }

      // Default chat behavior per workspace: hide only when opening an empty folder.
      // Keep manual toggles intact unless this is the first/root-switch workspace load.
      const isNewWorkspaceContext =
        (nextWorkspaceRoot !== null && hasRootPathIdentityChanged) ||
        (nextDirectoryHandle !== null && hasDirectoryHandleIdentityChanged);
      if (isNewWorkspaceContext) {
        setIsChatBotVisible(!summary.isDefinitelyEmpty);
        if (summary.isDefinitelyEmpty) {
          setIsChatFullscreen(false);
        }
      }
    };

    refreshWorkspaceSummary();
    window.addEventListener("workspaceChanged", refreshWorkspaceSummary);
    return () => {
      window.removeEventListener("workspaceChanged", refreshWorkspaceSummary);
    };
  }, []);

  useEffect(() => {
    const selectedPath =
      isSplitView && focusedPane === "right" ? rightPaneActiveTab : activeTab;
    const normalizedSelectedPath = selectedPath
      ? getMarkdownPreviewSourcePath(selectedPath)
      : null;

    if (!normalizedSelectedPath || isSessionOnlyTabPath(normalizedSelectedPath)) {
      return;
    }

    eventBus.emit(Events.FILE_SELECT, normalizedSelectedPath);
  }, [activeTab, focusedPane, isSplitView, rightPaneActiveTab]);

  /* Sync current file with workspace context.
   * Only update when the file path changes — NOT on every cursor move.
   * Cursor info is passed via a ref to avoid re-rendering all workspace
   * context consumers (ChatBot and related panels) on every keystroke. */
  const lastWorkspaceFilePathRef = useRef<string | null>(null);
  useEffect(() => {
    const nextPath = typeof currentFile?.path === "string" ? currentFile.path : null;
    if (nextPath === lastWorkspaceFilePathRef.current) {
      return;
    }

    lastWorkspaceFilePathRef.current = nextPath;

    if (currentFile) {
      const fileWithCursor = {
        ...currentFile,
        ...(cursorInfoRef.current ? { cursorInfo: cursorInfoRef.current } : {}),
      };
      updateCurrentFile(fileWithCursor);
    } else {
      updateCurrentFile(null);
    }
  }, [currentFile?.path, updateCurrentFile]);

  /* Emit FILE_LOADED event after content is rendered */
  useEffect(() => {
    if (
      pendingFileLoadedPath &&
      currentFileRef.current?.path === pendingFileLoadedPath
    ) {
      // Content is now rendered, emit the FILE_LOADED event
      eventBus.emit(Events.FILE_LOADED, { filePath: pendingFileLoadedPath });
      setPendingFileLoadedPath(null);
    }
  }, [pendingFileLoadedPath, currentFile]);

  /* Listen for close specific diff tab event */
  useEffect(() => {
    closeDiffTabHandlerRef.current = async (data: unknown) => {
      if (!data || typeof data !== "object") {
        return;
      }
      const {
        filePath,
        revert,
        oldContent,
        fileExisted,
        accept,
        newContent,
        onComplete,
      } = data as {
        filePath?: string;
        revert?: boolean;
        oldContent?: string;
        fileExisted?: boolean;
        accept?: boolean;
        newContent?: string;
        onComplete?: (result: {
          success: boolean;
          filePath: string;
          reason?: string;
          activeFilePath?: string;
          navigatedToNextPending?: boolean;
        }) => void;
      };
      if (!filePath) {
        return;
      }

      const requestedFilePath = filePath;
      const workspaceRoot = getClientWorkspaceRoot();
      const normalizedWorkspaceRoot = workspaceRoot
        ? workspaceRoot.replace(/[/\\]+$/, "")
        : "";
      const isAbsolutePath =
        requestedFilePath.startsWith("/") ||
        /^[A-Za-z]:[\\/]/.test(requestedFilePath) ||
        requestedFilePath.startsWith("\\\\");
      const resolvedFilePath =
        normalizedWorkspaceRoot && !isAbsolutePath
          ? `${normalizedWorkspaceRoot}/${requestedFilePath.replace(/^[/\\]+/, "")}`
          : requestedFilePath;
      const requestedDiffPath = `diff://${requestedFilePath}`;
      const resolvedDiffPath = `diff://${resolvedFilePath}`;
      const inFlightPath =
        diffTabsRef.current[resolvedDiffPath] || activeTabRef.current === resolvedDiffPath
          ? resolvedFilePath
          : requestedFilePath;

      if (diffResolutionInFlightRef.current[inFlightPath]) {
        console.log(`⏭️ Ignoring duplicate CLOSE_DIFF_TAB while resolving: ${requestedFilePath}`);
        onComplete?.({ success: false, filePath: requestedFilePath, reason: "in-flight" });
        return;
      }

      diffResolutionInFlightRef.current = {
        ...diffResolutionInFlightRef.current,
        [inFlightPath]: true,
      };

      try {
        console.log("📢 Received CLOSE_DIFF_TAB event for:", requestedFilePath);
        const diffPath =
          diffTabsRef.current[resolvedDiffPath] || activeTabRef.current === resolvedDiffPath
            ? resolvedDiffPath
            : requestedDiffPath;
        const targetFilePath = diffPath.startsWith("diff://")
          ? diffPath.slice("diff://".length)
          : resolvedFilePath;
        const isNewFileRevert = revert && fileExisted === false;
        let shouldCloseDiff = true;

        // If accept flag is set, update baseline to the new (accepted) content.
        // Prefer the live diff tab modified content so per-hunk reject/keep
        // edits inside the diff editor are preserved.
        const liveDiffEntry = diffTabsRef.current[diffPath];
        const acceptedContent =
          typeof liveDiffEntry?.modifiedContent === "string"
            ? liveDiffEntry.modifiedContent
            : typeof liveDiffEntry?.session?.modifiedContent === "string"
              ? liveDiffEntry.session.modifiedContent
              : newContent;

        if (accept && acceptedContent !== undefined) {
          console.log(`✅ Accepting changes for ${targetFilePath} - updating baseline`);

          setFileContents((prev) => ({
            ...prev,
            [targetFilePath]: acceptedContent,
          }));
          fileContentsRef.current = {
            ...fileContentsRef.current,
            [targetFilePath]: acceptedContent,
          };

          if (activeTabRef.current === targetFilePath) {
            setState((prevState) => ({
              ...prevState,
              code: acceptedContent.split("\n"),
            }));
          }

          const newOriginal = {
            content: acceptedContent,
            timestamp: Date.now(),
            saved: true,
          };
          setOriginalContents((prev) => ({
            ...prev,
            [targetFilePath]: newOriginal,
          }));
          originalContentsRef.current = {
            ...originalContentsRef.current,
            [targetFilePath]: newOriginal,
          };
        }

        // If revert flag is set, revert the file to old content before closing
        if (revert && (oldContent !== undefined || fileExisted === false)) {
          console.log(`♻️ Reverting ${targetFilePath} to original content`);

          clearDiffDedupKeysForFile(globalOpenedDiffs, targetFilePath);

          const safeOldContent = oldContent ?? "";

          if (fileExisted !== false) {

            // Update file content in memory
            setFileContents((prev) => ({
              ...prev,
              [targetFilePath]: safeOldContent,
            }));

            // Update ref immediately
            fileContentsRef.current = {
              ...fileContentsRef.current,
              [targetFilePath]: safeOldContent,
            };

            // If the file or its diff tab is active, update the editor
            if (activeTabRef.current === targetFilePath || activeTabRef.current === diffPath) {
              setState((prevState) => ({
                ...prevState,
                code: safeOldContent.split("\n"),
              }));
            }
          }

          const persistResult = await persistUndoToDisk({
            filePath: targetFilePath,
            oldContent: safeOldContent,
            fileExisted: fileExisted !== false,
            workspaceRoot: getClientWorkspaceRoot(),
            fileHandle: fileHandles[targetFilePath],
            writeFileViaServer,
            deleteFileViaServer,
            saveFileWithFeedback,
          });

          if (!persistResult.success) {
            console.error(`❌ Failed to persist revert for ${targetFilePath}: ${persistResult.message || "Unknown error"}`);
            shouldCloseDiff = false;
          } else if (persistResult.mode === "delete") {
            setFileContents((prev) => {
              const next = { ...prev };
              delete next[targetFilePath];
              return next;
            });

            const nextFileContentsRef = { ...fileContentsRef.current };
            delete nextFileContentsRef[targetFilePath];
            fileContentsRef.current = nextFileContentsRef;

            setOriginalContents((prev) => {
              const next = { ...prev };
              delete next[targetFilePath];
              return next;
            });

            const nextOriginalRef = { ...originalContentsRef.current };
            delete nextOriginalRef[targetFilePath];
            originalContentsRef.current = nextOriginalRef;

            console.log(`🗑️ Reverted by deleting newly created file: ${targetFilePath}`);
          } else {
            const newOriginal = {
              content: safeOldContent,
              timestamp: Date.now(),
              saved: true,
            };
            setOriginalContents((prev) => ({ ...prev, [targetFilePath]: newOriginal }));
            originalContentsRef.current = {
              ...originalContentsRef.current,
              [targetFilePath]: newOriginal,
            };
            console.log(`💾 Reverted changes saved to disk: ${targetFilePath}`);
          }
        }

        if (!shouldCloseDiff) {
          console.warn(`⚠️ Revert for ${targetFilePath} did not persist to disk. Keeping diff tab open.`);
          onComplete?.({ success: false, filePath: requestedFilePath, reason: "persist-failed" });
          return;
        }

        clearDiffDedupKeysForFile(globalOpenedDiffs, targetFilePath);

        const resolvedBaselineContent =
          accept && acceptedContent !== undefined
            ? acceptedContent
            : revert
              ? oldContent ?? ""
              : undefined;

        suppressPendingDiffOpenUntilRef.current = {
          ...suppressPendingDiffOpenUntilRef.current,
          [targetFilePath]: Date.now() + 2000,
        };

        recentResolvedDiffRef.current = {
          ...recentResolvedDiffRef.current,
          [targetFilePath]: {
            until: Date.now() + 2000,
            baselineContent: resolvedBaselineContent,
          },
        };

        // IMPORTANT: update ref synchronously to avoid switchTab() reopening
        // a transient unresolved diff before React state flushes.
        const currentDiffEntry = diffTabsRef.current[diffPath];
        if (currentDiffEntry) {
          diffTabsRef.current = {
            ...diffTabsRef.current,
            [diffPath]: {
              ...currentDiffEntry,
              resolved: true,
            },
          };
        }

        // Mark this diff as resolved immediately before tab focus changes.
        // This prevents any transient switch-to-file logic from re-opening the
        // same unresolved diff during React state batching.
        setDiffTabs((prev) => {
          const existing = prev[diffPath];
          if (!existing || existing.resolved === true) {
            return prev;
          }

          return {
            ...prev,
            [diffPath]: {
              ...existing,
              resolved: true,
            },
          };
        });

        let closeDiffNavigationMeta: {
          resolutionKind?: string;
          unresolvedDiffCount: number;
        } = {
          unresolvedDiffCount: 0,
        };

        // Close the specific diff tab and keep activeTab valid.
        setOpenTabs((prev) => {
          const isUnresolvedDiffTab = (tab: AppTab) =>
            isDiffTabPath(tab.path) &&
            diffTabsRef.current[tab.path]?.resolved !== true;

          const navigation = resolveCloseDiffTabNavigation({
            tabs: prev,
            diffPath,
            activeTab: activeTabRef.current,
            filePath: targetFilePath,
            isNewFileRevert: Boolean(isNewFileRevert),
            // Review workflow: after Keep/Undo, move to the next unresolved edit
            // (which may be in another file) before falling back to source file.
            preferSourceFile: false,
            isUnresolvedDiffTab,
          });

          let nextTabs = navigation.nextTabs;

          closeDiffNavigationMeta = {
            resolutionKind: navigation.resolutionKind,
            unresolvedDiffCount: nextTabs.filter(isUnresolvedDiffTab).length,
          };

          if (navigation.shouldUpdateActiveTab) {
            let nextActivePath = navigation.nextActivePath;

            // If we prefer returning to the source file, ensure the resulting
            // active tab is a real open tab and never a diff fallback.
            if (nextActivePath === targetFilePath) {
              let sourceTab = nextTabs.find((tab) => tab.path === targetFilePath);
              if (!sourceTab && !isNewFileRevert) {
                // The source file was never opened as a regular tab in this
                // session. Instead of creating an empty recovered tab, defer
                // to openFile() which reads the file from disk (Tauri) or
                // fetches content properly through the CodeEditor pipeline.
                // We switch to any remaining non-diff tab and trigger the
                // file-open event so FileExplorer calls openFile for it.
                const nonDiffFallback = nextTabs.find(
                  (tab) => !isDiffTabPath(tab.path),
                );
                if (nonDiffFallback) {
                  nextActivePath = nonDiffFallback.path;
                } else {
                  // No open tabs remain — openFile will create one.
                  nextActivePath = null;
                }

                // Schedule the open after this state batch flushes.
                // Use a microtask so this runs after React commits the state.
                Promise.resolve().then(() => {
                  eventBus.emit(Events.OPEN_FILE_BY_PATH, { path: targetFilePath });
                });
              }
              if (!sourceTab) {
                const nonDiffFallback = nextTabs.find(
                  (tab) => !isDiffTabPath(tab.path),
                );
                nextActivePath = nonDiffFallback?.path || null;
              }
            }

            // Defensive fallback: avoid ending in an empty transient view.
            // Prefer non-diff tabs; if unavailable, keep any remaining tab active.
            if (!nextActivePath) {
              const nonDiffFallback = nextTabs.find(
                (tab) => !isDiffTabPath(tab.path),
              );
              const anyFallback = nonDiffFallback || nextTabs[0] || null;
              nextActivePath = anyFallback?.path || null;
            }

            const nextCurrentTab = nextActivePath
              ? nextTabs.find((tab) => tab.path === nextActivePath) || null
              : null;

            setActiveTab(nextActivePath);
            activeTabRef.current = nextActivePath;

            setCurrentFile(nextCurrentTab);
            currentFileRef.current = nextCurrentTab;

            if (nextCurrentTab && !isDiffTabPath(nextCurrentTab.path)) {
              const nextContent =
                typeof fileContentsRef.current[nextCurrentTab.path] === "string"
                  ? fileContentsRef.current[nextCurrentTab.path]
                  : "";
              const detectedLanguage = detectLanguageFromFilename(
                isReleaseNotesTabPath(nextCurrentTab.path)
                  ? nextCurrentTab.path
                  : nextCurrentTab.name,
              );

              setState((prevState) => ({
                ...prevState,
                language: detectedLanguage,
                code: nextContent.split("\n"),
              }));
            }
          }

          return nextTabs;
        });

        // Clear diff data for this tab
        diffTabsRef.current = removeDiffTabEntry(diffTabsRef.current, targetFilePath);
        setDiffTabs((prev) => removeDiffTabEntry(prev, targetFilePath));

        // Clear acceptance status
        setDiffStatus((prev) => removeFileDiffStateEntry(prev, targetFilePath));

        console.log("✅ Diff tab closed for:", targetFilePath);
        const navigatedToNextPending =
          closeDiffNavigationMeta.resolutionKind === "next-unresolved-diff" &&
          closeDiffNavigationMeta.unresolvedDiffCount > 0;

        onComplete?.({
          success: true,
          filePath: requestedFilePath,
          activeFilePath: activeTabRef.current || undefined,
          navigatedToNextPending,
        });
      } catch (error) {
        console.error(`❌ Error while closing diff tab for ${requestedFilePath}:`, error);
        onComplete?.({ success: false, filePath: requestedFilePath, reason: "exception" });
      } finally {
        const next = { ...diffResolutionInFlightRef.current };
        delete next[inFlightPath];
        diffResolutionInFlightRef.current = next;
      }
    };

    setCloseDiffTabHandler((payload) => closeDiffTabHandlerRef.current(payload));

    return () => {
      setCloseDiffTabHandler(null);
    };
  }, [
    fileHandles,
    activeTabRef,
    fileContentsRef,
    originalContentsRef,
  ]);

  /* Clear all diffs handler — registered on bridge for direct calls */
  useEffect(() => {
    const handler = () => {
      console.log(
        "📢 clearAllDiffs called - closing all diff tabs (VS Code style)",
      );

      // Close all diff tabs
      setOpenTabs((prev) =>
        prev.filter((tab) => !tab.path.startsWith("diff://")),
      );

      // Clear all diff data
      setDiffTabs({});
      setDiffStatus({});

      // Allow the same diffs to be reopened after a clear
      globalOpenedDiffs.clear();

      console.log("✅ All diff tabs cleared (session-only)");
    };

    setClearAllDiffsHandler(handler);

    return () => {
      setClearAllDiffsHandler(null);
    };
  }, []);

  /* Listen for clear all tabs event from settings/chat clear-all actions */
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.CLEAR_ALL_TABS, () => {
      console.log("📢 Received CLEAR_ALL_TABS event - closing all open tabs");

      clearOpenTabsState(isTauri() ? getWindowId() : undefined);
      cleanupBlobUrlsForTabs(openTabsRef.current, "clear all app data");
      cleanupBlobUrlsForTabs(rightPaneTabsRef.current, "clear all app data");

      setOpenTabs([]);
      setActiveTab(null);
      setCurrentFile(null);
      setFileContents({});
      setFileHandles({});
      setOriginalContents({});

      setRightPaneTabs([]);
      setRightPaneActiveTab(null);
      setRightPaneCurrentFile(null);
      setRightPaneState({
        language: DEFAULT_LANGUAGE,
        code: [""],
        diffs: [],
      });

      setDiffTabs({});
      setDiffStatus({});
      globalOpenedDiffs.clear();

      console.log("✅ Cleared all tab state");
    });

    return () => unsubscribe();
  }, []);

  /* File system watcher - poll for external file changes */
  useEffect(() => {
    if (!isTauri()) {
      console.log("⏭️ File watcher disabled - not in Tauri mode");
      return;
    }

    if (openTabs.length === 0) {
      console.log("⏭️ No open tabs to watch");
      return;
    }

    console.log(`🔍 Starting file watcher for ${openTabs.length} open files`);

    const checkFileChanges = async () => {
      for (const tab of openTabs) {
        // Skip session-only tabs and non-file tabs
        if (
          isSessionOnlyTabPath(tab.path) ||
          isBinaryPreviewFile(tab.name) ||
          tab.skipGitDiffTracking ||
          !tab.handle?.isTauri
        ) {
          continue;
        }

        // Skip if currently saving this file
        if (savingInProgressRef.current[tab.path]) {
          console.log(`⏳ Skipping ${tab.path} - save in progress`);
          continue;
        }

        // CRITICAL: Skip if user has recently edited this file (within last 5 seconds)
        // This prevents overwriting user's in-progress edits with external file changes
        const lastChangeTime = window.lastEditorChange || 0;
        const timeSinceLastEdit = Date.now() - lastChangeTime;
        if (activeTabRef.current === tab.path && timeSinceLastEdit < 5000) {
          console.log(
            `⏭️ Skipping ${tab.path} - user actively editing (${Math.round(
              timeSinceLastEdit / 1000,
            )}s ago)`,
          );
          continue;
        }

        try {
          const { readTextFile } = await tauriImport("@tauri-apps/api/fs");

          // Read the current file content from disk
          const diskContent = await readTextFile(tab.path);

          // Check if content differs from what we have in memory
          const currentContent = fileContentsRef.current[tab.path];
          const originalContent =
            originalContentsRef.current[tab.path]?.content;

          // To be considered an external change, the disk content must be different from
          // BOTH the current in-memory content AND the last saved original content.
          // This prevents the watcher from overwriting unsaved user edits.
          if (
            diskContent !== currentContent &&
            diskContent !== originalContent
          ) {
            console.log(`📝 File changed externally: ${tab.path}`);
            console.log(
              `   Memory: ${currentContent?.length || 0} chars, Disk: ${
                diskContent.length
              } chars`,
            );
            console.log(
              `   First 100 chars of disk: ${diskContent.substring(0, 100)}`,
            );
            console.log(
              `   First 100 chars of memory: ${
                currentContent?.substring(0, 100) || "undefined"
              }`,
            );

            // Update file contents cache
            setFileContents((prev) => ({
              ...prev,
              [tab.path]: diskContent,
            }));

            // Update ref immediately to prevent false change detection in next poll
            fileContentsRef.current = {
              ...fileContentsRef.current,
              [tab.path]: diskContent,
            };

            // Update original content for diff tracking
            const newOriginal = {
              content: diskContent,
              timestamp: Date.now(),
              saved: true,
            };
            setOriginalContents((prev) => ({
              ...prev,
              [tab.path]: newOriginal,
            }));
            originalContentsRef.current = {
              ...originalContentsRef.current,
              [tab.path]: newOriginal,
            };

            // If this is the active tab, update the editor
            if (activeTabRef.current === tab.path) {
              console.log(`✅ Updating editor for active tab: ${tab.path}`);
              setState((prevState) => ({
                ...prevState,
                code: diskContent.split("\n"),
              }));
            }
          }
        } catch (err) {
          // Silently skip errors - file might be deleted or temporarily inaccessible
          // Only log if it's not a "file not found" error
          if (!(err instanceof Error && err.message.includes("No such file"))) {
            console.error(`Error checking file ${tab.path}:`, err);
          }
        }
      }
    };

    // Check every 1 second for more responsive updates
    const intervalId = setInterval(checkFileChanges, 1000);
    fileWatcherIntervalRef.current = intervalId;

    // Initial check
    checkFileChanges();

    return () => {
      console.log("🛑 Stopping file watcher");
      clearInterval(intervalId);
      fileWatcherIntervalRef.current = null;
    };
  }, [openTabs]);

  /* Save tabs when they change */
  useEffect(() => {
    if (openTabs.length > 0) {
      // Only save regular tabs, not diff tabs (diff tabs are session-only)
      // Use path prefix as the canonical check - diff:// paths are always diff tabs
      const regularTabs = openTabs.filter(
        (t) => !isSessionOnlyTabPath(t.path),
      );

      // If no regular tabs to save, skip persistence entirely
      if (regularTabs.length === 0) {
        clearOpenTabsState(isTauri() ? getWindowId() : undefined);
        return;
      }

      // Don't save a session-only tab (diff/release notes) as active
      const isSessionOnlyActiveTab = isSessionOnlyTabPath(activeTab);
      const activeToSave = isSessionOnlyActiveTab
        ? regularTabs[regularTabs.length - 1].path
        : activeTab;
      const tabsToPersist = regularTabs.map((tab) => ({
        name: tab.name || tab.path.split("/").pop() || tab.path,
        path: tab.path,
        type: tab.type || "code",
        isDiff: tab.isDiff,
      }));
      saveOpenTabs(tabsToPersist, activeToSave, isTauri() ? getWindowId() : undefined);
    }
  }, [openTabs, activeTab]);

  /* Restore file handles and contents on mount */
  useEffect(() => {
    let isRestoreCancelled = false;

    const restoreSession = async () => {
      const restoreVersion = workspaceChangeVersionRef.current;
      const shouldSkipRestore = () =>
        isRestoreCancelled ||
        restoreVersion !== workspaceChangeVersionRef.current;

      // Filter out session-only tabs - they are session-only and shouldn't be restored
      const regularTabs = persistedData.openTabs.filter(
        (tab) => !isSessionOnlyTabPath(tab.path),
      );

      if (shouldSkipRestore()) {
        setIsRestoringFiles(false);
        return;
      }

      if (regularTabs.length === 0) {
        setIsRestoringFiles(false);
        return;
      }

      console.log(
        "🔄 Restoring",
        regularTabs.length,
        "tabs (filtered out diff tabs)...",
      );

      try {
        // Handle Tauri vs Web differently
        if (isTauri()) {
          console.log("🖥️ Tauri mode - restoring files from paths");

          const restoredContents: Record<string, string> = {};
          const restoredHandles: Record<string, any> = {};
          const restoredOriginals: Record<string, any> = {}; // Track original contents for diff detection
          const updatedTabs: AppTab[] = [];
          const failedTabs: AppTab[] = [];

          for (const tab of regularTabs) {
            if (shouldSkipRestore()) {
              return;
            }

            try {
              // For Tauri, the handle is just the file path
              const handle = { path: tab.path, isTauri: true };
              const isBinaryPreview = isBinaryPreviewFile(tab.name);
              const previewUrl = isBinaryPreview
                ? await getTauriPreviewUrl(tab.path)
                : null;

              let content;
              if (isBinaryPreview) {
                content = "";
              } else {
                const { readTextFile } = await tauriImport(
                  "@tauri-apps/api/fs",
                );
                content = await readTextFile(tab.path);
              }

              restoredContents[tab.path] = isBinaryPreview ? "" : (content ?? "");
              restoredHandles[tab.path] = handle;

              // Store original content for diff detection (VS Code style) - including empty files
              if (!isBinaryPreview && content !== null && content !== undefined) {
                restoredOriginals[tab.path] = {
                  content: content,
                  timestamp: Date.now(),
                  saved: true,
                };
                console.log(
                  "[DIFF-DEBUG] 🔵 Stored original for restored file:",
                  tab.path,
                );
              }

              const updatedTab = {
                ...tab,
                handle,
                isImage: isImageFile(tab.name),
                previewUrl,
                blobUrl: toBlobObjectUrl(previewUrl),
                imageUrl: isImageFile(tab.name) ? previewUrl : null,
                content: isBinaryPreview ? null : content,
              };

              updatedTabs.push(updatedTab);

              console.log("✅ Restored Tauri file:", tab.path);

              // If this is the active tab, set it in the editor
              if (tab.path === persistedData.activeTab) {
                if (shouldSkipRestore()) {
                  return;
                }

                if (!isBinaryPreview && content !== null && content !== undefined) {
                  setState((prev) => ({
                    ...prev,
                    code: content.split("\n"),
                  }));
                }
                setCurrentFile(updatedTab);
                setActiveTab(tab.path);
              }
            } catch (err) {
              console.error("❌ Error restoring Tauri file:", tab.path, err);
              failedTabs.push(tab);
            }
          }

          if (shouldSkipRestore()) {
            return;
          }

          setFileContents(restoredContents);
          setFileHandles(restoredHandles);
          setOriginalContents(restoredOriginals); // Set original contents for diff detection
          originalContentsRef.current = restoredOriginals; // Sync ref immediately
          console.log(
            "[DIFF-DEBUG] ✅ Set originalContents for",
            Object.keys(restoredOriginals).length,
            "restored files",
          );

          // Show only successfully restored tabs
          const allTabs = [...updatedTabs];
          if (allTabs.length > 0) {
            setOpenTabs(allTabs);
            console.log(
              `✅ Restored ${updatedTabs.length}/${allTabs.length} Tauri files`,
            );
          }

          setIsRestoringFiles(false);
          return;
        }

        // Web mode - existing logic
        let directoryHandle = await loadDirectoryHandle();

        if (shouldSkipRestore()) {
          return;
        }

        // If no directory, wait a bit and retry (FileExplorer might be loading it)
        if (!directoryHandle) {
          console.log("⏳ Waiting for directory handle...");
          await new Promise((resolve) => setTimeout(resolve, 1000));
          directoryHandle = await loadDirectoryHandle();

          if (shouldSkipRestore()) {
            return;
          }
        }

        if (!directoryHandle) {
          console.warn("No directory handle - can't restore files");
          // Show tabs anyway so user can see them (but only regular tabs, not diffs)
          setOpenTabs(regularTabs);
          setActiveTab(persistedData.activeTab);
          setIsRestoringFiles(false);
          return;
        }

        console.log(
          "🌐 Web mode - directory handle loaded:",
          directoryHandle.name,
        );

        // Verify permission
        let permission = await directoryHandle.queryPermission({
          mode: "readwrite",
        });
        if (shouldSkipRestore()) {
          return;
        }
        if (permission !== "granted") {
          permission = await directoryHandle.requestPermission({
            mode: "readwrite",
          });
          if (shouldSkipRestore()) {
            return;
          }
          if (permission !== "granted") {
            console.warn("Permission denied for directory");
            setOpenTabs(regularTabs);
            setActiveTab(persistedData.activeTab);
            setIsRestoringFiles(false);
            return;
          }
        }

        // Load saved file handles (only for open tabs)
        const savedHandles = await loadAllFileHandles();
        console.log(
          "📂 Found",
          Object.keys(savedHandles).length,
          "saved handles",
        );

        const restoredContents: Record<string, string> = {};
        const restoredHandles: Record<string, any> = {};
        const restoredOriginals: Record<string, any> = {}; // Track original contents for diff detection
        const updatedTabs: AppTab[] = [];
        const failedTabs: AppTab[] = [];

        // Helper function to get file handle from directory
        const getFileHandleFromPath = async (rootHandle: any, filePath: string) => {
          const parts = filePath.split("/");
          let currentHandle = rootHandle;

          try {
            // Navigate through folders
            for (let i = 0; i < parts.length - 1; i++) {
              currentHandle = await currentHandle.getDirectoryHandle(parts[i]);
            }

            // Get the file handle
            const fileName = parts[parts.length - 1];
            return await currentHandle.getFileHandle(fileName);
          } catch (err) {
            console.error("Failed to get handle for:", filePath, err);
            throw err;
          }
        };

        for (const tab of regularTabs) {
          if (shouldSkipRestore()) {
            return;
          }

          try {
            let handle = savedHandles[tab.path];
            const isBinaryPreview = isBinaryPreviewFile(tab.name);

            // If no saved handle, get it from directory (fallback)
            if (!handle) {
              console.log(
                "⚠️ No saved handle for",
                tab.path,
                "- getting from directory",
              );
              handle = await getFileHandleFromPath(directoryHandle, tab.path);
              // Save it for next time
              await saveFileHandle(tab.path, handle);
              if (shouldSkipRestore()) {
                return;
              }
            }

            // Verify handle is still valid
            try {
              await handle.getFile();
            } catch (err) {
              console.log("⚠️ Handle invalid, re-fetching:", tab.path);
              handle = await getFileHandleFromPath(directoryHandle, tab.path);
              await saveFileHandle(tab.path, handle);
              if (shouldSkipRestore()) {
                return;
              }
            }

            // Request permission
            const permission = await handle.queryPermission({ mode: "read" });
            if (permission !== "granted") {
              const newPermission = await handle.requestPermission({
                mode: "read",
              });
              if (shouldSkipRestore()) {
                return;
              }
              if (newPermission !== "granted") {
                console.warn("Permission denied for:", tab.path);
                failedTabs.push(tab);
                continue;
              }
            }

            // Read file content (skip for images)
            const fileData = await handle.getFile();
            if (shouldSkipRestore()) {
              return;
            }
            let content;
            let previewUrl: string | null = null;
            let blobUrl: string | null = null;

            if (isBinaryPreview) {
              blobUrl = URL.createObjectURL(fileData);
              registerBlobUrl(blobUrl);
              previewUrl = blobUrl;
              content = "";
            } else {
              content = await fileData.text();
            }

            restoredContents[tab.path] = isBinaryPreview ? "" : (content ?? "");
            restoredHandles[tab.path] = handle;

            // Store original content for diff detection (VS Code style) - including empty files
            if (!isBinaryPreview && content !== null && content !== undefined) {
              restoredOriginals[tab.path] = {
                content: content,
                timestamp: Date.now(),
                saved: true,
              };
              console.log(
                "[DIFF-DEBUG] 🔵 Stored original for restored file:",
                tab.path,
              );
            }

            const updatedTab = {
              ...tab,
              handle,
              isImage: isImageFile(tab.name),
              previewUrl,
              blobUrl,
              imageUrl: isImageFile(tab.name) ? previewUrl : null,
              content: isBinaryPreview ? null : content,
            };

            updatedTabs.push(updatedTab);

            console.log("Restored file:", tab.path);

            // If this is the active tab, set it in the editor
            if (tab.path === persistedData.activeTab) {
              if (shouldSkipRestore()) {
                return;
              }

              if (!isBinaryPreview && content !== null && content !== undefined) {
                setState((prev) => ({
                  ...prev,
                  code: content.split("\n"),
                }));
              }
              setCurrentFile(updatedTab);
              setActiveTab(tab.path);
            }
          } catch (err) {
            console.error("Error restoring file:", tab.path, err);
            failedTabs.push(tab);
          }
        }

        if (shouldSkipRestore()) {
          return;
        }

        setFileContents(restoredContents);
        setFileHandles(restoredHandles);
        setOriginalContents(restoredOriginals); // Set original contents for diff detection
        originalContentsRef.current = restoredOriginals; // Sync ref immediately
        console.log(
          "[DIFF-DEBUG] ✅ Set originalContents for",
          Object.keys(restoredOriginals).length,
          "restored files (Web mode)",
        );

        // Show all tabs (including failed ones - they can be re-opened)
        const allTabs = [...updatedTabs, ...failedTabs];
        if (allTabs.length > 0) {
          setOpenTabs(allTabs);
          console.log(`Restored ${updatedTabs.length}/${allTabs.length} files`);

          if (persistedData.activeTab && !activeTab) {
            setActiveTab(persistedData.activeTab);
          }
        }
      } catch (err) {
        console.error("Error restoring session:", err);
        if (err instanceof Error) {
          console.error("Error stack:", err.stack);
        }
        // Still show tabs so user can manually reopen them (but only regular tabs, not diffs)
        if (!shouldSkipRestore()) {
          setOpenTabs(regularTabs);
          setActiveTab(persistedData.activeTab);
        }
      } finally {
        console.log(
          "✅ Restoration complete, setting isRestoringFiles to false",
        );
        setIsRestoringFiles(false);
        // Clear safety timer since restoration completed successfully
        clearTimeout(safetyTimer);
      }
    };

    // Small delay to let FileExplorer restore the folder first
    const timer = setTimeout(restoreSession, 500);
    // Safety net: if restoration hangs (e.g. IndexedDB/permission await never resolves),
    // unblock the loading screen after 10 seconds.
    const safetyTimer = setTimeout(() => {
      if (!isRestoreCancelled) {
        console.warn("[restore] Safety timeout reached – forcing isRestoringFiles=false");
        isRestoreCancelled = true;
        setIsRestoringFiles(false);
      }
    }, 10_000);
    return () => {
      isRestoreCancelled = true;
      clearTimeout(timer);
      clearTimeout(safetyTimer);
    };
    // Intentionally run once on mount to restore persisted session state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // NOTE: Diff restoration on app load has been disabled.
  // Diffs are now cleared on app load and only kept for the current session's latest output.

  const onSelectLanguage = (language: any) => {
    setState((prevState) => ({ ...prevState, language: language }));
  };

  // ─── Split editor ─────────────────────────────────────────────────────────

  const switchRightPaneTab = (path: string) => {
    const tab = rightPaneTabsRef.current.find((t) => t.path === path);
    if (!tab) return;
    rightPaneIsSwitchingRef.current = true;
    setRightPaneActiveTab(path);
    setRightPaneCurrentFile(tab);
    const content = fileContentsRef.current[path] || "";
    const lang = detectLanguageFromFilename(
      isReleaseNotesTabPath(tab.path) ? tab.path : tab.name,
    );
    setRightPaneState({ code: content.split("\n"), language: lang, diffs: [] });
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const closeSplitView = () => {
    setIsSplitView(false);
    setRightPaneTabs([]);
    setRightPaneActiveTab(null);
    setRightPaneCurrentFile(null);
    setFocusedPane("left");
  };

  const closeRightPaneTab = (path: string) => {
    const newTabs = rightPaneTabsRef.current.filter((t) => t.path !== path);
    setRightPaneTabs(newTabs);
    rightPaneTabsRef.current = newTabs;
    if (rightPaneActiveTab === path) {
      if (newTabs.length > 0) {
        switchRightPaneTab(newTabs[newTabs.length - 1].path);
      } else {
        closeSplitView();
      }
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const openSplitView = () => {
    if (isSplitView) return;
    if (!currentFile || !activeTab || activeTab.startsWith("diff://")) return;
    rightPaneIsSwitchingRef.current = true;
    const content = fileContentsRef.current[activeTab] || "";
    const initialTabs = [currentFile];
    setRightPaneTabs(initialTabs);
    rightPaneTabsRef.current = initialTabs;
    setRightPaneActiveTab(activeTab);
    setRightPaneCurrentFile(currentFile);
    setRightPaneState({
      code: content.split("\n"),
      language: state.language,
      diffs: [],
    });
    setIsSplitView(true);
    setFocusedPane("right");
  };

  const openFileInRightPane = async (file: any, options?: OpenFileOptions) => {
    const { name, path, content, handle } = file;
    const fileType = getFileType(name);
    const isCodeFile = fileType === "code";
    const preferMarkdownPreview = Boolean(options?.preferMarkdownPreview);

    // Load content if not already cached
    let fileContent = fileContentsRef.current[path];
    if (fileContent === undefined) {
      if (handle?.isTauri) {
        if (isCodeFile) {
          const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
          fileContent = await readTextFile(handle.path);
        } else {
          fileContent = "";
        }
      } else if (isCodeFile && content !== undefined) {
        fileContent = content;
      } else {
        fileContent = "";
      }
      const newContents = { ...fileContentsRef.current, [path]: fileContent };
      fileContentsRef.current = newContents;
      setFileContents(newContents);
      if (handle && !handle.isTauri) {
        setFileHandles((prev) => ({ ...prev, [path]: handle }));
      }
    }

    const tab = {
      ...file,
      name,
      path,
      handle,
      type: fileType,
      isImage: isImageFile(name),
      content: isCodeFile ? fileContent : null,
      previewUrl: isCodeFile ? file.previewUrl ?? null : (file.previewUrl ?? null),
      blobUrl: toBlobObjectUrl(file.blobUrl) ?? toBlobObjectUrl(file.previewUrl),
      imageUrl:
        isCodeFile || !isImageFile(name)
          ? file.imageUrl ?? null
          : (file.previewUrl ?? file.imageUrl ?? null),
      preferMarkdownPreview,
    };
    const existing = rightPaneTabsRef.current.find((t) => t.path === path);
    if (!existing) {
      const newTabs = [...rightPaneTabsRef.current, tab];
      setRightPaneTabs(newTabs);
      rightPaneTabsRef.current = newTabs;
    }
    rightPaneIsSwitchingRef.current = true;
    setRightPaneActiveTab(path);
    setRightPaneCurrentFile(tab);
    const lang = detectLanguageFromFilename(name);
    setRightPaneState({
      code:
        fileType === "code" ? (fileContent || "").split("\n") : [""],
      language: lang,
      diffs: [],
    });
  };

  const onRightPaneCodeChange = (
    _editor: any,
    data: any,
    newCode: string,
  ) => {
    const isUserEdit =
      data?.isUserInput !== false && !rightPaneIsSwitchingRef.current;
    if (!isUserEdit) {
      if (rightPaneIsSwitchingRef.current) {
        rightPaneIsSwitchingRef.current = false;
      }
      setRightPaneState((prev) => ({ ...prev, code: newCode.split("\n") }));
      return;
    }
    const newCodeLines = newCode.split("\n");
    setRightPaneState((prev) => ({ ...prev, code: newCodeLines }));
    if (rightPaneActiveTab) {
      const newContents = {
        ...fileContentsRef.current,
        [rightPaneActiveTab]: newCode,
      };
      fileContentsRef.current = newContents;
      setFileContents(newContents);
      setDirtyByPath((prev) =>
        updateDirtyByPathForContent(
          prev,
          rightPaneActiveTab,
          newCode,
          originalContentsRef.current,
        ),
      );
      // Sync to left pane editor if it shows the same file
      if (activeTabRef.current === rightPaneActiveTab) {
        setState((prev) => ({ ...prev, code: newCodeLines }));
      }
    }
  };

  const getSplitRatioBounds = useCallback((): SplitRatioBounds | null => {
    const container = splitContainerRef.current;
    if (!container) {
      return null;
    }

    const rect = container.getBoundingClientRect();
    const dividerWidth =
      Number.parseFloat(
        window
          .getComputedStyle(container)
          .getPropertyValue("--split-divider-width"),
      ) || 6;
    const availableWidth = rect.width - dividerWidth;

    if (availableWidth <= 0) {
      return null;
    }

    // Keep panes usable, but do not block dragging entirely on narrower
    // layouts where sidebar/chat reduce the available editor width.
    const minPaneWidth = Math.max(120, Math.min(220, availableWidth * 0.2));

    const minRatio = minPaneWidth / availableWidth;
    const maxRatio = 1 - minRatio;
    return { rect, dividerWidth, availableWidth, minRatio, maxRatio };
  }, []);

  const updateSplitRatioFromClientX = useCallback(
    (clientX: number, boundsOverride: SplitRatioBounds | null = null) => {
      const bounds =
        boundsOverride ?? splitDragBoundsRef.current ?? getSplitRatioBounds();
      if (!bounds) {
        return;
      }

      const { rect, dividerWidth, availableWidth, minRatio, maxRatio } = bounds;
      const nextRatio =
        (clientX - rect.left - dividerWidth / 2) / availableWidth;

      pendingSplitRatioRef.current = Math.max(minRatio, Math.min(maxRatio, nextRatio));
      if (splitRatioFrameRef.current !== null) {
        return;
      }

      splitRatioFrameRef.current = window.requestAnimationFrame(() => {
        splitRatioFrameRef.current = null;
        const pendingRatio = pendingSplitRatioRef.current;
        if (pendingRatio === null) {
          return;
        }

        // Ignore tiny ratio jitter from pointer/matrix rounding.
        if (Math.abs(pendingRatio - splitRatioRef.current) < 0.001) {
          return;
        }

        setSplitRatio(pendingRatio);
      });
    },
    [getSplitRatioBounds],
  );

  const handleSplitDividerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const bounds = getSplitRatioBounds();
      if (!bounds) {
        return;
      }

      const { minRatio, maxRatio } = bounds;
      const keyboardStep = e.shiftKey ? 0.1 : 0.02;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSplitRatio((prev) => Math.max(minRatio, prev - keyboardStep));
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        setSplitRatio((prev) => Math.min(maxRatio, prev + keyboardStep));
        return;
      }

      if (e.key === "Home") {
        e.preventDefault();
        setSplitRatio(minRatio);
        return;
      }

      if (e.key === "End") {
        e.preventDefault();
        setSplitRatio(maxRatio);
      }
    },
    [getSplitRatioBounds],
  );

  const handleSplitDividerPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const divider = e.currentTarget;
    const { pointerId } = e;
    const previousBodyCursor = document.body.style.cursor;
    const previousBodyUserSelect = document.body.style.userSelect;

    activeSplitDragCleanupRef.current?.();

    if (typeof divider.focus === "function") {
      divider.focus();
    }

    const dragBounds = getSplitRatioBounds();
    if (!dragBounds) {
      return;
    }

    splitDragBoundsRef.current = dragBounds;
    updateSplitRatioFromClientX(e.clientX, dragBounds);
    document.body.classList.add("split-resizing");

    if (typeof divider.setPointerCapture === "function") {
      divider.setPointerCapture(pointerId);
    }

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) {
        return;
      }

      moveEvent.preventDefault();
      updateSplitRatioFromClientX(moveEvent.clientX);
    };

    const cleanupPointerDrag = (moveEvent?: PointerEvent) => {
      if (moveEvent && moveEvent.pointerId !== pointerId) {
        return;
      }

      divider.removeEventListener("pointermove", handlePointerMove);
      divider.removeEventListener("pointerup", cleanupPointerDrag);
      divider.removeEventListener("pointercancel", cleanupPointerDrag);

      if (typeof divider.releasePointerCapture === "function") {
        divider.releasePointerCapture(pointerId);
      }

      if (activeSplitDragCleanupRef.current === cleanupPointerDrag) {
        activeSplitDragCleanupRef.current = null;
      }

      splitDragBoundsRef.current = null;

      document.body.classList.remove("split-resizing");
      document.body.style.cursor = previousBodyCursor;
      document.body.style.userSelect = previousBodyUserSelect;
    };

    divider.addEventListener("pointermove", handlePointerMove);
    divider.addEventListener("pointerup", cleanupPointerDrag);
    divider.addEventListener("pointercancel", cleanupPointerDrag);
    activeSplitDragCleanupRef.current = cleanupPointerDrag;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  useEffect(() => () => {
    activeSplitDragCleanupRef.current?.();
    document.body.classList.remove("split-resizing");
    if (splitRatioFrameRef.current !== null) {
      window.cancelAnimationFrame(splitRatioFrameRef.current);
      splitRatioFrameRef.current = null;
    }
  }, []);

  useLayoutEffect(() => {
    if (!isSplitView) {
      return undefined;
    }

    const updateSplitBounds = () => {
      const bounds = getSplitRatioBounds();
      if (!bounds) {
        return;
      }

      const nextBounds = {
        minRatio: bounds.minRatio,
        maxRatio: bounds.maxRatio,
      };

      if (activeSplitDragCleanupRef.current) {
        splitDragBoundsRef.current = bounds;
      }

      setSplitRatioAccessibilityBounds((prev) => {
        if (
          prev.minRatio === nextBounds.minRatio &&
          prev.maxRatio === nextBounds.maxRatio
        ) {
          return prev;
        }

        return nextBounds;
      });

      setSplitRatio((prev) =>
        Math.max(nextBounds.minRatio, Math.min(nextBounds.maxRatio, prev)),
      );
    };

    updateSplitBounds();

    const container = splitContainerRef.current;
    if (!container || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateSplitBounds);

      return () => {
        splitDragBoundsRef.current = null;
        window.removeEventListener("resize", updateSplitBounds);
      };
    }

    const resizeObserver = new ResizeObserver(() => {
      updateSplitBounds();
    });

    resizeObserver.observe(container);
    window.addEventListener("resize", updateSplitBounds);

    return () => {
      splitDragBoundsRef.current = null;
      resizeObserver.disconnect();
      window.removeEventListener("resize", updateSplitBounds);
    };
  }, [getSplitRatioBounds, isSplitView]);

  // ─── End split editor ─────────────────────────────────────────────────────

  const openFile = async (file: any, options?: OpenFileOptions) => {
    const { name, path, content, handle } = file;
    const preferMarkdownPreview = Boolean(options?.preferMarkdownPreview);

    // Route to right pane when it is the focused pane
    if (isSplitViewRef.current && focusedPaneRef.current === "right") {
      await openFileInRightPane(file, options);
      return;
    }

    if (!path) {
      console.error("❌ CRITICAL: File path is undefined!");
      alert("Error: File path is undefined. Cannot open file.");
      return;
    }

    // Check if tab is already open
    const existingTab = openTabsRef.current.find((tab) => tab.path === path);

    // If file is already open, switch to it
    if (existingTab) {
      const incomingBlobUrl =
        toBlobObjectUrl(file.blobUrl) ?? toBlobObjectUrl(file.previewUrl);
      const existingBlobUrl = toBlobObjectUrl(existingTab.blobUrl);

      // If tab exists but has no content (undefined/null, not empty string), reload it
      if (fileContentsRef.current[path] === undefined && handle) {
        try {
          const fileType = getFileType(name);
          const isCodeFile = fileType === "code";
          let fileContent = "";
          let previewUrl: string | null = null;

          // Tauri mode
          if (handle.isTauri) {
            if (isCodeFile) {
              const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
              fileContent = await readTextFile(handle.path);
            } else {
              previewUrl = await getTauriPreviewUrl(handle.path);
            }
          } else {
            // Web mode
            const permission = await handle.queryPermission({ mode: "read" });

            if (permission !== "granted") {
              const newPermission = await handle.requestPermission({
                mode: "read",
              });

              if (newPermission !== "granted") {
                alert("Permission denied to read file");
                return;
              }
            }

            const fileData = await handle.getFile();

            if (!isCodeFile) {
              if (incomingBlobUrl) {
                previewUrl = incomingBlobUrl;
              } else {
                const blobUrl = URL.createObjectURL(fileData);
                registerBlobUrl(blobUrl);
                previewUrl = blobUrl;
              }
            } else {
              fileContent = await fileData.text();
            }

            // Save handle
            await saveFileHandle(path, handle);
          }

          // Build preview-URL patch so web blob URLs are always fresh on the tab.
          const binaryUrlPatch =
            !isCodeFile && previewUrl
              ? {
                content: null,
                previewUrl,
                blobUrl: toBlobObjectUrl(previewUrl),
                isImage: isImageFile(name),
                imageUrl: isImageFile(name) ? previewUrl : (existingTab.imageUrl ?? null),
              }
              : {};

          const nextBlobUrl =
            !isCodeFile && !handle.isTauri ? toBlobObjectUrl(previewUrl) : null;

          if (existingBlobUrl && existingBlobUrl !== nextBlobUrl) {
            revokeBlobUrl(existingBlobUrl);
          }

          if ((isCodeFile || handle.isTauri) && incomingBlobUrl) {
            revokeBlobUrl(incomingBlobUrl);
          }

          // Update the tab with the handle
          const updatedTabs = openTabsRef.current.map((tab) =>
            tab.path === path
              ? {
                  ...tab,
                  handle,
                  ...binaryUrlPatch,
                  preferMarkdownPreview,
                }
              : tab,
          );
          openTabsRef.current = updatedTabs;
          setOpenTabs(updatedTabs);

          setFileHandles((prev) => ({ ...prev, [path]: handle }));

          const nextContents: Record<string, string> = {
            ...fileContentsRef.current,
            [path]: isCodeFile ? fileContent : "",
          };
          fileContentsRef.current = nextContents;
          setFileContents((prev) => {
            console.log(`🔄 Reloading tab content for ${path}`);
            return { ...prev, [path]: nextContents[path] };
          });

          // Store original content (including empty files)
          if (isCodeFile) {
            const newOriginal = {
              content: fileContent,
              timestamp: Date.now(),
              saved: true,
            };
            setOriginalContents((prev) => ({
              ...prev,
              [path]: newOriginal,
            }));
            originalContentsRef.current = {
              ...originalContentsRef.current,
              [path]: newOriginal,
            };
          }

          const updatedTab = {
            ...existingTab,
            handle,
            type: fileType,
            ...binaryUrlPatch,
            preferMarkdownPreview,
          };

          activeTabRef.current = path;
          currentFileRef.current = updatedTab;
          isSwitchingTabRef.current = true;
          setCurrentFile(updatedTab);
          setActiveTab(path);

          // Auto-detect language from filename
          const detectedLanguage = detectLanguageFromFilename(name);
          setState((prevState) => ({
            ...prevState,
            language: detectedLanguage,
          }));

          if (isCodeFile) {
            setState((prevState) => ({
              ...prevState,
              code: fileContent.split("\n"),
            }));
          }

          return;
        } catch (err) {
          console.error("❌ Error reloading file:", err);
          alert(
            `Error loading file: ${
              getErrorMessage(err) || "Unknown error"
            }`,
          );
          return;
        }
      }

      // Tab exists with content - just switch to it
      console.log(`🔄 Switching to existing tab: ${path}`);
      console.log(`📝 Content exists for path: ${!!fileContents[path]}`);

      // If caller supplied a fresh blob URL for an already-open tab, release it.
      if (incomingBlobUrl && incomingBlobUrl !== existingTab.blobUrl) {
        revokeBlobUrl(incomingBlobUrl);
      }

      // CRITICAL DEBUG: Show what content is actually stored for this path
      if (fileContentsRef.current[path]) {
        const storedContent = fileContentsRef.current[path];
        console.log(`🔍 CONTENT CHECK for ${path}:`);
        console.log(`   Length: ${storedContent.length} chars`);
        console.log(`   First 100 chars: ${storedContent.substring(0, 100)}`);
        console.log(
          `   Last 100 chars: ${storedContent.substring(
            storedContent.length - 100,
          )}`,
        );
        console.log(
          `   Content hash: ${storedContent.length}-${storedContent.charCodeAt(
            0,
          )}-${storedContent.charCodeAt(storedContent.length - 1)}`,
        );
      }

      const existingFileType = getFileType(name);
      const nextCurrentFile =
        existingFileType === "code"
          ? { ...existingTab, preferMarkdownPreview }
          : { ...existingTab, content: null, preferMarkdownPreview };
      activeTabRef.current = path;
      currentFileRef.current = nextCurrentFile;
      isSwitchingTabRef.current = true;
      setCurrentFile(nextCurrentFile);
      setActiveTab(path);

      // Auto-detect language from filename
      const detectedLanguage = detectLanguageFromFilename(name);

      if (fileContentsRef.current[path] !== undefined) {
        const fileType = getFileType(name);
        if (fileType === "code") {
          console.log(
            `✅ Loading content for ${path}, length: ${fileContentsRef.current[path].length}`,
          );
          setState((prevState) => ({
            ...prevState,
            language: detectedLanguage,
            code: fileContentsRef.current[path].split("\n"),
          }));
        } else {
          setState((prevState) => ({
            ...prevState,
            language: detectedLanguage,
          }));
        }
      } else {
        console.warn(`⚠️ No content found for ${path}`);
        setState((prevState) => ({ ...prevState, language: detectedLanguage }));
      }
      return;
    }

    // Creating new tab
    const fileType = getFileType(name);
    const isCodeFile = fileType === "code";

    // Use provided content or fetch it
    let fileContent = isCodeFile && typeof content === "string" ? content : "";
    let previewUrl: string | null =
      !isCodeFile && typeof file.previewUrl === "string"
        ? file.previewUrl
        : !isCodeFile && typeof content === "string"
          ? content
          : null;

    if (!fileContent && isCodeFile) {
      if (handle && handle.isTauri) {
        const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
        fileContent = await readTextFile(handle.path);
      } else {
        fileContent = await fetchFileContent(path);
      }
    }

    if (!isCodeFile && !previewUrl && handle?.isTauri) {
      previewUrl = await getTauriPreviewUrl(handle.path);
    }

    if (!isCodeFile && !previewUrl && handle && !handle.isTauri) {
      const fileData = handle instanceof File ? handle : await handle.getFile();
      const blobUrl = URL.createObjectURL(fileData);
      registerBlobUrl(blobUrl);
      previewUrl = blobUrl;
    }

    // Save file handle to IndexedDB for web persistence
    if (handle && !handle.isTauri) {
      await saveFileHandle(path, handle);
      setFileHandles((prev) => ({ ...prev, [path]: handle }));
    }

    // Track file open event
    trackFileOpen({ name, path, content: isCodeFile ? fileContent : "" });

    // Store original content with timestamp (including empty files)
    if (isCodeFile) {
      // Session-only diffs: Always use the current file content as the original baseline
      const newOriginal = {
        content: fileContent,
        timestamp: Date.now(),
        saved: true,
      };
      setOriginalContents((prev) => ({
        ...prev,
        [path]: newOriginal,
      }));
      originalContentsRef.current = {
        ...originalContentsRef.current,
        [path]: newOriginal,
      };
    }

    // Parse file with knowledge graph (async, don't block) - only for non-empty string files
    if (
      typeof fileContent === "string" &&
      fileContent.length > 0 &&
      fileType === "code"
    ) {
      parseFile(path, fileContent)
        .then((result) => {
          if (result?.success) {
            console.log("📊 Knowledge graph parsed:", path);
          }
        })
        .catch((err) => {
          console.error("Knowledge graph parse error:", err);
        });
    }

    // Add to open tabs — spread all file fields so preview URLs (previewUrl,
    // imageUrl, blobUrl, isImage, content) survive on the tab object and are
    // available to CodeEditor via currentFile.
    const newTab = {
      ...file,
      name,
      path,
      type: fileType,
      handle,
      isImage: isImageFile(name),
      content: isCodeFile ? fileContent : null,
      previewUrl: previewUrl ?? file.previewUrl ?? null,
      blobUrl: toBlobObjectUrl(file.blobUrl) ?? toBlobObjectUrl(previewUrl),
      imageUrl:
        isCodeFile || !isImageFile(name)
          ? file.imageUrl ?? null
          : (previewUrl ?? file.imageUrl ?? null),
      preferMarkdownPreview,
    };

    activeTabRef.current = path;
    currentFileRef.current = newTab;
    isSwitchingTabRef.current = true;
    const nextTabs = [...openTabsRef.current.filter((tab) => tab.path !== path), newTab];
    openTabsRef.current = nextTabs;
    setOpenTabs(nextTabs);
    setActiveTab(path);

    console.log(`📂 Opening new file: ${path}`);
    console.log(`   Content length: ${fileContent?.length || 0} chars`);
    console.log(
      `   First 50 chars: ${fileContent?.substring(0, 50) || "null"}...`,
    );

    const nextContents: Record<string, string> = {
      ...fileContentsRef.current,
      [path]: fileContent,
    };
    fileContentsRef.current = nextContents;
    setFileContents((prev) => {
      console.log(
        `   Previous fileContents keys: ${Object.keys(prev).join(", ")}`,
      );

      const newContents = { ...prev, [path]: nextContents[path] };
      console.log(
        `   Updated fileContents keys: ${Object.keys(newContents).join(", ")}`,
      );
      return newContents;
    });

    if (isCodeFile) {
      setState((prevState) => ({
        ...prevState,
        code: fileContent.split("\n"),
      }));
    }

    // Auto-detect language from filename
    const detectedLanguage = detectLanguageFromFilename(name);
    setState((prevState) => ({ ...prevState, language: detectedLanguage }));

    setCurrentFile(newTab);
  };

  // Open a diff tab to show file changes (read-only)
  const openDiffTab = useCallback(async (diffData: OpenDiffTabPayload) => {
    const {
      filePath,
      originalContent,
      modifiedContent,
      defaultContent,
      fileExisted,
      readOnly,
      source,
      session: providedSession,
      onAccept,
      onReject,
    } = diffData;

    const rawFilePath = typeof filePath === "string" ? filePath.trim() : "";
    const workspaceRoot = getClientWorkspaceRoot();

    if (!rawFilePath || !workspaceRoot) {
      console.warn("[DIFF-SOURCE] openDiffTab skipped: missing filePath or workspaceRoot", {
        filePath,
        workspaceRoot,
      });
      return;
    }

    const normalizedWorkspaceRoot = workspaceRoot.replace(/[/\\]+$/, "");
    const isAbsolutePath =
      rawFilePath.startsWith("/") ||
      /^[A-Za-z]:[\\/]/.test(rawFilePath) ||
      rawFilePath.startsWith("\\\\");

    const resolvedFilePath = isAbsolutePath
      ? rawFilePath
      : `${normalizedWorkspaceRoot}/${rawFilePath.replace(/^[/\\]+/, "")}`;

    const resolvedGuard = recentResolvedDiffRef.current[resolvedFilePath];
    if (resolvedGuard) {
      const now = Date.now();
      if (resolvedGuard.until <= now) {
        const next = { ...recentResolvedDiffRef.current };
        delete next[resolvedFilePath];
        recentResolvedDiffRef.current = next;
      } else {
        const incomingOriginal =
          typeof originalContent === "string" ? originalContent : undefined;
        const incomingModified =
          typeof modifiedContent === "string" ? modifiedContent : undefined;

        // During the immediate post-resolve window, payloads without explicit
        // original content are only stale reopen noise when they also don't
        // provide a meaningful new modified side.
        if (incomingOriginal === undefined) {
          const noMeaningfulDelta =
            incomingModified === undefined ||
            (typeof resolvedGuard.baselineContent === "string" &&
              incomingModified === resolvedGuard.baselineContent);

          if (noMeaningfulDelta) {
            console.log(`[DIFF-GUARD] Ignoring transient reopen without baseline for ${resolvedFilePath}`);
            return;
          }
        }

        const baselineMatch =
          typeof resolvedGuard.baselineContent === "string" &&
          incomingOriginal === resolvedGuard.baselineContent;

        // Drop stale duplicate reopen after keep/undo close when event payload
        // still references the just-resolved baseline but has no meaningful delta.
        if (
          baselineMatch &&
          (incomingModified === undefined || incomingModified === incomingOriginal)
        ) {
          console.log(`[DIFF-GUARD] Ignoring stale transient reopen for ${resolvedFilePath}`);
          return;
        }
      }
    }

    const workspacePrefix = `${normalizedWorkspaceRoot}/`;
    if (
      resolvedFilePath !== normalizedWorkspaceRoot &&
      !resolvedFilePath.startsWith(workspacePrefix)
    ) {
      console.warn("[DIFF-SOURCE] openDiffTab skipped: path outside workspace", {
        filePath,
        resolvedFilePath,
        workspaceRoot: normalizedWorkspaceRoot,
      });
      return;
    }

    const readOriginalFromPath = async (): Promise<string | undefined> => {
      const openTab = openTabsRef.current.find((tab) => tab.path === resolvedFilePath);
      const handle = openTab?.handle;

      if (handle?.isTauri && typeof handle.path === "string") {
        try {
          const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
          return await readTextFile(handle.path);
        } catch (error) {
          console.warn("[DIFF-SOURCE] failed to read original from tauri handle", {
            resolvedFilePath,
            error,
          });
        }
      }

      if (handle && typeof handle.getFile === "function") {
        try {
          const file = await handle.getFile();
          return await file.text();
        } catch (error) {
          console.warn("[DIFF-SOURCE] failed to read original from browser handle", {
            resolvedFilePath,
            error,
          });
        }
      }

      if (isTauri()) {
        try {
          const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
          return await readTextFile(resolvedFilePath);
        } catch (error) {
          console.warn("[DIFF-SOURCE] failed to read original from resolved path", {
            resolvedFilePath,
            error,
          });
        }
      }

      try {
        const savedHandles = await loadAllFileHandles();
        const savedHandle = savedHandles?.[resolvedFilePath] || savedHandles?.[rawFilePath];
        if (savedHandle && typeof savedHandle.getFile === "function") {
          const file = await savedHandle.getFile();
          return await file.text();
        }
      } catch (error) {
        console.warn("[DIFF-SOURCE] failed to read original from saved handle", {
          resolvedFilePath,
          rawFilePath,
          error,
        });
      }

      return undefined;
    };

    // When the event payload already carries the pre-write original content
    // (e.g. from tauriTools emitFileWritten which captures it before the write),
    // use it directly. Reading from disk here would return the NEW content
    // because the file has already been overwritten by the time we get here.
    //
    // Read from disk in two cases:
    //   1. originalContent absent — the result is the pre-write baseline (existing behaviour).
    //   2. File was never opened as a tab — at this point disk has the post-write full file,
    //      which we use as latestModified so snippet payloads can be expanded to the full
    //      file content (mirroring the behaviour seen when the file IS open in the editor).
    const diskContent =
      !fileContentsRef.current[resolvedFilePath] || typeof originalContent !== "string"
        ? await readOriginalFromPath()
        : undefined;

    const pathOriginal = typeof originalContent === "string" ? undefined : diskContent;
    const baselineOriginal =
      typeof originalContent === "string"
        ? originalContent
        : typeof pathOriginal === "string"
          ? pathOriginal
          : originalContentsRef.current[resolvedFilePath]?.content;

    // When the file has never been opened as a tab and no defaultContent was supplied,
    // use the disk read (post-write = full modified file) as the latestModified fallback
    // so resolveDiffTabContents can expand snippet payloads to the full file.
    const latestModifiedFallback =
      !fileContentsRef.current[resolvedFilePath] && typeof defaultContent !== "string"
        ? diskContent
        : undefined;

    const { originalContent: normalizedOriginal, modifiedContent: normalizedModified } =
      resolveDiffTabContents({
        payloadOriginal: originalContent,
        payloadModified: modifiedContent,
        defaultContent,
        baselineOriginal,
        latestModified: fileContentsRef.current[resolvedFilePath] ?? latestModifiedFallback,
      });

    console.log("[DIFF-SOURCE] openDiffTab source selection", {
      filePath,
      resolvedFilePath,
      usedBaselineOriginal:
        typeof baselineOriginal === "string",
      usedPathOriginal: typeof pathOriginal === "string",
      incomingOriginalLength:
        typeof originalContent === "string" ? originalContent.length : 0,
      baselineOriginalLength:
        typeof baselineOriginal === "string"
          ? baselineOriginal.length
          : 0,
      incomingModifiedLength:
        typeof modifiedContent === "string" ? modifiedContent.length : 0,
      defaultContentLength:
        typeof defaultContent === "string" ? defaultContent.length : 0,
      selectedOriginalLength: normalizedOriginal.length,
      selectedModifiedLength: normalizedModified.length,
    });

    const session =
      providedSession ||
      createDiffSession(resolvedFilePath, normalizedOriginal, normalizedModified, {
        version: (diffSessionVersionRef.current[resolvedFilePath] || 0) + 1,
      });

    console.log("[DIFF-SOURCE] openDiffTab session snapshot", {
      filePath,
      resolvedFilePath,
      sessionVersion: session.sessionVersion,
      sessionOriginalLength:
        typeof session.originalContent === "string"
          ? session.originalContent.length
          : 0,
      sessionModifiedLength:
        typeof session.modifiedContent === "string"
          ? session.modifiedContent.length
          : 0,
      hunkCount: Array.isArray(session.hunks) ? session.hunks.length : 0,
    });

    setOriginalContents((prev) => ({
      ...prev,
      [resolvedFilePath]: {
        content: session.originalContent,
        timestamp: Date.now(),
        saved: true,
      },
    }));
    originalContentsRef.current = {
      ...originalContentsRef.current,
      [resolvedFilePath]: {
        content: session.originalContent,
        timestamp: Date.now(),
        saved: true,
      },
    };

    diffSessionVersionRef.current = {
      ...diffSessionVersionRef.current,
      [resolvedFilePath]: session.sessionVersion,
    };

    const diffPath = `diff://${resolvedFilePath}`;
    const pathSegments = resolvedFilePath.split(/[\\/]/).filter(Boolean);
    const fileName = pathSegments[pathSegments.length - 1] || resolvedFilePath;
    const diffTabName = `${fileName} (Working Tree)`;

    // Store diff data (always update, even if tab exists)
    setDiffTabs((prev) => ({
      ...prev,
      [diffPath]: {
        filePath: resolvedFilePath,
        diffContent: session.diffContent,
        linesAdded: session.linesAdded,
        linesRemoved: session.linesRemoved,
        originalContent: session.originalContent,
        modifiedContent: session.modifiedContent,
        defaultContent,
        fileExisted: fileExisted !== false,
        readOnly: readOnly === true || source === "source-control",
        session,
        onAccept,
        onReject,
        resolved: false, // Track if diff has been accepted/discarded
      },
    }));
    console.log("[DIFF-TRACE] diff tab data stored", {
      diffPath,
      filePath: resolvedFilePath,
      readOnly: readOnly === true || source === "source-control",
      originalLength: session.originalContent.length,
      modifiedLength: session.modifiedContent.length,
      hunkCount: session.hunks.length,
    });

    // Use functional update to avoid stale closure issues with openTabs
    setOpenTabs((prev) => {
      // Check if diff tab already exists
      const existingTab = prev.find((tab) => tab.path === diffPath);

      if (existingTab) {
        return prev; // Return unchanged array - no duplicate
      }

      // Create new diff tab
      const newTab = {
        name: diffTabName,
        path: diffPath,
        isDiff: true,
      };

      return [...prev, newTab];
    });

    // Switch to the diff tab to show the changes
    setActiveTab(diffPath);
    setCurrentFile({
      name: diffTabName,
      path: diffPath,
      isDiff: true,
    });
  }, []);

  /* Register open-diff-tab handler on bridge for direct calls */
  useEffect(() => {
    const handler = (diffData: unknown) => {
      const payload = (diffData || {}) as OpenDiffTabPayload;
      const {
        filePath,
        originalContent,
        modifiedContent,
        defaultContent,
        diffContent,
        diffKey,
      } = payload as OpenDiffTabPayload & { diffContent?: string; diffKey?: string };

      console.log("[DIFF-TRACE] App openDiffTab handler received", {
        filePath,
        diffLength: typeof diffContent === "string" ? diffContent.length : 0,
        hasOriginal: typeof originalContent === "string",
        hasModified: typeof modifiedContent === "string",
      });

      if (!filePath) {
        console.warn("[DIFF-TRACE] App handler rejected diff: missing filePath");
        return;
      }

      if (
        !shouldOpenDiffTab({
          filePath,
          originalContent,
          modifiedContent,
          defaultContent,
          diffContent,
        })
      ) {
          console.warn("[DIFF-TRACE] App handler rejected diff: shouldOpenDiffTab=false", {
            filePath,
          });
        return;
      }

      // Dedup: if this exact diff was already opened in this session, skip.
      if (diffKey && globalOpenedDiffs.has(diffKey)) {
        console.warn("[DIFF-TRACE] App handler rejected diff: duplicate diffKey", {
          filePath,
          diffKey,
        });
        return;
      }
      if (diffKey) globalOpenedDiffs.add(diffKey);

      openDiffTab(payload);
      console.log("[DIFF-TRACE] App handler forwarded diff to tab opener", { filePath });
    };

    setOpenDiffTabHandler(handler);

    return () => {
      setOpenDiffTabHandler(null);
    };
  }, [openDiffTab]);

  const handleCloseDiffTab = (filePath: string) => {
    const diffPath = `diff://${filePath}`;
    const currentDiffEntry = diffTabsRef.current[diffPath];

    clearDiffDedupKeysForFile(globalOpenedDiffs, filePath);

    suppressPendingDiffOpenUntilRef.current = {
      ...suppressPendingDiffOpenUntilRef.current,
      [filePath]: Date.now() + 2000,
    };

    recentResolvedDiffRef.current = {
      ...recentResolvedDiffRef.current,
      [filePath]: {
        until: Date.now() + 2000,
        baselineContent:
          typeof currentDiffEntry?.modifiedContent === "string"
            ? currentDiffEntry.modifiedContent
            : typeof currentDiffEntry?.session?.modifiedContent === "string"
              ? currentDiffEntry.session.modifiedContent
              : undefined,
      },
    };

    // Close the specific diff tab
    setOpenTabs((prev) => prev.filter((tab) => tab.path !== diffPath));

    // Clear diff data for this tab
    setDiffTabs((prev) => removeDiffTabEntry(prev, filePath));

    // Clear acceptance status
    setDiffStatus((prev) => removeFileDiffStateEntry(prev, filePath));

    // If this was the active tab, switch to the original file
    if (activeTab === diffPath) {
      setActiveTab(filePath);
    }

    console.log("✅ Diff tab closed for:", filePath);
  };

  const getFileType = (filename?: string) => {
    if (isSvgFile(filename)) {
      return "code";
    }

    return resolveFileViewerType(filename);
  };

  // Render image preview for image files
  const renderImagePreview = (file: any, pane: "left" | "right" = "left") => {
    const controlsRef =
      pane === "right" ? rightImageZoomControlsRef : leftImageZoomControlsRef;

    const hasImageCandidate = Boolean(
      file?.imageUrl || file?.previewUrl || file?.path,
    );

    if (!file.isImage || !hasImageCandidate) {
      controlsRef.current = null;
      return null;
    }

    return (
      <div className="image-preview-container">
        <div className="image-preview-header">
          <h3>{file.name}</h3>
          <p>Image • {file.path}</p>
        </div>
        <TransformWrapper
          minScale={0.2}
          maxScale={8}
          centerOnInit={true}
          doubleClick={{ disabled: false, mode: "zoomIn", step: 1.3 }}
          wheel={{ step: 0.12 }}
        >
          {({ zoomIn, zoomOut, resetTransform }) => {
            controlsRef.current = { zoomIn, zoomOut, resetTransform };

            return (
              <>
                <div className="image-preview-toolbar" role="toolbar" aria-label="Image preview controls">
                  <button className="image-preview-toolbar-icon" type="button" onClick={() => zoomOut()} aria-label="Zoom out">
                    -
                  </button>
                  <button type="button" onClick={() => resetTransform()} aria-label="Reset zoom">
                    Reset
                  </button>
                  <button className="image-preview-toolbar-icon" type="button" onClick={() => zoomIn()} aria-label="Zoom in">
                    +
                  </button>
                </div>
                <div className="image-preview">
                  <TransformComponent
                    wrapperClass="image-preview-transform-wrapper"
                    contentClass="image-preview-transform-content"
                  >
                    <ImagePreviewAsset file={file} />
                  </TransformComponent>
                  <div className="image-preview-hint">Scroll to zoom • Drag to pan • Double-click to zoom</div>
                </div>
              </>
            );
          }}
        </TransformWrapper>
      </div>
    );
  };

  const renderHtmlPreview = (file: any) => {
    const hasHtmlPreviewUrl =
      typeof file?.htmlUrl === "string" && file.htmlUrl.trim().length > 0;

    if (!file?.isHtmlPage || !hasHtmlPreviewUrl) {
      return null;
    }

    const htmlUrl = file.htmlUrl.trim();

    const openExternal = async () => {
      if (isTauri()) {
        const { open } = await tauriImport("@tauri-apps/api/shell");
        await open(htmlUrl);
        return;
      }

      window.open(htmlUrl, "_blank", "noopener,noreferrer");
    };

    if (!file?.htmlEmbeddable) {
      return (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            height: "100%",
            gap: "10px",
            padding: "20px",
            textAlign: "center",
          }}
        >
          <h3 style={{ margin: 0 }}>{file.name}</h3>
          <p style={{ margin: 0, color: "var(--color-text-secondary)", maxWidth: "640px" }}>
            This page cannot be embedded in-app because the site blocks iframe rendering.
            Open it externally to view the full HTML content.
          </p>
          <button
            type="button"
            onClick={() => {
              void openExternal();
            }}
            style={{
              border: "1px solid var(--color-border)",
              background: "var(--color-bg-secondary)",
              color: "var(--color-text-primary)",
              borderRadius: "6px",
              padding: "8px 12px",
              cursor: "pointer",
            }}
          >
            Open Externally
          </button>
          <div style={{ fontSize: "12px", color: "var(--color-text-tertiary)", wordBreak: "break-all" }}>
            {htmlUrl}
          </div>
        </div>
      );
    }

    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        <div
          style={{
            padding: "10px 12px",
            borderBottom: "1px solid var(--color-border)",
            fontSize: "12px",
            color: "var(--color-text-secondary)",
          }}
        >
          <strong style={{ color: "var(--color-text-primary)" }}>{file.name}</strong>
          <span style={{ marginLeft: "8px" }}>
            <a href={htmlUrl} target="_blank" rel="noopener noreferrer">
              Open externally
            </a>
          </span>
        </div>
        <iframe
          title={file.name || "Extension page"}
          src={htmlUrl}
          style={{ border: "none", width: "100%", height: "100%", background: "#fff" }}
          referrerPolicy="no-referrer"
        />
      </div>
    );
  };

  const closeTab = (path: string) => {
    // Get the actual file path if this is a diff tab
    const actualFilePath = path.startsWith("diff://")
      ? path.replace("diff://", "")
      : path;

    // Find the tab being closed
    const closingTab = openTabsRef.current.find((tab) => tab.path === path);

    // Revoke blob URL if it exists to prevent memory leaks
    if (closingTab && toBlobObjectUrl(closingTab?.blobUrl)) {
      console.log(`🧹 Revoking blob URL for ${closingTab.name}`);
      revokeBlobUrl(closingTab.blobUrl);
    }

    // Clean up diff tabs data
    if (path.startsWith("diff://")) {
      // When X-closing a diff tab treat it as an implicit accept: the agent
      // already wrote the modified content to disk, so we only need to advance
      // the originalContents baseline so future diffs are computed correctly.
      const diffTabData = diffTabs[path];
      if (diffTabData?.session?.modifiedContent !== undefined) {
        const modifiedContent = diffTabData.session.modifiedContent;
        const newOriginal = {
          content: modifiedContent,
          timestamp: Date.now(),
          saved: true,
        };
        setOriginalContents((prev) => ({
          ...prev,
          [actualFilePath]: newOriginal,
        }));
        const nextOriginalContents = {
          ...originalContentsRef.current,
          [actualFilePath]: newOriginal,
        };
        originalContentsRef.current = nextOriginalContents;

        // Keep dirty state source-of-truth aligned to content vs baseline.
        const currentContent =
          typeof fileContentsRef.current[actualFilePath] === "string"
            ? fileContentsRef.current[actualFilePath]
            : modifiedContent;
        setDirtyByPath((prev) =>
          updateDirtyByPathForContent(
            prev,
            actualFilePath,
            currentContent,
            nextOriginalContents,
          ),
        );
      }

      setDiffTabs((prev) => {
        const newDiffTabs = { ...prev };
        delete newDiffTabs[path];
        return newDiffTabs;
      });
      setDiffStatus((prev) => {
        const next = { ...prev };
        delete next[actualFilePath];
        return next;
      });
    }

    // Don't delete diff from database - keep it for later
    // removing the paired diff tab for this file if closing a normal file
    let nextOpenTabs = openTabsRef.current.filter((tab) => tab.path !== path);

    if (!path.startsWith("diff://")) {
      const pairedDiffPath = `diff://${actualFilePath}`;
      setDiffTabs((prev) => {
        const newDiffTabs = { ...prev };
        delete newDiffTabs[pairedDiffPath];
        return newDiffTabs;
      });
      // Remove the paired diff tab from open tabs if it exists.
      nextOpenTabs = nextOpenTabs.filter((tab) => tab.path !== pairedDiffPath);
    }

    setOpenTabs(nextOpenTabs);
    openTabsRef.current = nextOpenTabs;

    // Track file close event
    trackFileClose(path);

    // If the active tab was removed (either directly or as a paired diff tab), switch to another tab.
    const activeTabStillOpen =
      !!activeTabRef.current &&
      nextOpenTabs.some((tab) => tab.path === activeTabRef.current);

    if (!activeTabStillOpen) {
      if (nextOpenTabs.length > 0) {
        const fallbackTab = nextOpenTabs[nextOpenTabs.length - 1];
        const newActiveTab = fallbackTab.path;
        setActiveTab(newActiveTab);
        activeTabRef.current = newActiveTab;
        const newActiveFile = fallbackTab;
        currentFileRef.current = newActiveFile;
        const fallbackContent = fileContentsRef.current[newActiveTab] || "";

        setState((prevState) => ({
          ...prevState,
          code: fallbackContent.split("\n"),
        }));
        setCurrentFile(newActiveFile);
      } else {
        setActiveTab(null);
        activeTabRef.current = null;
        setCurrentFile(null);
        currentFileRef.current = null;
        setState((prevState) => ({
          ...prevState,
          code: [""],
        }));
      }
    }

    // Also remove from right pane if present
    if (isSplitViewRef.current) {
      const rightTabIndex = rightPaneTabsRef.current.findIndex(
        (t) => t.path === path,
      );
      if (rightTabIndex !== -1) {
        closeRightPaneTab(path);
      }
    }

    // Clean up file contents
    setFileContents((prev) => {
      const next = { ...prev };
      delete next[path];
      fileContentsRef.current = next;
      return next;
    });

    setFileHandles((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });

    setDirtyByPath((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
  };

  const readCodeContentForTab = async (tab: any): Promise<string> => {
    const sourcePath = getMarkdownPreviewSourcePath(tab.previewSourcePath || tab.path);

    if (typeof fileContentsRef.current[sourcePath] === "string") {
      return fileContentsRef.current[sourcePath];
    }

    if (typeof tab.content === "string") {
      return tab.content;
    }

    if (tab.handle?.isTauri) {
      try {
        const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
        return await readTextFile(tab.handle.path);
      } catch (error) {
        console.warn(`Failed to read Tauri file for preview: ${sourcePath}`, error);
      }
    }

    if (tab.handle && !tab.handle.isTauri) {
      try {
        const fileData = tab.handle instanceof File ? tab.handle : await tab.handle.getFile();
        return await fileData.text();
      } catch (error) {
        console.warn(`Failed to read file handle for preview: ${sourcePath}`, error);
      }
    }

    try {
      return await fetchFileContent(sourcePath);
    } catch {
      return "";
    }
  };

  const openTabAsPreview = async (path: string) => {
    const sourcePath = getMarkdownPreviewSourcePath(path);
    const leftTabs = openTabsRef.current;
    const sourceTab =
      leftTabs.find((tab) => tab.path === sourcePath) ||
      leftTabs.find((tab) => tab.path === path);

    if (!sourceTab) {
      return;
    }

    const previewPath = getMarkdownPreviewTabPath(sourcePath);
    const existingPreviewTab = leftTabs.find((tab) => tab.path === previewPath);

    if (existingPreviewTab) {
      await switchTab(previewPath);
      return;
    }

    const previewContent = await readCodeContentForTab(sourceTab);

    // Re-check after async content loading to avoid races with concurrent tab updates.
    const previewAddedDuringLoad = openTabsRef.current.find(
      (tab) => tab.path === previewPath,
    );
    if (previewAddedDuringLoad) {
      await switchTab(previewPath);
      return;
    }

    const sourceTabStillOpen = openTabsRef.current.some(
      (tab) => tab.path === sourcePath,
    );
    if (!sourceTabStillOpen) {
      return;
    }

    const sourceIdentifier = sourceTab.name || sourcePath;
    const preferMarkdownPreview = isMarkdownPreviewSource(sourceIdentifier);
    const preferSvgPreview = isSvgPreviewSource(sourceIdentifier);

    if (!preferMarkdownPreview && !preferSvgPreview) {
      return;
    }

    const detectedLanguage = detectLanguageFromFilename(sourceTab.name);
    const previewTab = {
      ...sourceTab,
      path: previewPath,
      previewSourcePath: sourcePath,
      isPreview: true,
      skipGitDiffTracking: true,
      readOnly: true,
      preferMarkdownPreview,
      preferSvgPreview,
      isDirty: false,
      content: previewContent,
    };

    setOpenTabs((prev) => {
      if (prev.some((tab) => tab.path === previewPath)) {
        return prev;
      }

      const next = [...prev, previewTab];
      openTabsRef.current = next;
      return next;
    });
    setFileContents((prev) => {
      const next = { ...prev, [previewPath]: previewContent };
      fileContentsRef.current = next;
      return next;
    });
    setActiveTab(previewPath);
    setCurrentFile(previewTab);
    activeTabRef.current = previewPath;
    currentFileRef.current = previewTab;
    setState((prevState) => ({
      ...prevState,
      language: detectedLanguage,
      code: previewContent.split("\n"),
    }));
  };

  const openRightPaneTabAsPreview = async (path: string) => {
    const sourcePath = getMarkdownPreviewSourcePath(path);
    const rightTabs = rightPaneTabsRef.current;
    const sourceTab =
      rightTabs.find((tab) => tab.path === sourcePath) ||
      rightTabs.find((tab) => tab.path === path);

    if (!sourceTab) {
      return;
    }

    const previewPath = getMarkdownPreviewTabPath(sourcePath);
    const existingPreviewTab = rightTabs.find(
      (tab) => tab.path === previewPath,
    );

    if (existingPreviewTab) {
      switchRightPaneTab(previewPath);
      return;
    }

    const previewContent = await readCodeContentForTab(sourceTab);

    const previewAddedDuringLoad = rightPaneTabsRef.current.find(
      (tab) => tab.path === previewPath,
    );
    if (previewAddedDuringLoad) {
      switchRightPaneTab(previewPath);
      return;
    }

    const sourceIdentifier = sourceTab.name || sourcePath;
    const preferMarkdownPreview = isMarkdownPreviewSource(sourceIdentifier);
    const preferSvgPreview = isSvgPreviewSource(sourceIdentifier);

    if (!preferMarkdownPreview && !preferSvgPreview) {
      return;
    }

    const lang = detectLanguageFromFilename(sourceTab.name);
    const previewTab = {
      ...sourceTab,
      path: previewPath,
      previewSourcePath: sourcePath,
      isPreview: true,
      skipGitDiffTracking: true,
      readOnly: true,
      preferMarkdownPreview,
      preferSvgPreview,
      isDirty: false,
      content: previewContent,
    };

    const updatedTabs = rightPaneTabsRef.current.some(
      (tab) => tab.path === previewPath,
    )
      ? rightPaneTabsRef.current
      : [...rightPaneTabsRef.current, previewTab];
    rightPaneTabsRef.current = updatedTabs;
    setRightPaneTabs(updatedTabs);
    setFileContents((prev) => {
      const next = { ...prev, [previewPath]: previewContent };
      fileContentsRef.current = next;
      return next;
    });
    rightPaneIsSwitchingRef.current = true;
    setRightPaneActiveTab(previewPath);
    setRightPaneCurrentFile(previewTab);
    setRightPaneState({
      code: previewContent.split("\n"),
      language: lang,
      diffs: [],
    });
  };

  const openFileAsPreview = async (file: any) => {
    if (isSplitViewRef.current && focusedPaneRef.current === "right") {
      await openFileInRightPane(file);
      await openRightPaneTabAsPreview(file.path);
      return;
    }

    await openFile(file);
    await openTabAsPreview(file.path);
  };

  const addTabFileToChat = (path: string) => {
    const tab = openTabsRef.current.find((item) => item.path === path);
    if (!tab) {
      return;
    }

    const sourcePath = getMarkdownPreviewSourcePath(tab.previewSourcePath || tab.path);
    if (!sourcePath || isSessionOnlyTabPath(sourcePath)) {
      return;
    }

    eventBus.emit(Events.ADD_FILE_TO_CHAT, {
      name: tab.name || sourcePath.split(/[\\/]/).pop() || sourcePath,
      path: sourcePath,
      type: tab.type,
      handle: tab.handle,
      size: tab.size,
      lastModified: tab.lastModified,
      fileObject: tab.fileObject,
    });
  };

  const addRightPaneTabFileToChat = (path: string) => {
    const tab = rightPaneTabsRef.current.find((item) => item.path === path);
    if (!tab) {
      return;
    }

    const sourcePath = getMarkdownPreviewSourcePath(tab.previewSourcePath || tab.path);
    if (!sourcePath || isSessionOnlyTabPath(sourcePath)) {
      return;
    }

    eventBus.emit(Events.ADD_FILE_TO_CHAT, {
      name: tab.name || sourcePath.split(/[\\/]/).pop() || sourcePath,
      path: sourcePath,
      type: tab.type,
      handle: tab.handle,
      size: tab.size,
      lastModified: tab.lastModified,
      fileObject: tab.fileObject,
    });
  };

  const closeTabsByPathList = (pathsToClose: string[]) => {
    if (!pathsToClose.length) {
      return;
    }

    const toClose = new Set(pathsToClose);
    const orderedPathsToClose = openTabsRef.current
      .filter((tab) => toClose.has(tab.path))
      .map((tab) => tab.path);

    orderedPathsToClose.forEach((path) => {
      closeTab(path);
    });
  };

  const closeOtherTabs = (path: string) => {
    const pathsToClose = openTabsRef.current
      .filter((tab) => tab.path !== path)
      .map((tab) => tab.path);
    closeTabsByPathList(pathsToClose);
  };

  const closeTabsToRight = (path: string) => {
    const index = openTabsRef.current.findIndex((tab) => tab.path === path);
    if (index < 0) {
      return;
    }
    const pathsToClose = openTabsRef.current
      .slice(index + 1)
      .map((tab) => tab.path);
    closeTabsByPathList(pathsToClose);
  };

  const closeOtherRightPaneTabs = (path: string) => {
    const keep = rightPaneTabsRef.current.find((tab) => tab.path === path);
    if (!keep) {
      return;
    }

    const nextTabs = [keep];
    rightPaneTabsRef.current = nextTabs;
    setRightPaneTabs(nextTabs);
    switchRightPaneTab(path);
  };

  const closeRightPaneTabsToRight = (path: string) => {
    const index = rightPaneTabsRef.current.findIndex((tab) => tab.path === path);
    if (index < 0) {
      return;
    }

    const nextTabs = rightPaneTabsRef.current.slice(0, index + 1);
    rightPaneTabsRef.current = nextTabs;
    setRightPaneTabs(nextTabs);

    if (
      rightPaneActiveTab &&
      !nextTabs.some((tab) => tab.path === rightPaneActiveTab)
    ) {
      switchRightPaneTab(path);
    }
  };

  const switchTab = useCallback(
    async (path: string) => {
      console.log(`🔄 switchTab called with path: "${path}"`);

      if (!path.startsWith("diff://")) {
        const now = Date.now();
        const suppressUntil = suppressPendingDiffOpenUntilRef.current[path] || 0;
        if (suppressUntil > 0 && suppressUntil <= now) {
          const next = { ...suppressPendingDiffOpenUntilRef.current };
          delete next[path];
          suppressPendingDiffOpenUntilRef.current = next;
        }

        // Never auto-redirect file-tab navigation to unresolved diff tabs.
        // Diff views should open only through explicit diff actions/events.
      }

      const tab = openTabsRef.current.find((t) => t.path === path);
      if (!tab) {
        console.log(
          `⚠️ Tab not found for path: "${path}", attempting to open file...`,
        );

        // Try to open the file (for search results from unopened files in Tauri mode)
        if (isTauri()) {
          try {
            const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
            const fileName = path.split(/[/\\]/).pop();
            const fileContent = await readTextFile(path);

            // Create a new tab for this file
            const newTab = {
              name: fileName,
              path: path,
              handle: { isTauri: true, path: path },
            };

            // Add to open tabs
            setOpenTabs((prev) => [...prev, newTab]);

            // Set file contents
            setFileContents((prev) => ({
              ...prev,
              [path]: fileContent,
            }));

            // Set as current file
            setActiveTab(path);
            setCurrentFile(newTab);
            activeTabRef.current = path;
            currentFileRef.current = newTab;

            // Detect language and update editor
            const detectedLanguage = detectLanguageFromFilename(fileName);

            // Set flag to prevent onCodeChange from auto-saving during file open
            isSwitchingTabRef.current = true;

            setState((prevState) => ({
              ...prevState,
              language: detectedLanguage,
              code: fileContent.split("\n"),
            }));

            // Defer FILE_LOADED event until after React renders the content
            // This prevents SearchPanel from scrolling before CodeMirror has content loaded
            setPendingFileLoadedPath(path);

            console.log(`✅ Successfully opened file: ${path}`);
            return;
          } catch (err) {
            console.error(`❌ Failed to open file: ${path}`, err);
            alert(
              `Failed to open file: ${path}. ${
                getErrorMessage(err) || "Unknown error"
              }`,
            );
            return;
          }
        } else {
          console.error(`❌ Tab not found and not in Tauri mode: "${path}"`);
          console.log(
            "Available tabs:",
            openTabsRef.current.map((t) => t.path),
          );
          return;
        }
      }

      console.log(`✅ Found tab: ${tab.name}`);

      // CRITICAL: Set active tab and current file immediately AND SYNCHRONOUSLY
      // This prevents race conditions where activeTabRef and currentFileRef get out of sync
      // during rapid tab switches, which was causing File A content to overwrite File C
      setActiveTab(path);
      setCurrentFile(tab);

      // Force synchronize the refs immediately (don't wait for useEffect)
      activeTabRef.current = path;
      currentFileRef.current = tab;

      // CRITICAL: Set switching flag IMMEDIATELY to prevent onCodeChange from updating fileContents
      // This must happen BEFORE any content loading that might trigger CodeMirror updates
      isSwitchingTabRef.current = true;

      // Explorer selection is synchronized by the centralized effect that
      // tracks active/focused panes, avoiding duplicate FILE_SELECT events.

      // Auto-detect language from filename
      const detectedLanguage = detectLanguageFromFilename(
        isReleaseNotesTabPath(tab.path) ? tab.path : tab.name,
      );
      const isBinaryPreview = isBinaryPreviewFile(tab.name);
      const applyBinaryPreviewTabState = (
        previewUrl: string,
        handleOverride?: any,
      ) => {
        const effectiveHandle = handleOverride ?? tab.handle;
        const updatedTab = {
          ...tab,
          ...(handleOverride ? { handle: handleOverride } : {}),
          content: null,
          previewUrl,
          blobUrl: toBlobObjectUrl(previewUrl),
          isImage: isImageFile(tab.name),
          imageUrl: isImageFile(tab.name) ? previewUrl : null,
        };

        setOpenTabs((prev) =>
          prev.map((t) => (t.path === path ? updatedTab : t)),
        );

        setFileContents((prev) => {
          if (!Object.prototype.hasOwnProperty.call(prev, path)) {
            return prev;
          }
          const next = { ...prev };
          delete next[path];
          fileContentsRef.current = next;
          return next;
        });

        if (activeTabRef.current === path) {
          setCurrentFile(updatedTab);
          currentFileRef.current = updatedTab;
          setState((prevState) => ({
            ...prevState,
            language: detectedLanguage,
          }));
        }
      };
      console.log(`🔤 Detected language: ${detectedLanguage}`);

      // If we already have content, use it
      if (
        !isBinaryPreview &&
        Object.prototype.hasOwnProperty.call(fileContentsRef.current, path)
      ) {
        console.log(`✅ Using cached content for: ${path}`);
        console.log(
          `📊 Content length: ${fileContentsRef.current[path].length} chars`,
        );
        console.log(
          `📊 First 50 chars: ${fileContentsRef.current[path].substring(
            0,
            50,
          )}...`,
        );
        console.log(
          `📊 All fileContents keys: ${Object.keys(
            fileContentsRef.current,
          ).join(", ")}`,
        );

        // Ensure we're loading the correct file's content
        const contentToLoad = fileContentsRef.current[path];
        const lines = contentToLoad.split("\n");
        console.log(`📊 Content lines: ${lines.length}`);
        console.log(`📊 Verifying: Loading ${path} with ${lines.length} lines`);

        // CRITICAL: Verify the content we're about to load actually belongs to this file
        console.log("🔍 Pre-load verification:");
        console.log(`   - Requested path: ${path}`);
        console.log(`   - activeTabRef.current: ${activeTabRef.current}`);
        console.log(
          `   - currentFileRef.current?.path: ${currentFileRef.current?.path}`,
        );
        console.log(
          `   - Content preview: ${contentToLoad.substring(0, 100)}...`,
        );
        console.log(`   - isSwitchingTabRef: ${isSwitchingTabRef.current}`);

        // Flag already set earlier - just verify it's true
        if (!isSwitchingTabRef.current) {
          console.warn("⚠️ isSwitchingTabRef should be true but is false!");
          isSwitchingTabRef.current = true;
        }

        setState((prevState) => ({
          ...prevState,
          language: detectedLanguage,
          code: lines,
        }));
        return;
      }

      console.log(`⚠️ No cached content for ${path}, attempting to load...`);

      // If we don't have content but have a handle, try to load it
      if (tab.handle) {
        try {
          console.log("Loading content for tab:", path);

          let content;

          // Handle Tauri files
          if (tab.handle.isTauri) {
            if (isBinaryPreview) {
              content = await getTauriPreviewUrl(tab.handle.path);
            } else {
              const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
              content = await readTextFile(tab.handle.path);
            }
          } else {
            // Handle web files
            const permission = await tab.handle.queryPermission({
              mode: "read",
            });
            if (permission !== "granted") {
              await tab.handle.requestPermission({ mode: "read" });
            }

            const fileData = await tab.handle.getFile();

            if (isBinaryPreview) {
              const existingBlobUrl =
                toBlobObjectUrl(tab.blobUrl) ?? toBlobObjectUrl(tab.previewUrl);
              const blobUrl = URL.createObjectURL(fileData);
              registerBlobUrl(blobUrl);
              if (existingBlobUrl && existingBlobUrl !== blobUrl) {
                revokeBlobUrl(existingBlobUrl);
              }
              content = blobUrl;
            } else {
              content = await fileData.text();
            }
          }

          if (isBinaryPreview) {
            const previewUrl = content as string;
            applyBinaryPreviewTabState(previewUrl);
          } else {
            // Update file contents (text-only cache)
            setFileContents((prev) => ({
              ...prev,
              [path]: content,
            }));
          }

          if (content !== null && content !== undefined) {
            // Only update editor if this path is still the current tab
            // Use activeTabRef to check the most current value
            if (!isBinaryPreview && activeTabRef.current === path) {
              // Set flag to prevent auto-save trigger from tab switch
              isSwitchingTabRef.current = true;

              setState((prevState) => ({
                ...prevState,
                language: detectedLanguage,
                code: content.split("\n"),
              }));
            } else {
              console.log(
                `⚠️ Skipping editor update - tab changed from ${path} to ${activeTabRef.current}`,
              );
            }
          }

          console.log("Successfully loaded content for:", path);
        } catch (err) {
          console.error("Error loading file content:", err);

          // TRY TO RE-GET HANDLE
          if (isTauri()) {
            // For Tauri, just try to read the file directly
            try {
              console.log("🔄 Attempting to re-read Tauri file...");

              let content;
              if (isBinaryPreview) {
                content = await getTauriPreviewUrl(path);
              } else {
                const { readTextFile } = await tauriImport(
                  "@tauri-apps/api/fs",
                );
                content = await readTextFile(path);
              }

              const handle = { path, isTauri: true };

              setFileHandles((prev) => ({ ...prev, [path]: handle }));

              if (isBinaryPreview) {
                const previewUrl = content as string;
                applyBinaryPreviewTabState(previewUrl, handle);
              } else {
                // Update tab with handle
                const updatedTabs = openTabsRef.current.map((t) =>
                  t.path === path ? { ...t, handle } : t,
                );
                setOpenTabs(updatedTabs);
                openTabsRef.current = updatedTabs;

                setFileContents((prev) => ({ ...prev, [path]: content }));

                if (content && activeTabRef.current === path) {
                  // Set flag to prevent auto-save trigger from tab switch
                  isSwitchingTabRef.current = true;

                  setState((prevState) => ({
                    ...prevState,
                    language: detectedLanguage,
                    code: content.split("\n"),
                  }));
                }
              }

              console.log("✅ Successfully re-read Tauri file!");
              return;
            } catch (tauriErr) {
              console.error("Failed to re-read Tauri file:", tauriErr);
            }
          } else {
            // Web mode - existing logic
            try {
              console.log(
                "🔄 Attempting to re-fetch file handle from directory...",
              );
              const directoryHandle = await loadDirectoryHandle();

              if (directoryHandle) {
                // Get handle from directory structure
                const parts = path.split("/");
                let currentHandle = directoryHandle;

                for (let i = 0; i < parts.length - 1; i++) {
                  currentHandle = await currentHandle.getDirectoryHandle(
                    parts[i],
                  );
                }

                const fileName = parts[parts.length - 1];
                const fileHandle = await currentHandle.getFileHandle(fileName);

                // Read file (skip for images)
                const fileData = await fileHandle.getFile();
                let content;

                if (isBinaryPreview) {
                  const existingBlobUrl =
                    toBlobObjectUrl(tab.blobUrl) ?? toBlobObjectUrl(tab.previewUrl);
                  const blobUrl = URL.createObjectURL(fileData);
                  registerBlobUrl(blobUrl);
                  if (existingBlobUrl && existingBlobUrl !== blobUrl) {
                    revokeBlobUrl(existingBlobUrl);
                  }
                  content = blobUrl;
                } else {
                  content = await fileData.text();
                }

                // Update tab with new handle
                // Save handle
                await saveFileHandle(path, fileHandle);
                setFileHandles((prev) => ({ ...prev, [path]: fileHandle }));

                if (isBinaryPreview) {
                  const previewUrl = content as string;
                  applyBinaryPreviewTabState(previewUrl, fileHandle);
                } else {
                  // Update tab with new handle
                  const updatedTabs = openTabs.map((t) =>
                    t.path === path ? { ...t, handle: fileHandle } : t,
                  );
                  setOpenTabs(updatedTabs);

                  // Set content
                  setFileContents((prev) => ({ ...prev, [path]: content ?? "" }));

                  if (content && activeTabRef.current === path) {
                    // Set flag to prevent auto-save trigger from tab switch
                    isSwitchingTabRef.current = true;

                    setState((prevState) => ({
                      ...prevState,
                      language: detectedLanguage,
                      code: content.split("\n"),
                    }));
                  }
                }

                console.log("✅ Successfully re-fetched and loaded file!");
                return;
              }
            } catch (refetchErr) {
              console.error("Failed to re-fetch file:", refetchErr);
            }
          }

          alert(
            `Could not load file: ${
              getErrorMessage(err) || "Unknown error"
            }. Try clicking it from the sidebar.`,
          );
        }
      } else {
        // No handle available - user needs to click from sidebar
        console.warn("No handle for tab:", path);
        setState((prevState) => ({
          ...prevState,
          code: [
            `// File not loaded. Click "${tab.name}" from the sidebar to reload it.`,
          ],
        }));
      }
    },
    [
      diffTabs,
      openDiffTab,
      openTabs,
      setOpenTabs,
      setFileContents,
      setActiveTab,
      setCurrentFile,
      setFileHandles,
    ],
  );

  const canEditInactiveModel = useCallback((model: MonacoType.editor.ITextModel) => {
    if (model.isDisposed() || model.uri.scheme !== "file" || isRateLimitedRef.current) {
      return false;
    }
    return hasWritableFileTab(model.uri.toString(), [
      ...openTabsRef.current,
      ...rightPaneTabsRef.current,
    ]);
  }, []);

  const extensionCallbacksRef = useRef({ extensionMonaco, switchTab, canEditInactiveModel });
  extensionCallbacksRef.current = { extensionMonaco, switchTab, canEditInactiveModel };
  const extensionWorkspaceChangingRef = useRef(false);

  const mountExtensionRuntime = useCallback(
    (editor: MonacoType.editor.IStandaloneCodeEditor, monaco: Monaco) => {
      extensionEditorsRef.current.set(editor, monaco);
      editor.onDidDispose(() => extensionEditorsRef.current.delete(editor));
      mountIrisExtensionRuntime(monaco, editor, switchTab, canEditInactiveModel);
    },
    [switchTab, canEditInactiveModel],
  );

  useEffect(() => {
    if (extensionWorkspaceChangingRef.current || !extensionMonaco ||
        !getWorkspaceRoot({ allowVirtualRoot: false })) return;
    initializeIrisExtensionRuntime(extensionMonaco, switchTab, canEditInactiveModel);
  }, [extensionMonaco, contextWorkspaceRoot, switchTab, canEditInactiveModel]);

  useEffect(() => {
    let generation = 0;
    let pending = Promise.resolve();
    const handleWorkspaceChanged = (event: Event) => {
      const changeGeneration = ++generation;
      extensionWorkspaceChangingRef.current = true;
      const nextPath = (event as CustomEvent<{ path?: string | null }>).detail?.path;
      pending = pending
        .then(async () => {
          try {
            if (isTauri()) {
              await invoke("clear_extension_workspace");
            }
          } finally {
            await getIrisExtensionRuntime()?.dispose();
          }
          if (changeGeneration !== generation) return;
          extensionWorkspaceChangingRef.current = false;
          if (typeof nextPath !== "string") return;
          const { extensionMonaco, switchTab, canEditInactiveModel } = extensionCallbacksRef.current;
          if (extensionMonaco) {
            initializeIrisExtensionRuntime(extensionMonaco, switchTab, canEditInactiveModel);
          }
          for (const [editor, monaco] of extensionEditorsRef.current) {
            mountIrisExtensionRuntime(monaco, editor, switchTab, canEditInactiveModel);
          }
        })
        .catch((error) => {
          if (changeGeneration === generation) {
            extensionWorkspaceChangingRef.current = false;
          }
          console.error("[extensions] workspace change cleanup", error);
        });
    };

    window.addEventListener("workspaceChanged", handleWorkspaceChanged);
    return () => {
      generation += 1;
      window.removeEventListener("workspaceChanged", handleWorkspaceChanged);
    };
  }, []);

  // Listen for tab switch requests (e.g., from SearchPanel)
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.TAB_SWITCH, (data) => {
      if (typeof data !== "string") {
        return;
      }
      console.log(`📑 TAB_SWITCH event received: ${data}`);
      switchTab(data).catch((err) => {
        console.error(`❌ Error switching to tab ${data}:`, err);
      });
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [switchTab]); // Only switchTab - it already includes openTabs in its useCallback dependencies

  // Mock function to fetch file content
  const fetchFileContent = async (path: string | File) => {
    if (path instanceof File) {
      return await path.text();
    }

    const mockContents: Record<string, string> = {
      "/src/components/Alert.js":
        "import React from 'react';\n\nconst Alert = () => {\n  return <div>Alert Component</div>;\n};\n\nexport default Alert;",
      "/src/components/Button.js":
        "import React from 'react';\n\nconst Button = ({ children }) => {\n  return <button>{children}</button>;\n};\n\nexport default Button;",
      "/package.json":
        `{\n  \"name\": \"iris\",\n  \"version\": \"${APP_VERSION}\",\n  \"description\": \"AI Code Assistant\"\n}`,
    };

    return (
      mockContents[path] ||
      `// Content of ${path}\n// File content will be loaded here`
    );
  };

  const onSuggestChanges = async (message: string) => {
    const { isAuthenticated, loginWithRedirect } = props.auth;
    const { code } = state;

    if (!isAuthenticated) {
      loginWithRedirect({
        appState: {
          returnTo: window.location.pathname,
        },
      });
      return;
    } else {
      setState((prevState) => ({
        ...prevState,
        waitingForDiffResolution: true,
      }));
    }

    // Use Claude for claude models, OpenAI for others
    const selectedModel = state.selectedModel || "gpt-3.5-turbo";
    const useClaude = selectedModel.startsWith("claude");

    const response = useClaude
      ? await codeEditClaude(code.join("\n"), message)
      : await codeEditOpenAI(code.join("\n"), message);

    if (response.status === "success") {
      const originalContent = code.join("\n");
      const modifiedContent = response.data.message;
      const sessionPath = activeTab || currentFileRef.current?.path || "untitled";
      const nextSessionVersion = (diffSessionVersionRef.current[sessionPath] || 0) + 1;
      diffSessionVersionRef.current = {
        ...diffSessionVersionRef.current,
        [sessionPath]: nextSessionVersion,
      };
      const session = createDiffSession(
        sessionPath,
        originalContent,
        modifiedContent,
        {
          version: nextSessionVersion,
        },
      );

      openDiffTab({
        filePath: session.filePath,
        originalContent: session.originalContent,
        modifiedContent: session.modifiedContent,
        defaultContent: session.modifiedContent,
        session,
      });

      setState((prevState) => ({
        ...prevState,
        waitingForSuggestedChanges: false,
        waitingForDiffResolution: false,
        diffs: [],
      }));
    } else {
      setState((prevState) => ({
        ...prevState,
        waitingForSuggestedChanges: false,
        waitingForDiffResolution: false,
      }));
    }
  };

  const onCodeChange = (_editor: any, data: any, newCode: any) => {
    newCode = newCode.split("\n");

    // Check if this is a user edit or programmatic change
    // If we're switching tabs, isSwitchingTabRef will be true
    // If isUserInput is explicitly false, it's programmatic
    // Otherwise, treat as user edit
    const isUserEdit =
      data?.isUserInput !== false && !isSwitchingTabRef.current;

    console.log(
      `📝 onCodeChange: isUserInput=${data?.isUserInput}, isUserEdit=${isUserEdit}, isSwitching=${isSwitchingTabRef.current}, currentFile=${currentFileRef.current?.path}`,
    );

    if (isUserEdit) {
      window.lastEditorChange = Date.now();
    }

    // CRITICAL FIX: Do NOT update fileContents for programmatic changes!
    // When switching tabs, CodeMirror dispatches a change to load the new file's content
    // This triggers onCodeChange with isUserInput=false
    // If we update fileContents here, we might overwrite the wrong file's content
    // ONLY update fileContents when the user is actually editing (isUserEdit=true)
    if (!isUserEdit) {
      console.log(
        "⏭️ Programmatic change detected - skipping fileContents update",
      );

      // CRITICAL: Reset the switching flag after the programmatic change completes
      // This allows subsequent user edits to be properly tracked
      if (isSwitchingTabRef.current) {
        console.log(
          "✅ Tab switch complete - resetting isSwitchingTabRef to false",
        );
        isSwitchingTabRef.current = false;
      }

      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs: [],
      }));
      return;
    }

    // CRITICAL FIX: Use activeTabRef instead of currentFileRef to prevent content mixing
    // When switching tabs, currentFileRef updates immediately but editor content hasn't changed yet
    // This was causing File A's content to be saved to File C's path when switching tabs
    // activeTabRef is more stable and represents which file's content is actually in the editor
    const currentPath = activeTabRef.current;

    if (!currentPath) {
      console.warn(
        "[DIFF-DEBUG] No currentPath available, skipping content update",
      );
      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs: [],
      }));
      return;
    }

    // Additional safeguard: Ensure this content actually belongs to the current tab
    // If we're in the middle of a tab switch, activeTabRef and currentFileRef might differ
    // In that case, skip the update to prevent content mixing
    if (
      currentFileRef.current?.path &&
      currentFileRef.current.path !== currentPath
    ) {
      console.warn(
        `⚠️ Content mismatch detected! Editor shows ${currentPath} but currentFile is ${currentFileRef.current.path}`,
      );
      console.warn(
        "   This usually happens during tab switches - skipping content update to prevent corruption",
      );

      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs: [],
      }));
      return;
    }

    const newContent = newCode.join("\n");

    // CRITICAL SAFEGUARD: Verify we're not accidentally updating the wrong file
    // If the user switched tabs, activeTabRef should match currentFileRef
    // If they don't match, we're in a race condition and should abort
    if (currentFileRef.current?.path !== currentPath) {
      console.error(
        `🚨 CRITICAL: File path mismatch! activeTab="${currentPath}" but currentFile="${currentFileRef.current?.path}"`,
      );
      console.error(
        "   This is a bug - aborting content update to prevent corruption",
      );
      console.error(`   Content length: ${newContent.length} chars`);
      console.error(`   First 100 chars: ${newContent.substring(0, 100)}...`);

      // Just update the editor state without touching fileContents
      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs: [],
      }));
      return;
    }

    // Debug logging for content tracking
    console.log(`📝 Updating fileContents for ${currentPath}`);
    console.log(`   Content length: ${newContent.length} chars`);
    console.log(`   First 50 chars: ${newContent.substring(0, 50)}...`);
    console.log(`   activeTab: ${currentPath}`);
    console.log(`   currentFile: ${currentFileRef.current?.path}`);
    console.log(
      `   Match: ${currentPath === currentFileRef.current?.path ? "✅" : "❌"}`,
    );

    setFileContents((prev) => {
      console.log(
        `   Previous keys in fileContents: ${Object.keys(prev).join(", ")}`,
      );

      // Extra verification before updating
      if (!currentPath) {
        console.error("🚨 currentPath is falsy! Aborting update.");
        return prev;
      }

      const newContents = {
        ...prev,
        [currentPath]: newContent,
      };
      console.log(
        `   Updated keys in fileContents: ${Object.keys(newContents).join(
          ", ",
        )}`,
      );

      return newContents;
    });
    fileContentsRef.current = {
      ...fileContentsRef.current,
      [currentPath]: newContent,
    };

    trackCodeChange(currentPath, newContent);
    setDirtyByPath((prev) =>
      updateDirtyByPathForContent(
        prev,
        currentPath,
        newContent,
        originalContentsRef.current,
      ),
    );

    // Skip save if we're just switching tabs (not actual editing)
    if (isSwitchingTabRef.current) {
      console.log("⏭️ Skipping save: tab switch in progress");
      isSwitchingTabRef.current = false; // Reset flag

      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs: [],
        waitingForDiffResolution: false,
      }));
      return;
    }

    // Auto-save removed - users must save manually with Cmd+S
    setState((prevState) => ({
      ...prevState,
      code: newCode,
      diffs: [],
      waitingForDiffResolution: false,
    }));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const saveCurrentFile = async () => {
    if (
      currentFile?.readOnly ||
      currentFile?.path?.startsWith("diff://") ||
      isReleaseNotesTabPath(currentFile?.path)
    ) {
      return false;
    }

    if (!currentFile || !currentFile.handle) {
      alert("No file open or file system access not available");
      return;
    }

    if (currentFile.type && currentFile.type !== "code") {
      alert("This file type is preview-only and cannot be saved from the code editor.");
      return false;
    }

    // CRITICAL: Verify activeTab matches BEFORE reading content
    // This prevents reading stale content if there's a race condition
    if (currentFile.path !== activeTabRef.current) {
      console.error(
        `🚨 SAVE ABORTED: Trying to save ${currentFile.path} but active tab is ${activeTabRef.current}`,
      );
      alert("Error: Cannot save - file mismatch detected. Please try again.");
      return;
    }

    try {
      const content = state.code.join("\n");

      // CRITICAL VERIFICATION: Log save details for debugging
      console.log("💾 SAVE VERIFICATION:");
      console.log(`   currentFile.path: ${currentFile.path}`);
      console.log(`   activeTab: ${activeTab}`);
      console.log(`   activeTabRef.current: ${activeTabRef.current}`);
      console.log("   Match: ✅");
      console.log(`   Content length: ${content.length} chars`);
      console.log(`   First 100 chars: ${content.substring(0, 100)}`);
      console.log(
        `   fileContents[${currentFile.path}] length: ${
          fileContents[currentFile.path]?.length || "N/A"
        }`,
      );

      // Check if file is writable
      const writable = await isFileWritable(currentFile.handle);
      if (!writable) {
        alert(
          "This file was opened with an old method. Please re-open the folder using 'Open Folder' to enable saving.",
        );
        return;
      }

      // Use unified file operations
      const result = await saveFileWithFeedback(
        currentFile.handle,
        content,
        currentFile.path,
      );

      if (result.success) {
        // Update file contents cache
        setFileContents((prev) => ({
          ...prev,
          [currentFile.path]: content,
        }));
        fileContentsRef.current = {
          ...fileContentsRef.current,
          [currentFile.path]: content,
        };

        // Update the editor state to match saved content
        setState((prevState) => ({
          ...prevState,
          code: content.split("\n"),
        }));

        console.log("✅ File saved:", result.path);

        // Update original content after successful save
        const newOriginal = {
          content,
          timestamp: Date.now(),
          saved: true,
        };
        setOriginalContents((prev) => {
          return {
            ...prev,
            [currentFile.path]: newOriginal,
          };
        });
        originalContentsRef.current = {
          ...originalContentsRef.current,
          [currentFile.path]: newOriginal,
        };
        setDirtyByPath((prev) => {
          if (!prev[currentFile.path]) {
            return prev;
          }

          const next = { ...prev };
          delete next[currentFile.path];
          return next;
        });
        console.log("💾 Updated original content for:", currentFile.path);

        // Let listeners (e.g. the file explorer) react to the write hitting
        // disk. Saving can create the file on some backends, so the tree needs
        // to re-scan the containing folder.
        eventBus.emit(Events.FILE_SAVE, { path: currentFile.path });

        // Return success to CodeEditor so it can reset its state
        return true;
      } else {
        alert("Error saving file: " + result.message);
        return false;
      }
    } catch (err) {
      console.error("Error saving file:", err);
      alert(
        "Error saving file: " +
        (getErrorMessage(err) || "Unknown error"),
      );
      return false;
    }
  };

  // Test function to show diff viewer - VS Code style
  const testDiffEditor = () => {
    if (!activeTab || !currentFile) {
      alert("Please open a file first");
      return;
    }

    // Get current editor content
    const currentContent = state.code.join("\n");

    // Get original content from when file was opened
    const originalData = originalContents[activeTab];
    let originalContent = originalData?.content;

    // If no original content, use current file contents as baseline
    if (!originalContent) {
      originalContent = fileContents[activeTab] || currentContent;
      const newOriginal = {
        content: originalContent,
        timestamp: Date.now(),
        saved: true,
      };
      setOriginalContents((prev) => ({
        ...prev,
        [activeTab]: newOriginal,
      }));
      originalContentsRef.current = {
        ...originalContentsRef.current,
        [activeTab]: newOriginal,
      };
    }

    // Check for changes
    if (originalContent === currentContent) {
      alert("No changes detected in the current file.");
      return;
    }

    const nextSessionVersion = (diffSessionVersionRef.current[activeTab] || 0) + 1;
    diffSessionVersionRef.current = {
      ...diffSessionVersionRef.current,
      [activeTab]: nextSessionVersion,
    };

    const session = createDiffSession(activeTab, originalContent, currentContent, {
      version: nextSessionVersion,
    });
    const diffData = {
      filePath: activeTab,
      diffContent: session.diffContent,
      linesAdded: session.linesAdded,
      linesRemoved: session.linesRemoved,
      originalContent: session.originalContent,
      modifiedContent: session.modifiedContent,
      session,
      onAccept: () => {
        const newOriginal = {
          content: currentContent,
          timestamp: Date.now(),
          saved: false,
        };
        setOriginalContents((prev) => ({
          ...prev,
          [activeTab]: newOriginal,
        }));
        originalContentsRef.current = {
          ...originalContentsRef.current,
          [activeTab]: newOriginal,
        };
        // Close diff tab and clear state
        const diffPath = `diff://${activeTab}`;

        setOpenTabs((prev) => prev.filter((t) => t.path !== diffPath));
        setDiffTabs((prev) => {
          const newDiffTabs = { ...prev };
          delete newDiffTabs[diffPath];
          return newDiffTabs;
        });

        // Focus the original file tab
        setActiveTab(activeTab);
        console.log("Changes accepted");
      },
      onReject: () => {
        setState((prev) => ({ ...prev, code: originalContent.split("\n") }));
        setFileContents((prev) => ({ ...prev, [activeTab]: originalContent }));
        // Close diff tab and clear state
        const diffPath = `diff://${activeTab}`;

        setOpenTabs((prev) => prev.filter((t) => t.path !== diffPath));
        setDiffTabs((prev) => {
          const newDiffTabs = { ...prev };
          delete newDiffTabs[diffPath];
          return newDiffTabs;
        });

        // Focus the original file tab
        setActiveTab(activeTab);
        console.log("Changes rejected");
      },
    };

    openDiffTab(diffData);
  };

  // Restore diff state when switching tabs (memoized to prevent re-renders)
  // SKIP during initial file restoration to prevent false diffs on app load
  useEffect(() => {
    // Don't detect diffs while files are being restored on app load
    if (isRestoringFiles) {
      return;
    }

    // DISABLED: Automatic diff detection on tab switch
    // Diffs should only appear for AI-suggested changes, not for normal user edits
    // The auto-save feature handles saving user changes automatically
    // AI suggestions trigger diffs via the OPEN_DIFF_TAB event
  }, [activeTab, fileContents, originalContents, isRestoringFiles]);

  // Auto-open diff tab - DISABLED
  // Diff tabs are now ONLY opened via OPEN_DIFF_TAB event from AI agent
  // The event handler at the top of this file already calls openDiffTab directly
  // This effect was causing unwanted diff tabs to appear

  // Quick diff viewer function
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const viewCurrentDiff = () => {
    testDiffEditor();
  };

  const resolveDiffEditorHunk = useCallback(
    (
      diffPath: string,
      hunkId: string,
      sessionVersion: number,
      action: "accept" | "reject",
    ) => {
      if (!diffPath || !hunkId) {
        return;
      }

      // Compute the resolution OUTSIDE the setDiffTabs updater. State updaters
      // must be pure — under React.StrictMode they are invoked twice, which
      // previously double-emitted CHAT_HUNK_RESOLVED / CHAT_FILE_RESOLVED and
      // double-incremented the session version.
      const existing = diffTabsRef.current[diffPath];
      if (!existing?.session) {
        return;
      }

      const currentSession = existing.session;
      if (currentSession.sessionVersion !== sessionVersion) {
        return;
      }

      const nextSessionVersion =
        (diffSessionVersionRef.current[existing.filePath] || currentSession.sessionVersion) + 1;
      diffSessionVersionRef.current = {
        ...diffSessionVersionRef.current,
        [existing.filePath]: nextSessionVersion,
      };

      const nextSession = resolveDiffHunk(currentSession, hunkId, action, {
        version: nextSessionVersion,
      });
      const nextActiveHunkId = getNextActiveDiffHunkId(
        currentSession,
        hunkId,
        nextSession,
      );
      const remainingHunks = nextSession.hunks.length;
      const allResolved = remainingHunks === 0;

      const resolvedFilePath = existing.filePath;
      const resolvedFileExisted = existing.fileExisted !== false;
      const resolvedNewContent = nextSession.modifiedContent;
      const resolvedOldContent = nextSession.originalContent;

      const nextEntry = {
        ...existing,
        originalContent: nextSession.originalContent,
        modifiedContent: nextSession.modifiedContent,
        diffContent: nextSession.diffContent,
        linesAdded: nextSession.linesAdded,
        linesRemoved: nextSession.linesRemoved,
        session: nextSession,
        activeHunkId: nextActiveHunkId,
        resolved: allResolved,
      };

      // Sync the ref immediately so rapid successive resolutions (before the
      // next render commits) validate against the fresh session version.
      diffTabsRef.current = { ...diffTabsRef.current, [diffPath]: nextEntry };

      setDiffTabs((prev) => {
        // The tab may have been closed between the ref read and this update.
        if (!prev[diffPath]?.session) {
          return prev;
        }

        return {
          ...prev,
          [diffPath]: nextEntry,
        };
      });

      eventBus.emit(Events.CHAT_HUNK_RESOLVED, {
        filePath: resolvedFilePath,
        hunkId,
        action,
        remainingHunks,
        sessionVersion: nextSessionVersion,
        fileExisted: resolvedFileExisted,
        newContent: resolvedNewContent,
        oldContent: resolvedOldContent,
        diffContent: nextSession.diffContent,
        linesAdded: nextSession.linesAdded,
        linesRemoved: nextSession.linesRemoved,
      });

      // When all hunks are resolved, write the file directly (matching the
      // Accept All / Undo All toolbar pattern) rather than emitting a raw
      // CHAT_FILE_RESOLVED which would trigger a second file-write attempt
      // and redundant UI updates after CHAT_HUNK_RESOLVED already settled the UI.
      if (allResolved) {
        const onComplete = (result: { success: boolean }) => {
          if (!result?.success) {
            return;
          }
          eventBus.emit(Events.CHAT_FILE_RESOLVED, {
            filePath: resolvedFilePath,
            action,
            fileExisted: resolvedFileExisted,
            newContent: resolvedNewContent,
            oldContent: resolvedOldContent,
            skipDiffCloseDispatch: true,
          });
        };

        if (action === "accept") {
          void closeDiffTabHandlerRef.current(
            createAcceptCloseDiffPayload(
              { filePath: resolvedFilePath, newContent: resolvedNewContent },
              onComplete,
            ),
          );
        } else {
          void closeDiffTabHandlerRef.current(
            createUndoCloseDiffPayload(
              {
                filePath: resolvedFilePath,
                oldContent: resolvedOldContent,
                fileExisted: resolvedFileExisted,
              },
              onComplete,
            ),
          );
        }
      }
    },
    [],
  );

  const {
    language,
    code,
    isRateLimited,
  } = state;

  const leftEditorCode = code;
  const leftEditorDiffs: any[] = [];

  const pendingRightDiff =
    rightPaneCurrentFile && !rightPaneCurrentFile.isDiff
      ? diffTabs[`diff://${rightPaneCurrentFile.path}`]
      : undefined;
  const hasPendingRightDiff = Boolean(
    pendingRightDiff && pendingRightDiff.resolved !== true,
  );
  const rightEditorCode = hasPendingRightDiff
    ? (pendingRightDiff?.modifiedContent ?? rightPaneState.code)
    : rightPaneState.code;
  const rightEditorDiffs = hasPendingRightDiff
    ? (pendingRightDiff?.session?.hunks || [])
    : [];

  const showEmptyWorkspaceState =
    shouldShowEmptyWorkspaceState({
      summary: workspaceSummary,
      currentFile,
      activeTab,
    });

  const welcomeTitle = workspaceSummary.isDefinitelyEmpty
    ? "Empty folder opened"
    : "Welcome to AIRIS";
  const welcomeSubtitle = workspaceSummary.isDefinitelyEmpty
    ? "Create your first file to start editing in AIRIS."
    : "No file is currently open. Open one to start editing.";

  // Keyboard shortcuts
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const handleKeyDown = createAppKeydownHandler({
      isSettingsOpen,
      isSplitView,
      getActiveImageControls: () => {
        if (
          isSplitViewRef.current &&
          focusedPaneRef.current === "right" &&
          rightPaneCurrentFileRef.current?.isImage &&
          !isSvgFile(
            rightPaneCurrentFileRef.current?.name ||
            rightPaneCurrentFileRef.current?.path,
          )
        ) {
          return rightImageZoomControlsRef.current;
        }

        if (
          currentFileRef.current?.isImage &&
          !isSvgFile(currentFileRef.current?.name || currentFileRef.current?.path)
        ) {
          return leftImageZoomControlsRef.current;
        }

        return null;
      },
      toggleTerminal: () => setIsTerminalOpen((prev) => !prev),
      toggleSidebar: () => setIsSidebarVisible((prev) => !prev),
      toggleChatBot: () =>
        setIsChatBotVisible((prev) => {
          const next = !prev;
          if (!next) setIsChatFullscreen(false);
          return next;
        }),
      focusQuickOpen: () => eventBus.emit(Events.FOCUS_FILE_QUICK_OPEN),
      toggleSettings: () => setIsSettingsOpen((prev) => !prev),
      closeSettings: () => setIsSettingsOpen(false),
      saveCurrentFile,
      viewCurrentDiff,
      openSplitView,
      closeSplitView,
      setUiZoom: setGlobalZoom,
    });

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [
    isSettingsOpen,
    isSplitView,
    openSplitView,
    closeSplitView,
    saveCurrentFile,
    viewCurrentDiff,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show loading indicator while restoring
  const regularTabsCount = persistedData.openTabs.filter(
    (t) => !t.path?.startsWith("diff://") && !isReleaseNotesTabPath(t.path),
  ).length;

  const openReleaseNotesTab = useCallback(
    (markdown: string, appVersion: string, tagName?: string) => {
      const normalizedTag = tagName?.trim() || normalizeVersionTag(appVersion) || appVersion;
      const tabPath = buildReleaseNotesTabPath(normalizedTag || "latest");
      const tabName = `Release Notes (${normalizedTag || appVersion})`;

      const releaseTab = {
        name: tabName,
        path: tabPath,
        type: "code",
        content: markdown,
        readOnly: true,
        isReleaseNotes: true,
        skipGitDiffTracking: true,
      };

      setOpenTabs((prev) => {
        const existing = prev.find((tab) => tab.path === tabPath);
        if (existing) {
          return prev.map((tab) =>
            tab.path === tabPath ? { ...tab, ...releaseTab, content: markdown } : tab,
          );
        }

        return [...prev, releaseTab];
      });

      setFileContents((prev) => ({
        ...prev,
        [tabPath]: markdown,
      }));

      setActiveTab(tabPath);
      setCurrentFile(releaseTab);
      setState((prevState) => ({
        ...prevState,
        language: detectLanguageFromFilename("RELEASE_NOTES.md"),
        code: markdown.split("\n"),
      }));
    },
    [],
  );

  const openExtensionTab = useCallback(
    (extension: ExtensionAddon) => {
      if (!extension?.id || !extension?.name) {
        return;
      }

      const tabPath = getExtensionTabPath(extension.id);
      const tabName = `Extensions: ${extension.name}`;
      const docsUrl =
        typeof extension.docsUrl === "string" ? extension.docsUrl.trim() : "";
      const hasDocsUrl = docsUrl.length > 0;
      const markdown = buildExtensionTabMarkdown({
        ...extension,
        docsUrl: hasDocsUrl ? docsUrl : "Not provided",
      });
      const htmlEmbeddable = hasDocsUrl && isLikelyEmbeddableHtmlUrl(docsUrl);

      const extensionTab = {
        name: tabName,
        path: tabPath,
        type: "code",
        content: markdown,
        readOnly: true,
        isExtensionTab: true,
        isHtmlPage: hasDocsUrl,
        htmlUrl: hasDocsUrl ? docsUrl : undefined,
        htmlEmbeddable,
        skipGitDiffTracking: true,
      };

      setOpenTabs((prev) => {
        const existing = prev.find((tab) => tab.path === tabPath);
        if (existing) {
          return prev.map((tab) =>
            tab.path === tabPath ? { ...tab, ...extensionTab, content: markdown } : tab,
          );
        }

        return [...prev, extensionTab];
      });

      setFileContents((prev) => ({
        ...prev,
        [tabPath]: markdown,
      }));

      setActiveTab(tabPath);
      setCurrentFile(extensionTab);
      setState((prevState) => ({
        ...prevState,
        language: detectLanguageFromFilename("EXTENSION.md"),
        code: markdown.split("\n"),
      }));
    },
    [],
  );

  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.OPEN_EXTENSION_TAB, (payload) => {
      if (!payload || typeof payload !== "object") {
        return;
      }

      const extension = payload as Partial<ExtensionAddon>;

      if (!extension.id || !extension.name) {
        return;
      }

      const docsUrl =
        typeof extension.docsUrl === "string" ? extension.docsUrl.trim() : "";

      openExtensionTab({
        id: extension.id,
        name: extension.name,
        publisher: extension.publisher || "unknown",
        description: extension.description || "No description provided.",
        docsUrl,
        status: extension.status || "Available",
      });
    });

    return () => unsubscribe();
  }, [openExtensionTab]);

  const fetchReleaseForVersion = useCallback(async (appVersion: string) => {
    const normalizedTag = normalizeVersionTag(appVersion);
    const tagCandidates = buildReleaseTagCandidates(appVersion);
    const apiCandidates = tagCandidates.map(
      (tag) => `${GITHUB_RELEASES_API}/tags/${encodeURIComponent(tag)}`,
    );

    for (const apiUrl of apiCandidates) {
      try {
        const response = await fetch(apiUrl, {
          headers: {
            Accept: "application/vnd.github+json",
          },
        });

        if (!response.ok) {
          continue;
        }

        const release = await response.json();
        if (release && typeof release === "object") {
          return release;
        }
      } catch (error) {
        console.warn(`[update] Failed to load release metadata from ${apiUrl}:`, error);
      }
    }

    try {
      const listResponse = await fetch(`${GITHUB_RELEASES_API}?per_page=30`, {
        headers: {
          Accept: "application/vnd.github+json",
        },
      });

      if (listResponse.ok) {
        const releases = await listResponse.json();
        if (Array.isArray(releases)) {
          const matched = releases.find((release) =>
            typeof release?.tag_name === "string" &&
            isSameReleaseVersion(release.tag_name, appVersion),
          );

          if (matched && typeof matched === "object") {
            return matched;
          }
        }
      }
    } catch (error) {
      console.warn("[update] Failed to load release list for version matching:", error);
    }

    try {
      const latestResponse = await fetch(`${GITHUB_RELEASES_API}/latest`, {
        headers: {
          Accept: "application/vnd.github+json",
        },
      });

      if (latestResponse.ok) {
        const latestRelease = await latestResponse.json();
        if (
          latestRelease &&
          typeof latestRelease === "object" &&
          typeof latestRelease.tag_name === "string" &&
          isSameReleaseVersion(latestRelease.tag_name, appVersion)
        ) {
          return latestRelease;
        }
      }
    } catch (error) {
      console.warn("[update] Failed to load latest release metadata:", error);
    }

    return {
      tag_name: normalizedTag,
      name: `Iris ${normalizedTag}`,
      body: "Release notes for this installed version are unavailable right now. Open the source link below for details.",
      html_url: `https://github.com/osimuka/iris/releases/tag/${encodeURIComponent(normalizedTag)}`,
    };
  }, []);

  const fetchLatestRelease = useCallback(async () => {
    try {
      const latestResponse = await fetch(`${GITHUB_RELEASES_API}/latest`, {
        headers: {
          Accept: "application/vnd.github+json",
        },
      });

      if (latestResponse.ok) {
        const latestRelease = await latestResponse.json();
        if (latestRelease && typeof latestRelease === "object") {
          return latestRelease;
        }
      }
    } catch (error) {
      console.warn("[update] Failed to load latest release metadata:", error);
    }

    return {
      tag_name: "latest",
      name: "Iris Latest Release",
      body: "Latest release notes are unavailable right now. Open the source link below for details.",
      html_url: LATEST_RELEASE_URL,
    };
  }, []);

  useEffect(() => {
    if (!isTauri() || isRestoringFiles) {
      return;
    }

    let cancelled = false;

    const checkForAppUpdate = async () => {
      try {
        const { getVersion } = await tauriImport("@tauri-apps/api/app");
        const currentVersion = await getVersion();

        if (!currentVersion) {
          return;
        }

        const lastSeenVersion = window.localStorage.getItem(RELEASE_NOTES_STORAGE_KEY);

        if (lastSeenVersion && lastSeenVersion !== currentVersion) {
          const release = await fetchReleaseForVersion(currentVersion);
          if (cancelled) {
            return;
          }

          const markdown = buildReleaseNotesMarkdown(release, currentVersion);
          openReleaseNotesTab(markdown, currentVersion, release.tag_name);
        }

        window.localStorage.setItem(RELEASE_NOTES_STORAGE_KEY, currentVersion);
      } catch (error) {
        console.warn("[update] Unable to check current app version:", error);
      }
    };

    checkForAppUpdate();

    return () => {
      cancelled = true;
    };
  }, [fetchReleaseForVersion, openReleaseNotesTab, isRestoringFiles]);

  const handleAppUpdate = useCallback(async () => {
    try {
      const latestRelease = await fetchLatestRelease();
      const latestVersion =
        typeof latestRelease.tag_name === "string" && latestRelease.tag_name.trim()
          ? latestRelease.tag_name.trim()
          : "latest";
      const markdown = buildReleaseNotesMarkdown(latestRelease, latestVersion);
      openReleaseNotesTab(markdown, latestVersion, latestRelease.tag_name);
    } catch (error) {
      console.warn("[update] Failed to open in-app latest release notes:", error);

      if (isTauri()) {
        const { open } = await tauriImport("@tauri-apps/api/shell");
        await open(LATEST_RELEASE_URL);
        return;
      }

      window.open(LATEST_RELEASE_URL, "_blank", "noopener,noreferrer");
    }
  }, [fetchLatestRelease, openReleaseNotesTab]);

  useEffect(() => {
    const activeDiffEntry = activeTab?.startsWith("diff://")
      ? diffTabs[activeTab]
      : undefined;
    console.log("[DIFF-TRACE] App render gate", {
      activeTab,
      isDiffTab: Boolean(activeTab?.startsWith("diff://")),
      hasDiffEntry: Boolean(activeDiffEntry),
      openTabCount: openTabs.length,
      diffTabCount: Object.keys(diffTabs).length,
      editor: activeDiffEntry
        ? activeDiffEntry.readOnly
          ? "git"
          : "editable"
        : "none",
    });
  }, [activeTab, diffTabs, openTabs]);

  if (isRestoringFiles && regularTabsCount > 0) {
    return (
      <>
        <NativeMenuEventBridge />
        <div
          className="app"
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            height: "100vh",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div>Restoring your workspace...</div>
          <div style={{ fontSize: "12px", opacity: 0.7 }}>
            Loading {regularTabsCount} file(s)
          </div>
        </div>
      </>
    );
  }

  return (
    <AgentProvider>
      <NativeMenuEventBridge />
      <FileContext.Provider
        value={{
          openFile,
          openFileAsPreview,
          currentFile,
          dirtyByPath,
          saveCurrentFile,
          closeAllTabs: () => {
            cleanupBlobUrlsForTabs(openTabs, "closeAllTabs");

            setOpenTabs([]);
            setActiveTab(null);
            setCurrentFile(null);
            setFileContents({});
            setFileHandles({});
            setState((prev) => ({
              ...prev,
              code: [""],
            }));
          },
        }}
      >
        <div className="app">
          <Header
            isSidebarVisible={isSidebarVisible}
            isPanelVisible={isTerminalOpen}
            isSecondarySidebarVisible={isChatBotVisible}
            layoutArrangement={layoutArrangement}
            onToggleChatBot={() =>
              setIsChatBotVisible((prev) => {
                const next = !prev;
                if (!next) setIsChatFullscreen(false);
                return next;
              })
            }
            onToggleSidebar={() => setIsSidebarVisible((prev) => !prev)}
            onToggleTerminal={() => setIsTerminalOpen((prev) => !prev)}
            onToggleSettings={() => setIsSettingsOpen((prev) => !prev)}
            onUpdateApp={handleAppUpdate}
            onLayoutArrangementChange={setLayoutArrangement}
          />

          <div className="body">
            <div
              className={`main-content ${
                isTerminalOpen ? "with-terminal" : ""
              }`}
            >
              {/*
                * Kept mounted while chat is fullscreen (only hidden) so the
                * Sidebar subtree below survives the toggle. Unmounting it would
                * also destroy the portal target the sidebar resolves once on
                * mount, stranding the activity bar on restore.
                */}
              {isSidebarVisible && (
                <div
                  id="sidebar-activity-bar-host"
                  className="sidebar-activity-bar-host"
                  style={{ display: isChatFullscreen ? "none" : undefined }}
                />
              )}

              {/*
                * Single stable Sidebar mount — same rationale as the ChatBot
                * panel below. Sidebar keeps transient state locally (typed
                * commit message, source filter, selected path, active tab), so
                * unmounting it on fullscreen would silently discard a user's
                * in-progress work. Hide the panel's presentation instead.
                */}
              {isSidebarVisible && (
                <ResizablePanel
                  defaultWidth={300}
                  minWidth={48}
                  maxWidth={600}
                  side={
                    layoutArrangement === "assistant-editor-sidebar"
                      ? "right"
                      : layoutArrangement === "editor-sidebar-assistant"
                        ? "between"
                        : "left"
                  }
                  storageKey="sidebar"
                  forceWidth={isSidebarPanelExpanded ? null : 0}
                  snapThreshold={120}
                  hideResizeHandle={isChatFullscreen}
                  style={{
                    display: isChatFullscreen ? "none" : undefined,
                    order:
                      layoutArrangement === "assistant-editor-sidebar"
                        ? 2
                        : layoutArrangement === "editor-sidebar-assistant"
                          ? 1
                          : 0,
                  }}
                  onSnap={() => {
                    setIsSidebarPanelExpanded(false);
                  }}
                  onExpand={() => {
                    setIsSidebarPanelExpanded(true);
                  }}
                >
                  <Sidebar
                    isExpanded={isSidebarPanelExpanded}
                    onExpandedChange={(expanded: boolean) => {
                      setIsSidebarPanelExpanded(expanded);
                    }}
                  />
                </ResizablePanel>
              )}

              <div
                className={`editor-column${isTerminalOpen ? " has-terminal" : ""}`}
                style={{
                  display: isChatFullscreen ? "none" : undefined,
                  order:
                    layoutArrangement === "editor-sidebar-assistant"
                      ? 0
                      : layoutArrangement === "sidebar-assistant-editor"
                        ? 2
                        : 1,
                }}
              >
                <div
                  className={`editor-container${
                    isSplitView ? " split-view" : ""
                  }`}
                  ref={splitContainerRef}
                  onClick={() => {
                    if (focusedPane !== "left") setFocusedPane("left");
                  }}
                >
                  {/* Left editor pane */}
                  <div
                    className={`editor-pane${
                      isSplitView && focusedPane === "left"
                        ? " pane-focused"
                        : ""
                    }`}
                    style={
                      isSplitView
                        ? {
                            flexGrow: splitRatio,
                            flexShrink: 1,
                            flexBasis: 0,
                            minWidth: 0,
                        }
                        : undefined
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      if (focusedPane !== "left") setFocusedPane("left");
                    }}
                  >
                    <TabBar
                      openTabs={openTabs.map((tab) => ({
                        ...tab,
                        isDirty: !!dirtyByPath[tab.path],
                      }))}
                      activeTab={activeTab}
                      onTabClick={switchTab}
                      onTabClose={closeTab}
                      onOpenAsPreview={openTabAsPreview}
                      onAddFileToChat={addTabFileToChat}
                      onCloseOtherTabs={closeOtherTabs}
                      onCloseTabsToRight={closeTabsToRight}
                      onSplit={openSplitView}
                      isSplitActive={isSplitView}
                      isFocused={isSplitView && focusedPane === "left"}
                    />
                    {/* Render GitDiffEditor for read-only source-control diffs; otherwise DiffEditor with hunk Keep/Undo */}
                    {activeTab &&
                      activeTab.startsWith("diff://") &&
                      diffTabs[activeTab] ? (
                      <>
                        {diffTabs[activeTab].readOnly ? (
                          <GitDiffEditor
                            key={`${activeTab}-readonly`}
                            filePath={diffTabs[activeTab].filePath}
                            editorZoom={editorZoom}
                            oldCode={
                              diffTabs[activeTab].originalContent ??
                              diffTabs[activeTab].session?.originalContent ??
                              originalContents[diffTabs[activeTab].filePath]?.content ??
                              ""
                            }
                            newCode={
                              diffTabs[activeTab].modifiedContent ??
                              diffTabs[activeTab].session?.modifiedContent ??
                              diffTabs[activeTab].defaultContent ??
                              ""
                            }
                          />
                        ) : (
                          <DiffEditor
                            key={`${activeTab}-editable`}
                            filePath={diffTabs[activeTab].filePath}
                            editorZoom={editorZoom}
                            originalContent={
                              diffTabs[activeTab].originalContent ??
                              diffTabs[activeTab].session?.originalContent ??
                              originalContents[diffTabs[activeTab].filePath]?.content ??
                              ""
                            }
                            modifiedContent={
                              diffTabs[activeTab].modifiedContent ??
                              diffTabs[activeTab].session?.modifiedContent ??
                              ""
                            }
                            defaultContent={diffTabs[activeTab].defaultContent ?? ""}
                            hunks={diffTabs[activeTab].session?.hunks || []}
                            activeHunkId={diffTabs[activeTab].activeHunkId}
                            onSelectHunk={(hunkId) => {
                              setDiffTabs((prev) => {
                                const existing = prev[activeTab];
                                if (!existing) {
                                  return prev;
                                }

                                return {
                                  ...prev,
                                  [activeTab]: {
                                    ...existing,
                                    activeHunkId: hunkId,
                                  },
                                };
                              });
                            }}
                            onAcceptHunk={(hunkId, sessionVersion) =>
                              resolveDiffEditorHunk(
                                activeTab,
                                hunkId,
                                sessionVersion,
                                "accept",
                              )
                            }
                            onRejectHunk={(hunkId, sessionVersion) =>
                              resolveDiffEditorHunk(
                                activeTab,
                                hunkId,
                                sessionVersion,
                                "reject",
                              )
                            }
                            onAcceptAll={() => {
                              const diffEntry = diffTabs[activeTab];
                              if (!diffEntry?.filePath) {
                                return;
                              }

                              void closeDiffTabHandlerRef.current(
                                createAcceptCloseDiffPayload(
                                  {
                                    filePath: diffEntry.filePath,
                                    newContent:
                                      diffEntry.modifiedContent ??
                                      diffEntry.session?.modifiedContent ??
                                      "",
                                  },
                                  (result) => {
                                    if (!result?.success) {
                                      return;
                                    }

                                    eventBus.emit(Events.CHAT_FILE_RESOLVED, {
                                      filePath: diffEntry.filePath,
                                      action: "accept",
                                      fileExisted: diffEntry.fileExisted !== false,
                                      newContent:
                                        diffEntry.modifiedContent ??
                                        diffEntry.session?.modifiedContent ??
                                        "",
                                      oldContent:
                                        diffEntry.originalContent ??
                                        diffEntry.session?.originalContent ??
                                        "",
                                      skipDiffCloseDispatch: true,
                                    });
                                  },
                                ),
                              );
                            }}
                            onUndoAll={() => {
                              const diffEntry = diffTabs[activeTab];
                              if (!diffEntry?.filePath) {
                                return;
                              }

                              void closeDiffTabHandlerRef.current(
                                createUndoCloseDiffPayload(
                                  {
                                    filePath: diffEntry.filePath,
                                    oldContent:
                                      diffEntry.originalContent ??
                                      diffEntry.session?.originalContent ??
                                      "",
                                    fileExisted: diffEntry.fileExisted !== false,
                                  },
                                  (result) => {
                                    if (!result?.success) {
                                      return;
                                    }

                                    eventBus.emit(Events.CHAT_FILE_RESOLVED, {
                                      filePath: diffEntry.filePath,
                                      action: "reject",
                                      fileExisted: diffEntry.fileExisted !== false,
                                      newContent:
                                        diffEntry.modifiedContent ??
                                        diffEntry.session?.modifiedContent ??
                                        "",
                                      oldContent:
                                        diffEntry.originalContent ??
                                        diffEntry.session?.originalContent ??
                                        "",
                                      skipDiffCloseDispatch: true,
                                    });
                                  },
                                ),
                              );
                            }}
                            readOnly={true}
                          />
                        )}
                      </>
                    ) : currentFile &&
                      currentFile.isImage &&
                      !isSvgFile(currentFile.name || currentFile.path) ? (
                      renderImagePreview(currentFile, "left")
                    ) :
                      currentFile &&
                        currentFile.isHtmlPage &&
                        typeof currentFile.htmlUrl === "string" &&
                        currentFile.htmlUrl.trim().length > 0 ? (
                        renderHtmlPreview(currentFile)
                      ) : showEmptyWorkspaceState ? (
                        <div className="workspace-empty-state">
                          <div className="workspace-empty-card" role="status" aria-live="polite">
                            <div className="workspace-empty-logo" aria-hidden="true">
                              <IrisLogo
                                width={ICON_SIZE.illustration}
                                height={ICON_SIZE.illustration}
                              />
                            </div>
                            <div className="workspace-empty-hints">
                              <div className="workspace-empty-title">{welcomeTitle}</div>
                              <div className="workspace-empty-subtitle">{welcomeSubtitle}</div>
                              <div className="workspace-empty-actions">
                                <button
                                  type="button"
                                  className="workspace-empty-action workspace-empty-action-primary"
                                  onClick={() => setIsChatBotVisible(true)}
                                >
                                  Open chat
                                </button>
                                <button
                                  type="button"
                                  className="workspace-empty-action"
                                  onClick={() => eventBus.emit(Events.FOCUS_FILE_QUICK_OPEN)}
                                >
                                  Open a file
                                </button>
                              </div>
                              <div className="workspace-empty-shortcuts">
                                <div className="workspace-empty-shortcut-row">
                                  <span>Quick Open</span>
                                  <span className="workspace-empty-kbd">Cmd/Ctrl+P</span>
                                </div>
                                <div className="workspace-empty-shortcut-row">
                                  <span>Toggle Terminal</span>
                                  <span className="workspace-empty-kbd">Cmd/Ctrl+`</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <CodeEditor
                          onEditorMount={(editor, monaco) => mountExtensionRuntime(editor, monaco)}
                          code={leftEditorCode}
                          diffs={leftEditorDiffs}
                          onResolveDiff={() => { }}
                          onRejectDiff={() => { }}
                          onResolveAllDiffs={() => { }}
                          onChange={onCodeChange}
                          language={language}
                          onSelectLanguage={onSelectLanguage}
                          isRateLimited={isRateLimited}
                          waitingForDiffResolution={false}
                          onSuggestChanges={onSuggestChanges}
                          onCloseDiffAlert={() => { }}
                          currentFile={currentFile}
                          onSaveFile={saveCurrentFile}
                          onCursorMove={setCursorInfo}
                          isSidebarVisible={isSidebarVisible}
                          currentDiffData={null}
                          onViewDiff={viewCurrentDiff}
                          activeHunkId={undefined}
                          editorZoom={editorZoom}
                          onActiveDiffChange={() => { }}
                          previewRevealState={{}}
                          onRevealPreviewContext={() => { }}
                          onLspStatusChange={setLspStatus}
                          onLspStatusMessageChange={setLspStatusMessage}
                          onLspLanguageChange={setLspLanguage}
                          onCursorPositionChange={setEditorCursorPosition}
                          onSelectionInfoChange={setEditorSelectionInfo}
                          onTotalLinesChange={setEditorTotalLines}
                          onOvertypeModeChange={setEditorOvertypeMode}
                          onWordWrapChange={setEditorWordWrap}
                          onRenderWhitespaceChange={setEditorRenderWhitespace}
                          onTabSizeChange={setEditorTabSize}
                          onInsertSpacesChange={setEditorInsertSpaces}
                          onFormatOnSaveChange={setEditorFormatOnSave}
                          onAutoSaveChange={setEditorAutoSave}
                          onShowRulerChange={setEditorShowRuler}
                          onShowLanguageDropdownChange={setEditorShowLanguageDropdown}
                          onShowTabSizeDropdownChange={setEditorShowTabSizeDropdown}
                          onShowMarkdownPreviewChange={setEditorShowMarkdownPreview}
                          onShowSvgPreviewChange={setEditorShowSvgPreview}
                        />
                      )}
                  </div>

                  {/* Split divider */}
                  {isSplitView && (
                    <div
                      className="split-divider"
                      onPointerDown={handleSplitDividerPointerDown}
                      onKeyDown={handleSplitDividerKeyDown}
                      tabIndex={0}
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Resize split editor panes"
                      aria-valuemin={Math.round(
                        splitRatioAccessibilityBounds.minRatio * 100,
                      )}
                      aria-valuemax={Math.round(
                        splitRatioAccessibilityBounds.maxRatio * 100,
                      )}
                      aria-valuenow={Math.round(splitRatio * 100)}
                      aria-valuetext={`${Math.round(
                        splitRatio * 100,
                      )} percent width for left editor pane`}
                    />
                  )}

                  {/* Right editor pane */}
                  {isSplitView && (
                    <div
                      className={`editor-pane${
                        focusedPane === "right" ? " pane-focused" : ""
                      }`}
                      style={{
                        flexGrow: 1 - splitRatio,
                        flexShrink: 1,
                        flexBasis: 0,
                        minWidth: 0,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (focusedPane !== "right") setFocusedPane("right");
                      }}
                    >
                      <TabBar
                        openTabs={rightPaneTabs.map((tab) => ({
                          ...tab,
                          isDirty: !!dirtyByPath[tab.path],
                        }))}
                        activeTab={rightPaneActiveTab}
                        onTabClick={switchRightPaneTab}
                        onTabClose={closeRightPaneTab}
                        onOpenAsPreview={openRightPaneTabAsPreview}
                        onAddFileToChat={addRightPaneTabFileToChat}
                        onCloseOtherTabs={closeOtherRightPaneTabs}
                        onCloseTabsToRight={closeRightPaneTabsToRight}
                        isSplitActive={isSplitView}
                        isFocused={focusedPane === "right"}
                        isRightPane={true}
                        onClosePane={closeSplitView}
                      />
                      {rightPaneCurrentFile?.isImage &&
                      !isSvgFile(
                        rightPaneCurrentFile.name || rightPaneCurrentFile.path,
                      ) ? (
                        renderImagePreview(rightPaneCurrentFile, "right")
                      ) :
                        rightPaneCurrentFile?.isHtmlPage &&
                        typeof rightPaneCurrentFile?.htmlUrl === "string" &&
                        rightPaneCurrentFile.htmlUrl.trim().length > 0 ? (
                        renderHtmlPreview(rightPaneCurrentFile)
                        ) : rightPaneCurrentFile ? (
                          <CodeEditor
                            onEditorMount={(editor, monaco) => mountExtensionRuntime(editor, monaco)}
                            code={rightEditorCode}
                            diffs={rightEditorDiffs}
                            onResolveDiff={() => {}}
                            onRejectDiff={() => {}}
                            onResolveAllDiffs={() => {}}
                            onChange={onRightPaneCodeChange}
                            language={rightPaneState.language}
                            onSelectLanguage={(lang) =>
                              setRightPaneState((prev) => ({
                                ...prev,
                                language: lang,
                              }))
                            }
                            isRateLimited={false}
                            waitingForDiffResolution={false}
                            onSuggestChanges={() => {}}
                            onCloseDiffAlert={() => {}}
                            currentFile={
                              hasPendingRightDiff
                                ? { ...rightPaneCurrentFile, readOnly: true }
                                : rightPaneCurrentFile
                            }
                            onSaveFile={saveCurrentFile}
                            onCursorMove={() => {}}
                            isSidebarVisible={isSidebarVisible}
                            currentDiffData={null}
                            onViewDiff={() => {}}
                            activeHunkId={undefined}
                            editorZoom={editorZoom}
                            onActiveDiffChange={() => {}}
                            previewRevealState={{}}
                            onRevealPreviewContext={() => {}}
                            onLspStatusChange={setLspStatus}
                            onLspStatusMessageChange={setLspStatusMessage}
                            onLspLanguageChange={setLspLanguage}
                            onCursorPositionChange={setEditorCursorPosition}
                            onSelectionInfoChange={setEditorSelectionInfo}
                            onTotalLinesChange={setEditorTotalLines}
                            onOvertypeModeChange={setEditorOvertypeMode}
                            onWordWrapChange={setEditorWordWrap}
                            onRenderWhitespaceChange={setEditorRenderWhitespace}
                            onTabSizeChange={setEditorTabSize}
                            onInsertSpacesChange={setEditorInsertSpaces}
                            onFormatOnSaveChange={setEditorFormatOnSave}
                            onAutoSaveChange={setEditorAutoSave}
                            onShowRulerChange={setEditorShowRuler}
                            onShowLanguageDropdownChange={setEditorShowLanguageDropdown}
                            onShowTabSizeDropdownChange={setEditorShowTabSizeDropdown}
                            onShowMarkdownPreviewChange={setEditorShowMarkdownPreview}
                            onShowSvgPreviewChange={setEditorShowSvgPreview}
                          />
                        ) : (
                          <div className="editor-pane-empty">
                            <p>Open a file to edit here</p>
                          </div>
                        )}
                    </div>
                  )}
                </div>

                {/* Terminal Panel — always mounted so xterm state survives toggle cycles */}
                <div
                  className="terminal-container"
                  style={{
                    height: isTerminalOpen ? `${terminalHeight}px` : 0,
                    overflow: isTerminalOpen ? undefined : "hidden",
                    display: isTerminalOpen ? undefined : "none",
                  }}
                >
                  <div
                    className="terminal-resize-handle"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const startY = e.clientY;
                      /*
                       * Seed from the *rendered* height, not `terminalHeight`.
                       * The compact layout caps the terminal at a percentage of
                       * the column (App.css), so a restored 600px terminal can
                       * render at ~45% of a short column. Starting from the
                       * stale 600 would require dragging further than the
                       * window allows before the computed height dropped back
                       * under the cap, making resize appear dead.
                       */
                      const container = e.currentTarget
                        .parentElement as HTMLElement | null;
                      const startHeight = container
                        ? Math.round(container.getBoundingClientRect().height)
                        : terminalHeight;
                      // Commit it too, so the capped height is what gets
                      // persisted rather than the request it never honoured.
                      setTerminalHeight(startHeight);

                      const handleMouseMove = (e: MouseEvent) => {
                        const deltaY = startY - e.clientY;
                        const newHeight = Math.min(
                          Math.max(startHeight + deltaY, 100),
                          600,
                        );
                        setTerminalHeight(newHeight);
                      };

                      const handleMouseUp = () => {
                        document.removeEventListener("mousemove", handleMouseMove);
                        document.removeEventListener("mouseup", handleMouseUp);
                      };

                      document.addEventListener("mousemove", handleMouseMove);
                      document.addEventListener("mouseup", handleMouseUp);
                    }}
                  />
                  <Suspense fallback={<div className="terminal-panel-loading" />}>
                    <div style={{ display: extensionTerminal ? "none" : "contents" }}>
                      <LazyTerminalPanel
                        ref={terminalRef}
                        isOpen={isTerminalOpen}
                        onClose={() => setIsTerminalOpen(false)}
                        onToggle={() => setIsTerminalOpen((prev) => !prev)}
                        uiZoom={uiZoom}
                      />
                    </div>
                    {extensionTerminal && (
                      <ExtensionTerminalView
                        terminal={extensionTerminal}
                        onClose={() => extensionTerminal.dispose()}
                      />
                    )}
                  </Suspense>
                </div>
              </div>{/* end editor-column */}

              {/* Single stable ChatBot mount — only the wrapper's presentation
                  (fullscreen vs resizable) changes so ChatBot's local state
                  (draft, messages, in-flight generation) survives toggling. */}
              {isChatBotVisible && (
                <ResizablePanel
                  defaultWidth={400}
                  minWidth={300}
                  maxWidth={800}
                  side={
                    layoutArrangement === "assistant-editor-sidebar"
                      ? "left"
                      : layoutArrangement === "sidebar-assistant-editor"
                        ? "between"
                        : "right"
                  }
                  storageKey="chatbot"
                  hideResizeHandle={isChatFullscreen}
                  className={isChatFullscreen ? "chatbot-fullscreen-panel" : undefined}
                  style={
                    isChatFullscreen
                      ? { flex: "1 1 auto", width: "100%", minWidth: 0, order: 0 }
                      : {
                          order:
                            layoutArrangement === "assistant-editor-sidebar"
                              ? 0
                              : layoutArrangement === "sidebar-assistant-editor"
                                ? 1
                                : 2,
                        }
                  }
                >
                  <ChatBot
                    isExpanded={isChatBotVisible}
                    isFullscreen={isChatFullscreen}
                    pendingDiffChanges={pendingDiffChanges}
                    onHide={handleHideChatBot}
                    onToggleFullscreen={handleToggleChatFullscreen}
                    terminalRef={terminalRef}
                    onOpenTerminal={handleOpenTerminalFromChat}
                  />
                </ResizablePanel>
              )}
            </div>

            {/* Global Status Footer */}
            <StatusFooter
              gitBranch={gitBranch}
              editorCursorPosition={editorCursorPosition}
              editorGitBlame={editorGitBlame}
              editorSelectionInfo={editorSelectionInfo}
              lspStatus={lspStatus}
              lspStatusMessage={lspStatusMessage}
              lspLanguage={lspLanguage}
              editorTotalLines={editorTotalLines}
              editorOvertypeMode={editorOvertypeMode}
              editorWordWrap={editorWordWrap}
              editorRenderWhitespace={editorRenderWhitespace}
              editorFormatOnSave={editorFormatOnSave}
              editorAutoSave={editorAutoSave}
              editorShowLanguageDropdown={editorShowLanguageDropdown}
              languageLabel={language.label}
              editorShowRuler={editorShowRuler}
              editorInsertSpaces={editorInsertSpaces}
              editorTabSize={editorTabSize}
              onToggleOvertypeMode={() => setEditorOvertypeMode((v) => !v)}
              onToggleWordWrap={() => setEditorWordWrap((v) => (v === "on" ? "off" : "on"))}
              onCycleRenderWhitespace={() => setEditorRenderWhitespace((v) => (v === "none" ? "selection" : v === "selection" ? "all" : "none"))}
              onToggleFormatOnSave={() => setEditorFormatOnSave((v) => !v)}
              onToggleAutoSave={() => setEditorAutoSave((v) => !v)}
              onToggleLanguageDropdown={() => setEditorShowLanguageDropdown((v) => !v)}
              onToggleRuler={() => setEditorShowRuler((v) => !v)}
              onToggleTabSizeDropdown={() => setEditorShowTabSizeDropdown((v) => !v)}
            />

          </div>

          {/* Settings Modal */}
          <Suspense fallback={null}>
            <LazySettings
              isOpen={isSettingsOpen}
              onClose={() => setIsSettingsOpen(false)}
              uiZoom={uiZoom}
              onUiZoomChange={setGlobalZoom}
            />
          </Suspense>
        </div>
      </FileContext.Provider>
    </AgentProvider>
  );
};

export default withRouter(withAuth(App));
