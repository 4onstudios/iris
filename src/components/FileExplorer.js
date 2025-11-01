import React, { useState, useContext, useRef } from "react";
import { Files, Folder, FolderOpen, ChevronRight } from "./icons";
import { FileContext } from "../routes/App";
import "../styles/FileExplorer.css";

const FileExplorer = () => {
  const [expandedFolders, setExpandedFolders] = useState(new Set());
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileStructure, setFileStructure] = useState(null);
  const { openFile } = useContext(FileContext);
  const folderInputRef = useRef(null);

  const handleFolderSelect = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    // Get the root folder name from the first file's path
    const firstPath = files[0].webkitRelativePath;
    const rootFolderName = firstPath.split('/')[0];

    const tree = {};

    for (const file of files) {
      const pathParts = file.webkitRelativePath.split('/');
      let current = tree;

      for (let i = 0; i < pathParts.length; i++) {
        const part = pathParts[i];

        if (i === pathParts.length - 1) {
          // It's a file
          if (!current._files) current._files = [];
          current._files.push({
            name: part,
            path: file.webkitRelativePath,
            type: "file",
            fileObject: file
          });
        } else {
          // It's a folder
          if (!current[part]) {
            current[part] = {};
          }
          current = current[part];
        }
      }
    }

    // Convert tree object to array structure
    const convertToArray = (obj, parentPath = '') => {
      const result = [];

      for (const key in obj) {
        if (key === '_files') continue;

        const folderPath = parentPath ? `${parentPath}/${key}` : key;
        const item = obj[key];

        const folder = {
          name: key,
          path: folderPath,
          type: "folder",
          children: []
        };

        // Add subfolders
        const subfolders = convertToArray(item, folderPath);
        folder.children.push(...subfolders);

        // Add files
        if (item._files) {
          folder.children.push(...item._files);
        }

        // Sort: folders first, then files, alphabetically
        folder.children.sort((a, b) => {
          if (a.type === b.type) return a.name.localeCompare(b.name);
          return a.type === "folder" ? -1 : 1;
        });

        result.push(folder);
      }

      return result;
    };

    const rootItems = convertToArray(tree);

    // If there's only one root folder, use it directly
    let finalStructure;
    if (rootItems.length === 1) {
      finalStructure = rootItems[0];
    } else {
      // Multiple root items, wrap in a container
      finalStructure = {
        name: rootFolderName,
        path: rootFolderName,
        type: "folder",
        children: rootItems
      };
    }

    setFileStructure(finalStructure);
    // Auto-expand the root folder
    setExpandedFolders(new Set([finalStructure.path]));
  };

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

    if (file.fileObject) {
      try {
        const content = await file.fileObject.text();
        openFile({
          ...file,
          content: content
        });
      } catch (err) {
        console.error("Error reading file:", err);
        openFile({
          ...file,
          content: `// Error reading file: ${err.message}`
        });
      }
    } else {
      openFile(file);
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
          className={`file-item ${selectedFile === node.path ? "selected" : ""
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
          onClick={() => folderInputRef.current?.click()}
          title="Open Folder"
        >
          <Folder width={16} height={16} />
        </button>
        <input
          ref={folderInputRef}
          type="file"
          webkitdirectory="true"
          directory="true"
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
              onClick={() => folderInputRef.current?.click()}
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