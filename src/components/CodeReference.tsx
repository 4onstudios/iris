import React, { useState } from "react";
import LazySyntaxHighlighter from "./LazySyntaxHighlighter";
import { eventBus, Events } from "../library/eventBus";
import {
  createAcceptCloseDiffPayload,
  createUndoCloseDiffPayload,
} from "../library/closeDiffTabUndo";
import "../styles/CodeReference.css";

type CodeReferenceData = {
  filePath: string;
  code?: string;
  language?: string;
  startLine?: number;
  endLine?: number;
  description?: string;
  diffContent?: string;
  linesAdded?: number;
  linesRemoved?: number;
  // eslint-disable-next-line no-unused-vars
  onAccept?: (payload: unknown) => void;
  // eslint-disable-next-line no-unused-vars
  onReject?: (payload: unknown) => void;
  showDiffActions?: boolean;
};

type CodeReferenceProps = CodeReferenceData & {
  isCollapsed?: boolean;
  // eslint-disable-next-line no-unused-vars
  onFileClick?: (filePath: string, startLine?: number) => void;
};

type CodeReferenceGroupProps = {
  references: CodeReferenceData[];
  title?: string;
  // eslint-disable-next-line no-unused-vars
  onFileClick?: (filePath: string, startLine?: number) => void;
  // eslint-disable-next-line no-unused-vars
  onAcceptAll?: (references: CodeReferenceData[]) => void;
  // eslint-disable-next-line no-unused-vars
  onRejectAll?: (references: CodeReferenceData[]) => void;
};

/**
 * CodeReference component - displays a collapsible code snippet with file path
 * Similar to VS Code Copilot's file reference display
 * Can also show diff information when provided
 */
const CodeReference = ({
  filePath,
  code,
  language,
  startLine,
  endLine,
  description,
  isCollapsed: initialCollapsed = true,
  onFileClick,
  // Diff integration props
  diffContent,
  linesAdded,
  linesRemoved,
  onAccept,
  onReject,
  showDiffActions = true,
}: CodeReferenceProps) => {
  const [isCollapsed, setIsCollapsed] = useState(initialCollapsed);
  const [viewMode, setViewMode] = useState(diffContent ? "diff" : "code"); // 'code' or 'diff'

  // Detect language from file extension if not provided
  const detectLanguage = (path: string) => {
    const ext = path?.split(".").pop()?.toLowerCase();
    const langMap: Record<string, string> = {
      js: "javascript",
      jsx: "jsx",
      ts: "typescript",
      tsx: "tsx",
      py: "python",
      rb: "ruby",
      java: "java",
      swift: "swift",
      kt: "kotlin",
      go: "go",
      rs: "rust",
      c: "c",
      cpp: "cpp",
      cs: "csharp",
      php: "php",
      html: "html",
      css: "css",
      scss: "scss",
      json: "json",
      yaml: "yaml",
      yml: "yaml",
      md: "markdown",
      sql: "sql",
      sh: "bash",
      bash: "bash",
      zsh: "bash",
    };
    if (!ext) {
      return "text";
    }

    return langMap[ext] || "text";
  };

  const displayLanguage = language || detectLanguage(filePath);
  const isMarkdownLike =
    displayLanguage === "markdown" ||
    displayLanguage === "md" ||
    displayLanguage === "text";
  const shouldShowLineNumbers = !isMarkdownLike;
  const hasDiff = !!diffContent;
  const hasCode = !!code;
  const normalizedLinesAdded = linesAdded ?? 0;
  const normalizedLinesRemoved = linesRemoved ?? 0;

  // When there's a diff, clicking the file path opens the diff tab
  // Otherwise, it opens the regular file
  const handleFileClick = () => {
    if (hasDiff) {
      // Open diff tab for files with changes
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath,
        diffContent,
        linesAdded: normalizedLinesAdded,
        linesRemoved: normalizedLinesRemoved,
        originalContent: code,
        onAccept,
        onReject,
      });
    } else if (onFileClick) {
      onFileClick(filePath, startLine);
    }
  };

  const handleAccept = () => {
    if (onAccept) {
      onAccept({
        linesAdded: normalizedLinesAdded,
        linesRemoved: normalizedLinesRemoved,
        filePath,
        diffContent,
      });
    }
    // Close the diff tab after accepting
    eventBus.emit(
      Events.CLOSE_DIFF_TAB,
      createAcceptCloseDiffPayload(
        {
          filePath,
          newContent: typeof code === "string" ? code : "",
        },
        () => {},
      ),
    );
  };

  const handleReject = () => {
    if (onReject) {
      onReject({ filePath });
    }
    // Close the diff tab after rejecting
    eventBus.emit(
      Events.CLOSE_DIFF_TAB,
      createUndoCloseDiffPayload(
        {
          filePath,
          oldContent: typeof code === "string" ? code : "",
          fileExisted: true,
        },
        () => {},
      ),
    );
  };

  // Open diff in a separate tab (DiffViewer)
  const handleOpenDiffTab = (e: { stopPropagation: () => void; }) => {
    e.stopPropagation();
    eventBus.emit(Events.OPEN_DIFF_TAB, {
      filePath,
      diffContent,
      linesAdded: normalizedLinesAdded,
      linesRemoved: normalizedLinesRemoved,
      originalContent: code,
      onAccept,
      onReject,
    });
  };

  const lineRange =
    startLine && endLine
      ? startLine === endLine
        ? `L${startLine}`
        : `L${startLine}-${endLine}`
      : null;

  // Render diff content with syntax highlighting for added/removed lines
  const renderDiffContent = () => {
    if (!diffContent) return null;

    return (
      <div className="code-reference-diff">
        {diffContent.split("\n").map((line, index) => {
          let lineClass = "diff-line";
          if (line.startsWith("+") && !line.startsWith("+++")) {
            lineClass += " added";
          } else if (line.startsWith("-") && !line.startsWith("---")) {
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
    );
  };

  return (
    <div className={`code-reference ${hasDiff ? "has-diff" : ""}`}>
      <div
        className="code-reference-header"
        onClick={() => setIsCollapsed(!isCollapsed)}
      >
        <div className="code-reference-file-info">
          <span className="code-reference-icon">{isCollapsed ? "▶" : "▼"}</span>
          <span
            className="code-reference-path"
            onClick={(e) => {
              e.stopPropagation();
              handleFileClick();
            }}
            title={hasDiff ? `Open diff for ${filePath}` : `Open ${filePath}`}
          >
            {filePath}
            {/* Show diff stats inline with file path when there's a diff */}
            {hasDiff && (
              <span className="code-reference-inline-stats">
                {normalizedLinesAdded > 0 && (
                  <span className="lines-added">+{normalizedLinesAdded}</span>
                )}
                {normalizedLinesRemoved > 0 && (
                  <span className="lines-removed">-{normalizedLinesRemoved}</span>
                )}
              </span>
            )}
          </span>
          {lineRange && (
            <span className="code-reference-lines">#{lineRange}</span>
          )}
        </div>
        <div className="code-reference-header-right">
          {/* Open in diff tab button */}
          {hasDiff && (
            <button
              className="open-diff-tab-btn"
              onClick={handleOpenDiffTab}
              title="Open in diff viewer"
            >
              ⧉
            </button>
          )}
          <span className="code-reference-language">{displayLanguage}</span>
        </div>
      </div>

      {description && (
        <div className="code-reference-description">{description}</div>
      )}

      {/* View mode toggle when both code and diff are available */}
      {!isCollapsed && hasCode && hasDiff && (
        <div className="code-reference-view-toggle">
          <button
            className={`toggle-btn ${viewMode === "code" ? "active" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              setViewMode("code");
            }}
          >
            📄 Original
          </button>
          <button
            className={`toggle-btn ${viewMode === "diff" ? "active" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              setViewMode("diff");
            }}
          >
            📝 Changes
          </button>
        </div>
      )}

      {!isCollapsed && (
        <div className="code-reference-content">
          {/* Show code view */}
          {(viewMode === "code" || !hasDiff) && hasCode && (
            <LazySyntaxHighlighter
              language={displayLanguage}
              sourceFilePath={filePath}
              showLineNumbers={shouldShowLineNumbers}
              wrapLongLines={isMarkdownLike}
              startingLineNumber={startLine || 1}
              customStyle={{
                margin: 0,
                borderRadius: hasDiff ? "0" : "0 0 6px 6px",
                fontSize: "13px",
                width: "100%",
              }}
            >
              {code.trim()}
            </LazySyntaxHighlighter>
          )}

          {/* Show diff view */}
          {(viewMode === "diff" || !hasCode) && hasDiff && renderDiffContent()}
        </div>
      )}

      {/* Diff actions */}
      {!isCollapsed && hasDiff && showDiffActions && (onAccept || onReject) && (
        <div className="code-reference-actions">
          {onAccept && (
            <button className="accept-btn" onClick={handleAccept}>
              ✓ Accept
            </button>
          )}
          {onReject && (
            <button className="reject-btn" onClick={handleReject}>
              ✗ Discard
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * CodeReferenceGroup - displays multiple code references with optional diff support
 */
export const CodeReferenceGroup = ({
  references,
  title,
  onFileClick,
  onAcceptAll,
  onRejectAll,
}: CodeReferenceGroupProps) => {
  if (!references || references.length === 0) return null;

  // Calculate totals for diff stats
  const hasDiffs = references.some((ref) => ref.diffContent);
  const totalAdded = references.reduce(
    (sum, ref) => sum + (ref.linesAdded || 0),
    0
  );
  const totalRemoved = references.reduce(
    (sum, ref) => sum + (ref.linesRemoved || 0),
    0
  );

  return (
    <div className="code-reference-group">
      <div className="code-reference-group-header">
        {title && <div className="code-reference-group-title">{title}</div>}
        {hasDiffs && (
          <div className="code-reference-group-stats">
            <span className="files-count">
              {references.length} {references.length === 1 ? "file" : "files"}
            </span>
            {totalAdded > 0 && (
              <span className="lines-added">+{totalAdded}</span>
            )}
            {totalRemoved > 0 && (
              <span className="lines-removed">-{totalRemoved}</span>
            )}
          </div>
        )}
      </div>

      {references.map((ref, index) => (
        <CodeReference
          key={`${ref.filePath}-${index}`}
          filePath={ref.filePath}
          code={ref.code}
          language={ref.language}
          startLine={ref.startLine}
          endLine={ref.endLine}
          description={ref.description}
          isCollapsed={index > 0} // First one expanded, rest collapsed
          onFileClick={onFileClick}
          // Diff props
          diffContent={ref.diffContent}
          linesAdded={ref.linesAdded}
          linesRemoved={ref.linesRemoved}
          onAccept={ref.onAccept}
          onReject={ref.onReject}
          showDiffActions={ref.showDiffActions !== false}
        />
      ))}

      {/* Group actions for diffs */}
      {hasDiffs && (onAcceptAll || onRejectAll) && (
        <div className="code-reference-group-actions">
          {onAcceptAll && (
            <button
              className="accept-all-btn"
              onClick={() => onAcceptAll(references)}
            >
              ✓ Accept All Changes
            </button>
          )}
          {onRejectAll && (
            <button
              className="reject-all-btn"
              onClick={() => onRejectAll(references)}
            >
              ✗ Discard All Changes
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default CodeReference;
