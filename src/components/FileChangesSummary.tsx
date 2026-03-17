import React, { useState } from "react";
import { eventBus, Events } from "../library/eventBus";
import "../styles/FileChangesSummary.css";

/**
 * FileChangesSummary - Shows a collapsible summary of all file changes
 * Similar to VS Code/Cursor's file changes panel
 */
const FileChangesSummary = ({ fileChanges, onKeepAll, onUndoAll }) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [isResolved, setIsResolved] = useState(false);

  if (!fileChanges || fileChanges.length === 0) {
    return null;
  }

  // Calculate totals
  const totalAdded = fileChanges.reduce(
    (sum, f) => sum + (f.linesAdded || 0),
    0
  );
  const totalRemoved = fileChanges.reduce(
    (sum, f) => sum + (f.linesRemoved || 0),
    0
  );

  const handleFileClick = (file) => {
    // Open the diff tab for this file
    eventBus.emit(Events.OPEN_DIFF_TAB, {
      filePath: file.filePath,
      diffContent: file.diff,
      linesAdded: file.linesAdded,
      linesRemoved: file.linesRemoved,
      originalContent: file.oldContent || "",
      modifiedContent: file.newContent || "",
    });
  };

  const handleOpenFirstChange = () => {
    if (fileChanges.length > 0) {
      handleFileClick(fileChanges[0]);
    }
  };

  const handleKeepAll = () => {
    setIsResolved(true);
    if (onKeepAll) {
      onKeepAll();
    }
    // Close all diff tabs
    fileChanges.forEach((file) => {
      eventBus.emit(Events.CLOSE_DIFF_TAB, { filePath: file.filePath });
    });
  };

  const handleUndoAll = () => {
    setIsResolved(true);
    if (onUndoAll) {
      onUndoAll();
    }
    // Close all diff tabs
    fileChanges.forEach((file) => {
      eventBus.emit(Events.CLOSE_DIFF_TAB, { filePath: file.filePath });
    });
  };

  return (
    <div className="file-changes-summary">
      <div
        className="file-changes-header"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="file-changes-title">
          <span className="expand-icon">{isExpanded ? "▼" : "▶"}</span>
          <span className="file-count">
            {fileChanges.length} file{fileChanges.length !== 1 ? "s" : ""}{" "}
            changed
          </span>
          <span className="total-stats">
            {totalAdded > 0 && (
              <span className="lines-added">+{totalAdded}</span>
            )}
            {totalRemoved > 0 && (
              <span className="lines-removed">-{totalRemoved}</span>
            )}
          </span>
        </div>
        {!isResolved && (
          <div
            className="file-changes-actions"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="action-btn keep"
              onClick={handleKeepAll}
              title="Keep all changes"
            >
              Keep
            </button>
            <button
              className="action-btn undo"
              onClick={handleUndoAll}
              title="Undo all changes"
            >
              Undo
            </button>
            <button
              className="action-btn icon-btn"
              onClick={handleOpenFirstChange}
              title="Open changes"
              aria-label="Open changes"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M8 2.75V9.25"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
                <path
                  d="M5.75 7L8 9.25L10.25 7"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M3 12.25H13"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        )}
      </div>

      {isExpanded && (
        <div className="file-changes-list">
          {fileChanges.map((file, index) => {
            const fileName = file.filePath.split(/[\\/]/).pop();
            const pathSegments = file.filePath.split(/[\\/]/).filter(Boolean);
            const parentPath = pathSegments.slice(0, -1).join("/");

            return (
              <div
                key={index}
                className="file-change-item"
                onClick={() => handleFileClick(file)}
                title={`Open diff for ${file.filePath}`}
              >
                <span className="file-icon">ⓘ</span>
                <span className="file-change-item-main">
                  <span className="file-name">{fileName}</span>
                  {parentPath ? (
                    <span className="file-path">{parentPath}</span>
                  ) : null}
                </span>
                <span className="file-stats">
                  {file.linesAdded > 0 && (
                    <span className="lines-added">+{file.linesAdded}</span>
                  )}
                  {file.linesRemoved > 0 && (
                    <span className="lines-removed">-{file.linesRemoved}</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default FileChangesSummary;
