import React, { useState } from "react";
import { CheckMark, CircleOutline } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/ToolStatus.css";

/**
 * VS Code-style tool execution status indicator
 * Shows "✓ Reading file.js", "✓ Edited file.js", etc.
 */
const ToolStatus = ({ toolName, args, isExecuting = true, result }) => {
  const getStatusMessage = () => {
    const fileName = args?.filePath || args?.path || args?.dirPath || "";
    const baseName = fileName.split("/").pop();

    switch (toolName) {
      case "readFile":
      case "read_file":
        return { action: "Read", file: baseName, detail: "" };
      case "writeFile":
      case "create_file": {
        const createdLines = result?.linesAdded
          ? `+${result.linesAdded} -0`
          : "";
        return { action: "Created", file: baseName, detail: createdLines };
      }
      case "editFile":
      case "replace_string_in_file": {
        const linesChanged =
          result?.linesAdded !== undefined || result?.linesRemoved !== undefined
            ? `+${result.linesAdded || 0} -${result.linesRemoved || 0}`
            : "";
        return { action: "Edited", file: baseName, detail: linesChanged };
      }
      case "deleteFile":
        return { action: "Deleted", file: baseName, detail: "" };
      case "renameFile":
        return { action: "Renamed", file: baseName, detail: "" };
      case "listDirectory":
      case "list_dir":
        return { action: "Listed", file: baseName || "directory", detail: "" };
      case "createDirectory":
      case "create_directory":
        return {
          action: "Created directory",
          file: baseName || "directory",
          detail: "",
        };
      case "searchFiles":
      case "grep_search":
      case "semantic_search":
        return {
          action: "Searched for text in",
          file: args?.includePattern || "files",
          detail: "",
        };
      case "grepSearch":
        return {
          action: "Searched for text",
          file: args?.searchText || "text",
          detail: "",
        };
      case "regexSearch":
        return {
          action: "Searched for pattern",
          file: args?.pattern || "pattern",
          detail: "",
        };
      case "getSymbols":
        return { action: "Analyzed", file: baseName, detail: "" };
      case "getWorkspaceInfo":
        return { action: "Analyzed", file: "workspace", detail: "" };
      case "runTerminalCommand":
      case "run_in_terminal":
        return {
          action: "Ran command",
          file: args?.command || "command",
          detail: "",
        };
      case "applyDiff":
        return { action: "Applied diff to", file: baseName, detail: "" };
      default:
        return { action: "Executed", file: toolName, detail: "" };
    }
  };

  const status = getStatusMessage();

  return (
    <div className={`tool-status ${isExecuting ? "executing" : "completed"}`}>
      <span className="tool-checkmark">
        {isExecuting ? (
          <CircleOutline width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
        ) : (
          <CheckMark width={ICON_SIZE.compact} height={ICON_SIZE.compact} />
        )}
      </span>
      <span className="tool-description">
        {status.action}{" "}
        {status.file && <span className="tool-file-name">{status.file}</span>}
        {status.detail && <span className="tool-detail">{status.detail}</span>}
      </span>
    </div>
  );
};

/**
 * Component to show multiple tool executions in sequence with collapsible sections
 */
export const ToolStatusGroup = ({ tools }) => {
  const [isExpanded, setIsExpanded] = useState(true);

  if (!tools || tools.length === 0) return null;

  const completedTools = tools.filter((t) => !t.isExecuting);
  const summary =
    completedTools.length > 0
      ? `${completedTools.length} ${
          completedTools.length === 1 ? "action" : "actions"
        } completed`
      : "Processing...";

  return (
    <div className="tool-status-group">
      <div
        className="tool-status-header"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <span className="tool-status-toggle">{isExpanded ? "▼" : "▶"}</span>
        <span className="tool-status-summary">{summary}</span>
      </div>
      {isExpanded && (
        <div className="tool-status-list">
          {tools.map((tool, index) => (
            <ToolStatus
              key={index}
              toolName={tool.name}
              args={tool.args}
              isExecuting={tool.isExecuting}
              result={tool.result}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default ToolStatus;
