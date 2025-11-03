import React, { useState, useRef, useEffect } from "react";
import { useObservability } from "../contexts/ObservabilityContext";
import "../styles/TerminalPanel.css";

const TerminalPanel = ({ isOpen, onClose, onToggle }) => {
  const [history, setHistory] = useState([]);
  const [currentInput, setCurrentInput] = useState("");
  const [commandHistory, setCommandHistory] = useState([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [currentDir, setCurrentDir] = useState("~/iris");
  const terminalEndRef = useRef(null);
  const inputRef = useRef(null);
  const { logs } = useObservability();

  useEffect(() => {
    // Add welcome message
    if (history.length === 0) {
      addOutput("Welcome to Iris Terminal", "system");
      addOutput("Type 'help' for available commands", "system");
    }
  }, []);

  useEffect(() => {
    // Auto-scroll to bottom
    if (terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [history]);

  useEffect(() => {
    // Focus input when terminal opens
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  const addOutput = (content, type = "output") => {
    setHistory((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        content,
        type, // 'command', 'output', 'error', 'system'
        timestamp: new Date(),
      },
    ]);
  };

  const executeCommand = (command) => {
    if (!command.trim()) return;

    // Add command to history
    addOutput(`${currentDir} $ ${command}`, "command");
    setCommandHistory((prev) => [...prev, command]);
    setHistoryIndex(-1);

    // Parse and execute command
    const [cmd, ...args] = command.trim().split(" ");

    switch (cmd.toLowerCase()) {
      case "help":
        addOutput("Available commands:", "output");
        addOutput("  clear    - Clear terminal", "output");
        addOutput("  help     - Show this help", "output");
        addOutput("  npm      - Run npm commands", "output");
        addOutput("  make     - Run make commands", "output");
        addOutput("  ls       - List files", "output");
        addOutput("  pwd      - Print working directory", "output");
        addOutput("  echo     - Echo text", "output");
        addOutput("  logs     - Show observability logs", "output");
        break;

      case "clear":
        setHistory([]);
        break;

      case "pwd":
        addOutput(currentDir, "output");
        break;

      case "ls":
        addOutput(
          "src/  public/  node_modules/  package.json  README.md",
          "output"
        );
        break;

      case "echo":
        addOutput(args.join(" "), "output");
        break;

      case "npm":
        if (args[0] === "start") {
          addOutput("Starting development server...", "output");
          addOutput("Compiled successfully!", "success");
          addOutput("Local: http://localhost:3000", "output");
        } else if (args[0] === "build") {
          addOutput("Creating optimized production build...", "output");
          addOutput("Build complete!", "success");
        } else if (args[0] === "test") {
          addOutput("Running tests...", "output");
          addOutput("All tests passed!", "success");
        } else {
          addOutput(`npm ${args.join(" ")}`, "output");
          addOutput("Command executed", "output");
        }
        break;

      case "make":
        if (args[0] === "build") {
          addOutput("npm i --legacy-peer-deps", "output");
          addOutput("Installing dependencies...", "output");
        } else if (args[0] === "run") {
          addOutput("npm run local", "output");
          addOutput("Starting local server...", "output");
        } else if (args[0] === "test") {
          addOutput("npm run test", "output");
          addOutput("Running tests...", "output");
        } else {
          addOutput(`Running make ${args[0]}...`, "output");
        }
        break;

      case "logs":
        if (logs && logs.length > 0) {
          logs.slice(-10).forEach((log) => {
            addOutput(
              `[${log.level}] ${log.message}`,
              log.level === "error" ? "error" : "output"
            );
          });
        } else {
          addOutput("No logs available", "output");
        }
        break;

      case "git":
        addOutput(`git ${args.join(" ")}`, "output");
        addOutput("Git command executed", "output");
        break;

      default:
        addOutput(`Command not found: ${cmd}`, "error");
        addOutput("Type 'help' for available commands", "system");
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      executeCommand(currentInput);
      setCurrentInput("");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (commandHistory.length > 0) {
        const newIndex =
          historyIndex === -1
            ? commandHistory.length - 1
            : Math.max(0, historyIndex - 1);
        setHistoryIndex(newIndex);
        setCurrentInput(commandHistory[newIndex]);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIndex !== -1) {
        const newIndex = historyIndex + 1;
        if (newIndex >= commandHistory.length) {
          setHistoryIndex(-1);
          setCurrentInput("");
        } else {
          setHistoryIndex(newIndex);
          setCurrentInput(commandHistory[newIndex]);
        }
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setHistory([]);
    } else if (e.key === "c" && e.ctrlKey) {
      e.preventDefault();
      addOutput("^C", "output");
      setCurrentInput("");
    }
  };

  const getOutputClass = (type) => {
    switch (type) {
      case "command":
        return "terminal-command";
      case "error":
        return "terminal-error";
      case "success":
        return "terminal-success";
      case "system":
        return "terminal-system";
      default:
        return "terminal-output";
    }
  };

  if (!isOpen) return null;

  return (
    <div className="terminal-panel">
      <div className="terminal-header">
        <div className="terminal-tabs">
          <div className="terminal-tab active">
            <span className="terminal-icon">$</span>
            <span className="terminal-tab-name">bash</span>
          </div>
        </div>
        <div className="terminal-controls">
          <button
            className="terminal-control-btn"
            title="Clear"
            onClick={() => setHistory([])}
          >
            ⟳
          </button>
          <button
            className="terminal-control-btn"
            title="Minimize"
            onClick={onToggle}
          >
            ‒
          </button>
          <button
            className="terminal-control-btn"
            title="Close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>
      </div>

      <div className="terminal-content">
        <div className="terminal-output">
          {history.map((entry) => (
            <div key={entry.id} className={getOutputClass(entry.type)}>
              {entry.content}
            </div>
          ))}
          <div ref={terminalEndRef} />
        </div>

        <div className="terminal-input-line">
          <span className="terminal-prompt">{currentDir} $</span>
          <input
            ref={inputRef}
            type="text"
            className="terminal-input"
            value={currentInput}
            onChange={(e) => setCurrentInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a command..."
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      </div>
    </div>
  );
};

export default TerminalPanel;
