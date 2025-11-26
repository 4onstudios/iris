import React, { useState, useContext, useRef, useEffect } from "react";
import { Files, Folder, FolderOpen, ChevronRight } from "./icons";
import { FileContext } from "../routes/App";
import { useWorkspace } from "../contexts/WorkspaceContext";
import "../styles/FileExplorer.css";
import {
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearPersistedData,
  saveFileHandle,
} from "../library/fileSystemDB";
import { isTauri, fileSystem as tauriFS } from "../library/tauri";

const FileExplorer = () => {
  const [expandedFolders, setExpandedFolders] = useState(new Set());
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileStructure, setFileStructure] = useState(null);
  const [directoryHandle, setDirectoryHandle] = useState(null);
  const [directoryPath, setDirectoryPath] = useState(null); // For Tauri: store folder path
  const [fileHandleCache, setFileHandleCache] = useState({}); // In-memory cache
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const { openFile } = useContext(FileContext);
  const { updateWorkspace } = useWorkspace();
  const folderInputRef = useRef(null);
  const isTauriApp = isTauri(); // Detect environment once

  useEffect(() => {
    const loadPreviousFolder = async () => {
      // Tauri: Load from localStorage
      if (isTauriApp) {
        const savedPath = localStorage.getItem("tauriDirectoryPath");
        if (savedPath) {
          console.log("📂 Restoring Tauri folder:", savedPath);
          await loadTauriFolder(savedPath);
        }
        return;
      }

      // Web: Load from IndexedDB
      const dirHandle = await loadDirectoryHandle();

      if (!dirHandle) {
        console.log("No previous folder found");
        return;
      }

      try {
        const permission = await dirHandle.queryPermission({
          mode: "readwrite",
        });

        if (
          permission === "granted" ||
          (await dirHandle.requestPermission({ mode: "readwrite" })) ===
            "granted"
        ) {
          console.log("Restoring previous folder:", dirHandle.name);

          // NEW: Don't block UI - load in background
          setDirectoryHandle(dirHandle);
          setFileStructure({
            name: dirHandle.name,
            path: dirHandle.name,
            type: "folder",
            children: [], // Empty initially
          });
          setExpandedFolders(new Set([dirHandle.name]));

          // Show placeholder while loading
          setIsLoading(true);
          setLoadingMessage(`Loading "${dirHandle.name}"...`);

          // Load folder structure in background
          loadFolderFromHandle(dirHandle);
        } else {
          console.log("Permission denied for previous folder");
        }
      } catch (err) {
        console.error("Error loading previous folder:", err);
      }
    };

    loadPreviousFolder();
  }, []);

  // Tauri: Load folder from native file system
  const loadTauriFolder = async (folderPath) => {
    try {
      setIsLoading(true);
      setLoadingMessage(`Scanning "${folderPath}"...`);
      setDirectoryPath(folderPath);

      // Import Tauri fs module
      const tauri = await import("@tauri-apps/api");
      const { readDir } = tauri.fs;

      let fileCount = 0;
      let folderCount = 0;

      const readDirectory = async (path, depth = 0) => {
        try {
          const entries = await readDir(path, { recursive: false });
          const children = [];

          for (const entry of entries) {
            if (entry.children) {
              // It's a directory
              folderCount++;

              if (depth < 2) {
                // Deep scan first 2 levels
                const subChildren = await readDirectory(entry.path, depth + 1);
                children.push({
                  name: entry.name,
                  path: entry.path,
                  type: "folder",
                  children: subChildren,
                });
              } else {
                // Lazy load deeper folders
                children.push({
                  name: entry.name,
                  path: entry.path,
                  type: "folder",
                  children: [],
                  _needsLoad: true,
                });
              }

              if ((folderCount + fileCount) % 500 === 0) {
                setLoadingMessage(
                  `Scanning...\n${folderCount} folders, ${fileCount} files`
                );
              }
            } else {
              // It's a file
              fileCount++;
              children.push({
                name: entry.name,
                path: entry.path,
                type: "file",
              });

              if ((folderCount + fileCount) % 500 === 0) {
                setLoadingMessage(
                  `Scanning...\n${folderCount} folders, ${fileCount} files`
                );
              }
            }
          }

          // Sort: folders first, then files, alphabetically
          return children.sort((a, b) => {
            if (a.type === b.type) return a.name.localeCompare(b.name);
            return a.type === "folder" ? -1 : 1;
          });
        } catch (err) {
          console.error("Error reading directory:", path, err);
          return [];
        }
      };

      console.log("📂 Scanning Tauri folder structure...");
      const startTime = Date.now();
      const children = await readDirectory(folderPath);
      const scanTime = ((Date.now() - startTime) / 1000).toFixed(1);

      const folderName =
        folderPath.split("/").pop() ||
        folderPath.split("\\").pop() ||
        folderPath;
      const rootStructure = {
        name: folderName,
        path: folderPath,
        type: "folder",
        children,
      };

      setFileStructure(rootStructure);
      setExpandedFolders(new Set([folderPath]));
      setLoadingMessage(
        `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`
      );

      console.log(
        `✅ Tauri scan complete in ${scanTime}s - ${folderCount} folders, ${fileCount} files`
      );

      // Save to localStorage for persistence
      localStorage.setItem("tauriDirectoryPath", folderPath);

      setTimeout(() => {
        setIsLoading(false);
      }, 1200);
    } catch (err) {
      console.error("Error loading Tauri folder:", err);
      setLoadingMessage("❌ Error loading folder");
      setTimeout(() => {
        setIsLoading(false);
      }, 2000);
    }
  };

  const loadFolderFromHandle = async (dirHandle) => {
    let fileCount = 0;
    let folderCount = 0;

    setIsLoading(true);
    setLoadingMessage(`Scanning "${dirHandle.name}"...`);
    setDirectoryHandle(dirHandle);

    // Update workspace context - use a mock path for web since we can't get real path
    updateWorkspace(`/workspace/${dirHandle.name}`, dirHandle.name);

    const readDirectory = async (handle, parentPath = "", depth = 0) => {
      const entries = [];

      // Lazy load: Only scan first 2 levels on initial load for speed
      const shouldDeepScan = depth < 2;

      for await (const entry of handle.values()) {
        const fullPath = parentPath
          ? `${parentPath}/${entry.name}`
          : entry.name;

        if (entry.kind === "directory") {
          folderCount++;

          // For deep folders, add placeholder
          if (shouldDeepScan) {
            const subEntries = await readDirectory(entry, fullPath, depth + 1);
            entries.push({
              name: entry.name,
              path: fullPath,
              type: "folder",
              children: subEntries,
            });
          } else {
            // Add folder but don't scan its contents yet (lazy load)
            entries.push({
              name: entry.name,
              path: fullPath,
              type: "folder",
              children: [], // Will be loaded when expanded
              _needsLoad: true, // Flag to indicate lazy loading needed
              _handle: entry, // Store handle for lazy loading
            });
          }

          // Update progress at a consistent interval for both folders and files
          if ((folderCount + fileCount) % 500 === 0) {
            setLoadingMessage(
              `Scanning "${dirHandle.name}"...\n${folderCount} folders, ${fileCount} files`
            );
          }
        } else if (entry.kind === "file") {
          fileCount++;

          // Update progress at a consistent interval for both folders and files
          if ((folderCount + fileCount) % 500 === 0) {
            setLoadingMessage(
              `Scanning "${dirHandle.name}"...\n${folderCount} folders, ${fileCount} files`
            );
          }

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

    console.log("📂 Scanning folder structure (lazy mode)...");
    const startTime = Date.now();
    const rootItems = await readDirectory(dirHandle);
    const scanTime = ((Date.now() - startTime) / 1000).toFixed(1);

    const rootStructure = {
      name: dirHandle.name,
      path: dirHandle.name,
      type: "folder",
      children: rootItems,
    };

    setFileStructure(rootStructure);
    setExpandedFolders(new Set([rootStructure.path]));
    setLoadingMessage(
      `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`
    );

    console.log(
      `✅ Scanned in ${scanTime}s - ${folderCount} folders, ${fileCount} files`
    );

    // Hide loading after brief delay
    setTimeout(() => {
      setIsLoading(false);
    }, 1200);
  };

  // Save file handle for an open tab (called from App.jsx when tab opens)
  const saveFileHandleForTab = async (path, handle) => {
    if (!handle || !path) return;

    try {
      await saveFileHandle(path, handle);
      setFileHandleCache((prev) => ({
        ...prev,
        [path]: handle,
      }));
      console.log("💾 Saved handle for open tab:", path);
    } catch (err) {
      console.error("Error saving file handle:", err);
    }
  };

  // Get file handle by walking the directory tree
  const getFileHandleFromPath = async (rootHandle, filePath) => {
    // Check cache first
    if (fileHandleCache[filePath]) {
      return fileHandleCache[filePath];
    }

    const parts = filePath.split("/");
    let currentHandle = rootHandle;

    // Navigate through folders
    for (let i = 0; i < parts.length - 1; i++) {
      currentHandle = await currentHandle.getDirectoryHandle(parts[i]);
    }

    // Get the file handle
    const fileName = parts[parts.length - 1];
    const fileHandle = await currentHandle.getFileHandle(fileName);

    // Cache it
    setFileHandleCache((prev) => ({
      ...prev,
      [filePath]: fileHandle,
    }));

    return fileHandle;
  };

  const handleFolderSelect = async (event) => {
    // Tauri: Use native folder picker
    if (isTauriApp) {
      try {
        const tauri = await import("@tauri-apps/api");
        const { open } = tauri.dialog;
        const selected = await open({
          directory: true,
          multiple: false,
          title: "Select Folder",
        });

        if (selected && typeof selected === "string") {
          console.log("📂 Tauri folder selected:", selected);

          // Clear old data
          if (fileStructure) {
            console.log("🧹 Clearing previous folder data...");
            localStorage.removeItem("openTabs");
            localStorage.removeItem("activeTab");
            localStorage.removeItem("tauriDirectoryPath");
          }

          await loadTauriFolder(selected);
        }
      } catch (err) {
        console.error("Error opening Tauri folder:", err);
        alert("Error opening folder: " + err.message);
      }
      return;
    }

    // Check if this is from the file input (Safari/fallback)
    if (event && event.target && event.target.files) {
      const files = Array.from(event.target.files);

      if (files.length === 0) {
        console.log("No files selected");
        return;
      }

      console.log("Using fallback folder loading for Safari");
      await loadFolderFromFiles(files);
      return;
    }

    // Modern File System Access API (Chrome, Edge)
    try {
      const dirHandle = await window.showDirectoryPicker({
        mode: "readwrite",
      });

      // Clear old data before loading new folder
      if (fileStructure) {
        console.log("🧹 Clearing previous folder data...");
        await clearPersistedData();
        localStorage.removeItem("openTabs");
        localStorage.removeItem("activeTab");
      }

      // Save new directory handle to IndexedDB
      await saveDirectoryHandle(dirHandle);

      // Load the folder structure (fast - just reads directory)
      await loadFolderFromHandle(dirHandle);

      console.log("✅ Folder opened:", dirHandle.name);

      // Reload if we're switching folders
      if (fileStructure) {
        console.log("🔄 Reloading to reset state...");
        setTimeout(() => {
          window.location.reload();
        }, 500);
      }
    } catch (err) {
      if (err.name === "AbortError") {
        console.log("User cancelled folder selection");
      } else {
        console.error("Error opening folder:", err);
        // Fallback to input method for Safari
        if (folderInputRef.current) {
          folderInputRef.current.click();
        }
      }
    }
  };

  const loadFolderFromFiles = async (files) => {
    const fileMap = {};
    const folderStructure = {};

    setIsLoading(true);
    setLoadingMessage(`Loading folder...\nScanning ${files.length} files`);

    // Group files by their folder structure
    files.forEach((file) => {
      const pathParts = file.webkitRelativePath.split("/");
      const folderName = pathParts[0];
      const relativePath = pathParts.slice(1).join("/");

      if (!folderStructure[folderName]) {
        folderStructure[folderName] = [];
      }

      folderStructure[folderName].push({
        file,
        relativePath,
        fullPath: file.webkitRelativePath,
      });
    });

    const rootFolderName = Object.keys(folderStructure)[0];

    if (!rootFolderName) {
      console.error("No folder found");
      setIsLoading(false);
      return;
    }

    setLoadingMessage(`Loading "${rootFolderName}"...`);

    // Build nested structure
    const buildTree = (items, basePath = "") => {
      const tree = [];
      const folders = {};
      const fileItems = [];

      items.forEach(({ file, relativePath, fullPath }) => {
        if (!relativePath) return;

        const parts = relativePath.split("/");

        if (parts.length === 1) {
          // It's a file in current directory
          fileItems.push({
            name: file.name,
            path: fullPath,
            type: "file",
            handle: file, // Safari stores File objects directly
          });
          fileMap[fullPath] = file;
        } else {
          // It's in a subfolder
          const folderName = parts[0];
          if (!folders[folderName]) {
            folders[folderName] = [];
          }
          folders[folderName].push({
            file,
            relativePath: parts.slice(1).join("/"),
            fullPath,
          });
        }
      });

      // Add folders
      Object.keys(folders)
        .sort()
        .forEach((folderName) => {
          const folderPath = basePath
            ? `${basePath}/${folderName}`
            : `${rootFolderName}/${folderName}`;
          tree.push({
            name: folderName,
            path: folderPath,
            type: "folder",
            children: buildTree(folders[folderName], folderPath),
          });
        });

      // Add files
      fileItems
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((file) => {
          tree.push(file);
        });

      return tree;
    };

    const rootStructure = {
      name: rootFolderName,
      path: rootFolderName,
      type: "folder",
      children: buildTree(folderStructure[rootFolderName], rootFolderName),
    };

    setFileStructure(rootStructure);
    setFileHandleCache(fileMap); // Safari: cache File objects directly
    setExpandedFolders(new Set([rootStructure.path]));
    setLoadingMessage(`✅ Loaded ${files.length} files!`);

    console.log(
      `✅ Loaded ${Object.keys(fileMap).length} files (Safari fallback mode)`
    );

    // Hide loading after 1 second
    setTimeout(() => {
      setIsLoading(false);
    }, 1000);
  };

  const isFileSystemAccessSupported = "showDirectoryPicker" in window;

  const toggleFolder = async (path) => {
    const newExpanded = new Set(expandedFolders);

    if (newExpanded.has(path)) {
      newExpanded.delete(path);
      setExpandedFolders(newExpanded);
    } else {
      newExpanded.add(path);
      setExpandedFolders(newExpanded);

      // Check if this folder needs lazy loading
      const findFolder = (node, targetPath) => {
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

      // If folder has _needsLoad flag, load its contents now
      if (folder && folder._needsLoad) {
        console.log("🔄 Lazy loading folder:", path);

        try {
          let entries = [];
          let fileCount = 0;

          // Tauri: Use native readDir
          if (isTauriApp) {
            const tauri = await import("@tauri-apps/api");
            const { readDir } = tauri.fs;
            const dirEntries = await readDir(path, { recursive: false });

            for (const entry of dirEntries) {
              const fullPath = entry.path;

              if (entry.children) {
                // Directory
                entries.push({
                  name: entry.name,
                  path: fullPath,
                  type: "folder",
                  children: [],
                  _needsLoad: true,
                });
              } else {
                // File
                fileCount++;
                entries.push({
                  name: entry.name,
                  path: fullPath,
                  type: "file",
                });
              }
            }
          } else if (folder._handle) {
            // Web: Use File System Access API
            for await (const entry of folder._handle.values()) {
              const fullPath = `${path}/${entry.name}`;

              if (entry.kind === "directory") {
                entries.push({
                  name: entry.name,
                  path: fullPath,
                  type: "folder",
                  children: [],
                  _needsLoad: true,
                  _handle: entry,
                });
              } else if (entry.kind === "file") {
                fileCount++;
                entries.push({
                  name: entry.name,
                  path: fullPath,
                  type: "file",
                });
              }
            }
          }

          // Sort entries
          entries.sort((a, b) => {
            if (a.type === b.type) return a.name.localeCompare(b.name);
            return a.type === "folder" ? -1 : 1;
          });

          // Update the folder in the tree
          const updateFolderInTree = (node) => {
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

          setFileStructure((prev) => updateFolderInTree(prev));
          console.log(`✅ Loaded ${entries.length} items (${fileCount} files)`);
        } catch (err) {
          console.error("Error lazy loading folder:", err);
        }
      }
    }
  };

  const handleFileClick = async (file) => {
    setSelectedFile(file.path);

    try {
      let content;
      let fileHandle;

      // Tauri: Read file using native API
      if (isTauriApp) {
        try {
          const tauri = await import("@tauri-apps/api");
          const { readTextFile } = tauri.fs;
          content = await readTextFile(file.path);
          fileHandle = { path: file.path, isTauri: true }; // Store path for save operations
          console.log(
            "✅ Tauri file read:",
            file.path,
            `(${content.length} bytes)`
          );
        } catch (err) {
          console.error("Error reading Tauri file:", err);
          alert(`Error reading file: ${err.message}`);
          return;
        }
      }
      // Check if it's Safari fallback mode (File object in cache)
      else if (fileHandleCache[file.path] instanceof File) {
        // Safari/fallback: already have File object
        content = await fileHandleCache[file.path].text();
        fileHandle = fileHandleCache[file.path];
        console.log(
          "File read successfully (Safari):",
          file.path,
          `(${content.length} bytes)`
        );
      } else if (directoryHandle) {
        // Modern API: get handle from directory structure
        fileHandle = await getFileHandleFromPath(directoryHandle, file.path);

        const permission = await fileHandle.queryPermission({ mode: "read" });

        if (permission !== "granted") {
          const newPermission = await fileHandle.requestPermission({
            mode: "read",
          });
          if (newPermission !== "granted") {
            alert("Permission denied to read file");
            return;
          }
        }

        const fileData = await fileHandle.getFile();
        content = await fileData.text();

        // CRITICAL: Save handle for this file so it persists across sessions
        await saveFileHandle(file.path, fileHandle);

        console.log(
          "File read successfully:",
          file.path,
          `(${content.length} bytes)`
        );
      } else {
        throw new Error("No directory handle available");
      }

      openFile({
        name: file.name,
        path: file.path,
        content: content,
        handle: fileHandle,
      });
    } catch (err) {
      console.error("Error reading file:", file.path, err);
      alert(`Error reading file ${file.name}: ${err.message}`);
    }
  };

  const handleDragStart = (e, file) => {
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("application/json", JSON.stringify(file));
    e.dataTransfer.setData("text/plain", file.path);
  };

  const renderFileTree = (node, level = 0) => {
    if (node.type === "file") {
      return (
        <div
          key={node.path}
          className={`file-item ${
            selectedFile === node.path ? "selected" : ""
          }`}
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={() => handleFileClick(node)}
          draggable="true"
          onDragStart={(e) => handleDragStart(e, node)}
        >
          <Files className="file-icon" width={16} height={16} />
          <span className="file-name">{node.name}</span>
        </div>
      );
    }

    const isExpanded = expandedFolders.has(node.path);
    const FolderIcon = isExpanded ? FolderOpen : Folder;

    return (
      <div key={node.path} className="folder-container">
        <div
          className="folder-item"
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={() => toggleFolder(node.path)}
        >
          <ChevronRight
            className={`folder-chevron ${isExpanded ? "expanded" : ""}`}
            width={16}
            height={16}
          />
          <FolderIcon className="folder-icon" width={16} height={16} />
          <span className="folder-name">{node.name}</span>
        </div>
        {isExpanded && node.children && node.children.length > 0 && (
          <div className="folder-children">
            {node.children.map((child) => renderFileTree(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="file-explorer">
      <div className="file-explorer-header">
        <span className="file-explorer-title">
          EXPLORER{" "}
          {isTauriApp && (
            <span className="tauri-badge" title="Native Desktop Mode">
              🖥️
            </span>
          )}
        </span>
        <button
          className="open-folder-btn"
          onClick={() => {
            if (isTauriApp || isFileSystemAccessSupported) {
              handleFolderSelect();
            } else {
              folderInputRef.current?.click();
            }
          }}
          title={isTauriApp ? "Open Folder (Native)" : "Open Folder"}
          disabled={isLoading}
        >
          <Folder width={16} height={16} />
        </button>

        <input
          ref={folderInputRef}
          type="file"
          webkitdirectory=""
          directory=""
          multiple
          onChange={handleFolderSelect}
          style={{ display: "none" }}
        />
      </div>

      {/* Loading Indicator */}
      {isLoading && (
        <div className="loading-overlay">
          <div className="loading-message">{loadingMessage}</div>
          <div className="loading-bar">
            <div className="loading-bar-fill"></div>
          </div>
        </div>
      )}

      <div className="file-tree">
        {fileStructure ? (
          renderFileTree(fileStructure)
        ) : (
          <div className="empty-folder-state">
            <p>No folder opened</p>
            <button
              className="open-folder-link"
              onClick={() => {
                if (isTauriApp || isFileSystemAccessSupported) {
                  handleFolderSelect();
                } else {
                  folderInputRef.current?.click();
                }
              }}
            >
              {isTauriApp ? "📂 Open Folder (Native)" : "Open Folder"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default FileExplorer;
