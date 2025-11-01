import React, { useState, createContext, useEffect } from "react";

import withAuth from "../auth/withAuth";

import Header from "../containers/Header";
import CodeEditor from "../containers/CodeEditor";
import ChatBot from "../containers/ChatBot";
import ThemeToggle from "../components/ThemeToggle";
import TabBar from "../components/TabBar";
import ResizablePanel from "../components/ResizablePanel";

import {
  OLD_CODE_LABEL,
  NEW_CODE_LABEL,
  DEFAULT_LANGUAGE,
} from "../library/constants";
import { withRouter, updateDiffIndexing, diffCode } from "../library/utilities";

import { codeEditOpenAI } from "../api/chatgpt";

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

  const [openTabs, setOpenTabs] = useState([]);
  const [activeTab, setActiveTab] = useState(null);
  const [fileContents, setFileContents] = useState({});
  const [isSidebarVisible, setIsSidebarVisible] = useState(true);
  const [isChatBotVisible, setIsChatBotVisible] = useState(true);
  const [currentFile, setCurrentFile] = useState(null)

  // All utility and event handler functions can be defined here
  // with necessary changes to access and update state variables

  /* Utilities */

  const onSelectLanguage = (language) => {
    setState((prevState) => ({ ...prevState, language: language }));
  };

  // File management functions
  const openFile = async (file) => {
    const { name, path, content } = file;

    // Check if tab is already open
    const existingTab = openTabs.find((tab) => tab.path === path);
    if (existingTab) {
      setActiveTab(path);
      if (fileContents[path]) {
        setState((prevState) => ({
          ...prevState,
          code: fileContents[path].split("\n"),
        }));
      }
      return;
    }

    //checking which file type
    const fileType = getFileType(name)

    // Fetch file content (mock for now - replace with actual file reading)
    let fileContent;

    // Handle different file types
    if (fileType === 'image') {
      // For images, store the URL or base64
      if (file instanceof File) {
        // Create object URL for uploaded files
        fileContent = URL.createObjectURL(file);
      } else {
        // For project files, use the path
        fileContent = path;
      }
    } else {
      // For text files, fetch content normally
      fileContent = content || await fetchFileContent(path);
    }

    // Add to open tabs
    setOpenTabs([...openTabs, { name, path, type: fileType }]);
    setActiveTab(path);
    setFileContents({ ...fileContents, [path]: fileContent });

    if (fileType === 'code') {
      setState((prevState) => ({
        ...prevState,
        code: fileContent.split("\n"),
      }));
    }
    setCurrentFile({ ...file, type: fileType });
  };

  const getFileType = (filename) => {
    if (!filename) return 'code';

    const extension = filename.split('.').pop().toLowerCase();

    const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'];
    const videoExtensions = ['mp4', 'webm', 'ogg', 'mov'];
    const audioExtensions = ['mp3', 'wav', 'ogg', 'aac'];
    const pdfExtensions = ['pdf'];

    if (imageExtensions.includes(extension)) return 'image';
    if (videoExtensions.includes(extension)) return 'video';
    if (audioExtensions.includes(extension)) return 'audio';
    if (pdfExtensions.includes(extension)) return 'pdf';

    return 'code'
  }

  const closeTab = (path) => {
    const newOpenTabs = openTabs.filter((tab) => tab.path !== path);
    setOpenTabs(newOpenTabs);

    // If closing active tab, switch to another tab
    if (activeTab === path) {
      if (newOpenTabs.length > 0) {
        const newActiveTab = newOpenTabs[newOpenTabs.length - 1].path;
        setActiveTab(newActiveTab);
        setState((prevState) => ({
          ...prevState,
          code: fileContents[newActiveTab]?.split("\n") || [""],
        }));
      } else {
        setActiveTab(null);
        setCurrentFile(null)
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

  const switchTab = (path) => {
    setActiveTab(path);
    if (fileContents[path]) {
      setState((prevState) => ({
        ...prevState,
        code: fileContents[path].split("\n"),
      }));

      const tab = openTabs.find((t) => t.path === path);
      if (tab) {
        setCurrentFile(tab)
      }
    }
  };

  // Mock function to fetch file content - replace with actual file reading
  const fetchFileContent = async (path) => {

    if (path instanceof File) {
      return await path.text();
    }

    // This is a mock - in a real app, you'd fetch from your backend or file system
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

    //to update files for active tab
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

    // Delete widgets from editor
    oldCodeWidget.clear();
    newCodeWidget.clear();

    let numLinesDeleted = linesToDelete.length;
    let updatedDiffs = diffs
      .map((otherDiff, index) => {
        const { id: otherDiffId, oldLines, newLines, mergeLine } = otherDiff;

        // If diff comes before one that was resolved, no line update needed
        if (otherDiffId <= diffId) {
          return otherDiff;
        }

        // Updates line numbers in codeChange objects after lines are deleted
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
    const { isAuthenticated, loginWithRedirect, getAccessTokenSilently, user } =
      props.auth;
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

    // Lines were either inserted or deleted, requiring an update in diff indexing
    if (code.length !== newCode.length) {
      updateDiffIndexing(diffs, data);
    }

    // Update file contents for active tab
    if (activeTab) {
      setFileContents({
        ...fileContents,
        [activeTab]: newCode.join("\n"),
      });
    }

    // TODO: Find a more intelligent way to determine whether we should update context (e.g. threshold for % of code changed?)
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
      // Cmd+B (Mac) or Ctrl+B (Windows/Linux) - Toggle Sidebar
      if ((e.metaKey || e.ctrlKey) && e.key === "b") {
        e.preventDefault();
        setIsSidebarVisible((prev) => !prev);
      }
      // Cmd+J (Mac) or Ctrl+J (Windows/Linux) - Toggle ChatBot
      if ((e.metaKey || e.ctrlKey) && e.key === "j") {
        e.preventDefault();
        setIsChatBotVisible((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <FileContext.Provider value={{ openFile, currentFile }}>
      <div className="app">
        <Header
          onToggleChatBot={() => setIsChatBotVisible(!isChatBotVisible)}
          onToggleSidebar={() => setIsSidebarVisible(!isSidebarVisible)}
        />

        <div className="body">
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
      </div>
    </FileContext.Provider>
  );
};

export default withRouter(withAuth(App));
