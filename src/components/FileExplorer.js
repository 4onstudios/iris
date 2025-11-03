import React, { useState, useContext, useRef, useEffect } from "react";
import { Files, Folder, FolderOpen, ChevronRight } from "./icons";
import { FileContext } from "../routes/App";
import "../styles/FileExplorer.css";
import {
  saveDirectoryHandle,
  loadDirectoryHandle,
  saveFileHandle,
} from "../library/fileSystemDB";

const FileExplorer = () => {
  const [expandedFolders, setExpandedFolders] = useState(new Set());
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileStructure, setFileStructure] = useState(null);
  const [fileHandles, setFileHandles] = useState({});
  const { openFile } = useContext(FileContext);
  const folderInputRef = useRef(null);

  useEffect(() => {
    const loadPreviousFolder = async () => {
      const directoryHandle = await loadDirectoryHandle();

      if (!directoryHandle) {
        console.log("No previous folder found");
        return;
      }

      try {
        const permission = await directoryHandle.queryPermission({
          mode: "readwrite",
        });

        if (
          permission === "granted" ||
          (await directoryHandle.requestPermission({ mode: "readwrite" })) ===
            "granted"
        ) {
          console.log("Restoring previous folder:", directoryHandle.name);
          await loadFolderFromHandle(directoryHandle);
        } else {
          console.log("Permission denied for previous folder");
        }
      } catch (err) {
        console.error("Error loading previous folder:", err);
      }
    };

    loadPreviousFolder();
  }, []);

  const loadFolderFromHandle = async (directoryHandle) => {
    const handles = {};

    const readDirectory = async (dirHandle, parentPath = "") => {
      const entries = [];

      for await (const entry of dirHandle.values()) {
        const fullPath = parentPath
          ? `${parentPath}/${entry.name}`
          : entry.name;

        if (entry.kind === "directory") {
          const subEntries = await readDirectory(entry, fullPath);
          entries.push({
            name: entry.name,
            path: fullPath,
            type: "folder",
            handle: entry,
            children: subEntries,
          });
        } else if (entry.kind === "file") {
          handles[fullPath] = entry;
          // Save each file handle to IndexedDB as we discover it
          // UsING fullPath (not entry.name)
          if (fullPath && entry) {
            await saveFileHandle(fullPath, entry);
          }

          entries.push({
            name: entry.name,
            path: fullPath,
            type: "file",
            handle: entry,
          });
        }
      }
      return entries.sort((a, b) => {
        if (a.type === b.type) return a.name.localeCompare(b.name);
        return a.type === "folder" ? -1 : 1;
      });
    };

    const rootItems = await readDirectory(directoryHandle);

    const rootStructure = {
      name: directoryHandle.name,
      path: directoryHandle.name,
      type: "folder",
      handle: directoryHandle,
      children: rootItems,
    };

    setFileStructure(rootStructure);
    setFileHandles(handles);
    setExpandedFolders(new Set([rootStructure.path]));

    console.log(`Loaded ${Object.keys(handles).length} files`);
  };

  const handleFolderSelect = async (event) => {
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
      const directoryHandle = await window.showDirectoryPicker({
        mode: "readwrite",
      });

      // Save directory handle to IndexedDB
      await saveDirectoryHandle(directoryHandle);

      await loadFolderFromHandle(directoryHandle);

      console.log("Folder opened successfully:", directoryHandle.name);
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
      return;
    }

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
            handle: file,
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
    setFileHandles(fileMap);
    setExpandedFolders(new Set([rootStructure.path]));

    console.log(
      `Loaded ${Object.keys(fileMap).length} files (Safari fallback mode)`
    );
  };

  const isFileSystemAccessSupported = "showDirectoryPicker" in window;

  const toggleFolder = (path) => {
    const newExpanded = new Set(expandedFolders);
    if (newExpanded.has(path)) {
      newExpanded.delete(path);
    } else {
      newExpanded.add(path);
    }
    setExpandedFolders(newExpanded);
  };

  const handleFileClick = async (file) => {
    setSelectedFile(file.path);

    try {
      let content;

      // Check if it's a File object (Safari fallback) or FileSystemFileHandle
      if (file.handle instanceof File) {
        // Safari/fallback: handle is actually a File object
        content = await file.handle.text();
        console.log(
          "File read successfully (Safari):",
          file.path,
          `(${content.length} bytes)`
        );
      } else if (file.handle && file.handle.getFile) {
        // Modern API: handle is a FileSystemFileHandle
        const permission = await file.handle.queryPermission({ mode: "read" });

        if (permission !== "granted") {
          const newPermission = await file.handle.requestPermission({
            mode: "read",
          });
          if (newPermission !== "granted") {
            alert("Permission denied to read file");
            return;
          }
        }

        const fileData = await file.handle.getFile();
        content = await fileData.text();
        console.log(
          "File read successfully:",
          file.path,
          `(${content.length} bytes)`
        );
      } else {
        throw new Error("Invalid file handle");
      }

      openFile({
        name: file.name,
        path: file.path,
        content: content,
        handle: file.handle,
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
        <span className="file-explorer-title">EXPLORER</span>
        <button
          className="open-folder-btn"
          onClick={() => {
            if (isFileSystemAccessSupported) {
              handleFolderSelect();
            } else {
              // Safari fallback - click the hidden input
              folderInputRef.current?.click();
            }
          }}
          title="Open Folder"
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
      <div className="file-tree">
        {fileStructure ? (
          renderFileTree(fileStructure)
        ) : (
          <div className="empty-folder-state">
            <p>No folder opened</p>
            <button
              className="open-folder-link"
              onClick={() => {
                if (isFileSystemAccessSupported) {
                  handleFolderSelect();
                } else {
                  // Safari fallback - click the hidden input
                  folderInputRef.current?.click();
                }
              }}
            >
              Open Folder
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default FileExplorer;
