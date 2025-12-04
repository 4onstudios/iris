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
import { isTauri, fileSystem as tauriFS, dialog } from "../library/tauri";

const FileExplorer = () => {
  const [expandedFolders, setExpandedFolders] = useState(new Set());
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileStructure, setFileStructure] = useState(null);
  const [directoryHandle, setDirectoryHandle] = useState(null);
  const [directoryPath, setDirectoryPath] = useState(null);
  const [fileHandleCache, setFileHandleCache] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const { openFile } = useContext(FileContext);
  const { updateWorkspace } = useWorkspace();
  const folderInputRef = useRef(null);
  const isTauriApp = isTauri();
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  const supportsFileSystemAccess =
    typeof window !== "undefined" && "showDirectoryPicker" in window;

  console.log("🔍 FileExplorer Environment:", isTauriApp ? "TAURI" : "WEB");
  console.log("🌐 Browser:", isSafari ? "Safari" : "Other");
  console.log(
    "📁 File System Access API:",
    supportsFileSystemAccess ? "✅" : "❌"
  );

  // Folders to ignore
  const IGNORE_FOLDERS = [
    "node_modules",
    ".git",
    ".idea",
    ".vscode",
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

  useEffect(() => {
    const loadPreviousFolder = async () => {
      console.group("📂 Loading Previous Folder");

      if (isTauriApp) {
        const savedPath = localStorage.getItem("tauriDirectoryPath");
        console.log("Tauri saved path:", savedPath);

        if (savedPath) {
          console.log("✅ Restoring Tauri folder:", savedPath);
          await loadTauriFolder(savedPath);
        } else {
          console.log("❌ No saved Tauri folder");
        }
        console.groupEnd();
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
              dirHandle.name
            );
            setDirectoryHandle(dirHandle);
            setFileStructure({
              name: dirHandle.name,
              path: dirHandle.name,
              type: "folder",
              children: [],
            });
            setExpandedFolders(new Set([dirHandle.name]));
            setIsLoading(true);
            setLoadingMessage(`Loading "${dirHandle.name}"...`);
            await loadFolderFromHandle(dirHandle);
          } else {
            console.log(
              "❌ Permission not granted - user needs to re-select folder"
            );
            // Don't request permission here as it requires user activation
            // User will need to click "Open Folder" button again
          }
        } else {
          // Safari fallback: try to load directly
          console.log(
            "⚠️ queryPermission not supported (Safari), attempting direct load"
          );
          try {
            setDirectoryHandle(dirHandle);
            setFileStructure({
              name: dirHandle.name,
              path: dirHandle.name,
              type: "folder",
              children: [],
            });
            setExpandedFolders(new Set([dirHandle.name]));
            setIsLoading(true);
            setLoadingMessage(`Loading "${dirHandle.name}"...`);
            await loadFolderFromHandle(dirHandle);
          } catch (loadErr) {
            console.log(
              "❌ Safari: Cannot restore previous folder, user needs to re-select"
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

  const loadTauriFolder = async (folderPath) => {
    console.group("📂 loadTauriFolder");
    console.log("🎯 Target path:", folderPath);

    try {
      setIsLoading(true);
      setLoadingMessage(`Scanning "${folderPath}"...`);
      setDirectoryPath(folderPath);

      let fileCount = 0;
      let folderCount = 0;

      const readDirectory = async (path, depth = 0) => {
        console.group(`📁 readDirectory [Depth ${depth}]`);
        console.log("📍 Reading:", path);

        try {
          const entries = await tauriFS.readDir(path);
          console.log(`✅ Found ${entries.length} entries in "${path}"`);

          if (entries.length > 0) {
            console.log("🔍 Sample entry (FULL OBJECT):", entries[0]);
            console.log("🔍 Sample entry structure:", {
              name: entries[0].name,
              path: entries[0].path,
              isDirectory: entries[0].isDirectory,
              hasName: "name" in entries[0],
              hasPath: "path" in entries[0],
              pathType: typeof entries[0].path,
              pathValue: entries[0].path,
            });
          }

          const children = [];

          for (const entry of entries) {
            console.log("\n🔍 Processing entry (RAW):", entry);
            console.log("  typeof entry:", typeof entry);
            console.log("  entry.name:", entry.name);
            console.log("  entry.path:", entry.path);
            console.log("  entry keys:", Object.keys(entry));

            // Skip ignored folders
            if (IGNORE_FOLDERS.includes(entry.name) && entry.isDirectory) {
              console.log(`⏭️  Skipping: ${entry.name}`);
              continue;
            }

            // ✅ Try different ways to get the path
            let fullPath = entry.path;

            // If entry.path is undefined, try constructing it
            if (!fullPath) {
              console.warn(
                "⚠️  entry.path is undefined, constructing manually"
              );
              // For Tauri, we need to construct: parentPath + "/" + entry.name
              fullPath = `${path}/${entry.name}`;
              console.log("  Constructed path:", fullPath);
            }

            // ✅ CRITICAL: Normalize path separators for Tauri (Windows compatibility)
            // Tauri on Windows needs consistent separators for permissions to work
            if (fullPath) {
              const normalized = fullPath.replace(/\\/g, "/");
              if (normalized !== fullPath) {
                console.log("  📝 Normalized path separators:");
                console.log("    Before:", fullPath);
                console.log("    After:", normalized);
              }
              fullPath = normalized;
            }

            // ⚠️ VALIDATION: Ensure we have a valid path
            if (!fullPath) {
              console.error(
                "❌ CRITICAL: Could not determine path for entry!",
                entry
              );
              continue;
            }

            console.log(`${entry.isDirectory ? "📁" : "📄"} ${entry.name}`);
            console.log(`Final path: ${fullPath}`);

            if (entry.isDirectory) {
              folderCount++;

              if (depth < 2) {
                console.log(`    ↳ Deep scanning...`);
                const subChildren = await readDirectory(fullPath, depth + 1);

                children.push({
                  name: entry.name,
                  path: fullPath,
                  type: "folder",
                  children: subChildren,
                });

                console.log(
                  ` Added folder with ${subChildren.length} children`
                );
              } else {
                console.log(`↳ Lazy load marker`);
                children.push({
                  name: entry.name,
                  path: fullPath,
                  type: "folder",
                  children: [],
                  _needsLoad: true,
                });
              }

              if ((folderCount + fileCount) % 100 === 0) {
                setLoadingMessage(
                  `Scanning...\n${folderCount} folders, ${fileCount} files`
                );
              }
            } else {
              fileCount++;

              // ✅ CRITICAL: Ensure file has path property
              const fileNode = {
                name: entry.name,
                path: fullPath, // ← Must be present!
                type: "file",
              };

              console.log(`    ✅ Created file node:`, fileNode);
              console.log(`       name: ${fileNode.name}`);
              console.log(`       path: ${fileNode.path}`);
              console.log(`       type: ${fileNode.type}`);

              children.push(fileNode);

              if ((folderCount + fileCount) % 100 === 0) {
                setLoadingMessage(
                  `Scanning...\n${folderCount} folders, ${fileCount} files`
                );
              }
            }
          }

          const sorted = children.sort((a, b) => {
            if (a.type === b.type) return a.name.localeCompare(b.name);
            return a.type === "folder" ? -1 : 1;
          });

          console.log(`✅ Returning ${sorted.length} sorted children`);
          console.groupEnd();

          return sorted;
        } catch (err) {
          console.error("❌ Error reading directory:", path, err);
          console.groupEnd();
          return [];
        }
      };

      console.log("🚀 Starting root scan...");
      const startTime = Date.now();

      const children = await readDirectory(folderPath, 0);

      const scanTime = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`⏱️  Scan complete in ${scanTime}s`);
      console.log(`📊 Totals: ${folderCount} folders, ${fileCount} files`);

      const folderName = folderPath.split(/[/\\]/).pop() || folderPath;
      console.log("📝 Folder name:", folderName);

      const rootStructure = {
        name: folderName,
        path: folderPath,
        type: "folder",
        children,
      };

      console.log("\n🌳 Root structure:");
      console.log("  Name:", rootStructure.name);
      console.log("  Path:", rootStructure.path);
      console.log("  Children count:", rootStructure.children.length);

      if (rootStructure.children.length > 0) {
        console.log("\n📂 First 3 items:");
        rootStructure.children.slice(0, 3).forEach((child) => {
          console.log(
            `  ${child.type === "folder" ? "📁" : "📄"} ${child.name}`
          );
          console.log(`    Path: ${child.path}`);
          console.log(`    Has path: ${!!child.path}`);
        });

        // ⚠️ VALIDATION: Check for files without paths
        const validateStructure = (node, parentPath = "") => {
          if (node.type === "file" && !node.path) {
            console.error(
              `❌ FILE MISSING PATH: ${node.name} in ${parentPath}`
            );
            return false;
          }
          if (node.children) {
            for (const child of node.children) {
              if (!validateStructure(child, node.path || node.name)) {
                return false;
              }
            }
          }
          return true;
        };

        const isValid = validateStructure(rootStructure);
        console.log(
          `\n🔍 Structure validation: ${isValid ? "✅ PASSED" : "❌ FAILED"}`
        );
      }

      setFileStructure(rootStructure);
      window.workspaceStructure = rootStructure;
      window.tauriWorkspaceStructure = rootStructure;

      setExpandedFolders(new Set([folderPath]));
      setLoadingMessage(
        `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`
      );

      // ✅ CRITICAL: Save the path to localStorage
      localStorage.setItem("tauriDirectoryPath", folderPath);
      console.log(
        "💾 Saved to localStorage:",
        localStorage.getItem("tauriDirectoryPath")
      );

      console.log("✅ All updates complete");
      console.groupEnd();

      setTimeout(() => setIsLoading(false), 1200);
    } catch (err) {
      console.error("❌ Fatal error in loadTauriFolder:", err);
      console.error("Stack:", err.stack);
      setLoadingMessage("❌ Error loading folder");
      setTimeout(() => setIsLoading(false), 2000);
      console.groupEnd();
    }
  };

  const loadFolderFromHandle = async (dirHandle) => {
    console.group("📁 loadFolderFromHandle (Web)");
    console.log("📂 Folder:", dirHandle.name);

    let fileCount = 0;
    let folderCount = 0;

    setIsLoading(true);
    setLoadingMessage(`Scanning "${dirHandle.name}"...`);
    setDirectoryHandle(dirHandle);

    updateWorkspace(`/workspace/${dirHandle.name}`, dirHandle.name);

    const readDirectory = async (handle, parentPath = "", depth = 0) => {
      const entries = [];
      const shouldDeepScan = depth < 2;

      for await (const entry of handle.values()) {
        if (IGNORE_FOLDERS.includes(entry.name) && entry.kind === "directory") {
          console.log(`⏭️  Skipping: ${entry.name}`);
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
    setExpandedFolders(new Set([rootStructure.path]));

    setLoadingMessage(
      `✅ Ready! (${folderCount} folders, ${fileCount} files in ${scanTime}s)`
    );

    console.log(`✅ Scan complete: ${folderCount} folders, ${fileCount} files`);
    console.groupEnd();

    setTimeout(() => setIsLoading(false), 1200);
  };

  const toggleFolder = async (path) => {
    console.group("🔄 toggleFolder");
    console.log("📍 Path:", path);
    console.log("🔓 Expanded folders:", Array.from(expandedFolders));

    const newExpanded = new Set(expandedFolders);

    if (newExpanded.has(path)) {
      console.log("❌ Collapsing folder");
      newExpanded.delete(path);
      setExpandedFolders(newExpanded);
      console.groupEnd();
      return;
    }

    console.log("✅ Expanding folder");
    newExpanded.add(path);
    setExpandedFolders(newExpanded);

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
      console.error("❌ Folder not found in tree!");
      console.log("Looking for:", path);
      console.log("Tree root:", fileStructure?.path);
      console.groupEnd();
      return;
    }

    console.log("📁 Found folder:", folder.name);
    console.log("  Path:", folder.path);
    console.log("  Children count:", folder.children?.length || 0);
    console.log("  Needs load:", folder._needsLoad);

    if (folder._needsLoad) {
      console.log("🔄 Lazy loading folder contents...");

      try {
        let entries = [];

        if (isTauriApp) {
          console.log("🖥️  Using Tauri readDir for:", path);

          const dirEntries = await tauriFS.readDir(path);
          console.log(`✅ Got ${dirEntries.length} entries from Tauri`);

          if (dirEntries.length > 0) {
            console.log("🔍 First entry (RAW):", dirEntries[0]);
            console.log("  name:", dirEntries[0].name);
            console.log("  path:", dirEntries[0].path);
            console.log("  isDirectory:", dirEntries[0].isDirectory);
          }

          for (const entry of dirEntries) {
            console.log("\n🔍 Lazy load - processing entry:", entry.name);

            // Skip ignored folders
            if (IGNORE_FOLDERS.includes(entry.name) && entry.isDirectory) {
              console.log(`  ⏭️  Skipping: ${entry.name}`);
              continue;
            }

            // ✅ Try to use Tauri's path, fallback to construction
            let fullPath = entry.path;

            if (!fullPath) {
              console.warn(
                "  ⚠️  entry.path is undefined, constructing manually"
              );
              fullPath = `${path}/${entry.name}`;
              console.log("  Constructed path:", fullPath);
            }

            // ✅ CRITICAL: Normalize path separators for Tauri
            if (fullPath) {
              const normalized = fullPath.replace(/\\/g, "/");
              if (normalized !== fullPath) {
                console.log("  📝 Normalized path separators");
              }
              fullPath = normalized;
            }

            if (!fullPath) {
              console.error("  ❌ Could not determine path!");
              continue;
            }

            console.log(`  ${entry.isDirectory ? "📁" : "📄"} ${entry.name}`);
            console.log(`    Final path: ${fullPath}`);

            const newNode = {
              name: entry.name,
              path: fullPath,
              type: entry.isDirectory ? "folder" : "file",
              children: entry.isDirectory ? [] : undefined,
              _needsLoad: entry.isDirectory ? true : undefined,
            };

            console.log("  ✅ Created node:", {
              name: newNode.name,
              path: newNode.path,
              type: newNode.type,
              hasPath: !!newNode.path,
            });

            entries.push(newNode);
          }
        } else if (folder._handle) {
          console.log("🌐 Using File System Access API");

          for await (const entry of folder._handle.values()) {
            if (
              IGNORE_FOLDERS.includes(entry.name) &&
              entry.kind === "directory"
            ) {
              console.log(`⏭️  Skipping: ${entry.name}`);
              continue;
            }

            const fullPath = `${path}/${entry.name}`;

            console.log(
              `  ${entry.kind === "directory" ? "📁" : "📄"} ${
                entry.name
              } → ${fullPath}`
            );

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

        entries.sort((a, b) => {
          if (a.type === b.type) return a.name.localeCompare(b.name);
          return a.type === "folder" ? -1 : 1;
        });

        console.log(`✅ Loaded ${entries.length} items`);

        // ⚠️ VALIDATION: Check all entries have paths
        console.log("\n🔍 Validating loaded entries:");
        const invalidEntries = entries.filter((e) => !e.path);
        if (invalidEntries.length > 0) {
          console.error("❌ FOUND ENTRIES WITHOUT PATHS:", invalidEntries);
        } else {
          console.log("✅ All entries have paths");
        }

        // Log first few entries
        if (entries.length > 0) {
          console.log("\n📋 First 3 loaded items:");
          entries.slice(0, 3).forEach((item) => {
            console.log(
              `  ${item.type === "folder" ? "📁" : "📄"} ${item.name}`
            );
            console.log(`    Path: ${item.path}`);
            console.log(`    Has path: ${!!item.path}`);
          });
        }

        const updateFolderInTree = (node) => {
          if (node.path === path) {
            console.log("🔄 Updating node:", node.name);
            console.log("  Old children count:", node.children?.length || 0);
            console.log("  New children count:", entries.length);

            const updatedNode = {
              ...node,
              children: entries,
              _needsLoad: false,
              _handle: undefined,
            };

            console.log("  Updated node:", {
              name: updatedNode.name,
              path: updatedNode.path,
              childrenCount: updatedNode.children.length,
            });

            // Verify children have paths
            const childrenWithoutPaths = updatedNode.children.filter(
              (c) => !c.path
            );
            if (childrenWithoutPaths.length > 0) {
              console.error(
                "  ❌ CHILDREN WITHOUT PATHS:",
                childrenWithoutPaths
              );
            }

            return updatedNode;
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
          console.log("\n🔄 Updating file structure...");
          console.log("  Previous structure root:", prev?.name);

          const updated = updateFolderInTree(prev);

          console.log("  Updated structure root:", updated?.name);

          // Update global references
          window.workspaceStructure = updated;
          if (isTauriApp) window.tauriWorkspaceStructure = updated;

          console.log("✅ File structure updated");

          return updated;
        });

        console.log("✅ Tree updated successfully");
      } catch (err) {
        console.error("❌ Error lazy loading folder:", err);
        console.error("Stack:", err.stack);
      }
    } else if (folder.children && folder.children.length > 0) {
      console.log("✅ Folder already loaded");
    }

    console.groupEnd();
  };

  const handleFileClick = async (file) => {
    console.group("📄 handleFileClick");
    console.log("File object:", file);
    console.log("  Name:", file.name);
    console.log("  Path:", file.path);
    console.log("  Type:", file.type);
    console.log("Environment:", isTauriApp ? "TAURI" : "WEB");

    setSelectedFile(file.path);

    try {
      let content;
      let fileHandle;

      if (isTauriApp) {
        console.log("🖥️  Reading Tauri file...");

        if (!file.path) {
          console.error("❌ File path is undefined!");
          console.error("Full file object:", JSON.stringify(file, null, 2));
          alert("Error: File path is undefined. Check console for details.");
          console.groupEnd();
          return;
        }

        console.log("📍 Full path:", file.path);

        try {
          content = await tauriFS.readFile(file.path);
          console.log(`✅ File read successfully (${content.length} chars)`);
          console.log("First 100 chars:", content.substring(0, 100));

          fileHandle = {
            path: file.path,
            isTauri: true,
          };

          console.log("Created Tauri file handle:", fileHandle);
        } catch (readErr) {
          console.error("❌ Tauri readFile failed:", readErr);
          console.error("Error details:", {
            message: readErr.message,
            name: readErr.name,
            stack: readErr.stack,
          });

          // Check if it's a permission error
          if (readErr.message && readErr.message.includes("forbidden path")) {
            alert(
              `Permission Error: Cannot read file.\n\n` +
                `Path: ${file.path}\n\n` +
                `This is a Tauri permissions issue. To fix:\n` +
                `1. Check src-tauri/capabilities/default.json\n` +
                `2. Ensure "$HOME/**" is in the allow list for fs:allow-read-text-file\n` +
                `3. Rebuild the Tauri app after updating permissions\n\n` +
                `The path has mixed separators which may cause issues.\n` +
                `Expected: Forward slashes only (/) for Tauri\n` +
                `Got: ${file.path}`
            );
          } else {
            alert(`Error reading file: ${readErr.message || "Unknown error"}`);
          }

          console.groupEnd();
          return;
        }
      } else if (fileHandleCache[file.path] instanceof File) {
        console.log("📱 Reading cached File object (Safari)...");
        content = await fileHandleCache[file.path].text();
        fileHandle = fileHandleCache[file.path];
        console.log(`✅ File read (${content.length} chars)`);
      } else if (directoryHandle) {
        console.log("🌐 Reading via File System Access API...");

        const getFileHandleFromPath = async (rootHandle, filePath) => {
          const parts = filePath.split("/");
          let currentHandle = rootHandle;

          for (let i = 0; i < parts.length - 1; i++) {
            currentHandle = await currentHandle.getDirectoryHandle(parts[i]);
          }

          const fileName = parts[parts.length - 1];
          return await currentHandle.getFileHandle(fileName);
        };

        fileHandle = await getFileHandleFromPath(directoryHandle, file.path);

        const permission = await fileHandle.queryPermission({ mode: "read" });

        if (permission !== "granted") {
          const newPermission = await fileHandle.requestPermission({
            mode: "read",
          });
          if (newPermission !== "granted") {
            console.error("❌ Permission denied");
            alert("Permission denied to read file");
            console.groupEnd();
            return;
          }
        }

        const fileData = await fileHandle.getFile();
        content = await fileData.text();

        await saveFileHandle(file.path, fileHandle);
        console.log(`✅ File read (${content.length} chars)`);
      } else {
        throw new Error("No directory handle available");
      }

      console.log("📤 Calling openFile with:");
      console.log({
        name: file.name,
        path: file.path,
        contentLength: content.length,
        hasHandle: !!fileHandle,
      });

      openFile({
        name: file.name,
        path: file.path,
        content: content,
        handle: fileHandle,
      });

      console.log("✅ File opened successfully");
    } catch (err) {
      console.error("❌ Error in handleFileClick:", err);
      console.error("Error details:", {
        message: err.message,
        name: err.name,
        stack: err.stack,
      });
      alert(`Error reading file ${file.name}: ${err.message}`);
    }

    console.groupEnd();
  };

  const handleFolderSelect = async (event) => {
    console.group("📂 handleFolderSelect");

    if (isTauriApp) {
      console.log("🖥️  Using Tauri dialog...");

      try {
        const selected = await dialog.open({
          directory: true,
          multiple: false,
          title: "Select Folder",
        });

        console.log("Selected result:", selected);

        if (selected && typeof selected === "string") {
          console.log("✅ Tauri folder selected:", selected);

          if (fileStructure) {
            console.log("🧹 Clearing previous workspace state...");
            updateWorkspace(null, null);
            await new Promise((resolve) => setTimeout(resolve, 100));

            // ✅ Clear tabs but DON'T clear the directory path yet
            localStorage.removeItem("openTabs");
            localStorage.removeItem("activeTab");
            // NOTE: We'll save the new path in loadTauriFolder

            window.workspaceStructure = null;
            window.tauriWorkspaceStructure = null;

            setFileStructure(null);
            console.log("✅ Workspace cleared (except directory path)");
          }

          // ✅ Load new folder (this will save the path)
          await loadTauriFolder(selected);
        } else {
          console.log("❌ No folder selected or invalid result");
        }
      } catch (err) {
        console.error("❌ Error opening Tauri folder:", err);
        alert("Error opening folder: " + err.message);
      }

      console.groupEnd();
      return;
    }

    // Web fallback...
    if (event && event.target && event.target.files) {
      const files = Array.from(event.target.files);
      if (files.length === 0) {
        console.log("❌ No files selected");
        console.groupEnd();
        return;
      }
      console.log("Using fallback folder loading");
      await loadFolderFromFiles(files);
      console.groupEnd();
      return;
    }

    try {
      // Check if File System Access API is available
      if (!window.showDirectoryPicker) {
        console.warn("⚠️ File System Access API not supported");
        alert(
          "Your browser doesn't support the File System Access API. Please use Chrome, Edge, or a recent version of Safari (15.2+)."
        );
        // Fallback to file input
        if (folderInputRef.current) {
          folderInputRef.current.click();
        }
        return;
      }

      console.log("🌐 Opening directory picker...");
      const dirHandle = await window.showDirectoryPicker({
        mode: "readwrite",
      });

      console.log("✅ Web folder selected:", dirHandle.name);

      if (fileStructure) {
        console.log("🧹 Clearing previous workspace...");
        updateWorkspace(null, null);
        await new Promise((resolve) => setTimeout(resolve, 100));

        await clearPersistedData();
        localStorage.removeItem("openTabs");
        localStorage.removeItem("activeTab");

        window.workspaceStructure = null;
        window.directoryHandle = null;
        setFileStructure(null);
      }

      await saveDirectoryHandle(dirHandle);
      await loadFolderFromHandle(dirHandle);

      console.log("✅ Folder loaded successfully");
    } catch (err) {
      if (err.name === "AbortError") {
        console.log("ℹ️ User cancelled folder selection");
      } else if (err.name === "NotAllowedError") {
        console.error("❌ Permission denied by user");
        alert(
          "Permission denied. Please allow access to the folder when prompted."
        );
      } else if (err.name === "SecurityError") {
        console.error("❌ Security error");
        alert(
          "Security error: Cannot access this folder. Please try a different location."
        );
      } else {
        console.error("❌ Error opening folder:", err);
        console.error("Error details:", {
          name: err.name,
          message: err.message,
          stack: err.stack,
        });

        // Provide Safari-specific guidance
        if (isSafari) {
          const safariVersion =
            navigator.userAgent.match(/Version\/(\d+\.\d+)/);
          const version = safariVersion ? parseFloat(safariVersion[1]) : 0;

          if (version < 15.2) {
            alert(
              "⚠️ Safari Version Too Old\n\n" +
                `Your Safari version (${version}) doesn't support the File System Access API.\n\n` +
                "Please update to Safari 15.2 or later, or use Chrome/Edge.\n\n" +
                "Falling back to file upload..."
            );
          } else {
            alert(
              "Safari File System Access:\n\n" +
                "1. Check Safari > Settings > Websites > File System Access\n" +
                "2. Ensure this site has permission\n" +
                "3. Try again or use the fallback file upload\n\n" +
                `Error: ${err.message}`
            );
          }
        } else {
          alert(`Error opening folder: ${err.message}`);
        }

        // Fallback to file input
        if (folderInputRef.current) {
          console.log("🔄 Falling back to file input...");
          folderInputRef.current.click();
        }
      }
    }

    console.groupEnd();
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
    // ⚠️ DEBUG: Log node being rendered
    console.log(
      `🎨 renderFileTree: ${node.type === "file" ? "📄" : "📁"} ${node.name}`,
      {
        path: node.path,
        type: node.type,
        hasPath: !!node.path,
      }
    );

    if (node.type === "file") {
      // ✅ CRITICAL: Ensure we're passing the full node with path
      if (!node.path) {
        console.error("❌ CRITICAL: File node missing path!", node);
      }

      return (
        <div
          key={node.path || node.name}
          className={`file-item ${
            selectedFile === node.path ? "selected" : ""
          }`}
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={() => {
            console.log("🖱️ File clicked in render:", {
              name: node.name,
              path: node.path,
              fullNode: node,
            });
            handleFileClick(node);
          }}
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
    const isLoading = node._needsLoad && isExpanded;

    return (
      <div key={node.path} className="folder-container">
        <div
          className="folder-item"
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={() => {
            console.log("🖱️ Folder clicked in render:", {
              name: node.name,
              path: node.path,
              hasPath: !!node.path,
            });
            toggleFolder(node.path);
          }}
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
