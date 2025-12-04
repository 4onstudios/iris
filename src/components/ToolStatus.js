import React from "react";
import "../styles/ToolStatus.css";

/**
 * VS Code-style tool execution status indicator
 * Shows "Reading file.js", "Updating file.js", etc.
 */
const ToolStatus = ({ toolName, args, isExecuting = true }) => {
  const getStatusMessage = () => {
    const fileName = args?.filePath || args?.path || args?.dirPath || "";
    const baseName = fileName.split("/").pop();

    switch (toolName) {
      case "readFile":
        return { icon: "📖", action: "Reading", file: baseName };
      case "writeFile":
        return { icon: "✏️", action: "Creating", file: baseName };
      case "editFile":
        return { icon: "📝", action: "Updating", file: baseName };
      case "deleteFile":
        return { icon: "🗑️", action: "Deleting", file: baseName };
      case "renameFile":
        return { icon: "📛", action: "Renaming", file: baseName };
      case "listDirectory":
        return { icon: "📂", action: "Listing", file: baseName || "directory" };
      case "createDirectory":
        return {
          icon: "📁",
          action: "Creating",
          file: baseName || "directory",
        };
      case "searchFiles":
        return {
          icon: "🔍",
          action: "Searching",
          file: args?.pattern || "files",
        };
      case "grepSearch":
        return {
          icon: "🔎",
          action: "Searching",
          file: args?.searchText || "text",
        };
      case "regexSearch":
        return {
          icon: "🔍",
          action: "Searching",
          file: args?.pattern || "pattern",
        };
      case "getSymbols":
        return { icon: "🔣", action: "Analyzing", file: baseName };
      case "getWorkspaceInfo":
        return { icon: "📊", action: "Analyzing", file: "workspace" };
      case "runTerminalCommand":
        return {
          icon: "⚡",
          action: "Running",
          file: args?.command || "command",
        };
      case "applyDiff":
        return { icon: "🔀", action: "Applying", file: "diff" };
      default:
        return { icon: "⚙️", action: "Executing", file: toolName };
    }
  };

  const status = getStatusMessage();

  return (
    <div className={`tool-status ${isExecuting ? "executing" : "completed"}`}>
      <span className="tool-icon">{status.icon}</span>
      <span className="tool-action">{status.action}</span>
      <span className="tool-file">{status.file}</span>
      {isExecuting && (
        <span className="tool-spinner">
          <span className="dot"></span>
          <span className="dot"></span>
          <span className="dot"></span>
        </span>
      )}
    </div>
  );
};

/**
 * Component to show multiple tool executions in sequence
 */
export const ToolStatusGroup = ({ tools }) => {
  if (!tools || tools.length === 0) return null;

  return (
    <div className="tool-status-group">
      {tools.map((tool, index) => (
        <ToolStatus
          key={index}
          toolName={tool.name}
          args={tool.args}
          isExecuting={tool.isExecuting}
        />
      ))}
    </div>
  );
};

export default ToolStatus;
