import React, { useState, useEffect, useRef } from "react";
import { Controlled as CodeMirror } from "react-codemirror2";
import Select from "react-select";

import Button, { IconButton } from "../components/Button";
import RateLimitMessage from "./RateLimitMessage";
import Alert from "../components/Alert";

import { PullRequest } from "../components/icons";

import "../styles/CodeEditor.css";
import "codemirror/lib/codemirror.css";

import "codemirror/mode/python/python";
import "codemirror/mode/javascript/javascript";
import "codemirror/mode/clike/clike";

// CodeMirror addons for enhanced editing
import "codemirror/addon/edit/matchbrackets";
import "codemirror/addon/edit/closebrackets";
import "codemirror/addon/selection/active-line";

const LANGUAGES = [
  { label: "Python", value: "python", compilerId: 116 },
  { label: "JavaScript", value: "javascript", compilerId: 112 },
  { label: "Node.js", value: "javascript", compilerId: 56 },
  { label: "Java", value: "clike", compilerId: 10 },
  { label: "Ruby", value: "ruby", compilerId: 17 },
  { label: "PHP", value: "php", compilerId: 29 },
  { label: "C++", value: "clike", compilerId: 1 },
  { label: "C", value: "clike", compilerId: 11 },
  { label: "R", value: "r", compilerId: 117 },
  { label: "Bash", value: "shell", compilerId: 28 },
  { label: "C#", value: "clike", compilerId: 86 },
  { label: "Objective-C", value: "clike", compilerId: 43 },
  { label: "Go", value: "go", compilerId: 114 },
  { label: "Perl", value: "perl", compilerId: 54 },
  { label: "Scala", value: "clike", compilerId: 39 },
  { label: "Haskell", value: "haskell", compilerId: 21 },
  { label: "Kotlin", value: "clike", compilerId: 47 },
  { label: "Rust", value: "rust", compilerId: 93 },
  { label: "SQL", value: "sql", compilerId: 52 },
  { label: "Swift", value: "swift", compilerId: 85 },
];

const CodeEditor = ({
  language,
  code,
  onChange,
  onSelectLanguage,
  isRateLimited,
  diffs,
  onResolveAllDiffs,
  waitingForDiffResolution,
  onCloseDiffAlert,
  onResolveDiff,
  onSuggestChanges,
  currentFile,
  onSaveFile,
  onCursorMove,
}) => {
  const [alertMessage, setAlertMessage] = useState("");
  const codeMirrorRef = useRef(null);
  const [gitChanges, setGitChanges] = useState({});
  const [cursorPosition, setCursorPosition] = useState({ line: 1, col: 1 });
  const [selectionInfo, setSelectionInfo] = useState({ chars: 0, lines: 0 });
  const [totalLines, setTotalLines] = useState(0);

  /* Utilities */
  // ... (all utility functions should be converted to use the useRef and useState hooks where necessary)

  const createWidget = (insertLineNum, isAboveLine, onClickUseMe) => {
    let widget = document.createElement("div");
    widget.className = isAboveLine
      ? "useMeHeader oldCodeHeader"
      : "useMeHeader newCodeHeader";

    let useMeButton = document.createElement("div");
    useMeButton.className = isAboveLine
      ? "useMeButton oldCodeButton"
      : "useMeButton newCodeButton";
    useMeButton.innerHTML = "Use me";
    useMeButton.onclick = onClickUseMe;

    let label = document.createElement("span");
    label.className = "useMeLabel";
    label.innerHTML = isAboveLine ? "your code" : "fixed code";

    widget.appendChild(useMeButton);
    widget.appendChild(label);

    return codeMirrorRef.current.addLineWidget(insertLineNum, widget, {
      above: isAboveLine,
    });
  };

  const addDiffWidgets = (diff, onResolveDiff) => {
    const { oldLines, newLines, mergeLine } = diff;

    const oldCodeStart = oldLines.at(0);
    const newCodeEnd = newLines.at(-1);

    const onUseOldCode = () => {
      let linesToDelete = newLines;
      linesToDelete.push(mergeLine);

      onResolveDiff(diff, linesToDelete, oldCodeStart);
    };
    const onUseNewCode = () => {
      let linesToDelete = oldLines;
      linesToDelete.push(mergeLine);

      onResolveDiff(diff, linesToDelete, newCodeEnd);
    };

    const oldCodeWidgetInsertLine =
      oldLines.length === 0 ? mergeLine : oldCodeStart;
    const newCodeWidgetInsertLine =
      newLines.length === 0 ? mergeLine : newCodeEnd;

    diff.oldCodeWidget = createWidget(
      oldCodeWidgetInsertLine,
      true,
      onUseOldCode
    );
    diff.newCodeWidget = createWidget(
      newCodeWidgetInsertLine,
      false,
      onUseNewCode
    );
  };

  const deleteDiffWidgets = (diff) => {
    diff.oldCodeWidget?.clear();
    diff.newCodeWidget?.clear();
  };

  const addLineHighlights = (diff) => {
    const { oldLines, newLines, mergeLine } = diff;

    oldLines.forEach((lineNum, index) => {
      let className = index === 0 ? "firstOldLine" : "oldLine";
      codeMirrorRef.current.addLineClass(lineNum, "wrap", className);
    });
    newLines.forEach((lineNum, index) => {
      let className = index === newLines.length - 1 ? "lastNewLine" : "newLine";
      codeMirrorRef.current.addLineClass(lineNum, "wrap", className);
    });

    if (mergeLine !== -1) {
      let className = "mergeLine";
      if (oldLines.length === 0 && newLines.length === 0) {
        className += " both";
      } else if (oldLines.length === 0) {
        className += " first";
      } else if (newLines.length === 0) {
        className += " last";
      }

      codeMirrorRef.current.addLineClass(mergeLine, "wrap", className);
    }
  };

  const deleteLineHighlights = (diff) => {
    const { oldLines, newLines, mergeLine } = diff;

    oldLines.forEach((oldLine, index) => {
      codeMirrorRef.current.removeLineClass(oldLine, "wrap", "oldLine");
      codeMirrorRef.current.removeLineClass(oldLine, "wrap", "firstOldLine");
    });
    newLines.forEach((newLine, index) => {
      codeMirrorRef.current.removeLineClass(newLine, "wrap", "newLine");
      codeMirrorRef.current.removeLineClass(newLine, "wrap", "lastNewLine");
    });

    if (mergeLine !== -1) {
      let className = "mergeLine";
      if (oldLines.length === 0 && newLines.length === 0) {
        className += " both";
      } else if (oldLines.length === 0) {
        className += " first";
      } else if (newLines.length === 0) {
        className += " last";
      }

      codeMirrorRef.current.removeLineClass(mergeLine, "wrap", className);
    }
  };

  const addDiffsToEditor = (diffs, onResolveDiff) => {
    diffs.forEach((diff, index) => {
      addLineHighlights(diff);
      addDiffWidgets(diff, onResolveDiff);
    });
  };

  const deleteDiffsFromEditor = (diffs) => {
    diffs.forEach((diff, index) => {
      deleteLineHighlights(diff);
      deleteDiffWidgets(diff);
    });
  };

  const renderPaywall = () => {
    if (isRateLimited) {
      return <RateLimitMessage className="debugPaywall" />;
    }
  };

  /* Event Handlers */

  const onFocus = () => {
    codeMirrorRef.current.focus();
  };

  const onCursorActivity = (editor) => {
    const cursor = editor.getCursor();
    const selection = editor.getSelection();
    const doc = editor.getDoc();

    const position = {
      line: cursor.line + 1,
      col: cursor.ch + 1,
    };

    // Calculate start and end lines
    let startLine = cursor.line + 1;
    let endLine = cursor.line + 1;

    if (editor.somethingSelected()) {
      const sel = editor.listSelections()[0]; // Get primary selection
      // CodeMirror lines are 0-indexed, we want 1-indexed
      startLine = Math.min(sel.anchor.line, sel.head.line) + 1;
      endLine = Math.max(sel.anchor.line, sel.head.line) + 1;
    }

    setCursorPosition(position);

    if (selection) {
      const lines = selection.split("\n").length;
      setSelectionInfo({
        chars: selection.length,
        lines: lines,
      });
    } else {
      setSelectionInfo({ chars: 0, lines: 0 });
    }

    setTotalLines(doc.lineCount());

    // Notify parent component about cursor movement
    if (onCursorMove) {
      onCursorMove({
        ...position,
        startLine,
        endLine,
      });
    }
  };

  // Add git change markers to gutter
  const addGitChangeMarkers = () => {
    if (!codeMirrorRef.current || !currentFile) return;

    // Clear existing markers
    codeMirrorRef.current.clearGutter("git-changes");

    // Add markers for changed, added, or deleted lines
    Object.entries(gitChanges).forEach(([lineNum, changeType]) => {
      const marker = document.createElement("div");
      marker.className = `git-change-marker git-${changeType}`;
      codeMirrorRef.current.setGutterMarker(
        parseInt(lineNum),
        "git-changes",
        marker
      );
    });
  };

  // Simulate git changes detection (you'll want to integrate with actual git)
  const detectGitChanges = () => {
    // This is a placeholder - integrate with your git system
    // For now, just return empty object
    return {};
  };

  /* Lifecycle Methods */
  useEffect(() => {
    deleteDiffsFromEditor(diffs);
    addDiffsToEditor(diffs, onResolveDiff);
  }, [diffs, onResolveDiff]);

  useEffect(() => {
    if (currentFile) {
      const changes = detectGitChanges();
      setGitChanges(changes);
    }
  }, [currentFile]);

  useEffect(() => {
    addGitChangeMarkers();
  }, [gitChanges]);

  // If current file is an image, show image viewer
  if (currentFile?.type === "image") {
    return (
      <div className="file-viewer">
        <div className="image-viewer">
          <img
            src={currentFile.content || currentFile.path}
            alt={currentFile.name}
            style={{
              maxWidth: "100%",
              maxHeight: "100%",
              objectFit: "contain",
            }}
          />
          <div className="image-info">
            <p>{currentFile.name}</p>
            <p>Image file</p>
          </div>
        </div>
      </div>
    );
  }

  // If video
  if (currentFile?.type === "video") {
    return (
      <div className="file-viewer">
        <div className="video-viewer">
          <video controls style={{ maxWidth: "100%", maxHeight: "100%" }}>
            <source src={currentFile.content || currentFile.path} />
            Your browser does not support video playback.
          </video>
        </div>
      </div>
    );
  }

  // If PDF
  if (currentFile?.type === "pdf") {
    return (
      <div className="file-viewer">
        <iframe
          src={currentFile.content || currentFile.path}
          style={{ width: "100%", height: "100%", border: "none" }}
          title={currentFile.name}
        />
      </div>
    );
  }

  return (
    <div className="codeEditorContainer">
      <div id="codeEditorContainerWithAlert">
        <div id="codeEditorSubContainer">
          <div className="codeEditorHeader">
            {currentFile && (
              <div className="current-file-info">
                <span className="file-path">{currentFile.path}</span>
                <button
                  className="save-button"
                  onClick={onSaveFile}
                  title="Save File (Ctrl+S)"
                >
                  💾 Save
                </button>
              </div>
            )}
            <Select
              classNamePrefix="languageDropdown"
              isClearable={false}
              options={LANGUAGES}
              onChange={onSelectLanguage}
              defaultValue={language}
              styles={{
                control: (provided, state) => ({
                  ...provided,
                  boxShadow: "none",
                  cursor: "pointer",
                  borderRadius: "5px !important",
                }),
                menu: (provided, state) => ({
                  ...provided,
                  backgroundColor: "#202030",
                }),
                option: (provided, state) => ({
                  ...provided,
                  fontFamily:
                    "'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace",
                  fontSize: "16px",
                  fontWeight: "500",
                  backgroundColor: state.isFocused ? "#279AF1" : "transparent",
                  cursor: "pointer",
                }),
              }}
            />
            {diffs.length != 0 ? (
              <div id="diffOptions">
                <Button
                  isPrimary
                  id="acceptAllButton"
                  onClick={onResolveAllDiffs}
                >
                  Accept All
                </Button>
                <Button
                  isPrimary
                  id="rejectAllButton"
                  onClick={() => onResolveAllDiffs(false)}
                >
                  Reject All
                </Button>
              </div>
            ) : null}
            <div>
              <IconButton
                id="runButton"
                onClick={() => {
                  onSuggestChanges("fix bug and optimise the code");
                }}
              >
                <PullRequest className="svg-color-stroke-primary" />
              </IconButton>
            </div>
          </div>
          <div
            id={
              !isRateLimited
                ? "codeMirrorContainer"
                : "rateLimitedCodeMirrorContainer"
            }
            onClick={onFocus}
          >
            {renderPaywall()}
            <CodeMirror
              className={`codeEditor ${isRateLimited ? "blocked" : ""}`}
              value={Array.isArray(code) ? code.join("\n") : code || ""}
              options={{
                mode: language.value,
                theme: "dracula",
                lineNumbers: true,
                styleActiveLine: true,
                matchBrackets: true,
                autoCloseBrackets: true,
                gutters: ["CodeMirror-linenumbers", "git-changes"],
              }}
              onBeforeChange={onChange}
              onChange={onChange}
              onCursorActivity={onCursorActivity}
              editorDidMount={(editor) => {
                codeMirrorRef.current = editor;
                onCursorActivity(editor);
              }}
            />
          </div>
        </div>

        {alertMessage === "" ? null : (
          <Alert onClose={() => setAlertMessage("")}>{alertMessage}</Alert>
        )}
        {waitingForDiffResolution ? (
          <Alert onClose={onCloseDiffAlert}>
            Please resolve all changes before debugging.
          </Alert>
        ) : null}
      </div>

      <div className="editor-status-bar">
        <div className="status-bar-left">
          <span className="status-item">
            Ln {cursorPosition.line}, Col {cursorPosition.col}
          </span>
          {selectionInfo.chars > 0 && (
            <span className="status-item">
              ({selectionInfo.chars}{" "}
              {selectionInfo.chars === 1 ? "char" : "chars"},{" "}
              {selectionInfo.lines}{" "}
              {selectionInfo.lines === 1 ? "line" : "lines"} selected)
            </span>
          )}
        </div>
        <div className="status-bar-right">
          <span className="status-item">{totalLines} lines</span>
          <span className="status-item">{language.label}</span>
          <span className="status-item">UTF-8</span>
          <span className="status-item">Spaces: 2</span>
        </div>
      </div>
    </div>
  );
};

export default CodeEditor;
