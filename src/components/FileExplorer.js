import React, { useState, useContext } from "react";
import { Files, Folder, FolderOpen, ChevronRight } from "./icons";
import { FileContext } from "../routes/App";
import "../styles/FileExplorer.css";

const FileExplorer = () => {
  const [expandedFolders, setExpandedFolders] = useState(new Set(["root"]));
  const [selectedFile, setSelectedFile] = useState(null);
  const { openFile } = useContext(FileContext);

  // Mock file structure - replace with actual file system data
  const fileStructure = {
    name: "iris",
    type: "folder",
    path: "/",
    children: [
      {
        name: "src",
        type: "folder",
        path: "/src",
        children: [
          {
            name: "components",
            type: "folder",
            path: "/src/components",
            children: [
              {
                name: "Alert.js",
                type: "file",
                path: "/src/components/Alert.js",
              },
              {
                name: "Button.js",
                type: "file",
                path: "/src/components/Button.js",
              },
              {
                name: "ModelSelector.js",
                type: "file",
                path: "/src/components/ModelSelector.js",
              },
              {
                name: "ContextPanel.js",
                type: "file",
                path: "/src/components/ContextPanel.js",
              },
            ],
          },
          {
            name: "containers",
            type: "folder",
            path: "/src/containers",
            children: [
              {
                name: "ChatBot.js",
                type: "file",
                path: "/src/containers/ChatBot.js",
              },
              {
                name: "CodeEditor.js",
                type: "file",
                path: "/src/containers/CodeEditor.js",
              },
              {
                name: "Header.js",
                type: "file",
                path: "/src/containers/Header.js",
              },
            ],
          },
          {
            name: "styles",
            type: "folder",
            path: "/src/styles",
            children: [
              { name: "App.css", type: "file", path: "/src/styles/App.css" },
              {
                name: "ChatBot.css",
                type: "file",
                path: "/src/styles/ChatBot.css",
              },
              {
                name: "theme.css",
                type: "file",
                path: "/src/styles/theme.css",
              },
            ],
          },
          { name: "index.js", type: "file", path: "/src/index.js" },
        ],
      },
      {
        name: "public",
        type: "folder",
        path: "/public",
        children: [
          { name: "index.html", type: "file", path: "/public/index.html" },
          {
            name: "manifest.json",
            type: "file",
            path: "/public/manifest.json",
          },
        ],
      },
      { name: "package.json", type: "file", path: "/package.json" },
      { name: "README.md", type: "file", path: "/README.md" },
      { name: "server.js", type: "file", path: "/server.js" },
    ],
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

  const handleFileClick = (file) => {
    setSelectedFile(file.path);
    openFile(file);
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
        {isExpanded && node.children && (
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
      </div>
      <div className="file-tree">{renderFileTree(fileStructure)}</div>
    </div>
  );
};

export default FileExplorer;
