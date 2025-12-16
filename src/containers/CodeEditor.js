import React, { useState, useEffect, useRef } from "react";
import { Controlled as CodeMirror } from "react-codemirror2";

import Button, { IconButton } from "../components/Button";
import RateLimitMessage from "./RateLimitMessage";
import Alert from "../components/Alert";

import { PullRequest } from "../components/icons";

import "../styles/CodeEditor.css";
import "codemirror/lib/codemirror.css";

import "codemirror/mode/python/python";
import "codemirror/mode/javascript/javascript";
import "codemirror/mode/clike/clike";
import "codemirror/mode/ruby/ruby";
import "codemirror/mode/php/php";
import "codemirror/mode/r/r";
import "codemirror/mode/shell/shell";
import "codemirror/mode/go/go";
import "codemirror/mode/perl/perl";
import "codemirror/mode/haskell/haskell";
import "codemirror/mode/rust/rust";
import "codemirror/mode/sql/sql";
import "codemirror/mode/swift/swift";
import "codemirror/mode/xml/xml";
import "codemirror/mode/css/css";
import "codemirror/mode/htmlmixed/htmlmixed";
import "codemirror/mode/markdown/markdown";
import "codemirror/mode/yaml/yaml";
import "codemirror/mode/dockerfile/dockerfile";
import "codemirror/mode/toml/toml";

// CodeMirror addons for enhanced editing
import "codemirror/addon/edit/matchbrackets";
import "codemirror/addon/edit/closebrackets";
import "codemirror/addon/edit/closetag";
import "codemirror/addon/edit/matchtags";
import "codemirror/addon/selection/active-line";

// Code folding
import "codemirror/addon/fold/foldcode";
import "codemirror/addon/fold/foldgutter";
import "codemirror/addon/fold/brace-fold";
import "codemirror/addon/fold/xml-fold";
import "codemirror/addon/fold/indent-fold";
import "codemirror/addon/fold/markdown-fold";
import "codemirror/addon/fold/comment-fold";
import "codemirror/addon/fold/foldgutter.css";

// Search and replace
import "codemirror/addon/search/search";
import "codemirror/addon/search/searchcursor";
import "codemirror/addon/search/jump-to-line";
import "codemirror/addon/dialog/dialog";
import "codemirror/addon/dialog/dialog.css";

// Autocomplete/hints
import "codemirror/addon/hint/show-hint";
import "codemirror/addon/hint/show-hint.css";
import "codemirror/addon/hint/javascript-hint";
import "codemirror/addon/hint/anyword-hint";
import "codemirror/addon/hint/css-hint";
import "codemirror/addon/hint/html-hint";
import "codemirror/addon/hint/sql-hint";
import "codemirror/addon/hint/xml-hint";

// Linting
import "codemirror/addon/lint/lint";
import "codemirror/addon/lint/lint.css";
import "codemirror/addon/lint/javascript-lint";

// Comments
import "codemirror/addon/comment/comment";
import "codemirror/addon/comment/continuecomment";

// Multiple cursors and selections
import "codemirror/keymap/sublime";

// Display addons
import "codemirror/addon/display/autorefresh";
import "codemirror/addon/display/placeholder";
import "codemirror/addon/display/rulers";
import "codemirror/addon/display/panel";

// Trailing spaces
import "codemirror/addon/edit/trailingspace";

// Scroll addons
import "codemirror/addon/scroll/annotatescrollbar";
import "codemirror/addon/scroll/simplescrollbars";
import "codemirror/addon/scroll/simplescrollbars.css";

// Multiple selections
import "codemirror/addon/selection/mark-selection";
import "codemirror/addon/selection/selection-pointer";

// Wrap
import "codemirror/addon/wrap/hardwrap";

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
  const [showTrailingSpaces, setShowTrailingSpaces] = useState(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [foldGutterEnabled, setFoldGutterEnabled] = useState(true);
  const [showLanguageDropdown, setShowLanguageDropdown] = useState(false);
  const [showRuler, setShowRuler] = useState(false);
  const languageDropdownRef = useRef(null);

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

  // Handle language selection from status bar
  const handleLanguageSelect = (lang) => {
    onSelectLanguage(lang);
    setShowLanguageDropdown(false);
  };

  // Add indentation guides programmatically
  const addIndentationGuides = () => {
    if (!codeMirrorRef.current) return;

    const cm = codeMirrorRef.current;
    const charWidth = cm.defaultCharWidth();
    const lineHeight = cm.defaultTextHeight();

    // Remove existing guides
    const existingGuides = document.querySelectorAll(".indent-guide");
    existingGuides.forEach((guide) => guide.remove());

    const lineCount = cm.lineCount();
    const indentColumns = new Map(); // Track continuous indent columns

    // First pass: identify all indent levels and their ranges
    for (let i = 0; i < lineCount; i++) {
      const line = cm.getLine(i);
      if (!line) continue;

      const leadingSpaces = line.match(/^(\s*)/)[0].length;

      // Track each indent level
      for (let indent = 2; indent <= leadingSpaces; indent += 2) {
        if (!indentColumns.has(indent)) {
          indentColumns.set(indent, []);
        }
        indentColumns.get(indent).push(i);
      }
    }

    // Second pass: create continuous guide lines
    indentColumns.forEach((lines, indent) => {
      if (lines.length === 0) return;

      // Group consecutive lines
      const groups = [];
      let currentGroup = [lines[0]];

      for (let i = 1; i < lines.length; i++) {
        if (lines[i] === lines[i - 1] + 1) {
          currentGroup.push(lines[i]);
        } else {
          groups.push(currentGroup);
          currentGroup = [lines[i]];
        }
      }
      groups.push(currentGroup);

      // Create a guide for each continuous group
      groups.forEach((group) => {
        const startLine = group[0];
        const endLine = group[group.length - 1];

        const startCoords = cm.charCoords({ line: startLine, ch: 0 }, "local");
        const endCoords = cm.charCoords({ line: endLine + 1, ch: 0 }, "local");

        const guide = document.createElement("div");
        guide.className = "indent-guide";
        guide.style.left = `${startCoords.left + indent * charWidth}px`;
        guide.style.top = `${startCoords.top}px`;
        guide.style.height = `${endCoords.top - startCoords.top}px`;

        const scrollerElement = cm.getScrollerElement();
        const linesElement = scrollerElement.querySelector(".CodeMirror-lines");
        if (linesElement) {
          linesElement.appendChild(guide);
        }
      });
    });
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        languageDropdownRef.current &&
        !languageDropdownRef.current.contains(event.target)
      ) {
        setShowLanguageDropdown(false);
      }
    };

    if (showLanguageDropdown) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showLanguageDropdown]);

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

  // Add indentation guides when code changes
  useEffect(() => {
    if (codeMirrorRef.current) {
      addIndentationGuides();
    }
  }, [code]);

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
                autoCloseTags: true,
                matchTags: { bothTags: true },
                gutters: foldGutterEnabled
                  ? [
                      "CodeMirror-linenumbers",
                      "CodeMirror-foldgutter",
                      "git-changes",
                    ]
                  : ["CodeMirror-linenumbers", "git-changes"],
                foldGutter: foldGutterEnabled,
                foldOptions: {
                  widget: "\u22ef",
                  minFoldSize: 2,
                },
                // Search
                search: true,
                // Autocomplete
                extraKeys: {
                  "Ctrl-Space": "autocomplete",
                  "Cmd-/": "toggleComment",
                  "Ctrl-/": "toggleComment",
                  "Alt-G": "jumpToLine",
                  "Cmd-D": "selectNextOccurrence",
                  "Ctrl-D": "selectNextOccurrence",
                  F3: "findNext",
                  "Shift-F3": "findPrev",
                  "Cmd-F": "find",
                  "Ctrl-F": "find",
                  "Cmd-H": "replace",
                  "Ctrl-H": "replace",
                  "Shift-Cmd-H": "replaceAll",
                  "Shift-Ctrl-H": "replaceAll",
                  "Cmd-G": "findNext",
                  "Shift-Cmd-G": "findPrev",
                  "Ctrl-G": "findNext",
                  "Shift-Ctrl-G": "findPrev",
                  "Alt-Cmd-F": "replace",
                  // Code folding shortcuts
                  "Cmd-Alt-[": "foldCode",
                  "Ctrl-Alt-[": "foldCode",
                  "Cmd-Alt-]": "unfoldCode",
                  "Ctrl-Alt-]": "unfoldCode",
                },
                // Hints
                hintOptions: {
                  completeSingle: false,
                  alignWithWord: true,
                  closeCharacters: /[\s()\[\]{};:>,]/,
                  closeOnUnfocus: true,
                },
                // Linting (when available)
                lint: true,
                // Display
                autoRefresh: true,
                scrollbarStyle: "simple",
                // Trailing spaces
                showTrailingSpace: showTrailingSpaces,
                // Line wrapping
                lineWrapping: wordWrap,
                // Multiple selections
                showCursorWhenSelecting: true,
                styleSelectedText: true,
                // Indentation
                indentUnit: 2,
                tabSize: 2,
                indentWithTabs: false,
                smartIndent: true,
                electricChars: true,
                // Rulers - subtle guide line
                rulers: showRuler ? [{ column: 80, lineStyle: "dashed" }] : [],
              }}
              onBeforeChange={onChange}
              onChange={onChange}
              onCursorActivity={onCursorActivity}
              editorDidMount={(editor) => {
                codeMirrorRef.current = editor;
                onCursorActivity(editor);

                // Add keyboard shortcut for formatting
                editor.setOption("extraKeys", {
                  ...editor.getOption("extraKeys"),
                  "Shift-Alt-F": function (cm) {
                    // Auto-indent all lines
                    const totalLines = cm.lineCount();
                    cm.operation(function () {
                      for (let i = 0; i < totalLines; i++) {
                        cm.indentLine(i);
                      }
                    });
                  },
                });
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
          <span
            className="status-item language-selector"
            onClick={() => setShowLanguageDropdown(!showLanguageDropdown)}
          >
            {language.label}
          </span>
          <span
            className="status-item ruler-toggle"
            onClick={() => setShowRuler(!showRuler)}
            title={showRuler ? "Hide Ruler" : "Show Ruler at Column 80"}
          >
            {showRuler ? "📏" : "📐"}
          </span>
          {showLanguageDropdown && (
            <div className="language-dropdown-menu" ref={languageDropdownRef}>
              <div className="language-dropdown-header">
                Select Language Mode
              </div>
              <div className="language-dropdown-list">
                {LANGUAGES.map((lang) => (
                  <div
                    key={lang.value}
                    className={`language-dropdown-item ${
                      language.value === lang.value ? "active" : ""
                    }`}
                    onClick={() => handleLanguageSelect(lang)}
                  >
                    <span className="language-name">{lang.label}</span>
                    {language.value === lang.value && (
                      <span className="language-checkmark">✓</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          <span className="status-item">UTF-8</span>
          <span className="status-item">Spaces: 2</span>
        </div>
      </div>
    </div>
  );
};

export default CodeEditor;
