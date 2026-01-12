import React, { useState, createContext, useEffect, useRef } from "react";

import withAuth from "../auth/withAuth";
import {
  initDiffStorage,
  saveDiffToDB,
  getDiffFromDB,
  getAllDiffsFromDB,
  deleteDiffFromDB,
  closeDiffStorage,
  getDiffStoragePath,
  setProjectPath,
} from "../library/diffStorage";
import Header from "../containers/Header";
import CodeEditor from "../containers/CodeEditor";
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
  saveDiffChange,
  loadDiffChange,
  loadAllDiffChanges,
  deleteDiffChange,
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
  const [isRestoringFiles, setIsRestoringFiles] = useState(
    persistedData.openTabs && persistedData.openTabs.length > 0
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

  useEffect(() => {
    if (isTauri()) {
      initDiffStorage()
        .then(() => console.log("Diff storage ready"))
        .catch((err) => console.error("Init failed:", err));

      return () => {
        closeDiffStorage();
      };
    }
  }, []);

  // Persist original contents to localStorage
  useEffect(() => {
    // Load on mount
    try {
      const saved = localStorage.getItem("originalContents");
      if (saved) {
        setOriginalContents(JSON.parse(saved));
      }
    } catch (err) {
      console.error("Error loading original contents:", err);
    }
  }, []);

  // Save when original contents change
  useEffect(() => {
    if (Object.keys(originalContents).length > 0) {
      localStorage.setItem(
        "originalContents",
        JSON.stringify(originalContents)
      );
    }
  }, [originalContents]);

  // Observability hooks
  const { trackFileOpen, trackFileClose, trackCodeChange } = useFileTracking();
  const { queryContext } = useSmartContext();
  const { updateCurrentFile } = useWorkspace();

  // Knowledge graph integration
  const { parseFile, getCodeSummary } = useKnowledgeGraph();

  // Ref to track current file content without triggering re-renders
  const fileContentsRef = useRef(fileContents);
  const saveTimeoutRef = useRef(null);
  const currentFileRef = useRef(currentFile);

  // Keep refs in sync with state
  useEffect(() => {
    fileContentsRef.current = fileContents;
  }, [fileContents]);

  useEffect(() => {
    currentFileRef.current = currentFile;
  }, [currentFile]);

  // Smart file polling for auto-reload - only when safe
  useEffect(() => {
    if (!isTauri() || !currentFile?.handle?.isTauri) return;

    console.log(
      "🔍 Setting up smart file polling for:",
      currentFile.handle.path
    );

    const intervalId = setInterval(async () => {
      try {
        // Only poll if editor doesn't have focus or no recent changes
        const editorHasFocus = document.activeElement?.closest(".cm-editor");
        const lastChangeTime = window.lastEditorChange || 0;
        const timeSinceLastChange = Date.now() - lastChangeTime;

        // Skip polling if editor is focused and recent changes (within 5 seconds)
        if (editorHasFocus && timeSinceLastChange < 5000) {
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

          console.log("✅ File reloaded automatically");
        }
      } catch (err) {
        console.error("❌ Error reading file:", err);
      }
    }, 2500);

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
  }, [openTabs]); // Include openTabs to get fresh closure

  /* Listen for clear all diffs event from chat */
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.CLEAR_ALL_DIFFS, () => {
      console.log("📢 Received CLEAR_ALL_DIFFS event - closing all diff tabs");

      // Close all diff tabs
      setOpenTabs((prev) =>
        prev.filter((tab) => !tab.path.startsWith("diff://"))
      );

      // Clear all diff data
      setDiffTabs({});

      // Clear current diff data
      setCurrentDiffData(null);

      console.log("✅ All diff tabs closed");
    });

    return () => unsubscribe();
  }, []);

  /* Save tabs when they change */
  useEffect(() => {
    if (openTabs.length > 0) {
      saveOpenTabs(openTabs, activeTab);
    }
  }, [openTabs, activeTab]);

  /* Restore file handles and contents on mount */
  useEffect(() => {
    const restoreSession = async () => {
      if (persistedData.openTabs.length === 0) {
        setIsRestoringFiles(false);
        return;
      }

      console.log("🔄 Restoring", persistedData.openTabs.length, "tabs...");

      try {
        // Handle Tauri vs Web differently
        if (isTauri()) {
          console.log("🖥️ Tauri mode - restoring files from paths");

          const restoredContents = {};
          const restoredHandles = {};
          const updatedTabs = [];
          const failedTabs = [];

          for (const tab of persistedData.openTabs) {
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
          // Show tabs anyway so user can see them
          setOpenTabs(persistedData.openTabs);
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
            setOpenTabs(persistedData.openTabs);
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

        for (const tab of persistedData.openTabs) {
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
        // Still show tabs so user can manually reopen them
        setOpenTabs(persistedData.openTabs);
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

  // Load persisted diff changes from IndexedDB after file restoration
  useEffect(() => {
    const loadPersistedDiffs = async () => {
      if (isRestoringFiles) {
        // Wait for file restoration to complete
        return;
      }

      try {
        const savedDiffs = await loadAllDiffChanges();
        console.log("📂 Loading", savedDiffs.length, "persisted diff changes");

        if (savedDiffs.length === 0) return;

        // Check if the persisted activeTab was a diff tab
        const persistedActiveTab = localStorage.getItem("activeTab");
        const wasDiffActive =
          persistedActiveTab && persistedActiveTab.startsWith("diff://");
        console.log(
          "🔍 Persisted active tab:",
          persistedActiveTab,
          "(isDiff:",
          wasDiffActive,
          ")"
        );

        // Restore diff tabs for each saved diff
        savedDiffs.forEach((diff) => {
          const {
            filePath,
            originalContent,
            modifiedContent,
            diffContent,
            linesAdded,
            linesRemoved,
          } = diff;

          // Check if the file is currently open
          const fileTab = openTabs.find((tab) => tab.path === filePath);
          if (!fileTab) {
            console.log("⚠️ Skipping diff for unopened file:", filePath);
            return;
          }

          const diffPath = `diff://${filePath}`;
          const fileName = filePath.split("/").pop().split("\\").pop();
          const diffTabName = `${fileName} (Working Tree)`;

          // Create diff tab
          const diffTab = {
            name: diffTabName,
            path: diffPath,
            isDiff: true,
          };

          // Add diff tab to openTabs if not already present
          setOpenTabs((prev) => {
            const exists = prev.some((tab) => tab.path === diffPath);
            if (exists) return prev;
            return [...prev, diffTab];
          });

          // Store diff data with handlers
          setDiffTabs((prev) => ({
            ...prev,
            [diffPath]: {
              filePath,
              diffContent,
              linesAdded,
              linesRemoved,
              originalContent,
              modifiedContent,
              onAccept: () => {
                console.log("[DIFF-DEBUG] Accept persisted diff:", filePath);
                setOriginalContents((prevOrig) => ({
                  ...prevOrig,
                  [filePath]: {
                    content: modifiedContent,
                    timestamp: Date.now(),
                    saved: false,
                  },
                }));
                deleteDiffChange(filePath);
                setOpenTabs((prevTabs) =>
                  prevTabs.filter((t) => t.path !== diffPath)
                );
                setDiffTabs((prevDiffs) => {
                  const newDiffTabs = { ...prevDiffs };
                  delete newDiffTabs[diffPath];
                  return newDiffTabs;
                });
                setActiveTab(filePath);
              },
              onReject: () => {
                console.log("[DIFF-DEBUG] Reject persisted diff:", filePath);
                setFileContents((prevContents) => ({
                  ...prevContents,
                  [filePath]: originalContent,
                }));
                setState((prev) => ({
                  ...prev,
                  code: originalContent.split("\n"),
                }));
                deleteDiffChange(filePath);
                setOpenTabs((prevTabs) =>
                  prevTabs.filter((t) => t.path !== diffPath)
                );
                setDiffTabs((prevDiffs) => {
                  const newDiffTabs = { ...prevDiffs };
                  delete newDiffTabs[diffPath];
                  return newDiffTabs;
                });
                setActiveTab(filePath);
              },
            },
          }));

          // If this diff was the active tab, restore it
          if (wasDiffActive && diffPath === persistedActiveTab) {
            console.log("✅ Restoring active diff tab:", diffPath);
            setActiveTab(diffPath);
            setCurrentDiffData({
              filePath,
              diffContent,
              linesAdded,
              linesRemoved,
              originalContent,
              modifiedContent,
            });
          }

          console.log("✅ Restored diff tab for:", filePath);
        });
      } catch (err) {
        console.error("❌ Error loading persisted diffs:", err);
      }
    };

    loadPersistedDiffs();
  }, [isRestoringFiles, openTabs]);

  const onSelectLanguage = (language) => {
    setState((prevState) => ({ ...prevState, language: language }));
  };

  const openFile = async (file) => {
    console.group("===== OPENFILE CALLED =====");
    console.log("📥 Received file object:", file);
    console.log("  Name:", file.name);
    console.log("  Path:", file.path);
    console.log("  Has handle:", !!file.handle);
    console.log("  Has content:", !!file.content);
    console.log("  Content length:", file.content?.length);

    const { name, path, content, handle } = file;

    if (!path) {
      console.error("❌ CRITICAL: File path is undefined!");
      console.error("Full file object:", JSON.stringify(file, null, 2));
      alert("Error: File path is undefined. Cannot open file.");
      console.groupEnd();
      return;
    }

    console.log(
      "Current openTabs:",
      openTabs.map((t) => t.path)
    );

    // Check if tab is already open
    const existingTab = openTabs.find((tab) => tab.path === path);

    if (existingTab) {
      console.log("✅ Tab already exists:", path);
      console.log("  Has content in fileContents:", !!fileContents[path]);

      // If tab exists but has no content, reload it
      if (!fileContents[path] && handle) {
        console.log("🔄 RELOADING FILE - Tab exists but no content");

        try {
          let fileContent;

          // Tauri mode
          if (handle.isTauri) {
            console.log("🖥️  Reloading Tauri file:", handle.path);

            if (isImageFile(name)) {
              fileContent = null; // Don't read images as text
            } else {
              const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
              fileContent = await readTextFile(handle.path);
              console.log(
                `✅ Tauri file reloaded (${fileContent.length} chars)`
              );
            }
          } else {
            // Web mode
            console.log("🌐 Reloading web file");
            const permission = await handle.queryPermission({ mode: "read" });
            console.log("Permission status:", permission);

            if (permission !== "granted") {
              console.log("Requesting permission...");
              const newPermission = await handle.requestPermission({
                mode: "read",
              });
              console.log("New permission:", newPermission);

              if (newPermission !== "granted") {
                alert("Permission denied to read file");
                console.groupEnd();
                return;
              }
            }

            console.log("Reading file...");
            const fileData = await handle.getFile();

            if (isImageFile(name)) {
              fileContent = null; // Don't read images as text
            } else {
              fileContent = await fileData.text();
              console.log(
                "File read successfully, length:",
                fileContent.length
              );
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
            console.log("Updating fileContents for:", path);
            return { ...prev, [path]: fileContent };
          });

          // Store original content
          if (fileContent) {
            setOriginalContents((prev) => ({
              ...prev,
              [path]: {
                content: fileContent,
                timestamp: Date.now(),
                saved: true,
              },
            }));
          }

          setActiveTab(path);

          const fileType = getFileType(name);
          const updatedTab = { ...existingTab, handle, type: fileType };
          setCurrentFile(updatedTab);

          if (fileContent) {
            console.log(
              "Setting code in editor, lines:",
              fileContent.split("\n").length
            );
            setState((prevState) => ({
              ...prevState,
              code: fileContent.split("\n"),
            }));
          }

          console.log("✅ File reloaded successfully!");
          console.groupEnd();
          return;
        } catch (err) {
          console.error("❌ Error reloading file:", err);
          alert(`Error loading file: ${err.message}`);
          console.groupEnd();
          return;
        }
      }

      // Tab exists with content - just switch to it
      console.log("✅ Tab has content, switching to it");
      setActiveTab(path);
      setCurrentFile(existingTab);

      if (fileContents[path]) {
        const fileType = getFileType(name);
        if (fileType === "code") {
          setState((prevState) => ({
            ...prevState,
            code: fileContents[path].split("\n"),
          }));
        }
      }
      console.groupEnd();
      return;
    }

    console.log("🆕 Creating new tab");

    // Determine file type
    const fileType = getFileType(name);
    console.log("File type:", fileType);

    // Use provided content or fetch it
    let fileContent = content;

    if (!fileContent) {
      console.log("⚠️  No content provided, attempting to fetch...");

      if (handle && handle.isTauri) {
        console.log("🖥️  Fetching Tauri file:", handle.path);

        if (isImageFile(name)) {
          fileContent = null; // Don't read images as text
        } else {
          const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
          fileContent = await readTextFile(handle.path);
          console.log(`✅ Fetched (${fileContent.length} chars)`);
        }
      } else {
        if (isImageFile(name)) {
          fileContent = null; // Don't read images as text
        } else {
          fileContent = await fetchFileContent(path);
        }
      }
    }

    console.log("File content ready, length:", fileContent?.length);

    // Save file handle to IndexedDB for web persistence
    if (handle && !handle.isTauri) {
      await saveFileHandle(path, handle);
      setFileHandles((prev) => ({ ...prev, [path]: handle }));
      console.log("💾 Saved file handle to IndexedDB:", path);
    }

    // Track file open event
    trackFileOpen({ name, path, content: fileContent });

    // Store original content with timestamp
    if (fileContent) {
      // Check if there's a saved diff for this file
      if (isTauri()) {
        getDiffFromDB(path).then((savedDiff) => {
          if (savedDiff) {
            console.log("📊 Restoring saved diff for:", path);
            setOriginalContents((prev) => ({
              ...prev,
              [path]: {
                content: savedDiff.original_content,
                timestamp: savedDiff.timestamp,
                saved: false,
              },
            }));
          } else {
            setOriginalContents((prev) => ({
              ...prev,
              [path]: {
                content: fileContent,
                timestamp: Date.now(),
                saved: true,
              },
            }));
          }
        });
      } else {
        setOriginalContents((prev) => ({
          ...prev,
          [path]: {
            content: fileContent,
            timestamp: Date.now(),
            saved: true,
          },
        }));
      }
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
    console.log("Creating new tab:", newTab);

    setOpenTabs([...openTabs, newTab]);
    setActiveTab(path);
    setFileContents((prev) => ({ ...prev, [path]: fileContent }));

    if (fileContent) {
      console.log("Setting code in editor");
      setState((prevState) => ({
        ...prevState,
        code: fileContent.split("\n"),
      }));
    }

    setCurrentFile(newTab);

    console.log("✅ New tab created successfully");
    console.groupEnd();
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

    console.log("[DIFF-DEBUG] openDiffTab called for:", filePath);
    console.log("[DIFF-DEBUG] diffPath:", diffPath);
    console.log("[DIFF-DEBUG] diffTabName:", diffTabName);

    // Check if diff tab already exists
    const existingTab = openTabs.find((tab) => tab.path === diffPath);

    if (existingTab) {
      console.log(
        "[DIFF-DEBUG] Diff tab exists, updating diff data only (not switching)"
      );
      // Update diff data without switching tabs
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
        },
      }));
      return;
    }

    console.log("[DIFF-DEBUG] Creating new diff tab (not switching to it)");

    // Create new diff tab
    const newTab = {
      name: diffTabName,
      path: diffPath,
      isDiff: true,
    };

    // Store diff data
    setDiffTabs((prev) => {
      console.log("[DIFF-DEBUG] Storing diff data for:", diffPath);
      return {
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
        },
      };
    });

    // Save diff change to IndexedDB for persistence
    saveDiffChange({
      filePath,
      originalContent,
      modifiedContent,
      diffContent,
      linesAdded,
      linesRemoved,
    });

    // Add to open tabs (but don't switch to it)
    setOpenTabs((prev) => {
      console.log("[DIFF-DEBUG] Adding diff tab to openTabs (in background)");
      return [...prev, newTab];
    });

    console.log("[DIFF-DEBUG] ✅ Diff tab created in background");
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
    setActiveTab(path);

    const tab = openTabs.find((t) => t.path === path);
    if (!tab) return;

    setCurrentFile(tab);

    // If we already have content, use it
    if (fileContents[path]) {
      setState((prevState) => ({
        ...prevState,
        code: fileContents[path].split("\n"),
      }));
      return;
    }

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
          setState((prevState) => ({
            ...prevState,
            code: content.split("\n"),
          }));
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

            if (content) {
              setState((prevState) => ({
                ...prevState,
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

              if (content) {
                setState((prevState) => ({
                  ...prevState,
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

  const onCodeChange = (editor, data, newCode) => {
    const { code, diffs } = state;
    newCode = newCode.split("\n");

    window.lastEditorChange = Date.now();

    if (code.length !== newCode.length) {
      updateDiffIndexing(diffs, data);
    }

    if (activeTab) {
      const newContent = newCode.join("\n");
      setFileContents((prev) => ({
        ...prev,
        [activeTab]: newContent,
      }));

      trackCodeChange(activeTab, newContent);

      // Auto-save with debounce
      // TODO: maybe make this configurable? 1s seems ok for now
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = setTimeout(async () => {
        const file = currentFileRef.current;
        console.log("[DIFF-DEBUG] Auto-save triggered for:", file?.path);
        console.log("[DIFF-DEBUG] Has handle:", !!file?.handle);
        if (file?.handle) {
          try {
            const writable = await isFileWritable(file.handle);
            console.log("[DIFF-DEBUG] File writable:", writable);
            if (writable) {
              await saveFileWithFeedback(file.handle, newContent, file.path);
              console.log("[DIFF-DEBUG] ✅ Auto-saved:", file.path);
            }
          } catch (err) {
            console.error("[DIFF-DEBUG] Auto-save failed:", err);
          }
        }
      }, 1000);

      // Check if file has changes and show diff
      // this was tricky - had to compare against original content not just previous state
      const originalData = originalContents[activeTab];
      const originalContent = originalData?.content;

      console.log("[DIFF-DEBUG] onCodeChange - activeTab:", activeTab);
      console.log("[DIFF-DEBUG] Has originalContent:", !!originalContent);
      console.log(
        "[DIFF-DEBUG] Content changed:",
        originalContent !== newContent
      );

      if (originalContent && originalContent !== newContent) {
        // calculate the actual diff using the library
        const { added, removed, diffContent } = calculateDiffWithLibrary(
          originalContent,
          newContent
        );

        console.log(
          "[DIFF-DEBUG] Creating diffData - Added:",
          added,
          "Removed:",
          removed
        );

        // build the diff data object with accept/reject handlers
        const diffData = {
          filePath: activeTab,
          diffContent,
          linesAdded: added,
          linesRemoved: removed,
          originalContent,
          modifiedContent: newContent,
          onAccept: () => {
            // user accepted changes - update original content baseline
            console.log("[DIFF-DEBUG] Accept changes for:", activeTab);
            setOriginalContents((prev) => ({
              ...prev,
              [activeTab]: {
                content: newContent,
                timestamp: Date.now(),
                saved: false,
              },
            }));
            setCurrentDiffData(null);
            const diffPath = `diff://${activeTab}`;

            // Delete diff from IndexedDB
            deleteDiffChange(activeTab);

            // Remove diff tab
            setOpenTabs((prev) => prev.filter((t) => t.path !== diffPath));
            setDiffTabs((prev) => {
              const newDiffTabs = { ...prev };
              delete newDiffTabs[diffPath];
              return newDiffTabs;
            });

            // Focus the original file tab
            console.log("[DIFF-DEBUG] Focusing original file:", activeTab);
            setActiveTab(activeTab);
          },
          onReject: () => {
            // revert to original - this took a while to get right
            console.log("[DIFF-DEBUG] Reject changes for:", activeTab);
            setState((prev) => ({
              ...prev,
              code: originalContent.split("\n"),
            }));
            setFileContents((prev) => ({
              ...prev,
              [activeTab]: originalContent,
            }));
            setCurrentDiffData(null);
            const diffPath = `diff://${activeTab}`;

            // Delete diff from IndexedDB
            deleteDiffChange(activeTab);

            // Remove diff tab
            setOpenTabs((prev) => prev.filter((t) => t.path !== diffPath));
            setDiffTabs((prev) => {
              const newDiffTabs = { ...prev };
              delete newDiffTabs[diffPath];
              return newDiffTabs;
            });

            // Focus the original file tab
            console.log("[DIFF-DEBUG] Focusing original file:", activeTab);
            setActiveTab(activeTab);
          },
        };

        console.log("[DIFF-DEBUG] Setting currentDiffData for:", activeTab);
        setCurrentDiffData(diffData);
      } else {
        // no changes, clear any existing diff
        console.log(
          "[DIFF-DEBUG] No changes detected, clearing currentDiffData"
        );
        setCurrentDiffData(null);
      }
    }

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
        setOriginalContents((prev) => {
          console.log(
            "💾 Updating original content after save for:",
            currentFile.path
          );
          return {
            ...prev,
            [currentFile.path]: {
              content,
              timestamp: Date.now(),
              saved: true,
            },
          };
        });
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
      setOriginalContents((prev) => ({
        ...prev,
        [activeTab]: {
          content: originalContent,
          timestamp: Date.now(),
          saved: true,
        },
      }));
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
        setOriginalContents((prev) => ({
          ...prev,
          [activeTab]: {
            content: currentContent,
            timestamp: Date.now(),
            saved: false,
          },
        }));
        setCurrentDiffData(null);
        // Close diff tab and clear state
        const diffPath = `diff://${activeTab}`;

        // Delete diff from IndexedDB
        deleteDiffChange(activeTab);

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

        // Delete diff from IndexedDB
        deleteDiffChange(activeTab);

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
  useEffect(() => {
    console.log(
      "[DIFF-DEBUG] Restore diff effect triggered - activeTab:",
      activeTab
    );

    if (!activeTab || activeTab.startsWith("diff://")) {
      console.log("[DIFF-DEBUG] Skipping - no activeTab or is diff tab");
      setCurrentDiffData(null);
      return;
    }

    const currentContent = fileContents[activeTab];
    console.log("[DIFF-DEBUG] Has currentContent:", !!currentContent);

    if (!currentContent) {
      console.log("[DIFF-DEBUG] No currentContent, clearing diffData");
      setCurrentDiffData(null);
      return;
    }

    const originalData = originalContents[activeTab];
    const originalContent = originalData?.content;
    console.log("[DIFF-DEBUG] Has originalContent:", !!originalContent);
    console.log(
      "[DIFF-DEBUG] Content differs:",
      originalContent !== currentContent
    );

    if (originalContent && originalContent !== currentContent) {
      console.log("[DIFF-DEBUG] Restoring diff state for:", activeTab);

      const { added, removed, diffContent } = calculateDiffWithLibrary(
        originalContent,
        currentContent
      );

      console.log(
        "[DIFF-DEBUG] Diff stats - Added:",
        added,
        "Removed:",
        removed
      );

      const diffData = {
        filePath: activeTab,
        diffContent,
        linesAdded: added,
        linesRemoved: removed,
        originalContent,
        modifiedContent: currentContent,
        onAccept: () => {
          console.log("[DIFF-DEBUG] Accept from restore");
          setOriginalContents((prev) => ({
            ...prev,
            [activeTab]: {
              content: currentContent,
              timestamp: Date.now(),
              saved: false,
            },
          }));
          setCurrentDiffData(null);
          const diffPath = `diff://${activeTab}`;

          // Delete diff from IndexedDB
          deleteDiffChange(activeTab);

          setOpenTabs((prev) => prev.filter((t) => t.path !== diffPath));
          setDiffTabs((prev) => {
            const newDiffTabs = { ...prev };
            delete newDiffTabs[diffPath];
            return newDiffTabs;
          });

          // Focus the original file tab
          setActiveTab(activeTab);
        },
        onReject: () => {
          console.log("[DIFF-DEBUG] Reject from restore");
          setState((prev) => ({
            ...prev,
            code: originalContent.split("\n"),
          }));
          setFileContents((prev) => ({
            ...prev,
            [activeTab]: originalContent,
          }));
          setCurrentDiffData(null);
          const diffPath = `diff://${activeTab}`;

          // Delete diff from IndexedDB
          deleteDiffChange(activeTab);

          setOpenTabs((prev) => prev.filter((t) => t.path !== diffPath));
          setDiffTabs((prev) => {
            const newDiffTabs = { ...prev };
            delete newDiffTabs[diffPath];
            return newDiffTabs;
          });

          // Focus the original file tab
          setActiveTab(activeTab);
        },
      };

      console.log("[DIFF-DEBUG] Setting restored diffData");
      setCurrentDiffData(diffData);
    } else {
      console.log("[DIFF-DEBUG] No diff needed, clearing diffData");
      setCurrentDiffData(null);
    }
  }, [activeTab]);

  // Auto-open diff tab when file has changes (VS Code behavior)

  useEffect(() => {
    console.log("[DIFF-DEBUG] Auto-open effect triggered");
    console.log("[DIFF-DEBUG] Has currentDiffData:", !!currentDiffData);
    console.log("[DIFF-DEBUG] activeTab:", activeTab);
    console.log("[DIFF-DEBUG] Is diff tab:", activeTab?.startsWith("diff://"));

    if (currentDiffData && activeTab && !activeTab.startsWith("diff://")) {
      const diffPath = `diff://${currentDiffData.filePath}`;
      const diffTabExists = openTabs.some((tab) => tab.path === diffPath);

      console.log("[DIFF-DEBUG] diffPath:", diffPath);
      console.log("[DIFF-DEBUG] diffTabExists:", diffTabExists);

      if (!diffTabExists) {
        console.log(
          "[DIFF-DEBUG] ✅ Opening diff tab for:",
          currentDiffData.filePath
        );
        openDiffTab(currentDiffData);
      } else {
        console.log(
          "[DIFF-DEBUG] Diff tab exists, updating with latest changes"
        );
        // Update existing diff tab with new changes as user continues editing
        setDiffTabs((prev) => ({
          ...prev,
          [diffPath]: {
            filePath: currentDiffData.filePath,
            diffContent: currentDiffData.diffContent,
            linesAdded: currentDiffData.linesAdded,
            linesRemoved: currentDiffData.linesRemoved,
            originalContent: currentDiffData.originalContent,
            modifiedContent: currentDiffData.modifiedContent,
            onAccept: currentDiffData.onAccept,
            onReject: currentDiffData.onReject,
          },
        }));
      }
    } else {
      console.log("[DIFF-DEBUG] Conditions not met for auto-open");
    }
  }, [currentDiffData, openTabs]);

  // Quick diff viewer function
  const viewCurrentDiff = () => {
    if (currentDiffData) {
      openDiffTab(currentDiffData);
    } else {
      testDiffViewer();
    }
  };

  // Debug: View all diffs in database
  const viewAllDiffsInDB = async () => {
    if (!isTauri()) {
      alert("Only available in Tauri mode");
      return;
    }
    try {
      const allDiffs = await getAllDiffsFromDB();
      console.log("=== ALL DIFFS ===");
      console.log("Total:", allDiffs.length);
      allDiffs.forEach((diff, i) => {
        console.log(`\nDiff ${i + 1}:`, diff.file_path);
        console.log("Added:", diff.lines_added, "Removed:", diff.lines_removed);
      });
      alert(`Found ${allDiffs.length} diffs. Check console.`);
    } catch (err) {
      console.error("Error:", err);
    }
  };

  // Expose to window
  if (typeof window !== "undefined") {
    window.viewAllDiffsInDB = viewAllDiffsInDB;
    window.getDiffStoragePath = async () => {
      const path = await getDiffStoragePath();
      console.log("📁 Location:", path);
      alert("File location:\n" + path);
    };
  }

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
  if (isRestoringFiles && persistedData.openTabs.length > 0) {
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
          Loading {persistedData.openTabs.length} file(s)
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
                        if (diffTabs[activeTab].onAccept) {
                          diffTabs[activeTab].onAccept();
                        }
                      }}
                      onReject={() => {
                        if (diffTabs[activeTab].onReject) {
                          diffTabs[activeTab].onReject();
                        }
                      }}
                      readOnly={false}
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
