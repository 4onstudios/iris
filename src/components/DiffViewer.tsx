import React, { useState, useMemo } from "react";
import { Edit, CheckMark } from "./icons";
import "../styles/DiffViewer.css";

/**
 * VS Code style diff viewer component
 * Shows side-by-side or inline diff view in a read-only tab
 */
const DiffViewer = ({
  filePath,
  originalContent = "",
  modifiedContent = "",
  diffContent = "",
  onAccept,
  onReject,
  onClose,
  readOnly = true,
  isAccepted = false,
}) => {
  const [viewMode, setViewMode] = useState("inline"); // "inline" or "split"

  // Parse diff content into structured format
  const parsedDiff = useMemo(() => {
    if (!diffContent) {
      // If no diff provided, compute it from original and modified
      return computeDiff(originalContent, modifiedContent);
    }
    return parseDiffContent(diffContent);
  }, [diffContent, originalContent, modifiedContent]);

  // Compute diff stats
  const stats = useMemo(() => {
    let added = 0;
    let removed = 0;
    parsedDiff.forEach((line) => {
      if (line.type === "added") added++;
      else if (line.type === "removed") removed++;
    });
    return { added, removed };
  }, [parsedDiff]);

  return (
    <div className="diff-viewer">
      {/* Header toolbar */}
      <div className="diff-viewer-header">
        <div className="diff-viewer-title">
          <Edit className="diff-icon" width={16} height={16} />
          <span className="diff-file-path">{filePath}</span>
          <span className="diff-badge">Changes</span>
        </div>
        <div className="diff-viewer-stats">
          {stats.added > 0 && (
            <span className="stat-added">+{stats.added}</span>
          )}
          {stats.removed > 0 && (
            <span className="stat-removed">-{stats.removed}</span>
          )}
        </div>
        <div className="diff-viewer-controls">
          <div className="view-mode-toggle">
            <button
              className={`mode-btn ${viewMode === "inline" ? "active" : ""}`}
              onClick={() => setViewMode("inline")}
              title="Inline View"
            >
              ≡
            </button>
            <button
              className={`mode-btn ${viewMode === "split" ? "active" : ""}`}
              onClick={() => setViewMode("split")}
              title="Split View"
            >
              ⧉
            </button>
          </div>
          {!readOnly && (
            <div className="diff-actions">
              {isAccepted ? (
                <span className="changes-accepted-badge">
                  <CheckMark
                    width={13}
                    height={13}
                    style={{ verticalAlign: "middle", marginRight: 3 }}
                  />{" "}
                  Changes Accepted
                </span>
              ) : (
                <>
                  <button
                    className="action-btn accept"
                    onClick={onAccept}
                    title="Accept Changes (⌘↵)"
                  >
                    <CheckMark
                      width={13}
                      height={13}
                      style={{ verticalAlign: "middle", marginRight: 3 }}
                    />{" "}
                    Accept
                  </button>
                  <button
                    className="action-btn reject"
                    onClick={onReject}
                    title="Discard Changes (⌘⌫)"
                  >
                    ✗ Discard
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Diff content */}
      <div className={`diff-viewer-content ${viewMode}`}>
        {viewMode === "inline" ? (
          <InlineDiffView lines={parsedDiff} />
        ) : (
          <SplitDiffView lines={parsedDiff} />
        )}
      </div>
    </div>
  );
};

/**
 * Inline diff view - shows additions and deletions in a single pane
 */
const InlineDiffView = ({ lines }) => {
  return (
    <div className="inline-diff">
      <div className="diff-gutter">
        {lines.map((line, index) => (
          <div key={index} className={`gutter-line ${line.type}`}>
            <span className="line-number old">
              {line.type !== "added" ? line.oldLineNumber : ""}
            </span>
            <span className="line-number new">
              {line.type !== "removed" ? line.newLineNumber : ""}
            </span>
          </div>
        ))}
      </div>
      <div className="diff-lines">
        {lines.map((line, index) => (
          <div key={index} className={`diff-line ${line.type}`}>
            <span className="line-indicator">
              {line.type === "added"
                ? "+"
                : line.type === "removed"
                ? "-"
                : " "}
            </span>
            <code className="line-content">{line.content}</code>
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Split diff view - shows old and new side by side
 */
const SplitDiffView = ({ lines }) => {
  // Separate lines into old and new columns
  const { oldLines, newLines } = useMemo(() => {
    const old = [];
    const newL = [];
    let oldIdx = 0;
    let newIdx = 0;

    lines.forEach((line) => {
      if (line.type === "removed") {
        old.push({ ...line, displayLine: ++oldIdx });
        newL.push({ type: "empty", content: "", displayLine: null });
      } else if (line.type === "added") {
        old.push({ type: "empty", content: "", displayLine: null });
        newL.push({ ...line, displayLine: ++newIdx });
      } else {
        old.push({ ...line, displayLine: ++oldIdx });
        newL.push({ ...line, displayLine: ++newIdx });
      }
    });

    return { oldLines: old, newLines: newL };
  }, [lines]);

  return (
    <div className="split-diff">
      <div className="split-pane old-pane">
        <div className="pane-header">Original</div>
        <div className="pane-content">
          {oldLines.map((line, index) => (
            <div key={index} className={`split-line ${line.type}`}>
              <span className="line-number">{line.displayLine || ""}</span>
              <code className="line-content">{line.content}</code>
            </div>
          ))}
        </div>
      </div>
      <div className="split-pane new-pane">
        <div className="pane-header">Modified</div>
        <div className="pane-content">
          {newLines.map((line, index) => (
            <div key={index} className={`split-line ${line.type}`}>
              <span className="line-number">{line.displayLine || ""}</span>
              <code className="line-content">{line.content}</code>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/**
 * Parse unified diff format into structured lines
 */
function parseDiffContent(diffContent) {
  const lines = diffContent.split("\n");
  const result = [];
  let oldLineNum = 0;
  let newLineNum = 0;

  for (const line of lines) {
    // Skip diff headers
    if (line.startsWith("---") || line.startsWith("+++")) {
      continue;
    }

    // Parse hunk header @@ -start,count +start,count @@
    if (line.startsWith("@@")) {
      const match = line.match(/@@ -(\d+),?\d* \+(\d+),?\d* @@/);
      if (match) {
        oldLineNum = parseInt(match[1], 10) - 1;
        newLineNum = parseInt(match[2], 10) - 1;
      }
      result.push({
        type: "header",
        content: line,
        oldLineNumber: null,
        newLineNumber: null,
      });
      continue;
    }

    if (line.startsWith("+")) {
      newLineNum++;
      result.push({
        type: "added",
        content: line.substring(1),
        oldLineNumber: null,
        newLineNumber: newLineNum,
      });
    } else if (line.startsWith("-")) {
      oldLineNum++;
      result.push({
        type: "removed",
        content: line.substring(1),
        oldLineNumber: oldLineNum,
        newLineNumber: null,
      });
    } else if (line.startsWith(" ") || line === "") {
      oldLineNum++;
      newLineNum++;
      result.push({
        type: "unchanged",
        content: line.substring(1) || "",
        oldLineNumber: oldLineNum,
        newLineNumber: newLineNum,
      });
    }
  }

  return result;
}

/**
 * Compute diff from original and modified content
 */
function computeDiff(original, modified) {
  const oldLines = original.split("\n");
  const newLines = modified.split("\n");
  const result = [];

  // Simple line-by-line diff (for more sophisticated diff, use a proper algorithm)
  let i = 0;
  let j = 0;

  while (i < oldLines.length || j < newLines.length) {
    if (i >= oldLines.length) {
      // All remaining new lines are additions
      result.push({
        type: "added",
        content: newLines[j],
        oldLineNumber: null,
        newLineNumber: j + 1,
      });
      j++;
    } else if (j >= newLines.length) {
      // All remaining old lines are deletions
      result.push({
        type: "removed",
        content: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: null,
      });
      i++;
    } else if (oldLines[i] === newLines[j]) {
      // Lines match
      result.push({
        type: "unchanged",
        content: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: j + 1,
      });
      i++;
      j++;
    } else {
      // Lines differ - show as removal then addition
      result.push({
        type: "removed",
        content: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: null,
      });
      result.push({
        type: "added",
        content: newLines[j],
        oldLineNumber: null,
        newLineNumber: j + 1,
      });
      i++;
      j++;
    }
  }

  return result;
}

export default DiffViewer;
