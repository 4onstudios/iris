import React, { useState } from "react";
import "../styles/DiffSummary.css";

/**
 * VS Code style diff summary component
 * Shows lines added/removed with accept/reject actions
 */
const DiffSummary = ({
  linesAdded = 0,
  linesRemoved = 0,
  filePath,
  diffContent,
  onAccept,
  onReject,
  onOpenDiffTab,
  showActions = true,
}) => {
  const [expanded, setExpanded] = useState(false);

  const handleAccept = () => {
    if (onAccept) {
      onAccept({ linesAdded, linesRemoved, filePath, diffContent });
    }
  };

  const handleReject = () => {
    if (onReject) {
      onReject({ filePath });
    }
  };

  const toggleExpand = () => {
    setExpanded(!expanded);
  };

  const handleOpenInTab = (e) => {
    e.stopPropagation();
    if (onOpenDiffTab) {
      onOpenDiffTab({
        filePath,
        diffContent,
        linesAdded,
        linesRemoved,
        onAccept,
        onReject,
      });
    }
  };

  return (
    <div className="diff-summary">
      <div className="diff-header" onClick={toggleExpand}>
        <div className="diff-file-info">
          <span className="expand-icon">{expanded ? "▼" : "▶"}</span>
          <span className="file-path">{filePath}</span>
        </div>
        <div className="diff-header-right">
          <div className="diff-stats">
            {linesAdded > 0 && (
              <span className="lines-added">+{linesAdded}</span>
            )}
            {linesRemoved > 0 && (
              <span className="lines-removed">-{linesRemoved}</span>
            )}
          </div>
          {onOpenDiffTab && (
            <button
              className="open-diff-tab-btn"
              onClick={handleOpenInTab}
              title="Open in diff viewer"
            >
              ⧉
            </button>
          )}
        </div>
      </div>

      {expanded && diffContent && (
        <div className="diff-content">
          {diffContent.split("\n").map((line, index) => {
            let lineClass = "diff-line";
            if (line.startsWith("+")) {
              lineClass += " added";
            } else if (line.startsWith("-")) {
              lineClass += " removed";
            } else if (line.startsWith("@@")) {
              lineClass += " header";
            }

            return (
              <div key={index} className={lineClass}>
                <code>{line}</code>
              </div>
            );
          })}
        </div>
      )}

      {showActions && (
        <div className="diff-actions">
          <button className="accept-button" onClick={handleAccept}>
            ✓ Accept
          </button>
          <button className="reject-button" onClick={handleReject}>
            ✗ Discard
          </button>
        </div>
      )}
    </div>
  );
};

/**
 * Component to show multiple diffs with summary
 */
export const DiffSummaryGroup = ({ diffs, onAcceptAll, onRejectAll }) => {
  const totalAdded = diffs.reduce((sum, d) => sum + (d.linesAdded || 0), 0);
  const totalRemoved = diffs.reduce((sum, d) => sum + (d.linesRemoved || 0), 0);
  const totalFiles = diffs.length;

  return (
    <div className="diff-summary-group">
      <div className="group-header">
        <div className="group-title">
          <span className="icon">📝</span>
          <h3>Changes Summary</h3>
        </div>
        <div className="group-stats">
          <span className="files-count">
            {totalFiles} {totalFiles === 1 ? "file" : "files"}
          </span>
          {totalAdded > 0 && <span className="lines-added">+{totalAdded}</span>}
          {totalRemoved > 0 && (
            <span className="lines-removed">-{totalRemoved}</span>
          )}
        </div>
      </div>

      <div className="diffs-list">
        {diffs.map((diff, index) => (
          <DiffSummary key={index} {...diff} />
        ))}
      </div>

      {(onAcceptAll || onRejectAll) && (
        <div className="group-actions">
          {onAcceptAll && (
            <button
              className="accept-all-button"
              onClick={() => onAcceptAll(diffs)}
            >
              ✓ Accept All Changes
            </button>
          )}
          {onRejectAll && (
            <button
              className="reject-all-button"
              onClick={() => onRejectAll(diffs)}
            >
              ✗ Discard All Changes
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default DiffSummary;
