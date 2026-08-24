import React, { useState, useRef, useEffect, useCallback } from "react";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { CheckMark } from "./icons";
import { getWorkspaceTree } from "../library/workspaceIdentity";
import "../styles/ContextPanel.css";

type ContextFile = {
  id?: string;
  name: string;
  path: string;
  type?: string;
  size?: number;
  cursorInfo?: {
    line?: number;
    col?: number;
    startLine?: number;
    endLine?: number;
  };
  [key: string]: unknown;
};

type WorkspaceTreeNode = {
  id?: string;
  name: string;
  path: string;
  type: "file" | "folder" | string;
  children?: WorkspaceTreeNode[];
};

type ContextPanelProps = {
  filesInContext?: ContextFile[];
  onRemoveFile: (index: number) => void;
  onAddFile: (file: ContextFile) => void;
  onPickFiles?: () => void;
  isExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  hideToggle?: boolean;
  compact?: boolean;
};

const getImageExtensionFromMimeType = (mimeType: string | null | undefined): string => {
  if (typeof mimeType !== "string") {
    return "png";
  }

  const lowered = mimeType.toLowerCase();
  if (lowered.includes("jpeg") || lowered.includes("jpg")) {
    return "jpg";
  }
  if (lowered.includes("webp")) {
    return "webp";
  }
  if (lowered.includes("gif")) {
    return "gif";
  }
  if (lowered.includes("bmp")) {
    return "bmp";
  }
  return "png";
};

const ContextPanel = ({
  filesInContext = [],
  onRemoveFile,
  onAddFile,
  onPickFiles,
  isExpanded: controlledExpanded,
  onExpandedChange = undefined,
  hideToggle = false,
  compact = false,
}: ContextPanelProps) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isGlobalDragging, setIsGlobalDragging] = useState(false);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);
  const { currentFile } = useWorkspace() as { currentFile: ContextFile | null };
  const isControlled = controlledExpanded != null;
  const resolvedExpanded = controlledExpanded ?? isExpanded;
  const canPickFiles = typeof onPickFiles === "function";

  const trackBlobUrl = useCallback((url: string): string => {
    if (!url || typeof window === "undefined") {
      return url;
    }

    if (!window.blobUrls) {
      window.blobUrls = new Set();
    }

    window.blobUrls.add(url);
    return url;
  }, []);

  // Track global drag events
  useEffect(() => {
    const handleGlobalDragStart = () => setIsGlobalDragging(true);
    const handleGlobalDragEnd = () => setIsGlobalDragging(false);

    document.addEventListener("dragstart", handleGlobalDragStart);
    document.addEventListener("dragend", handleGlobalDragEnd);
    document.addEventListener("drop", handleGlobalDragEnd);

    return () => {
      document.removeEventListener("dragstart", handleGlobalDragStart);
      document.removeEventListener("dragend", handleGlobalDragEnd);
      document.removeEventListener("drop", handleGlobalDragEnd);
    };
  }, []);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);

    // Handle file drop from file explorer
    const fileData = e.dataTransfer.getData("application/json");
    if (fileData) {
      try {
        const file = JSON.parse(fileData) as ContextFile;
        onAddFile(file);
      } catch (error) {
        console.error("Error parsing dropped file:", error);
      }
    }

    // Handle image paste/drop
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      Array.from(files as ArrayLike<File>).forEach((file) => {
        if (file.type.startsWith("image/")) {
          const imageFile: ContextFile = {
            name: file.name,
            path: trackBlobUrl(URL.createObjectURL(file)),
            type: "image",
            size: file.size,
          };
          onAddFile(imageFile);
        }
      });
    }
  };

  const handlePaste = useCallback(
    (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) {
        return;
      }

      let clipboardImageIndex =
        filesInContext.filter(
          (file) =>
            typeof file?.name === "string" &&
            /^clipboard-image-\d+\.(png|jpg|jpeg|gif|webp|bmp)$/i.test(file.name),
        ).length + 1;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf("image") !== -1) {
          const blob = items[i].getAsFile();
          if (!blob) {
            continue;
          }

          const extension = getImageExtensionFromMimeType(blob.type);
          const imageName = `clipboard-image-${clipboardImageIndex}.${extension}`;
          clipboardImageIndex += 1;

          const imageFile: ContextFile = {
            name: imageName,
            path: trackBlobUrl(URL.createObjectURL(blob)),
            type: "image",
            size: blob.size,
          };
          onAddFile(imageFile);
        }
      }
    },
    [filesInContext, onAddFile, trackBlobUrl],
  );

  const handleAddAllMainFiles = async () => {
    // Get workspace structure from FileExplorer
    const structure = getWorkspaceTree() as WorkspaceTreeNode | null;

    if (!structure) {
      alert("Please open a folder first");
      return;
    }

    console.log("🔍 Scanning for main files...");

    // Define important files to auto-add
    const importantFiles = [
      "package.json",
      "tsconfig.json",
      "README.md",
      ".env.example",
      "vite.config.ts",
      "tailwind.config.js",
    ];

    const mainFolders = ["src", "app", "components", "pages"];

    // Recursive function to find files
    const findFiles = (node: WorkspaceTreeNode, matches: ContextFile[] = []): ContextFile[] => {
      if (node.type === "file") {
        // Check if it's an important file
        if (importantFiles.includes(node.name)) {
          matches.push(node);
        }
        // Or in a main folder at root level
        const parts = node.path.split("/");
        if (parts.length === 2 && mainFolders.includes(parts[0])) {
          matches.push(node);
        }
      } else if (node.children) {
        node.children.forEach((child: WorkspaceTreeNode) => findFiles(child, matches));
      }
      return matches;
    };

    const foundFiles = findFiles(structure);
    console.log("📁 Found files:", foundFiles.length);

    // Add to context — only count files not already present
    let addedCount = 0;
    foundFiles.forEach((file) => {
      const alreadyExists = filesInContext.some(
        (f) => (f.id || f.path) === (file.id || file.path),
      );
      if (!alreadyExists) {
        onAddFile(file);
        console.log("➕ Added:", file.name);
        addedCount++;
      }
    });

    alert(`Added ${addedCount} main files to context`);
  };

  useEffect(() => {
    // Add paste event listener to document when panel is expanded
    if (resolvedExpanded) {
      document.addEventListener("paste", handlePaste);
      return () => document.removeEventListener("paste", handlePaste);
    }
  }, [resolvedExpanded, handlePaste]);

  const handleToggleExpanded = useCallback(() => {
    const nextExpanded = !resolvedExpanded;

    if (isControlled) {
      onExpandedChange?.(nextExpanded);
      return;
    }

    setIsExpanded(nextExpanded);
  }, [isControlled, onExpandedChange, resolvedExpanded]);

  return (
    <div
      className={`context-panel ${compact ? "compact" : ""} ${
        isGlobalDragging ? "dragging-active" : ""
      }`.trim()}
    >
      {!hideToggle && (
        <button
          className="context-panel-toggle"
          type="button"
          onClick={handleToggleExpanded}
        >
          <div className="context-panel-header">
            {isGlobalDragging && !resolvedExpanded && (
              <div className="drag-indicator">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <circle cx="8" cy="8" r="6" fill="currentColor" />
                </svg>
              </div>
            )}
            <svg
              className="context-icon"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M2 4.5C2 4.22386 2.22386 4 2.5 4H13.5C13.7761 4 14 4.22386 14 4.5C14 4.77614 13.7761 5 13.5 5H2.5C2.22386 5 2 4.77614 2 4.5Z"
                fill="currentColor"
              />
              <path
                d="M2 8C2 7.72386 2.22386 7.5 2.5 7.5H13.5C13.7761 7.5 14 7.72386 14 8C14 8.27614 13.7761 8.5 13.5 8.5H2.5C2.22386 8.5 2 8.27614 2 8Z"
                fill="currentColor"
              />
              <path
                d="M2.5 11C2.22386 11 2 11.2239 2 11.5C2 11.7761 2.22386 12 2.5 12H13.5C13.7761 12 14 11.7761 14 11.5C14 11.2239 13.7761 11 13.5 11H2.5Z"
                fill="currentColor"
              />
            </svg>
            <span className="context-panel-title">
              Context ({filesInContext.length})
            </span>
            <svg
              className={`context-chevron ${
                resolvedExpanded ? "expanded" : ""
              }`}
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M4 6L8 10L12 6"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </button>
      )}

      {resolvedExpanded && (
        <div
          ref={dropZoneRef}
          className={`context-panel-content ${
            isDraggingOver ? "drag-over" : ""
          }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isDraggingOver && (
            <div className="drop-overlay">
              <svg
                width="48"
                height="48"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M12 5V19M5 12H19"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <span>Drop file here</span>
            </div>
          )}
          {filesInContext.length === 0 ? (
            <div className="context-empty">
              <p>No files in context</p>
              {currentFile && (
                <button
                  className="add-current-file-btn"
                  type="button"
                  onClick={() => onAddFile(currentFile)}
                  style={{
                    marginTop: "8px",
                    padding: "4px 8px",
                    fontSize: "12px",
                    backgroundColor: "var(--color-accent)",
                    color: "white",
                    border: "none",
                    borderRadius: "4px",
                    cursor: "pointer",
                  }}
                >
                  Add {currentFile.name}
                </button>
              )}
              <span className="context-hint">
                Drag files here or paste images (Ctrl/Cmd+V)
              </span>
            </div>
          ) : (
            <div className="context-files-list">
              {filesInContext.map((file, index) => {
                const isCurrentFile =
                  currentFile &&
                  (file.id
                    ? file.id === (currentFile.id || currentFile.path)
                    : file.path === currentFile.path);
                return (
                  <div
                    key={file.id || `ctx-${index}`}
                    className={`context-file-item ${
                      isCurrentFile ? "current-file" : ""
                    }`}
                    title={isCurrentFile ? "Currently focused file" : file.path}
                  >
                    {isCurrentFile && (
                      <span
                        className="current-file-indicator"
                        title="Currently focused"
                      >
                        <CheckMark
                          width={10}
                          height={10}
                          color="var(--color-accent, #007acc)"
                        />
                      </span>
                    )}
                    {isCurrentFile && file.cursorInfo && (
                      <span
                        className="file-line-info"
                        title={`Line ${file.cursorInfo.line}, Column ${file.cursorInfo.col}`}
                      >
                        :
                        {file.cursorInfo.startLine &&
                        file.cursorInfo.endLine &&
                        file.cursorInfo.startLine !== file.cursorInfo.endLine
                          ? `${file.cursorInfo.startLine}-${file.cursorInfo.endLine}`
                          : file.cursorInfo.line}
                      </span>
                    )}
                    {file.type === "image" ? (
                      <img
                        src={file.path}
                        alt={file.name}
                        className="context-image-preview"
                      />
                    ) : (
                      <svg
                        className="file-icon"
                        width="14"
                        height="14"
                        viewBox="0 0 16 16"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          d="M9.5 1H3.5C2.67157 1 2 1.67157 2 2.5V13.5C2 14.3284 2.67157 15 3.5 15H12.5C13.3284 15 14 14.3284 14 13.5V5.5L9.5 1Z"
                          stroke="currentColor"
                          strokeWidth="1"
                          fill="none"
                        />
                        <path
                          d="M9.5 1V5.5H14"
                          stroke="currentColor"
                          strokeWidth="1"
                          fill="none"
                        />
                      </svg>
                    )}
                    <span className="file-name" title={file.path}>
                      {file.name}
                    </span>
                    <button
                      className="remove-file-btn"
                      type="button"
                      onClick={() => onRemoveFile(index)}
                      title="Remove from context"
                      aria-label="Remove from context"
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          d="M12 4L4 12M4 4L12 12"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="context-actions">
            <button
              className="add-context-btn"
              type="button"
              onClick={handleAddAllMainFiles}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M8 3V13M3 8H13"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              Add Main Files
            </button>

            <button
              className="add-context-btn"
              onClick={onPickFiles}
              type="button"
              disabled={!canPickFiles}
              title={
                canPickFiles ? "Add file to context" : "File picker unavailable"
              }
              aria-disabled={!canPickFiles}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M8 3V13M3 8H13"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              Add file to context
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ContextPanel;
