import React, { useState } from "react";
import "../styles/ContextPanel.css";

const ContextPanel = ({ filesInContext = [], onRemoveFile, onAddFile }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="context-panel">
      <button
        className="context-panel-toggle"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="context-panel-header">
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
            className={`context-chevron ${isExpanded ? "expanded" : ""}`}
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

      {isExpanded && (
        <div className="context-panel-content">
          {filesInContext.length === 0 ? (
            <div className="context-empty">
              <p>No files in context</p>
              <span className="context-hint">
                Files you reference will appear here
              </span>
            </div>
          ) : (
            <div className="context-files-list">
              {filesInContext.map((file, index) => (
                <div key={index} className="context-file-item">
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
                  <span className="file-name" title={file.path}>
                    {file.name}
                  </span>
                  <button
                    className="remove-file-btn"
                    onClick={() => onRemoveFile(index)}
                    title="Remove from context"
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
              ))}
            </div>
          )}

          <button className="add-context-btn" onClick={onAddFile}>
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
      )}
    </div>
  );
};

export default ContextPanel;
