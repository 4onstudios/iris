import React, { useState, createContext, useEffect, useRef } from "react";

import withAuth from "../auth/withAuth";
import Header from "../containers/Header";
import CodeEditor, {
  detectLanguageFromFilename,
} from "../containers/CodeEditor";
import ChatBot from "../containers/ChatBot";
import TabBar from "../components/TabBar";
import ResizablePanel from "../components/ResizablePanel";
import DiffViewer from "../components/DiffViewer";
import {
  saveOpenTabs,
  loadOpenTabs,
  loadAllFileHandles,
  saveFileHandle,
  loadDirectoryHandle,
} from "../library/fileSystemDB";
import {
  saveFileWithFeedback,
  isFileWritable,
  writeFileContent,
} from "../library/fileOperations";
import ObservabilityDashboard from "../components/ObservabilityDashboard";
import TerminalPanel from "../components/TerminalPanel";
import Settings from "../components/Settings";

import {
  OLD_CODE_LABEL,
  NEW_CODE_LABEL,
  DEFAULT_LANGUAGE,
} from "../library/constants";
import { withRouter, updateDiffIndexing, diffCode } from "../library/utilities";
import { diffLines } from "diff";

import { codeEditOpenAI } from "../api/chatgpt";
import { codeEditClaude } from "../api/anthropic";

import { ObservabilityProvider } from "../contexts/ObservabilityContext";
import { AgentProvider } from "../contexts/AgentContext";
import { useWorkspace, WorkspaceProvider } from "../contexts/WorkspaceContext";
import {
  useFileTracking,
  useSmartContext,
} from "../library/observabilityHooks";
import { tauriImport } from "../library/tauriImport";
import { eventBus, Events } from "../library/eventBus";
import { isTauri } from "../library/tauri";
import { isImageFile } from "../library/fileTypes";
import { useKnowledgeGraph } from "../library/useKnowledgeGraph";

import "../styles/App.css";
import "../styles/ImagePreview.css";
import Sidebar from "../containers/SideBar";

// Create context for file operations
export const FileContext = createContext();

const App = (props) => {
  const [state, setState] = useState({
    language: DEFAULT_LANGUAGE,
    code: ["# Paste your code here"],
    errorMessage: "",
    diffs: [],
    waitingForDebug: false,
    waitingForSuggestedChanges: false,
    suggestedMessages: [],
    waitingForDiffResolution: false,
    shouldUpdateContext: true,
    isRateLimited: false,
  });

  const [persistedData] = useState(() => loadOpenTabs());
  const [openTabs, setOpenTabs] = useState([]);
  const [activeTab, setActiveTab] = useState(null);
  const [fileContents, setFileContents] = useState({});
  const [fileHandles, setFileHandles] = useState({});
  const [isSidebarVisible, setIsSidebarVisible] = useState(true);
  const [isSidebarPanelExpanded, setIsSidebarPanelExpanded] = useState(true);
  const [isChatBotVisible, setIsChatBotVisible] = useState(true);
  const [currentFile, setCurrentFile] = useState(null);
  const [cursorInfo, setCursorInfo] = useState(null);
  // Only consider regular tabs (not diff tabs) for restoration
  const [isRestoringFiles, setIsRestoringFiles] = useState(
    persistedData.openTabs &&
      persistedData.openTabs.filter((t) => !t.path?.startsWith("diff://"))
        .length > 0
  );
  const [isObservabilityOpen, setIsObservabilityOpen] = useState(false);
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [terminalHeight, setTerminalHeight] = useState(250);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Diff tabs state - stores diff data for each diff tab
  const [diffTabs, setDiffTabs] = useState({});

  // Track original file contents
  const [originalContents, setOriginalContents] = useState({});

  // Track current diff data for active file
  const [currentDiffData, setCurrentDiffData] = useState(null);

  // VS Code style: Diffs are session-only, no persistence
  // Clear diff state on app load for clean slate
  useEffect(() => {
    console.log(
      "🧹 App loaded - starting with clean diff state (VS Code style)"
    );
    setDiffTabs({});
    setCurrentDiffData(null);
  }, []);

  // originalContents is session-only (not persisted to localStorage)
  // This prevents false diffs when reloading the app

  // Observability hooks
  const { trackFileOpen, trackFileClose, trackCodeChange } = useFileTracking();
  const { queryContext } = useSmartContext();
  const { updateCurrentFile } = useWorkspace();

  // Knowledge graph integration
  const { parseFile, getCodeSummary } = useKnowledgeGraph();

  // Ref to track current file content without triggering re-renders
  const fileContentsRef = useRef(fileContents);
  const originalContentsRef = useRef(originalContents);
  const saveTimeoutRef = useRef(null);
  const currentFileRef = useRef(currentFile);
  const activeTabRef = useRef(activeTab);
  const isSwitchingTabRef = useRef(false); // Flag to prevent auto-save on tab switch
  const lastSaveRef = useRef({}); // Track last save time per file to prevent duplicates
  const savingInProgressRef = useRef({}); // Track files currently being saved

  // Keep refs in sync with state
  useEffect(() => {
    fileContentsRef.current = fileContents;
  }, [fileContents]);

  useEffect(() => {
    originalContentsRef.current = originalContents;
  }, [originalContents]);

  useEffect(() => {
    currentFileRef.current = currentFile;
  }, [currentFile]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Smart file polling for auto-reload - only when safe
  useEffect(() => {
    if (!isTauri() || !currentFile?.handle?.isTauri) return;

    console.log(
      "🔍 Setting up smart file polling for:",
      currentFile.handle.path
    );

    const intervalId = setInterval(async () => {
      try {
        // Skip polling if a save is in progress for this file
        if (savingInProgressRef.current[currentFile.path]) {
          console.log("⏳ Skipping polling: save in progress");
          return;
        }

        // Skip polling only if there were very recent editor changes (within 5 seconds)
        const lastChangeTime = window.lastEditorChange || 0;
        const timeSinceLastChange = Date.now() - lastChangeTime;

        if (timeSinceLastChange < 5000) {
          return;
        }

        const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
        const diskContent = await readTextFile(currentFile.handle.path);
        const currentContent = fileContentsRef.current[currentFile.path] || "";

        if (diskContent !== currentContent) {
          console.log("📝 File content changed externally, reloading...");

          setFileContents((prev) => ({
            ...prev,
            [currentFile.path]: diskContent,
          }));

          setState((prev) => ({
            ...prev,
            code: diskContent.split("\n"),
          }));
        }
      } catch (err) {
        console.error("❌ Error reading file:", err);
      }
    }, 3000); // Increased from 1500ms

    return () => clearInterval(intervalId);
  }, [currentFile?.path, currentFile?.handle?.path]);

  /* Sync current file and cursor info with workspace context */
  useEffect(() => {
    if (currentFile) {
      const fileWithCursor = cursorInfo
        ? { ...currentFile, cursorInfo }
        : currentFile;
      updateCurrentFile(fileWithCursor);
    }
  }, [currentFile, cursorInfo, updateCurrentFile]);

  /* Listen for diff tab open events */
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.OPEN_DIFF_TAB, (diffData) => {
      console.log("📊 Received OPEN_DIFF_TAB event:", diffData);
      openDiffTab(diffData);
    });

    return () => unsubscribe();
  }, []); // No dependencies needed - openDiffTab uses functional updates

  /* Listen for close specific diff tab event */
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(
      Events.CLOSE_DIFF_TAB,
      ({ filePath }) => {
        console.log("📢 Received CLOSE_DIFF_TAB event for:", filePath);
        const diffPath = `diff://${filePath}`;

        // Close the specific diff tab
        setOpenTabs((prev) => prev.filter((tab) => tab.path !== diffPath));

        // Clear diff data for this tab
        setDiffTabs((prev) => {
          const newDiffTabs = { ...prev };
          delete newDiffTabs[diffPath];
          return newDiffTabs;
        });

        // If this was the active tab, switch to the original file
        if (activeTab === diffPath) {
          setActiveTab(filePath);
        }

        console.log("✅ Diff tab closed for:", filePath);
      }
    );

    return () => unsubscribe();
  }, [activeTab]);

  /* Listen for clear all diffs event from chat - VS Code style */
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.CLEAR_ALL_DIFFS, () => {
      console.log(
        "📢 Received CLEAR_ALL_DIFFS event - closing all diff tabs (VS Code style)"
      );

      // Close all diff tabs
      setOpenTabs((prev) =>
        prev.filter((tab) => !tab.path.startsWith("diff://"))
      );

      // Clear all diff data
      setDiffTabs({});

      // Clear current diff data
      setCurrentDiffData(null);

      console.log("✅ All diff tabs cleared (session-only)");
    });

    return () => unsubscribe();
  }, []);

  /* Save tabs when they change */
  useEffect(() => {
    if (openTabs.length > 0) {
      // Only save regular tabs, not diff tabs (diff tabs are session-only)
      // Use path prefix as the canonical check - diff:// paths are always diff tabs
      const regularTabs = openTabs.filter((t) => !t.path.startsWith("diff://"));

      // If no regular tabs to save, skip persistence entirely
      if (regularTabs.length === 0) {
        return;
      }

      // Don't save a diff tab as active - find the last regular tab instead
      const activeToSave = activeTab?.startsWith("diff://")
        ? regularTabs[regularTabs.length - 1].path
        : activeTab;
      saveOpenTabs(regularTabs, activeToSave);
    }
  }, [openTabs, activeTab]);

  /* Restore file handles and contents on mount */
  useEffect(() => {
    const restoreSession = async () => {
      // Filter out diff tabs - they are session-only and shouldn't be restored
      const regularTabs = persistedData.openTabs.filter(
        (tab) => !tab.path?.startsWith("diff://")
      );

      if (regularTabs.length === 0) {
        setIsRestoringFiles(false);
        return;
      }

      console.log(
        "🔄 Restoring",
        regularTabs.length,
        "tabs (filtered out diff tabs)..."
      );

      try {
        // Handle Tauri vs Web differently
        if (isTauri()) {
          console.log("🖥️ Tauri mode - restoring files from paths");

          const restoredContents = {};
          const restoredHandles = {};
          const restoredOriginals = {}; // Track original contents for diff detection
          const updatedTabs = [];
          const failedTabs = [];

          for (const tab of regularTabs) {
            try {
              // For Tauri, the handle is just the file path
              const handle = { path: tab.path, isTauri: true };

              let content;
              if (isImageFile(tab.name)) {
                content = null;
              } else {
                const { readTextFile } = await tauriImport(
                  "@tauri-apps/api/fs"
                );
                content = await readTextFile(tab.path);
              }

              restoredContents[tab.path] = content;
              restoredHandles[tab.path] = handle;

              // Store original content for diff detection (VS Code style)
              if (content) {
                restoredOriginals[tab.path] = {
                  content: content,
                  timestamp: Date.now(),
                  saved: true,
                };
                console.log(
                  "[DIFF-DEBUG] 🔵 Stored original for restored file:",
                  tab.path
                );
              }

              updatedTabs.push({ ...tab, handle });

              console.log("✅ Restored Tauri file:", tab.path);

              // If this is the active tab, set it in the editor
              if (tab.path === persistedData.activeTab) {
                if (content) {
                  setState((prev) => ({
                    ...prev,
                    code: content.split("\n"),
                  }));
                }
                setCurrentFile({ ...tab, handle });
                setActiveTab(tab.path);
              }
            } catch (err) {
              console.error("❌ Error restoring Tauri file:", tab.path, err);
              failedTabs.push(tab);
            }
          }

          setFileContents(restoredContents);
          setFileHandles(restoredHandles);
          setOriginalContents(restoredOriginals); // Set original contents for diff detection
          originalContentsRef.current = restoredOriginals; // Sync ref immediately
          console.log(
            "[DIFF-DEBUG] ✅ Set originalContents for",
            Object.keys(restoredOriginals).length,
            "restored files"
          );

          // Show only successfully restored tabs
          const allTabs = [...updatedTabs];
          if (allTabs.length > 0) {
            setOpenTabs(allTabs);
            console.log(
              `✅ Restored ${updatedTabs.length}/${allTabs.length} Tauri files`
            );
          }

          setIsRestoringFiles(false);
          return;
        }

        // Web mode - existing logic
        let directoryHandle = await loadDirectoryHandle();

        // If no directory, wait a bit and retry (FileExplorer might be loading it)
        if (!directoryHandle) {
          console.log("⏳ Waiting for directory handle...");
          await new Promise((resolve) => setTimeout(resolve, 1000));
          directoryHandle = await loadDirectoryHandle();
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
          directoryHandle.name
        );

        // Verify permission
        let permission = await directoryHandle.queryPermission({
          mode: "readwrite",
        });
        if (permission !== "granted") {
          permission = await directoryHandle.requestPermission({
            mode: "readwrite",
          });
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
          "saved handles"
        );

        const restoredContents = {};
        const restoredHandles = {};
        const restoredOriginals = {}; // Track original contents for diff detection
        const updatedTabs = [];
        const failedTabs = [];

        // Helper function to get file handle from directory
        const getFileHandleFromPath = async (rootHandle, filePath) => {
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
          try {
            let handle = savedHandles[tab.path];

            // If no saved handle, get it from directory (fallback)
            if (!handle) {
              console.log(
                "⚠️ No saved handle for",
                tab.path,
                "- getting from directory"
              );
              handle = await getFileHandleFromPath(directoryHandle, tab.path);
              // Save it for next time
              await saveFileHandle(tab.path, handle);
            }

            // Verify handle is still valid
            try {
              await handle.getFile();
            } catch (err) {
              console.log("⚠️ Handle invalid, re-fetching:", tab.path);
              handle = await getFileHandleFromPath(directoryHandle, tab.path);
              await saveFileHandle(tab.path, handle);
            }

            // Request permission
            const permission = await handle.queryPermission({ mode: "read" });
            if (permission !== "granted") {
              const newPermission = await handle.requestPermission({
                mode: "read",
              });
              if (newPermission !== "granted") {
                console.warn("Permission denied for:", tab.path);
                failedTabs.push(tab);
                continue;
              }
            }

            // Read file content (skip for images)
            const fileData = await handle.getFile();
            let content;

            if (isImageFile(tab.name)) {
              content = null; // Don't read images as text
            } else {
              content = await fileData.text();
            }

            restoredContents[tab.path] = content;
            restoredHandles[tab.path] = handle;

            // Store original content for diff detection (VS Code style)
            if (content) {
              restoredOriginals[tab.path] = {
                content: content,
                timestamp: Date.now(),
                saved: true,
              };
              console.log(
                "[DIFF-DEBUG] 🔵 Stored original for restored file:",
                tab.path
              );
            }

            updatedTabs.push({ ...tab, handle });

            console.log("Restored file:", tab.path);

            // If this is the active tab, set it in the editor
            if (tab.path === persistedData.activeTab) {
              if (content) {
                setState((prev) => ({
                  ...prev,
                  code: content.split("\n"),
                }));
              }
              setCurrentFile({ ...tab, handle });
              setActiveTab(tab.path);
            }
          } catch (err) {
            console.error("Error restoring file:", tab.path, err);
            failedTabs.push(tab);
          }
        }

        setFileContents(restoredContents);
        setFileHandles(restoredHandles);
        setOriginalContents(restoredOriginals); // Set original contents for diff detection
        originalContentsRef.current = restoredOriginals; // Sync ref immediately
        console.log(
          "[DIFF-DEBUG] ✅ Set originalContents for",
          Object.keys(restoredOriginals).length,
          "restored files (Web mode)"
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
        console.error("Error stack:", err.stack);
        // Still show tabs so user can manually reopen them (but only regular tabs, not diffs)
        setOpenTabs(regularTabs);
        setActiveTab(persistedData.activeTab);
      } finally {
        console.log(
          "✅ Restoration complete, setting isRestoringFiles to false"
        );
        setIsRestoringFiles(false);
      }
    };

    // Small delay to let FileExplorer restore the folder first
    const timer = setTimeout(restoreSession, 500);
    return () => clearTimeout(timer);
  }, []);

  // NOTE: Diff restoration on app load has been disabled.
  // Diffs are now cleared on app load and only kept for the current session's latest output.

  const onSelectLanguage = (language) => {
    setState((prevState) => ({ ...prevState, language: language }));
  };

  const openFile = async (file) => {
    const { name, path, content, handle } = file;

    if (!path) {
      console.error("❌ CRITICAL: File path is undefined!");
      alert("Error: File path is undefined. Cannot open file.");
      return;
    }

    // Check if tab is already open
    const existingTab = openTabs.find((tab) => tab.path === path);

    if (existingTab) {
      // If tab exists but has no content, reload it
      if (!fileContents[path] && handle) {
        try {
          let fileContent;

          // Tauri mode
          if (handle.isTauri) {
            if (isImageFile(name)) {
              fileContent = null; // Don't read images as text
            } else {
              const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
              fileContent = await readTextFile(handle.path);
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

            if (isImageFile(name)) {
              fileContent = null; // Don't read images as text
            } else {
              fileContent = await fileData.text();
            }

            // Save handle
            await saveFileHandle(path, handle);
          }

          // Update the tab with the handle
          const updatedTabs = openTabs.map((tab) =>
            tab.path === path ? { ...tab, handle } : tab
          );
          setOpenTabs(updatedTabs);

          setFileHandles((prev) => ({ ...prev, [path]: handle }));

          // Set content
          setFileContents((prev) => {
            return { ...prev, [path]: fileContent };
          });

          // Store original content
          if (fileContent) {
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

          const fileType = getFileType(name);
          const updatedTab = { ...existingTab, handle, type: fileType };

          setCurrentFile(updatedTab);
          setActiveTab(path);

          // Auto-detect language from filename
          const detectedLanguage = detectLanguageFromFilename(name);
          setState((prevState) => ({
            ...prevState,
            language: detectedLanguage,
          }));

          if (fileContent) {
            setState((prevState) => ({
              ...prevState,
              code: fileContent.split("\n"),
            }));
          }

          return;
        } catch (err) {
          console.error("❌ Error reloading file:", err);
          alert(`Error loading file: ${err.message}`);
          return;
        }
      }

      // Tab exists with content - just switch to it
      console.log(`🔄 Switching to existing tab: ${path}`);
      console.log(`📝 Content exists for path: ${!!fileContents[path]}`);

      setCurrentFile(existingTab);
      setActiveTab(path);

      // Auto-detect language from filename
      const detectedLanguage = detectLanguageFromFilename(name);

      if (fileContents[path]) {
        const fileType = getFileType(name);
        if (fileType === "code") {
          console.log(
            `✅ Loading content for ${path}, length: ${fileContents[path].length}`
          );
          setState((prevState) => ({
            ...prevState,
            language: detectedLanguage,
            code: fileContents[path].split("\n"),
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

    // Use provided content or fetch it
    let fileContent = content;

    if (!fileContent) {
      if (handle && handle.isTauri) {
        if (isImageFile(name)) {
          fileContent = null; // Don't read images as text
        } else {
          const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
          fileContent = await readTextFile(handle.path);
        }
      } else {
        if (isImageFile(name)) {
          fileContent = null; // Don't read images as text
        } else {
          fileContent = await fetchFileContent(path);
        }
      }
    }

    // Save file handle to IndexedDB for web persistence
    if (handle && !handle.isTauri) {
      await saveFileHandle(path, handle);
      setFileHandles((prev) => ({ ...prev, [path]: handle }));
    }

    // Track file open event
    trackFileOpen({ name, path, content: fileContent });

    // Store original content with timestamp
    if (fileContent) {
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

    // Parse file with knowledge graph (async, don't block)
    if (fileContent && fileType === "code") {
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

    // Add to open tabs
    const newTab = { name, path, type: fileType, handle };

    setOpenTabs([...openTabs, newTab]);
    setActiveTab(path);
    setFileContents((prev) => ({ ...prev, [path]: fileContent }));

    if (fileContent) {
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
  const openDiffTab = (diffData) => {
    const {
      filePath,
      diffContent,
      linesAdded,
      linesRemoved,
      originalContent,
      modifiedContent,
      onAccept,
      onReject,
    } = diffData;

    const diffPath = `diff://${filePath}`;
    const fileName = filePath.split("/").pop().split("\\").pop();
    const diffTabName = `${fileName} (Working Tree)`;

    // Store diff data (always update, even if tab exists)
    setDiffTabs((prev) => ({
      ...prev,
      [diffPath]: {
        filePath,
        diffContent,
        linesAdded,
        linesRemoved,
        originalContent,
        modifiedContent,
        onAccept,
        onReject,
        resolved: false, // Track if diff has been accepted/discarded
      },
    }));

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
  };

  const getFileType = (filename) => {
    if (!filename) return "code";

    const extension = filename.split(".").pop().toLowerCase();

    const imageExtensions = ["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp"];
    const videoExtensions = ["mp4", "webm", "ogg", "mov"];
    const audioExtensions = ["mp3", "wav", "ogg", "aac"];
    const pdfExtensions = ["pdf"];

    if (imageExtensions.includes(extension)) return "image";
    if (videoExtensions.includes(extension)) return "video";
    if (audioExtensions.includes(extension)) return "audio";
    if (pdfExtensions.includes(extension)) return "pdf";

    return "code";
  };

  // Render image preview for image files
  const renderImagePreview = (file) => {
    if (!file.isImage || !file.imageUrl) return null;

    return (
      <div className="image-preview-container">
        <div className="image-preview-header">
          <h3>{file.name}</h3>
          <p>Image • {file.path}</p>
        </div>
        <div className="image-preview">
          <img
            src={file.imageUrl}
            alt={file.name}
            style={{
              maxWidth: "100%",
              maxHeight: "80vh",
              objectFit: "contain",
            }}
            onError={(e) => {
              e.target.style.display = "none";
              e.target.nextSibling.style.display = "block";
            }}
          />
          <div
            style={{ display: "none", padding: "20px", textAlign: "center" }}
          >
            <p>Unable to display image</p>
            <p>{file.name}</p>
          </div>
        </div>
      </div>
    );
  };

  const closeTab = (path) => {
    // Find the tab being closed
    const closingTab = openTabs.find((tab) => tab.path === path);

    // Revoke blob URL if it exists to prevent memory leaks
    if (closingTab?.blobUrl) {
      console.log(`🧹 Revoking blob URL for ${closingTab.name}`);
      URL.revokeObjectURL(closingTab.blobUrl);

      // Remove from tracking set
      if (window.blobUrls) {
        window.blobUrls.delete(closingTab.blobUrl);
      }
    }

    // Clean up diff tabs data
    if (path.startsWith("diff://")) {
      setDiffTabs((prev) => {
        const newDiffTabs = { ...prev };
        delete newDiffTabs[path];
        return newDiffTabs;
      });
      // Clear currentDiffData so closed diff tabs don't leave behind stale diff state
      // This ensures future diff operations start from a clean state and don't reference this closed tab
      setCurrentDiffData(null);
    }

    // Get the actual file path if this is a diff tab
    const actualFilePath = path.startsWith("diff://")
      ? path.replace("diff://", "")
      : path;

    // Don't delete diff from database - keep it for later
    // removing the paired diff tab for this file if closing a normal file
    if (!path.startsWith("diff://")) {
      const pairedDiffPath = `diff://${actualFilePath}`;
      setDiffTabs((prev) => {
        const newDiffTabs = { ...prev };
        delete newDiffTabs[pairedDiffPath];
        return newDiffTabs;
      });
      // Remove the paired diff tab from openTabs if it exists
      setOpenTabs((prev) => prev.filter((t) => t.path !== pairedDiffPath));
    }
    const newOpenTabs = openTabs.filter((tab) => tab.path !== path);
    setOpenTabs(newOpenTabs);

    // Track file close event
    trackFileClose(path);

    // If closing active tab, switch to another tab
    if (activeTab === path) {
      if (newOpenTabs.length > 0) {
        const newActiveTab = newOpenTabs[newOpenTabs.length - 1].path;
        setActiveTab(newActiveTab);
        const newActiveFile = newOpenTabs[newOpenTabs.length - 1];

        if (fileContents[newActiveTab]) {
          setState((prevState) => ({
            ...prevState,
            code: fileContents[newActiveTab].split("\n"),
          }));
        }
        setCurrentFile(newActiveFile);
      } else {
        setActiveTab(null);
        setCurrentFile(null);
        setState((prevState) => ({
          ...prevState,
          code: ["# Paste your code here"],
        }));
      }
    }

    // Clean up file contents
    const newFileContents = { ...fileContents };
    delete newFileContents[path];
    setFileContents(newFileContents);
  };

  const switchTab = async (path) => {
    console.log(`🔄 switchTab called with path: "${path}"`);
    const tab = openTabs.find((t) => t.path === path);
    if (!tab) {
      console.error(`❌ Tab not found for path: "${path}"`);
      console.log(
        "Available tabs:",
        openTabs.map((t) => t.path)
      );
      return;
    }

    console.log(`✅ Found tab: ${tab.name}`);

    // Set active tab and current file immediately
    setActiveTab(path);
    setCurrentFile(tab);

    // Highlight file in explorer (skip for diff tabs)
    if (!path.startsWith("diff://")) {
      eventBus.emit(Events.FILE_SELECT, path);
    }

    // Auto-detect language from filename
    const detectedLanguage = detectLanguageFromFilename(tab.name);
    console.log(`🔤 Detected language: ${detectedLanguage}`);

    // If we already have content, use it
    if (fileContents[path]) {
      console.log(`✅ Using cached content for: ${path}`);
      console.log(`📊 Content length: ${fileContents[path].length} chars`);
      const lines = fileContents[path].split("\n");
      console.log(`📊 Content lines: ${lines.length}`);

      // Set flag to prevent auto-save trigger from tab switch
      isSwitchingTabRef.current = true;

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
          if (isImageFile(tab.name)) {
            content = null;
          } else {
            const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
            content = await readTextFile(tab.handle.path);
          }
        } else {
          // Handle web files
          const permission = await tab.handle.queryPermission({ mode: "read" });
          if (permission !== "granted") {
            await tab.handle.requestPermission({ mode: "read" });
          }

          const fileData = await tab.handle.getFile();

          if (isImageFile(tab.name)) {
            content = null; // Don't read images as text
          } else {
            content = await fileData.text();
          }
        }

        // Update file contents
        setFileContents((prev) => ({
          ...prev,
          [path]: content,
        }));

        if (content) {
          // Only update editor if this path is still the current tab
          // Use activeTabRef to check the most current value
          if (activeTabRef.current === path) {
            // Set flag to prevent auto-save trigger from tab switch
            isSwitchingTabRef.current = true;

            setState((prevState) => ({
              ...prevState,
              language: detectedLanguage,
              code: content.split("\n"),
            }));
          } else {
            console.log(
              `⚠️ Skipping editor update - tab changed from ${path} to ${activeTabRef.current}`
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
            if (isImageFile(tab.name)) {
              content = null;
            } else {
              const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
              content = await readTextFile(path);
            }

            const handle = { path, isTauri: true };

            // Update tab with handle
            const updatedTabs = openTabs.map((t) =>
              t.path === path ? { ...t, handle } : t
            );
            setOpenTabs(updatedTabs);
            setFileHandles((prev) => ({ ...prev, [path]: handle }));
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

            console.log("✅ Successfully re-read Tauri file!");
            return;
          } catch (tauriErr) {
            console.error("Failed to re-read Tauri file:", tauriErr);
          }
        } else {
          // Web mode - existing logic
          try {
            console.log(
              "🔄 Attempting to re-fetch file handle from directory..."
            );
            const directoryHandle = await loadDirectoryHandle();

            if (directoryHandle) {
              // Get handle from directory structure
              const parts = path.split("/");
              let currentHandle = directoryHandle;

              for (let i = 0; i < parts.length - 1; i++) {
                currentHandle = await currentHandle.getDirectoryHandle(
                  parts[i]
                );
              }

              const fileName = parts[parts.length - 1];
              const fileHandle = await currentHandle.getFileHandle(fileName);

              // Read file (skip for images)
              const fileData = await fileHandle.getFile();
              let content;

              if (isImageFile(tab.name)) {
                content = null; // Don't read images as text
              } else {
                content = await fileData.text();
              }

              // Update tab with new handle
              const updatedTabs = openTabs.map((t) =>
                t.path === path ? { ...t, handle: fileHandle } : t
              );
              setOpenTabs(updatedTabs);

              // Save handle
              await saveFileHandle(path, fileHandle);
              setFileHandles((prev) => ({ ...prev, [path]: fileHandle }));

              // Set content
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

              console.log("✅ Successfully re-fetched and loaded file!");
              return;
            }
          } catch (refetchErr) {
            console.error("Failed to re-fetch file:", refetchErr);
          }
        }

        alert(
          `Could not load file: ${err.message}. Try clicking it from the sidebar.`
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
  };
  // Mock function to fetch file content
  const fetchFileContent = async (path) => {
    if (path instanceof File) {
      return await path.text();
    }

    const mockContents = {
      "/src/components/Alert.js":
        "import React from 'react';\n\nconst Alert = () => {\n  return <div>Alert Component</div>;\n};\n\nexport default Alert;",
      "/src/components/Button.js":
        "import React from 'react';\n\nconst Button = ({ children }) => {\n  return <button>{children}</button>;\n};\n\nexport default Button;",
      "/package.json":
        '{\n  "name": "iris",\n  "version": "1.0.0",\n  "description": "AI Code Assistant"\n}',
    };

    return (
      mockContents[path] ||
      `// Content of ${path}\n// File content will be loaded here`
    );
  };

  const onResolveAllDiffs = (accept = true) => {
    const { diffs, code } = state;

    let linesToDelete = [];
    diffs.forEach((diff) => {
      const { oldLines, newLines, mergeLine } = diff;

      let indicatorLineNum;
      if (accept) {
        linesToDelete.push(...oldLines);
        indicatorLineNum = newLines.at(-1);
      } else {
        linesToDelete.push(...newLines);
        indicatorLineNum = oldLines.at(0);
      }

      linesToDelete.push(mergeLine);

      if (indicatorLineNum !== undefined) {
        let line = code[indicatorLineNum];

        if (line === OLD_CODE_LABEL || line === NEW_CODE_LABEL) {
          linesToDelete.push(indicatorLineNum);
        }
      }
    });

    let updatedCode = code.filter((_, index) => !linesToDelete.includes(index));
    setState((prevState) => ({
      ...prevState,
      code: updatedCode,
      diffs: [],
    }));

    if (activeTab) {
      setFileContents({
        ...fileContents,
        [activeTab]: updatedCode.join("\n"),
      });
    }
  };

  const onResolveDiff = (diff, linesToDelete, indicatorLineNum) => {
    const { code, diffs } = state;
    const { id: diffId, oldCodeWidget, newCodeWidget } = diff;

    if (indicatorLineNum !== undefined) {
      let line = code[indicatorLineNum];

      if (line === OLD_CODE_LABEL || line === NEW_CODE_LABEL) {
        linesToDelete.push(indicatorLineNum);
      }
    }

    oldCodeWidget.clear();
    newCodeWidget.clear();

    let numLinesDeleted = linesToDelete.length;
    let updatedDiffs = diffs
      .map((otherDiff, index) => {
        const { id: otherDiffId, oldLines, newLines, mergeLine } = otherDiff;

        if (otherDiffId <= diffId) {
          return otherDiff;
        }

        otherDiff.oldLines = oldLines.map((line) => line - numLinesDeleted);
        otherDiff.newLines = newLines.map((line) => line - numLinesDeleted);
        otherDiff.mergeLine = mergeLine - numLinesDeleted;

        return otherDiff;
      })
      .filter((otherDiff) => otherDiff.id != diffId);
    let updatedCode = code.filter((_, index) => !linesToDelete.includes(index));

    setState((prevState) => ({
      ...prevState,
      code: updatedCode,
      diffs: updatedDiffs,
    }));
  };

  const onSuggestChanges = async (message) => {
    const { isAuthenticated, loginWithRedirect } = props.auth;
    const { code, diffs } = state;

    if (diffs.length != 0) {
      setState((prevState) => ({
        ...prevState,
        waitingForDiffResolution: true,
      }));
      return;
    }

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
      const new_code = response.data.message;
      let newCode = new_code.split("\n");
      let { mergedCode, diffs } = diffCode(code, newCode);
      setState((prevState) => ({
        ...prevState,
        waitingForSuggestedChanges: false,
        code: mergedCode,
        diffs,
      }));
    } else {
      setState((prevState) => ({
        ...prevState,
        waitingForSuggestedChanges: false,
      }));
    }
  };

  const onCodeChange = (_editor, data, newCode) => {
    const { code, diffs } = state;
    newCode = newCode.split("\n");

    // Check if this is a user edit or programmatic change
    // If we're switching tabs, isSwitchingTabRef will be true
    // If isUserInput is explicitly false, it's programmatic
    // Otherwise, treat as user edit
    const isUserEdit =
      data?.isUserInput !== false && !isSwitchingTabRef.current;

    console.log(
      `📝 onCodeChange: isUserInput=${data?.isUserInput}, isUserEdit=${isUserEdit}, isSwitching=${isSwitchingTabRef.current}, currentFile=${currentFileRef.current?.path}`
    );

    if (isUserEdit) {
      window.lastEditorChange = Date.now();
    }

    if (code.length !== newCode.length) {
      updateDiffIndexing(diffs, data);
    }

    // CRITICAL: Use currentFileRef.current.path instead of activeTab to avoid stale closure
    // This ensures multiple diffs work correctly when rapidly switching between files
    const currentPath = currentFileRef.current?.path;

    if (!currentPath) {
      console.warn(
        "[DIFF-DEBUG] No currentPath available, skipping diff detection"
      );
      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs,
        shouldUpdateContext: true,
      }));
      return;
    }

    const newContent = newCode.join("\n");
    setFileContents((prev) => ({
      ...prev,
      [currentPath]: newContent,
    }));

    trackCodeChange(currentPath, newContent);

    // Skip save if we're just switching tabs (not actual editing)
    if (isSwitchingTabRef.current) {
      console.log("⏭️ Skipping save: tab switch in progress");
      isSwitchingTabRef.current = false; // Reset flag

      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs,
        shouldUpdateContext: true,
      }));
      return;
    }

    // Only save for actual user edits
    if (!isUserEdit) {
      console.log("⏭️ Skipping save: not a user edit");
      setState((prevState) => ({
        ...prevState,
        code: newCode,
        diffs,
        shouldUpdateContext: true,
      }));
      return;
    }

    // Save immediately on user edit
    console.log(`✅ User edit detected, saving ${currentPath}`);

    const file = currentFileRef.current;

    // Verify the file hasn't changed before saving
    if (file?.handle && file.path === currentPath) {
      console.log(`✅ File match confirmed: ${file.path}`);

      // Allow empty string content (empty files are valid)
      if (newContent === undefined || newContent === null) {
        console.warn(`⚠️ Save skipped: no content for ${currentPath}`);
      } else {
        console.log(`📄 Content available: ${newContent.length} chars`);

        // Save asynchronously without blocking
        (async () => {
          try {
            const writable = await isFileWritable(file.handle);
            if (writable) {
              // Prevent duplicate saves - check if we saved this content recently
              const lastSaveInfo = lastSaveRef.current[currentPath];
              const now = Date.now();

              if (
                lastSaveInfo &&
                lastSaveInfo.content === newContent &&
                now - lastSaveInfo.timestamp < 500
              ) {
                console.log(`⏭️ Skipping duplicate save for ${file.path}`);
                return;
              }

              // Mark save as in progress
              savingInProgressRef.current[currentPath] = true;

              console.log(
                `💾 Saving ${file.path} (${newContent.length} chars)`
              );
              await saveFileWithFeedback(file.handle, newContent, file.path);

              // Mark save as complete
              savingInProgressRef.current[currentPath] = false;

              // Track this save to prevent duplicates
              lastSaveRef.current[currentPath] = {
                content: newContent,
                timestamp: now,
              };

              // After successful save, update original content to match
              const newOriginal = {
                content: newContent,
                timestamp: now,
                saved: true,
              };
              setOriginalContents((prev) => ({
                ...prev,
                [file.path]: newOriginal,
              }));
              originalContentsRef.current = {
                ...originalContentsRef.current,
                [file.path]: newOriginal,
              };
            }
          } catch (err) {
            console.error("Save failed:", err);
            // Clear the in-progress flag even on error
            savingInProgressRef.current[currentPath] = false;
          }
        })();
      }
    } else {
      if (!file?.handle) {
        console.warn(`⚠️ Save cancelled: no file handle`);
      } else if (file?.path !== currentPath) {
        console.warn(
          `⚠️ Save cancelled: file changed from ${currentPath} to ${file?.path}`
        );
      }
    }

    // NOTE: Diff detection for user edits is DISABLED
    // Saves happen immediately on user changes
    // Diffs are only shown for AI-suggested changes (via OPEN_DIFF_TAB event)
    // This prevents unwanted diff tabs from appearing during normal editing

    setState((prevState) => ({
      ...prevState,
      code: newCode,
      diffs,
      shouldUpdateContext: true,
    }));
  };

  const setCachedDocumentIds = (documentIds) => {
    if (documentIds.length !== 0) {
      localStorage.setItem("cachedDocumentIds", JSON.stringify(documentIds));
    }

    setState((prevState) => ({ ...prevState, shouldUpdateContext: false }));
  };

  const saveCurrentFile = async () => {
    if (!currentFile || !currentFile.handle) {
      alert("No file open or file system access not available");
      return;
    }

    try {
      const content = state.code.join("\n");

      // Check if file is writable
      const writable = await isFileWritable(currentFile.handle);
      if (!writable) {
        alert(
          'This file was opened with an old method. Please re-open the folder using "Open Folder" to enable saving.'
        );
        return;
      }

      // Use unified file operations
      const result = await saveFileWithFeedback(
        currentFile.handle,
        content,
        currentFile.path
      );

      if (result.success) {
        // Update file contents cache
        setFileContents((prev) => ({
          ...prev,
          [currentFile.path]: content,
        }));

        console.log("✅ File saved:", result.path);
        alert("✅ File saved successfully!");

        // Update original content after successful save
        const newOriginal = {
          content,
          timestamp: Date.now(),
          saved: true,
        };
        setOriginalContents((prev) => {
          console.log(
            "💾 Updating original content after save for:",
            currentFile.path
          );
          return {
            ...prev,
            [currentFile.path]: newOriginal,
          };
        });
        originalContentsRef.current = {
          ...originalContentsRef.current,
          [currentFile.path]: newOriginal,
        };
        setCurrentDiffData(null); // Clear diff data
      } else {
        alert("Error saving file: " + result.message);
      }
    } catch (err) {
      console.error("Error saving file:", err);
      alert("Error saving file: " + err.message);
    }
  };

  // Test function to show diff viewer - VS Code style
  const testDiffViewer = () => {
    if (!activeTab || !currentFile) {
      alert("Please open a file first");
      return;
    }

    // Get current editor content
    const currentContent = state.code.join("\n");

    // Get original content from when file was opened
    let originalData = originalContents[activeTab];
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

    // Create diff data using diff library
    const { added, removed, diffContent } = calculateDiffWithLibrary(
      originalContent,
      currentContent
    );
    const diffData = {
      filePath: activeTab,
      diffContent,
      linesAdded: added,
      linesRemoved: removed,
      originalContent,
      modifiedContent: currentContent,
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
        setCurrentDiffData(null);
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
        setCurrentDiffData(null);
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

  // Use diff library for better diff calculation
  const calculateDiffWithLibrary = (original, modified) => {
    const diff = diffLines(original, modified);

    let added = 0;
    let removed = 0;
    let diffContent = "";

    diff.forEach((part) => {
      const lines = part.value.split("\n").filter((line) => line !== "");

      if (part.added) {
        added += lines.length;
        lines.forEach((line) => {
          diffContent += `+${line}\n`;
        });
      } else if (part.removed) {
        removed += lines.length;
        lines.forEach((line) => {
          diffContent += `-${line}\n`;
        });
      } else {
        lines.forEach((line) => {
          diffContent += ` ${line}\n`;
        });
      }
    });

    return { added, removed, diffContent: diffContent.trim() };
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
  const viewCurrentDiff = () => {
    if (currentDiffData) {
      openDiffTab(currentDiffData);
    } else {
      testDiffViewer();
    }
  };

  const {
    language,
    code,
    diffs,
    waitingForDiffResolution,
    waitingForSuggestedChanges,
    suggestedMessages,
    errorMessage,
    shouldUpdateContext,
    isRateLimited,
  } = state;

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "b") {
        e.preventDefault();
        setIsSidebarVisible((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "j") {
        e.preventDefault();
        setIsChatBotVisible((prev) => !prev);
      }
      // Cmd+K (Mac) or Ctrl+K (Windows/Linux) - Toggle Observability Dashboard
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setIsObservabilityOpen((prev) => !prev);
      }
      // Cmd+` (Mac) or Ctrl+` (Windows/Linux) - Toggle Terminal
      if ((e.metaKey || e.ctrlKey) && e.key === "`") {
        e.preventDefault();
        setIsTerminalOpen((prev) => !prev);
      }
      // Cmd+, (Mac) or Ctrl+, (Windows/Linux) - Toggle Settings
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setIsSettingsOpen((prev) => !prev);
      }
      // Esc - Close Settings
      if (e.key === "Escape" && isSettingsOpen) {
        e.preventDefault();
        setIsSettingsOpen(false);
      }
      // Ctrl+s - To save current file
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        saveCurrentFile();
      }
      // Ctrl+d - View diff for current file
      if ((e.metaKey || e.ctrlKey) && e.key === "d") {
        e.preventDefault();
        viewCurrentDiff();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentFile, state.code]);

  // Show loading indicator while restoring
  const regularTabsCount = persistedData.openTabs.filter(
    (t) => !t.path?.startsWith("diff://")
  ).length;
  if (isRestoringFiles && regularTabsCount > 0) {
    return (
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
    );
  }

  return (
    <ObservabilityProvider>
      <AgentProvider>
        <FileContext.Provider
          value={{
            openFile,
            currentFile,
            saveCurrentFile,
            closeAllTabs: () => {
              // Clean up all blob URLs before clearing tabs
              openTabs.forEach((tab) => {
                if (tab.blobUrl) {
                  console.log(`🧹 Revoking blob URL for ${tab.name}`);
                  URL.revokeObjectURL(tab.blobUrl);

                  // Remove from tracking set
                  if (window.blobUrls) {
                    window.blobUrls.delete(tab.blobUrl);
                  }
                }
              });

              setOpenTabs([]);
              setActiveTab(null);
              setCurrentFile(null);
              setFileContents({});
              setFileHandles({});
              setState((prev) => ({
                ...prev,
                code: ["# Paste your code here"],
              }));
            },
          }}
        >
          <div className="app">
            <Header
              onToggleChatBot={() => setIsChatBotVisible(!isChatBotVisible)}
              onToggleSidebar={() => setIsSidebarVisible(!isSidebarVisible)}
              onToggleObservability={() =>
                setIsObservabilityOpen(!isObservabilityOpen)
              }
              onToggleTerminal={() => setIsTerminalOpen(!isTerminalOpen)}
              onToggleSettings={() => setIsSettingsOpen(!isSettingsOpen)}
            />

            <div className="body">
              <div
                className={`main-content ${
                  isTerminalOpen ? "with-terminal" : ""
                }`}
              >
                {isSidebarVisible && (
                  <ResizablePanel
                    defaultWidth={300}
                    minWidth={48}
                    maxWidth={600}
                    side="left"
                    storageKey="sidebar"
                    forceWidth={isSidebarPanelExpanded ? null : 48}
                  >
                    <Sidebar
                      isExpanded={isSidebarPanelExpanded}
                      onExpandedChange={(expanded) => {
                        setIsSidebarPanelExpanded(expanded);
                      }}
                    />
                  </ResizablePanel>
                )}

                <div className="editor-container">
                  <TabBar
                    openTabs={openTabs}
                    activeTab={activeTab}
                    onTabClick={switchTab}
                    onTabClose={closeTab}
                  />
                  {/* Render DiffViewer for diff tabs */}
                  {activeTab &&
                  activeTab.startsWith("diff://") &&
                  diffTabs[activeTab] ? (
                    <DiffViewer
                      filePath={diffTabs[activeTab].filePath}
                      diffContent={diffTabs[activeTab].diffContent}
                      originalContent={diffTabs[activeTab].originalContent}
                      modifiedContent={diffTabs[activeTab].modifiedContent}
                      onAccept={() => {
                        // Mark as resolved
                        setDiffTabs((prev) => ({
                          ...prev,
                          [activeTab]: {
                            ...prev[activeTab],
                            resolved: true,
                          },
                        }));
                        // Call the original onAccept handler
                        if (diffTabs[activeTab].onAccept) {
                          diffTabs[activeTab].onAccept();
                        }
                      }}
                      onReject={() => {
                        // Mark as resolved
                        setDiffTabs((prev) => ({
                          ...prev,
                          [activeTab]: {
                            ...prev[activeTab],
                            resolved: true,
                          },
                        }));
                        // Call the original onReject handler
                        if (diffTabs[activeTab].onReject) {
                          diffTabs[activeTab].onReject();
                        }
                      }}
                      readOnly={diffTabs[activeTab].resolved === true}
                    />
                  ) : currentFile && currentFile.isImage ? (
                    renderImagePreview(currentFile)
                  ) : (
                    <CodeEditor
                      code={code}
                      diffs={diffs}
                      onResolveDiff={onResolveDiff}
                      onResolveAllDiffs={onResolveAllDiffs}
                      onChange={onCodeChange}
                      language={language}
                      onSelectLanguage={onSelectLanguage}
                      isRateLimited={isRateLimited}
                      waitingForDiffResolution={waitingForDiffResolution}
                      onSuggestChanges={onSuggestChanges}
                      onCloseDiffAlert={() =>
                        setState((prevState) => ({
                          ...prevState,
                          waitingForDiffResolution: false,
                        }))
                      }
                      currentFile={currentFile}
                      onSaveFile={saveCurrentFile}
                      onCursorMove={setCursorInfo}
                      isSidebarVisible={isSidebarVisible}
                      currentDiffData={currentDiffData}
                      onViewDiff={viewCurrentDiff}
                    />
                  )}
                </div>

                {/* Conditionally render ChatBot */}
                {isChatBotVisible && (
                  <ResizablePanel
                    defaultWidth={400}
                    minWidth={300}
                    maxWidth={800}
                    side="right"
                    storageKey="chatbot"
                  >
                    <ChatBot isExpanded={isChatBotVisible} />
                  </ResizablePanel>
                )}
              </div>

              {/* Terminal Panel at Bottom */}
              {isTerminalOpen && (
                <div
                  className="terminal-container"
                  style={{ height: `${terminalHeight}px` }}
                >
                  <div
                    className="terminal-resize-handle"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const startY = e.clientY;
                      const startHeight = terminalHeight;

                      const handleMouseMove = (e) => {
                        const deltaY = startY - e.clientY;
                        const newHeight = Math.min(
                          Math.max(startHeight + deltaY, 100),
                          600
                        );
                        setTerminalHeight(newHeight);
                      };

                      const handleMouseUp = () => {
                        document.removeEventListener(
                          "mousemove",
                          handleMouseMove
                        );
                        document.removeEventListener("mouseup", handleMouseUp);
                      };

                      document.addEventListener("mousemove", handleMouseMove);
                      document.addEventListener("mouseup", handleMouseUp);
                    }}
                  />
                  <TerminalPanel
                    isOpen={isTerminalOpen}
                    onClose={() => setIsTerminalOpen(false)}
                    onToggle={() => setIsTerminalOpen((prev) => !prev)}
                  />
                </div>
              )}
            </div>

            {/* Observability Dashboard */}
            <ObservabilityDashboard
              isOpen={isObservabilityOpen}
              onClose={() => setIsObservabilityOpen(false)}
            />

            {/* Settings Modal */}
            <Settings
              isOpen={isSettingsOpen}
              onClose={() => setIsSettingsOpen(false)}
            />
          </div>
        </FileContext.Provider>
      </AgentProvider>
    </ObservabilityProvider>
  );
};

export default withRouter(withAuth(App));
