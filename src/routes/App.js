import React, { useState, createContext, useEffect } from "react";

import withAuth from "../auth/withAuth";

import Header from "../containers/Header";
import CodeEditor from "../containers/CodeEditor";
import ChatBot from "../containers/ChatBot";
import TabBar from "../components/TabBar";
import ResizablePanel from "../components/ResizablePanel";
import {
  saveOpenTabs,
  loadOpenTabs,
  loadAllFileHandles,
  saveFileHandle,
} from "../library/fileSystemDB";
import ObservabilityDashboard from "../components/ObservabilityDashboard";
import TerminalPanel from "../components/TerminalPanel";

import {
  OLD_CODE_LABEL,
  NEW_CODE_LABEL,
  DEFAULT_LANGUAGE,
} from "../library/constants";
import { withRouter, updateDiffIndexing, diffCode } from "../library/utilities";

import { codeEditOpenAI } from "../api/chatgpt";

import { ObservabilityProvider } from "../contexts/ObservabilityContext";
import { AgentProvider } from "../contexts/AgentContext";
import {
  useFileTracking,
  useSmartContext,
} from "../library/observabilityHooks";
import { eventBus, Events } from "../library/eventBus";

import "../styles/App.css";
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

  const persistedData = loadOpenTabs();

  const [openTabs, setOpenTabs] = useState([]);
  const [activeTab, setActiveTab] = useState(null);
  const [fileContents, setFileContents] = useState({});
  const [fileHandles, setFileHandles] = useState({});
  const [isSidebarVisible, setIsSidebarVisible] = useState(true);
  const [isChatBotVisible, setIsChatBotVisible] = useState(true);
  const [currentFile, setCurrentFile] = useState(null);
  const [isRestoringFiles, setIsRestoringFiles] = useState(true);
  const [isObservabilityOpen, setIsObservabilityOpen] = useState(false);
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [terminalHeight, setTerminalHeight] = useState(250);

  // Observability hooks
  const { trackFileOpen, trackFileClose, trackCodeChange } = useFileTracking();
  const { queryContext } = useSmartContext();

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

      console.log("Attempting to restore tabs:", persistedData.openTabs);

      try {
        // Load all file handles from IndexedDB
        const handles = await loadAllFileHandles();
        console.log("Loaded handles:", Object.keys(handles));

        if (Object.keys(handles).length === 0) {
          console.warn(
            "No file handles found in IndexedDB - showing empty tabs"
          );
          // Show tabs anyway, they'll load when clicked
          setOpenTabs(persistedData.openTabs);
          setActiveTab(persistedData.activeTab);
          setIsRestoringFiles(false);
          return;
        }

        setFileHandles(handles);

        // Restore file contents for open tabs
        const restoredContents = {};
        const updatedTabs = [];
        const failedTabs = [];

        for (const tab of persistedData.openTabs) {
          const handle = handles[tab.path];

          if (!handle) {
            console.warn("No handle found for:", tab.path);
            // Still add the tab, it will reload when user clicks it from sidebar
            failedTabs.push(tab);
            continue;
          }

          try {
            // Request permission to read the file
            const permission = await handle.queryPermission({ mode: "read" });

            if (permission !== "granted") {
              console.log("Requesting permission for:", tab.path);
              const newPermission = await handle.requestPermission({
                mode: "read",
              });

              if (newPermission !== "granted") {
                console.warn("Permission denied for:", tab.path);
                failedTabs.push(tab);
                continue;
              }
            }

            const fileData = await handle.getFile();
            const content = await fileData.text();

            restoredContents[tab.path] = content;
            updatedTabs.push({ ...tab, handle });

            console.log("Restored file:", tab.path);

            // If this is the active tab, set it in the editor
            if (tab.path === persistedData.activeTab) {
              setState((prev) => ({
                ...prev,
                code: content.split("\n"),
              }));
              setCurrentFile({ ...tab, handle });
              setActiveTab(tab.path);
            }
          } catch (err) {
            console.error("Error restoring file:", tab.path, err);
            failedTabs.push(tab);
          }
        }

        setFileContents(restoredContents);

        // Show all tabs (even failed ones can be re-clicked)
        const allTabs = [...updatedTabs, ...failedTabs];
        if (allTabs.length > 0) {
          setOpenTabs(allTabs);
          console.log(`Restored ${updatedTabs.length}/${allTabs.length} files`);

          // Set active tab even if it failed to load
          if (persistedData.activeTab && !activeTab) {
            setActiveTab(persistedData.activeTab);
          }
        } else {
          console.warn("No tabs could be restored");
        }
      } catch (err) {
        console.error("Error restoring session:", err);
        // Still show tabs on error
        setOpenTabs(persistedData.openTabs);
        setActiveTab(persistedData.activeTab);
      } finally {
        setIsRestoringFiles(false);
      }
    };

    // Small delay to let FileExplorer restore the folder first
    const timer = setTimeout(restoreSession, 500);
    return () => clearTimeout(timer);
  }, []);

  const onSelectLanguage = (language) => {
    setState((prevState) => ({ ...prevState, language: language }));
  };

  // File management functions
  const openFile = async (file) => {
    const { name, path, content, handle } = file;

    console.log("===== OPENFILE CALLED =====");
    console.log("Path:", path);
    console.log("Has handle:", !!handle);
    console.log("Has content:", !!content);
    console.log(
      "Current openTabs:",
      openTabs.map((t) => t.path)
    );

    // Check if tab is already open
    const existingTab = openTabs.find((tab) => tab.path === path);

    if (existingTab) {
      console.log("Tab already exists:", path);
      console.log("Has fileContents for this path:", !!fileContents[path]);

      // If tab exists but has no content, reload it
      if (!fileContents[path] && handle) {
        console.log("🔄 RELOADING FILE - Tab exists but no content");

        try {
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
              return;
            }
          }

          console.log("Reading file...");
          const fileData = await handle.getFile();
          const fileContent = await fileData.text();
          console.log("File read successfully, length:", fileContent.length);

          // Update the tab with the handle
          const updatedTabs = openTabs.map((tab) =>
            tab.path === path ? { ...tab, handle } : tab
          );
          setOpenTabs(updatedTabs);

          // Save to IndexedDB
          await saveFileHandle(path, handle);
          setFileHandles((prev) => ({ ...prev, [path]: handle }));

          // Set content
          setFileContents((prev) => {
            console.log("Updating fileContents for:", path);
            return { ...prev, [path]: fileContent };
          });

          setActiveTab(path);

          const fileType = getFileType(name);
          const updatedTab = { ...existingTab, handle, type: fileType };
          setCurrentFile(updatedTab);

          if (fileType === "code") {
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
          return;
        } catch (err) {
          console.error("❌ Error reloading file:", err);
          alert(`Error loading file: ${err.message}`);
          return;
        }
      }

      // Tab exists with content - just switch to it
      console.log("Tab has content, just switching");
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
      return;
    }

    console.log("🆕 Creating new tab");

    // Checking which file type
    const fileType = getFileType(name);

    // Fetch file content
    let fileContent;

    if (fileType === "image") {
      if (file instanceof File) {
        fileContent = URL.createObjectURL(file);
      } else {
        fileContent = path;
      }
    } else {
      fileContent = content || (await fetchFileContent(path));
    }

    console.log("File content loaded, length:", fileContent.length);

    // Save file handle to IndexedDB for persistence
    if (handle) {
      await saveFileHandle(path, handle);
      setFileHandles((prev) => ({ ...prev, [path]: handle }));
      console.log("Saved file handle to IndexedDB:", path);
    }

    // Track file open event
    trackFileOpen({ name, path, content });

    // Add to open tabs
    const newTab = { name, path, type: fileType, handle };
    setOpenTabs([...openTabs, newTab]);
    setActiveTab(path);
    setFileContents((prev) => ({ ...prev, [path]: fileContent }));

    if (fileType === "code") {
      setState((prevState) => ({
        ...prevState,
        code: fileContent.split("\n"),
      }));
    }
    setCurrentFile(newTab);

    console.log("✅ New tab created successfully");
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

  const closeTab = (path) => {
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

        if (fileContents[newActiveTab] && newActiveFile.type === "code") {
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
    if (fileContents[path] && tab.type === "code") {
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

        const permission = await tab.handle.queryPermission({ mode: "read" });
        if (permission !== "granted") {
          await tab.handle.requestPermission({ mode: "read" });
        }

        const fileData = await tab.handle.getFile();
        const content = await fileData.text();

        // Update file contents
        setFileContents((prev) => ({
          ...prev,
          [path]: content,
        }));

        if (tab.type === "code") {
          setState((prevState) => ({
            ...prevState,
            code: content.split("\n"),
          }));
        }

        console.log("Successfully loaded content for:", path);
      } catch (err) {
        console.error("Error loading file content:", err);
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

    const response = await codeEditOpenAI(code.join("\n"), message);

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

    if (code.length !== newCode.length) {
      updateDiffIndexing(diffs, data);
    }

    if (activeTab) {
      setFileContents({
        ...fileContents,
        [activeTab]: newCode.join("\n"),
      });

      // Track code change event
      trackCodeChange(activeTab, newCode.join("\n"));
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

      if (currentFile.handle instanceof File) {
        alert(
          'This file was opened with the old method. Please re-open the folder using "Open Folder" to enable saving.'
        );
        return;
      }

      const opts = { mode: "readwrite" };
      const permission = await currentFile.handle.queryPermission(opts);

      if (permission !== "granted") {
        const newPermission = await currentFile.handle.requestPermission(opts);
        if (newPermission !== "granted") {
          alert("Permission denied to save file");
          return;
        }
      }

      const writable = await currentFile.handle.createWritable();
      await writable.write(content);
      await writable.close();

      setFileContents({
        ...fileContents,
        [currentFile.path]: content,
      });

      console.log("File saved successfully:", currentFile.path);
      alert("✅ File saved successfully!");
    } catch (err) {
      console.error("Error saving file:", err);
      alert("❌ Error saving file: " + err.message);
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
          value={{ openFile, currentFile, saveCurrentFile }}
        >
          <div className="app">
            <Header
              onToggleChatBot={() => setIsChatBotVisible(!isChatBotVisible)}
              onToggleSidebar={() => setIsSidebarVisible(!isSidebarVisible)}
              onToggleObservability={() =>
                setIsObservabilityOpen(!isObservabilityOpen)
              }
              onToggleTerminal={() => setIsTerminalOpen(!isTerminalOpen)}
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
                    minWidth={200}
                    maxWidth={600}
                    side="left"
                    storageKey="sidebar"
                  >
                    <Sidebar />
                  </ResizablePanel>
                )}

                <div className="editor-container">
                  <TabBar
                    openTabs={openTabs}
                    activeTab={activeTab}
                    onTabClick={switchTab}
                    onTabClose={closeTab}
                  />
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
                  />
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
                    <ChatBot
                      suggestedMessages={suggestedMessages}
                      clearSuggestedMessages={() =>
                        setState((prevState) => ({
                          ...prevState,
                          suggestedMessages: [],
                        }))
                      }
                      errorMessage={errorMessage}
                      code={code.join("\n")}
                      shouldUpdateContext={shouldUpdateContext}
                      setCachedDocumentIds={setCachedDocumentIds}
                      onSuggestChanges={onSuggestChanges}
                      waitingForSuggestedChanges={waitingForSuggestedChanges}
                      language={language}
                      isExpanded={isChatBotVisible}
                    />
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
          </div>
        </FileContext.Provider>
      </AgentProvider>
    </ObservabilityProvider>
  );
};

export default withRouter(withAuth(App));
