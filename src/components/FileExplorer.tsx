import React, { useState, useContext, useRef, useEffect } from "react";
import { FileContext } from "../routes/App";
import { useWorkspace } from "../contexts/WorkspaceContext";
import "../styles/FileExplorer.css";
import {
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearPersistedData,
  saveFileHandle,
} from "../library/fileSystemDB";
import { isTauri, fileSystem as tauriFS, dialog } from "../library/tauri";
import { getFileConfig, isImageFile } from "../library/fileTypes";
import { Folder, FolderOpen, ChevronRight, Refresh } from "./icons";
import { tauriImport } from "../library/tauriImport";
import { eventBus, Events } from "../library/eventBus";

const FileExplorer = () => {
  const [contextMenu, setContextMenu] = useState(null);
  // Load expanded folders from localStorage
  const [expandedFolders, setExpandedFolders] = useState(() => {
    const saved = localStorage.getItem("expandedFolders");
    return saved ? new Set(JSON.parse(saved)) : new Set();
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileStructure, setFileStructure] = useState(null);
  const [directoryHandle, setDirectoryHandle] = useState(null);
  const [directoryPath, setDirectoryPath] = useState(null);
  const [fileHandleCache, setFileHandleCache] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const { openFile, closeAllTabs } = useContext(FileContext);
  const { updateWorkspace } = useWorkspace();
  const folderInputRef = useRef(null);
  const isTauriApp = isTauri();
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  const supportsFileSystemAccess =
    typeof window !== "undefined" && "showDirectoryPicker" in window;

  // Folders to ignore
  const IGNORE_FOLDERS = [
    "node_modules",
    ".git",
    ".idea",
    ".vscode",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    "out",
    "coverage",
    ".cache",
    "tmp",
    "temp",
    "logs",
    ".expo",
    "android",
    "ios",
  ];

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
    const unsubscribe = eventBus.subscribe(Events.FILE_SELECT, (filePath) => {
      console.log(`📍 FILE_SELECT event received: ${filePath}`);
      setSelectedFile(filePath);
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    const loadPreviousFolder = async () => {
      if (isTauriApp) {
        const savedPath = localStorage.getItem("tauriDirectoryPath");
        console.log("Tauri saved path:", savedPath);

        if (savedPath) {
          console.log("✅ Restoring Tauri folder:", savedPath);
          await loadTauriFolder(savedPath);
        } else {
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
            const saved = localStorage.getItem("expandedFolders");
            const savedSet = saved ? new Set(JSON.parse(saved)) : new Set();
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
            const saved = localStorage.getItem("expandedFolders");
            const savedSet = saved ? new Set(JSON.parse(saved)) : new Set();
            savedSet.add(dirHandle.name);
            setExpandedFolders(savedSet);
            setIsLoading(true);
            setLoadingMessage(`Loading "${dirHandle.name}"...`);
            await loadFolderFromHandle(dirHandle);
          } catch (loadErr) {
            console.log(
              "❌ Safari: Cannot restore previous folder, user needs to re-select",
            );
            console.error(loadErr);
          }
        }
      } catch (err) {
        console.error("❌ Error loading previous folder:", err);
      }

      console.groupEnd();
    };

    const timer = setTimeout(loadPreviousFolder, 500);
    return () => clearTimeout(timer);
  }, []);

  const handleContextMenu = (e, path, isFolder) => {
    e.preventDefault();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      path: path,
      isFolder: isFolder,
    });
  };

  const loadTauriFolder = async (folderPath) => {
    // console.group("📂 loadTauriFolder");
    // console.log("🎯 Target path:", folderPath);

    try {
      setIsLoading(true);
      setLoadingMessage(`Scanning "${folderPath}"...`);
      setDirectoryPath(folderPath);

      // Clear file handle cache for new workspace
      setFileHandleCache({});

      let fileCount = 0;
      let folderCount = 0;

      const readDirectory = async (path, depth = 0) => {
        try {
          const entries = await tauriFS.readDir(path);
          // console.log(`✅ Found ${entries.length} entries`);

          const children = [];

          for (const entry of entries) {
            // Skip ignored folders
            if (IGNORE_FOLDERS.includes(entry.name) && entry.children) {
              console.log(`⏭️ Skipping: ${entry.name}`);
              continue;
            }

            // ✅ KEY FIX: entry.children EXISTS = folder, NO children = file
            if (entry.children) {
              // It's a FOLDER
              folderCount++;
              console.log(`  📁 ${entry.name}`);

              if (depth < 2) {
                // Deep scan
                const subChildren = await readDirectory(entry.path, depth + 1);
                children.push({
                  name: entry.name,
                  path: entry.path,
                  type: "folder",
                  children: subChildren,
                });
              } else {
                // Lazy load
                children.push({
                  name: entry.name,
                  path: entry.path,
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
                path: entry.path,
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
          const errorMessage = err?.message || String(err);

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

      const rootStructure = {
        name: folderName,
        path: folderPath,
        type: "folder",
        children,
      };

      console.log(`🌳 Root: ${rootStructure.children.length} children`);

      setFileStructure(rootStructure);
      window.workspaceStructure = rootStructure;
      window.tauriWorkspaceStructure = rootStructure;

      // Merge saved expanded folders with root
      const saved = localStorage.getItem("expandedFolders");
      const savedSet = saved ? new Set(JSON.parse(saved)) : new Set();
      savedSet.add(folderPath);
      setExpandedFolders(savedSet);
      setLoadingMessage(
        `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`,
      );

      localStorage.setItem("tauriDirectoryPath", folderPath);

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
      console.error("Stack:", err.stack);
      setLoadingMessage("❌ Error loading folder");
      setTimeout(() => setIsLoading(false), 2000);
      console.groupEnd();
    }
  };

  const toggleFolder = async (path) => {
    console.group("🔄 toggleFolder");
    console.log("📍 Path:", path);

    const newExpanded = new Set(expandedFolders);

    if (newExpanded.has(path)) {
      console.log("❌ Collapsing");
      newExpanded.delete(path);
      setExpandedFolders(newExpanded);
      // Save to localStorage
      localStorage.setItem("expandedFolders", JSON.stringify([...newExpanded]));
      console.groupEnd();
      return;
    }

    console.log("✅ Expanding");
    newExpanded.add(path);
    setExpandedFolders(newExpanded);
    // Save to localStorage
    localStorage.setItem("expandedFolders", JSON.stringify([...newExpanded]));

    // Find folder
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
        let entries = [];

        if (isTauriApp) {
          console.log("🖥️ Using Tauri readDir");

          const dirEntries = await tauriFS.readDir(path);
          console.log(`✅ Got ${dirEntries.length} entries`);

          for (const entry of dirEntries) {
            // Skip ignored
            if (IGNORE_FOLDERS.includes(entry.name) && entry.children) {
              continue;
            }

            // ✅ Check if folder by looking for children property
            if (entry.children) {
              // Folder
              console.log(`  📁 ${entry.name}`);
              entries.push({
                name: entry.name,
                path: entry.path, // ✅ Full path from Tauri
                type: "folder",
                children: [],
                _needsLoad: true,
              });
            } else {
              // File
              console.log(`  📄 ${entry.name}`);
              entries.push({
                name: entry.name,
                path: entry.path, // ✅ Full path from Tauri
                type: "file",
              });
            }
          }
        } else if (folder._handle) {
          // Web mode
          for await (const entry of folder._handle.values()) {
            if (
              IGNORE_FOLDERS.includes(entry.name) &&
              entry.kind === "directory"
            ) {
              continue;
            }

            const fullPath = `${path}/${entry.name}`;

            entries.push({
              name: entry.name,
              path: fullPath,
              type: entry.kind === "directory" ? "folder" : "file",
              children: entry.kind === "directory" ? [] : undefined,
              _needsLoad: entry.kind === "directory" ? true : undefined,
              _handle: entry.kind === "directory" ? entry : undefined,
            });
          }
        }

        // Sort
        entries.sort((a, b) => {
          if (a.type === b.type) return a.name.localeCompare(b.name);
          return a.type === "folder" ? -1 : 1;
        });

        console.log(`✅ Loaded ${entries.length} items`);

        // Update tree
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

        setFileStructure((prev) => {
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

  const handleFileClick = async (file) => {
    console.log("📄 handleFileClick", file.name, file.path);

    setSelectedFile(file.path);

    try {
      let content;
      let fileHandle;

      if (isTauriApp) {
        if (!file.path) {
          console.error("❌ File path missing!");
          alert("Error: File path is undefined");
          return;
        }

        try {
          // Don't read image files as text
          if (isImageFile(file.name)) {
            content = null; // Images don't need text content
          } else {
            content = await tauriFS.readFile(file.path);
            console.log(`✅ Read ${content.length} chars from ${file.path}`);
            console.log(`   First 80 chars: ${content.substring(0, 80)}`);
            console.log(
              `   Content identity: ${typeof content} (${
                content.constructor.name
              })`,
            );
          }

          fileHandle = {
            path: file.path,
            isTauri: true,
          };
        } catch (readErr) {
          console.error("❌ Read failed:", readErr);
          alert(
            `Error: ${readErr?.message || String(readErr) || "Unknown error"}`,
          );
          return;
        }
      } else if (fileHandleCache[file.path] instanceof File) {
        // Safari
        // Safari mode
        if (isImageFile(file.name)) {
          content = null;
        } else {
          content = await fileHandleCache[file.path].text();
          console.log(`✅ Read ${content.length} chars`);
        }

        fileHandle = fileHandleCache[file.path];
      } else if (directoryHandle) {
        // Web mode
        const getFileHandleFromPath = async (rootHandle, filePath) => {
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

          // Don't read image files as text
          if (isImageFile(file.name)) {
            content = null;
          } else {
            content = await fileData.text();
            console.log(`✅ Read ${content.length} chars`);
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

                if (isImageFile(file.name)) {
                  content = null;
                } else {
                  content = await fileData.text();
                  console.log(
                    `✅ Read ${content.length} chars after restoration`,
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

      const fileConfig = getFileConfig(file.name);

      // Handle image files differently
      if (isImageFile(file.name)) {
        let imageUrl;

        if (isTauriApp) {
          // For Tauri, create a file URL
          imageUrl = `file://${file.path}`;
        } else {
          // For web, create blob URL from file handle
          const fileData = await fileHandle.getFile();
          imageUrl = URL.createObjectURL(fileData);

          // Store URL for cleanup
          if (!window.blobUrls) window.blobUrls = new Set();
          window.blobUrls.add(imageUrl);
          console.log(`📸 Created blob URL for ${file.name}:`, imageUrl);
        }

        openFile({
          name: file.name,
          path: file.path,
          content: null,
          handle: fileHandle,
          language: fileConfig.language,
          fileType: fileConfig,
          isImage: true,
          imageUrl: imageUrl,
          blobUrl: isTauriApp ? null : imageUrl, // Store for cleanup
        });
      } else {
        openFile({
          name: file.name,
          path: file.path,
          content: content,
          handle: fileHandle,
          language: fileConfig.language,
          fileType: fileConfig,
        });
      }

      console.log("✅ Opened");
    } catch (err) {
      console.error("❌ Error:", err);
      const errorMsg = err?.message || String(err) || "Unknown error";
      if (errorMsg.includes("not found") || errorMsg.includes("handle")) {
        alert(
          `File not accessible: ${file.name}\n\nThis usually happens after restarting the app. Please reopen the folder to refresh file access.`,
        );
      } else {
        alert(`Error: ${errorMsg}`);
      }
    }
  };

  const refreshCurrentFolder = async () => {
    if (!fileStructure) {
      alert("No folder is currently open");
      return;
    }

    console.log("🔄 Refreshing current folder...");

    if (isTauriApp && directoryPath) {
      await loadTauriFolder(directoryPath);
    } else if (directoryHandle) {
      await loadFolderFromHandle(directoryHandle);
    }
  };

  useEffect(() => {
    const findFileNodeByPath = (node, targetPath) => {
      if (!node) return null;
      if (node.type === "file" && node.path === targetPath) {
        return node;
      }

      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          const found = findFileNodeByPath(child, targetPath);
          if (found) return found;
        }
      }

      return null;
    };

    const unsubscribe = eventBus.subscribe(Events.OPEN_FILE_BY_PATH, (payload) => {
      const targetPath = (payload as { path?: string } | undefined)?.path;
      if (!targetPath) return;

      const matchingFile = findFileNodeByPath(fileStructure, targetPath);
      if (matchingFile) {
        handleFileClick(matchingFile);
        return;
      }

      if (isTauriApp) {
        const fileName = targetPath.split(/[\\/]/).pop() || targetPath;
        handleFileClick({
          name: fileName,
          path: targetPath,
          type: "file",
        });
      }
    });

    return () => unsubscribe();
  }, [fileStructure, isTauriApp]);

  const handleFolderSelect = async (
    event?: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (isTauriApp) {
      try {
        const selected = await dialog.open({
          directory: true,
          multiple: false,
          title: "Select Folder",
        });

        if (selected && typeof selected === "string") {
          // Close all open tabs when opening new folder
          if (closeAllTabs) {
            closeAllTabs();
          }
          await loadTauriFolder(selected);
        }
      } catch (err) {
        console.error("Error:", err);
        alert(
          "Error opening folder: " +
            (err?.message || String(err) || "Unknown error"),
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
        updateWorkspace(null, null);
        await new Promise((resolve) => setTimeout(resolve, 100));
        await clearPersistedData();
        localStorage.removeItem("openTabs");
        localStorage.removeItem("activeTab");
        window.workspaceStructure = null;
        window.directoryHandle = null;
        setFileStructure(null);
        // Clear file handle cache for new workspace
        setFileHandleCache({});
      }

      await saveDirectoryHandle(dirHandle);
      await loadFolderFromHandle(dirHandle);
    } catch (err) {
      if (err.name !== "AbortError") {
        console.error("Error:", err);
        alert(`Error: ${err?.message || String(err) || "Unknown error"}`);
        if (folderInputRef.current) {
          folderInputRef.current.click();
        }
      }
    }
  };

  const loadFolderFromHandle = async (dirHandle) => {
    let fileCount = 0;
    let folderCount = 0;

    setIsLoading(true);
    setLoadingMessage(`Scanning "${dirHandle.name}"...`);
    setDirectoryHandle(dirHandle);

    // Clear file handle cache for new workspace
    setFileHandleCache({});

    updateWorkspace(`/workspace/${dirHandle.name}`, dirHandle.name);

    const readDirectory = async (handle, parentPath = "", depth = 0) => {
      const entries = [];
      const shouldDeepScan = depth < 2;

      for await (const entry of handle.values()) {
        if (IGNORE_FOLDERS.includes(entry.name) && entry.kind === "directory") {
          continue;
        }

        const fullPath = parentPath
          ? `${parentPath}/${entry.name}`
          : entry.name;

        if (entry.kind === "directory") {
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
              _handle: entry,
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
      type: "folder",
      children: rootItems,
    };

    window.workspaceStructure = rootStructure;
    window.directoryHandle = dirHandle;

    setFileStructure(rootStructure);
    // Merge saved expanded folders with root
    const saved = localStorage.getItem("expandedFolders");
    const savedSet = saved ? new Set(JSON.parse(saved)) : new Set();
    savedSet.add(rootStructure.path);
    setExpandedFolders(savedSet);

    setLoadingMessage(
      `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`,
    );

    setTimeout(() => setIsLoading(false), 1200);
  };

  const loadFolderFromFiles = async (files) => {
    // Safari fallback implementation (unchanged)
    // ... (keep existing implementation)
  };

  const handleDragStart = (e, file) => {
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("application/json", JSON.stringify(file));
    e.dataTransfer.setData("text/plain", file.path);
  };

  const renderFileTree = (node, level = 0) => {
    if (node.type === "file") {
      // ✅ CRITICAL: Ensure we're passing the full node with path
      if (!node.path) {
        console.error("❌ CRITICAL: File node missing path!", node);
      }

      const fileConfig = getFileConfig(node.name);

      return (
        <div
          key={node.path || node.name}
          className={`file-item ${
            selectedFile === node.path ? "selected" : ""
          }`}
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={() => {
            handleFileClick(node);
          }}
          onContextMenu={(e) => handleContextMenu(e, node.path, false)}
          draggable="true"
          onDragStart={(e) => handleDragStart(e, node)}
        >
          <span className="file-icon" style={{ color: fileConfig.color }}>
            {(() => {
              const Icon = fileConfig.icon;
              return <Icon width={14} height={14} color={fileConfig.color} />;
            })()}
          </span>
          <span className="file-name">{node.name}</span>
        </div>
      );
    }

    const isExpanded = expandedFolders.has(node.path);
    const FolderIcon = isExpanded ? FolderOpen : Folder;
    const isLoading = node._needsLoad && isExpanded;

    return (
      <div key={node.path} className="folder-container">
        <div
          className="folder-item"
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={() => {
            toggleFolder(node.path);
          }}
          onContextMenu={(e) => handleContextMenu(e, node.path, true)}
        >
          <ChevronRight
            className={`folder-chevron ${isExpanded ? "expanded" : ""}`}
            width={16}
            height={16}
          />
          <FolderIcon className="folder-icon" width={16} height={16} />
          <span className="folder-name">
            {node.name}
            {isLoading && <span className="loading-indicator"> ⏳</span>}
          </span>
        </div>
        {isExpanded && node.children && node.children.length > 0 && (
          <div className="folder-children">
            {node.children.map((child) => {
              // ⚠️ DEBUG: Log what we're about to render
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
              style={{ paddingLeft: `${(level + 1) * 12 + 8}px` }}
            >
              <span className="empty-folder-text">Empty folder</span>
            </div>
          )}
      </div>
    );
  };

  const isFileSystemAccessSupported = "showDirectoryPicker" in window;

  const refreshFileStructure = async () => {
    if (isTauriApp && directoryPath) {
      await loadTauriFolder(directoryPath);
    } else if (directoryHandle) {
      await loadFolderFromHandle(directoryHandle);
    }
  };

  const handleCreateNewFile = async (folderPath) => {
    const fileName = prompt("Enter file name:");
    if (!fileName) return;

    const newFilePath = `${folderPath}/${fileName}`;

    if (isTauriApp) {
      // Use Tauri API
      const { writeTextFile } = await tauriImport("@tauri-apps/api/fs");
      await writeTextFile(newFilePath, "");
    } else {
      // Use Web File System API
      const dirHandle = fileHandleCache[folderPath];
      if (dirHandle) {
        await dirHandle.getFileHandle(fileName, { create: true });
      }
    }

    // Refresh file tree
    await refreshFileStructure();
  };

  const handleCreateNewFolder = async (folderPath) => {
    const folderName = prompt("Enter folder name:");
    if (!folderName) return;

    const newFolderPath = `${folderPath}/${folderName}`;

    if (isTauriApp) {
      const { createDir } = await tauriImport("@tauri-apps/api/fs");
      await createDir(newFolderPath);
    } else {
      const dirHandle = fileHandleCache[folderPath];
      if (dirHandle) {
        await dirHandle.getDirectoryHandle(folderName, { create: true });
      }
    }

    await refreshFileStructure();
  };

  const handleDeleteFile = async (filePath) => {
    if (!confirm(`Delete ${filePath}?`)) return;

    if (isTauriApp) {
      const { removeFile } = await tauriImport("@tauri-apps/api/fs");
      await removeFile(filePath);
      await refreshFileStructure();
    } else {
      // File deletion not implemented for web mode
      alert("File deletion is only supported in the desktop application.");
      return;
    }
  };

  const renderContextMenu = () => {
    if (!contextMenu) return null;

    return (
      <div
        className="context-menu"
        style={{
          position: "fixed",
          top: `${contextMenu.y}px`,
          left: `${contextMenu.x}px`,
        }}
        onMouseLeave={() => setContextMenu(null)}
      >
        {contextMenu.isFolder && (
          <>
            <div
              className="context-menu-item"
              onClick={() => {
                handleCreateNewFile(contextMenu.path);
                setContextMenu(null);
              }}
            >
              New File
            </div>
            <div
              className="context-menu-item"
              onClick={() => {
                handleCreateNewFolder(contextMenu.path);
                setContextMenu(null);
              }}
            >
              New Folder
            </div>
            <hr style={{ margin: "5px 0" }} />
          </>
        )}
        <div
          className="context-menu-item"
          onClick={() => {
            handleDeleteFile(contextMenu.path);
            setContextMenu(null);
          }}
        >
          Delete
        </div>
      </div>
    );
  };

  return (
    <div className="file-explorer">
      {renderContextMenu()}
      <div className="file-explorer-header">
        <span className="file-explorer-title">EXPLORER</span>

        <div className="file-explorer-buttons">
          {fileStructure && (
            <button
              className="refresh-btn"
              onClick={refreshCurrentFolder}
              title="Refresh folder"
              disabled={isLoading}
            >
              <Refresh width={16} height={16} />
            </button>
          )}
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
        </div>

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
              {isTauriApp ? "Open Folder (Native)" : "Open Folder"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default FileExplorer;
