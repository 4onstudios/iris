import React, { useState, useMemo, useEffect } from "react";
import { Edit, CheckMark } from "./icons";
import "../styles/DiffViewer.css";

const COLLAPSE_MIN_UNCHANGED_LINES = 7;
const COLLAPSE_VISIBLE_EDGE_LINES = 2;
const COLLAPSE_REVEAL_STEP = 8;

/**
 * VS Code style diff viewer component
 * Shows side-by-side or inline diff view in a read-only tab
 */
const DiffViewer = ({
  filePath,
  originalContent = "",
  modifiedContent = "",
  diffContent = "",
  hunks = [],
  revealState = {},
  activeHunkId,
  onRevealContext,
  onSelectHunk,
  onAccept,
  onReject,
  onAcceptHunk,
  onRejectHunk,
  onClose,
  readOnly = true,
  isAccepted = false,
}) => {
  const [viewMode, setViewMode] = useState("inline"); // "inline" or "split"
  const activeHunkIndex = useMemo(
    () => hunks.findIndex((hunk) => hunk.id === activeHunkId),
    [activeHunkId, hunks],
  );

  // Parse diff content into structured format
  const parsedDiff = useMemo(() => {
    if (hunks.length > 0) {
      return buildDisplayLinesFromHunks(hunks);
    }

    if (!diffContent) {
      // If no diff provided, compute it from original and modified
      return computeDiff(originalContent, modifiedContent);
    }
    return parseDiffContent(diffContent);
  }, [diffContent, hunks, originalContent, modifiedContent]);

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

  const visibleLines = useMemo(
    () => collapseDiffLines(parsedDiff, revealState),
    [parsedDiff, revealState],
  );

  const selectHunkAtIndex = (index) => {
    if (!hunks.length) {
      return;
    }

    const normalizedIndex = ((index % hunks.length) + hunks.length) % hunks.length;
    onSelectHunk?.(hunks[normalizedIndex].id);
  };

  const navigateHunks = (direction) => {
    if (!hunks.length) {
      return;
    }

    const baseIndex = activeHunkIndex >= 0 ? activeHunkIndex : direction > 0 ? -1 : 0;
    selectHunkAtIndex(baseIndex + direction);
  };

  const resolveActiveHunk = (action) => {
    if (readOnly || !hunks.length) {
      return;
    }

    const targetHunk =
      activeHunkIndex >= 0 ? hunks[activeHunkIndex] : hunks[0];

    if (!targetHunk) {
      return;
    }

    if (action === "accept") {
      onAcceptHunk?.(targetHunk.id, targetHunk.sessionVersion);
      return;
    }

    onRejectHunk?.(targetHunk.id, targetHunk.sessionVersion);
  };

  const handleKeyDown = (event) => {
    if (!hunks.length) {
      return;
    }

    if (event.key === "F7") {
      event.preventDefault();
      navigateHunks(event.shiftKey ? -1 : 1);
      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
      event.preventDefault();
      resolveActiveHunk("accept");
      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
      event.preventDefault();
      resolveActiveHunk("reject");
      return;
    }
  };

  return (
    <div
      className="diff-viewer"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Minimal tab-bar style header: just file path + stats */}
      <div className="diff-viewer-header">
        <div className="diff-viewer-title">
          <Edit className="diff-icon" width={16} height={16} />
          <span className="diff-file-path">{filePath}</span>
        </div>
        <div className="diff-viewer-stats">
          {stats.added > 0 && (
            <span className="stat-added">+{stats.added}</span>
          )}
          {stats.removed > 0 && (
            <span className="stat-removed">-{stats.removed}</span>
          )}
        </div>
      </div>

      {/* Floating badge toolbar — pinned to bottom-right, VS Code style */}
      <div className="diff-float-toolbar">
          {hunks.length > 0 && (
            <span className="diff-float-badge">
              {hunks.length} pending {hunks.length === 1 ? "change" : "changes"}
            </span>
          )}
          {hunks.length > 0 && (
            <div className="diff-float-nav">
              <button
                className="diff-float-nav-btn"
                onClick={() => navigateHunks(-1)}
                title="Previous Change (Shift+F7)"
              >
                Prev
              </button>
              <span className="diff-float-nav-pos">
                {activeHunkIndex >= 0 ? activeHunkIndex + 1 : 0}/{hunks.length}
              </span>
              <button
                className="diff-float-nav-btn"
                onClick={() => navigateHunks(1)}
                title="Next Change (F7)"
              >
                Next
              </button>
            </div>
          )}
          <div className="diff-float-view-toggle">
            <button
              className={`diff-float-mode-btn ${viewMode === "inline" ? "active" : ""}`}
              onClick={() => setViewMode("inline")}
              title="Inline View"
            >
              ≡
            </button>
            <button
              className={`diff-float-mode-btn ${viewMode === "split" ? "active" : ""}`}
              onClick={() => setViewMode("split")}
              title="Split View"
            >
              ⧉
            </button>
          </div>
          {!readOnly && (
            <div className="diff-float-actions">
              {isAccepted ? (
                <span className="diff-float-accepted">
                  <CheckMark width={12} height={12} style={{ verticalAlign: "middle", marginRight: 3 }} />
                  Accepted
                </span>
              ) : hunks.length === 0 ? (
                <span className="diff-float-accepted">All resolved</span>
              ) : (
                <>
                  <button
                    className="diff-float-btn accept"
                    onClick={onAccept}
                    title="Accept Remaining Changes (⌘↵)"
                  >
                    <CheckMark width={11} height={11} style={{ verticalAlign: "middle", marginRight: 3 }} />
                    Keep All
                  </button>
                  <button
                    className="diff-float-btn reject"
                    onClick={onReject}
                    title="Discard Remaining Changes (⌘⌫)"
                  >
                    Undo All
                  </button>
                </>
              )}
            </div>
          )}
      </div>

      {/* Diff content */}
      <div className={`diff-viewer-content ${viewMode}`}>
        {viewMode === "inline" ? (
          <InlineDiffView
            lines={visibleLines}
            onRevealContext={onRevealContext}
          />
        ) : (
          <SplitDiffView
            lines={visibleLines}
            onRevealContext={onRevealContext}
          />
        )}
      </div>
    </div>
  );
};

/**
 * Inline diff view - shows additions and deletions in a single pane
 */
const InlineDiffView = ({ lines, onRevealContext }) => {
  return (
    <div className="inline-diff">
      <div className="diff-gutter">
        {lines.map((line, index) => (
          <div key={index} className={`gutter-line ${line.type}`}>
            <span className="line-number old">
              {line.type === "collapsed"
                ? formatCollapsedLineRange(line.oldStart, line.oldEnd)
                : line.type !== "added"
                ? line.oldLineNumber
                : ""}
            </span>
            <span className="line-number new">
              {line.type === "collapsed"
                ? formatCollapsedLineRange(line.newStart, line.newEnd)
                : line.type !== "removed"
                ? line.newLineNumber
                : ""}
            </span>
          </div>
        ))}
      </div>
      <div className="diff-lines">
        {lines.map((line, index) => (
          <div key={index} className={`diff-line ${line.type}`}>
            {line.type === "collapsed" ? (
              <CollapsedContextControls
                line={line}
                onRevealContext={onRevealContext}
              />
            ) : (
              <>
                <span className="line-indicator">
                  {line.type === "added"
                    ? "+"
                    : line.type === "removed"
                    ? "-"
                    : " "}
                </span>
                <code className="line-content">{renderLineSegments(line.segments, line.content)}</code>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Split diff view - shows old and new side by side
 */
const SplitDiffView = ({ lines, onRevealContext }) => {
  // Separate lines into old and new columns
  const { oldLines, newLines } = useMemo(() => {
    const old = [];
    const newL = [];
    let oldIdx = 0;
    let newIdx = 0;

    lines.forEach((line) => {
      if (line.type === "collapsed") {
        old.push({ ...line, displayLine: null });
        newL.push({ ...line, displayLine: null });
        return;
      }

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
              {line.type === "collapsed" ? (
                <CollapsedContextControls
                  line={line}
                  onRevealContext={onRevealContext}
                  split
                />
              ) : (
                <>
                  <span className="line-number">{line.displayLine || ""}</span>
                  <code className="line-content">{renderLineSegments(line.segments, line.content)}</code>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="split-pane new-pane">
        <div className="pane-header">Modified</div>
        <div className="pane-content">
          {newLines.map((line, index) => (
            <div key={index} className={`split-line ${line.type}`}>
              {line.type === "collapsed" ? (
                <CollapsedContextControls
                  line={line}
                  onRevealContext={onRevealContext}
                  split
                />
              ) : (
                <>
                  <span className="line-number">{line.displayLine || ""}</span>
                  <code className="line-content">{renderLineSegments(line.segments, line.content)}</code>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const CollapsedContextControls = ({ line, onRevealContext, split = false }) => {
  const label = `${line.hiddenLineCount} unchanged ${line.hiddenLineCount === 1 ? "line" : "lines"} hidden`;

  return (
    <div className={`collapsed-context-controls ${split ? "split" : ""}`.trim()}>
      <button
        type="button"
        className={`collapsed-context-button ${split ? "split" : ""}`.trim()}
        onClick={() => onRevealContext(line.id, "top")}
      >
        Show more above
      </button>
      <span className="collapsed-context-label">{label}</span>
      <button
        type="button"
        className={`collapsed-context-button ${split ? "split" : ""}`.trim()}
        onClick={() => onRevealContext(line.id, "bottom")}
      >
        Show more below
      </button>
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

function formatCollapsedLineRange(start, end) {
  if (!start && !end) {
    return "";
  }

  if (start === end || !end) {
    return start;
  }

  return `${start}-${end}`;
}

function collapseDiffLines(lines, expandedContextBlocks) {
  const collapsed = [];
  let unchangedRun = [];
  const blockCounters = {};

  const flushUnchangedRun = () => {
    if (!unchangedRun.length) {
      return;
    }

    if (unchangedRun.length < COLLAPSE_MIN_UNCHANGED_LINES) {
      collapsed.push(...unchangedRun);
      unchangedRun = [];
      return;
    }

    const sourceId = unchangedRun[0]?.hunkId || "diff";
    const blockIndex = blockCounters[sourceId] || 0;
    blockCounters[sourceId] = blockIndex + 1;
    const blockId = `${sourceId}:context:${blockIndex}`;
    const head = unchangedRun.slice(0, COLLAPSE_VISIBLE_EDGE_LINES);
    const tail = unchangedRun.slice(-COLLAPSE_VISIBLE_EDGE_LINES);
    const hidden = unchangedRun.slice(
      COLLAPSE_VISIBLE_EDGE_LINES,
      unchangedRun.length - COLLAPSE_VISIBLE_EDGE_LINES,
    );
    const revealState = expandedContextBlocks[blockId] || { top: 0, bottom: 0 };
    const revealTopCount = Math.min(
      (revealState.top || 0) * COLLAPSE_REVEAL_STEP,
      hidden.length,
    );
    const revealBottomCount = Math.min(
      (revealState.bottom || 0) * COLLAPSE_REVEAL_STEP,
      Math.max(0, hidden.length - revealTopCount),
    );
    const revealedTop = hidden.slice(0, revealTopCount);
    const revealedBottom = hidden.slice(hidden.length - revealBottomCount);
    const remainingHidden = hidden.slice(
      revealTopCount,
      hidden.length - revealBottomCount,
    );

    collapsed.push(...head);
    collapsed.push(...revealedTop);
    if (remainingHidden.length > 0) {
      collapsed.push({
        type: "collapsed",
        id: blockId,
        hiddenLineCount: remainingHidden.length,
        oldStart:
          remainingHidden[0]?.oldLineNumber ?? head[head.length - 1]?.oldLineNumber,
        oldEnd:
          remainingHidden[remainingHidden.length - 1]?.oldLineNumber ??
          tail[0]?.oldLineNumber,
        newStart:
          remainingHidden[0]?.newLineNumber ?? head[head.length - 1]?.newLineNumber,
        newEnd:
          remainingHidden[remainingHidden.length - 1]?.newLineNumber ??
          tail[0]?.newLineNumber,
        content: "",
        segments: [],
      });
    }
    collapsed.push(...revealedBottom);
    collapsed.push(...tail);
    unchangedRun = [];
  };

  lines.forEach((line) => {
    if (line.type === "unchanged") {
      unchangedRun.push(line);
      return;
    }

    flushUnchangedRun();
    collapsed.push(line);
  });

  flushUnchangedRun();
  return collapsed;
}

function renderLineSegments(segments, fallbackContent = "") {
  const safeSegments = segments?.length
    ? segments
    : [{ text: fallbackContent, changed: false }];

  return safeSegments.map((segment, index) => (
    <span
      key={`${segment.text}-${index}`}
      className={segment.changed ? "inner-change-segment" : undefined}
    >
      {segment.text}
    </span>
  ));
}

function hunkPreviewSegments(hunk) {
  const changedLine = hunk.lines.find(
    (line) => line.type === "added" || line.type === "removed",
  );

  if (!changedLine) {
    return [{ text: hunk.preview || "", changed: false }];
  }

  return changedLine.segments?.length
    ? changedLine.segments
    : [{ text: changedLine.content, changed: changedLine.type !== "context" }];
}

function buildDisplayLinesFromHunks(hunks) {
  const lines = [];

  hunks.forEach((hunk) => {
    let oldLineNum = hunk.oldStart;
    let newLineNum = hunk.newStart;

    lines.push({
      type: "header",
      content: hunk.header,
      hunkId: hunk.id,
      segments: [{ text: hunk.header, changed: false }],
      oldLineNumber: null,
      newLineNumber: null,
    });

    hunk.lines.forEach((line) => {
      if (line.type === "added") {
        lines.push({
          type: "added",
          content: line.content,
          hunkId: hunk.id,
          segments: line.segments,
          oldLineNumber: null,
          newLineNumber: newLineNum,
        });
        newLineNum += 1;
        return;
      }

      if (line.type === "removed") {
        lines.push({
          type: "removed",
          content: line.content,
          hunkId: hunk.id,
          segments: line.segments,
          oldLineNumber: oldLineNum,
          newLineNumber: null,
        });
        oldLineNum += 1;
        return;
      }

      if (line.type === "meta") {
        lines.push({
          type: "meta",
          content: line.content,
          hunkId: hunk.id,
          segments: line.segments,
          oldLineNumber: null,
          newLineNumber: null,
        });
        return;
      }

      lines.push({
        type: "unchanged",
        content: line.content,
        hunkId: hunk.id,
        segments: line.segments,
        oldLineNumber: oldLineNum,
        newLineNumber: newLineNum,
      });
      oldLineNum += 1;
      newLineNum += 1;
    });
  });

  return lines;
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
