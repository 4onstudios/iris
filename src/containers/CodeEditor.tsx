import React, { useState, useEffect, useRef } from "react";

// CodeMirror 6
import {
  EditorState,
  Compartment,
  RangeSet,
  Transaction,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  gutters,
  Decoration,
  DecorationSet,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  indentOnInput,
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  foldCode,
  unfoldCode,
  foldInside,
  foldNodeProp,
  codeFolding,
} from "@codemirror/language";
import {
  closeBrackets,
  closeBracketsKeymap,
  autocompletion,
  completionKeymap,
} from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { lintKeymap } from "@codemirror/lint";
import { tags as t } from "@lezer/highlight";

// Language modes
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { java } from "@codemirror/lang-java";
import { cpp } from "@codemirror/lang-cpp";
import { php } from "@codemirror/lang-php";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { json } from "@codemirror/lang-json";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";

import Button, { IconButton } from "../components/Button";
import RateLimitMessage from "./RateLimitMessage";
import Alert from "../components/Alert";
import { eventBus, Events } from "../library/eventBus";

import { PullRequest, CheckMark, BarChart } from "../components/icons";

import "../styles/CodeEditor.css";

// Animation duration for search highlight fade-out (must match CodeEditor.css --search-highlight-duration)
const SEARCH_HIGHLIGHT_DURATION =
  parseInt(
    getComputedStyle(document.documentElement)
      .getPropertyValue("--search-highlight-duration")
      .trim(),
  ) || 2000; // milliseconds (fallback in case CSS var is not available)

// Custom theme using CSS variables
const customTheme = EditorView.baseTheme({
  ".cm-gutters": {
    backgroundColor: "#2D2D30",
    color: "#858585",
    border: "none",
    borderRight: "1px solid #454545",
    fontSize: "var(--app-code-font-size)",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 8px",
    minWidth: "3ch",
    textAlign: "right",
    color: "#858585",
    fontSize: "var(--app-code-font-size)",
  },
  ".cm-lineNumbers .cm-gutterElement[style*='visibility: hidden']": {
    display: "none",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "#3E3E42",
  },
  "&": {
    backgroundColor: "var(--color-bg-primary)",
    color: "var(--color-text-primary)",
    height: "100%",
  },
  ".cm-content": {
    caretColor: "var(--color-text-primary)",
    fontFamily: "'Menlo', 'Monaco', 'Courier New', monospace",
    fontSize: "var(--app-code-font-size)",
    paddingBottom: "150px",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--color-text-primary)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    {
      backgroundColor: "rgba(86, 156, 214, 0.35)",
    },
  ".cm-activeLine": {
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
  ".cm-searchMatch": {
    backgroundColor: "rgba(255, 255, 0, 0.3)",
    outline: "1px solid rgba(255, 255, 0, 0.5)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "rgba(255, 165, 0, 0.5)",
  },
  ".cm-matchingBracket": {
    backgroundColor: "rgba(128, 128, 128, 0.3)",
    outline: "1px solid rgba(128, 128, 128, 0.5)",
  },
  ".cm-nonmatchingBracket": {
    backgroundColor: "rgba(255, 0, 0, 0.3)",
  },
  ".cm-scroller": {
    fontFamily: "'Menlo', 'Monaco', 'Courier New', monospace",
    fontSize: "var(--app-code-font-size)",
    lineHeight: "1.5",
    paddingBottom: "300px",
  },
});

// Custom syntax highlighting using CSS variables
const customHighlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: "var(--color-syntax-keyword)" },
  {
    tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName],
    color: "var(--color-syntax-variable)",
  },
  {
    tag: [t.function(t.variableName), t.labelName],
    color: "var(--color-syntax-function)",
  },
  {
    tag: [t.color, t.constant(t.name), t.standard(t.name)],
    color: "var(--color-syntax-variable)",
  },
  {
    tag: [t.definition(t.name), t.separator],
    color: "var(--color-syntax-variable)",
  },
  {
    tag: [
      t.typeName,
      t.className,
      t.number,
      t.changed,
      t.annotation,
      t.modifier,
      t.self,
      t.namespace,
    ],
    color: "var(--color-syntax-number)",
  },
  {
    tag: [
      t.operator,
      t.operatorKeyword,
      t.url,
      t.escape,
      t.regexp,
      t.link,
      t.special(t.string),
    ],
    color: "var(--color-syntax-operator)",
  },
  { tag: [t.meta, t.comment], color: "var(--color-syntax-comment)" },
  { tag: t.strong, fontWeight: "bold" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  {
    tag: t.link,
    color: "var(--color-syntax-keyword)",
    textDecoration: "underline",
  },
  { tag: t.heading, fontWeight: "bold", color: "var(--color-syntax-keyword)" },
  {
    tag: [t.atom, t.bool, t.special(t.variableName)],
    color: "var(--color-syntax-number)",
  },
  {
    tag: [t.processingInstruction, t.string, t.inserted],
    color: "var(--color-syntax-string)",
  },
  { tag: t.invalid, color: "var(--color-status-error)" },
  { tag: t.tagName, color: "var(--color-syntax-tag)" },
  { tag: t.attributeName, color: "var(--color-syntax-attribute)" },
]);

const htmlTags = [
  "div",
  "span",
  "p",
  "a",
  "img",
  "button",
  "input",
  "form",
  "label",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "table",
  "tr",
  "td",
  "th",
  "thead",
  "tbody",
  "footer",
  "header",
  "nav",
  "section",
  "article",
  "main",
  "aside",
  "video",
  "audio",
  "canvas",
  "svg",
  "script",
  "style",
  "strong",
  "i",
];

const selfClosingTags = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const htmlCompletion = (context) => {
  const match = context.matchBefore(/<\w*|\w+/);
  if (!match || (match.from === match.to && !context.explicit)) return null;

  const startsWithAngle = match.text.startsWith("<");
  const charBefore = context.state.sliceDoc(
    Math.max(0, match.from - 1),
    match.from,
  );

  // Only trigger when inside a tag-opening context
  if (!startsWithAngle && charBefore !== "<") return null;

  return {
    from: match.from,
    options: htmlTags.map((tag) => ({
      label: `<${tag}>`,
      type: "type",
      apply: (view, _completion, start, end) => {
        const isSelfClosing = selfClosingTags.has(tag);
        const insert = isSelfClosing ? `<${tag} />` : `<${tag}></${tag}>`;
        // Place cursor immediately after `<tag>`; this lands inside paired tags
        // and just before ` />` for self-closing tags.
        const cursorOffset = tag.length + 2; // length of "<tag>"
        view.dispatch({
          changes: { from: start, to: end, insert },
          selection: { anchor: start + cursorOffset },
        });
      },
    })),
  };
};

const getAutocompletionExtension = (languageValue) => {
  if (languageValue === "html") {
    return autocompletion({
      override: [htmlCompletion],
    });
  }

  return autocompletion();
};

// Line highlight effect for search navigation
const addLineHighlight = StateEffect.define<number>();
const removeLineHighlight = StateEffect.define<null>();

const lineHighlightField = StateField.define({
  create() {
    return Decoration.none;
  },
  update(decorations, transaction) {
    decorations = decorations.map(transaction.changes);

    for (let effect of transaction.effects) {
      if (effect.is(addLineHighlight)) {
        const line = transaction.state.doc.line(effect.value);
        const deco = Decoration.line({
          attributes: { class: "cm-search-highlight-line" },
        }).range(line.from);
        decorations = Decoration.set([deco]);
      } else if (effect.is(removeLineHighlight)) {
        decorations = Decoration.none;
      }
    }

    return decorations;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const LANGUAGES = [
  { label: "Python", value: "python", compilerId: 116, mode: () => python() },
  {
    label: "JavaScript",
    value: "javascript",
    compilerId: 112,
    mode: () => javascript(),
  },
  {
    label: "Node.js",
    value: "javascript",
    compilerId: 56,
    mode: () => javascript(),
  },
  { label: "Java", value: "java", compilerId: 10, mode: () => java() },
  { label: "Ruby", value: "ruby", compilerId: 17, mode: null },
  { label: "PHP", value: "php", compilerId: 29, mode: () => php() },
  { label: "C++", value: "cpp", compilerId: 1, mode: () => cpp() },
  { label: "C", value: "c", compilerId: 11, mode: () => cpp() },
  { label: "R", value: "r", compilerId: 117, mode: null },
  { label: "Bash", value: "shell", compilerId: 28, mode: null },
  { label: "C#", value: "csharp", compilerId: 86, mode: null },
  {
    label: "Objective-C",
    value: "objectivec",
    compilerId: 43,
    mode: () => cpp(),
  },
  { label: "Go", value: "go", compilerId: 114, mode: null },
  { label: "Perl", value: "perl", compilerId: 54, mode: null },
  { label: "Scala", value: "scala", compilerId: 39, mode: () => java() },
  { label: "Haskell", value: "haskell", compilerId: 21, mode: null },
  { label: "Kotlin", value: "kotlin", compilerId: 47, mode: () => java() },
  { label: "Rust", value: "rust", compilerId: 93, mode: () => rust() },
  { label: "SQL", value: "sql", compilerId: 52, mode: () => sql() },
  { label: "Swift", value: "swift", compilerId: 85, mode: null },
  { label: "XML", value: "xml", compilerId: null, mode: () => xml() },
  {
    label: "HTML",
    value: "html",
    compilerId: null,
    mode: () => html({ autoCloseTags: true }),
  },
  { label: "CSS", value: "css", compilerId: null, mode: () => css() },
  { label: "JSON", value: "json", compilerId: null, mode: () => json() },
  {
    label: "Markdown",
    value: "markdown",
    compilerId: null,
    mode: () => markdown(),
  },
];

// Detect language from file extension
const detectLanguageFromFilename = (filename) => {
  if (!filename) return LANGUAGES[0]; // Default to Python

  const extension = filename.split(".").pop().toLowerCase();

  // Extension to language mapping
  const extensionMap = {
    // Python
    py: "python",
    pyw: "python",
    // JavaScript/TypeScript
    js: "javascript",
    jsx: "javascript",
    ts: "javascript",
    tsx: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    // Java/JVM languages
    java: "java",
    kt: "kotlin",
    scala: "scala",
    // C/C++
    cpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    c: "c",
    h: "cpp",
    hpp: "cpp",
    hxx: "cpp",
    // Web
    html: "html",
    htm: "html",
    css: "css",
    scss: "css",
    sass: "css",
    less: "css",
    xml: "xml",
    svg: "xml",
    json: "json",
    // Markup
    md: "markdown",
    markdown: "markdown",
    // Other languages
    php: "php",
    rs: "rust",
    sql: "sql",
    rb: "ruby",
    sh: "shell",
    bash: "shell",
    zsh: "shell",
    cs: "csharp",
    go: "go",
    swift: "swift",
    m: "objectivec",
    r: "r",
    pl: "perl",
    hs: "haskell",
  };

  const detectedValue = extensionMap[extension];
  if (detectedValue) {
    const language = LANGUAGES.find((lang) => lang.value === detectedValue);
    if (language) {
      console.log(
        `🎨 Detected language ${language.label} from extension .${extension}`,
      );
      return language;
    }
  }

  // Default to JavaScript for common config files
  if (
    ["package.json", "tsconfig.json", ".eslintrc"].some((f) =>
      filename.endsWith(f),
    )
  ) {
    return LANGUAGES.find((lang) => lang.value === "json") || LANGUAGES[0];
  }

  // Default to first language (Python)
  return LANGUAGES[0];
};

export { detectLanguageFromFilename, LANGUAGES };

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
  isSidebarVisible,
  currentDiffData,
  onViewDiff,
}) => {
  const [alertMessage, setAlertMessage] = useState("");
  const editorRef = useRef(null);
  const editorViewRef = useRef(null);
  const languageCompartment = useRef(new Compartment());
  const completionCompartment = useRef(new Compartment());
  const highlightTimeoutRef = useRef(null); // Track highlight removal timeout to prevent conflicts
  const currentFileRef = useRef(null); // Track current file to avoid stale closures in event handlers
  const [cursorPosition, setCursorPosition] = useState({ line: 1, col: 1 });
  const [selectionInfo, setSelectionInfo] = useState({ chars: 0, lines: 0 });
  const [totalLines, setTotalLines] = useState(0);
  const [showLanguageDropdown, setShowLanguageDropdown] = useState(false);
  const [showRuler, setShowRuler] = useState(false);
  const [isModified, setIsModified] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const languageDropdownRef = useRef(null);
  const initialContentRef = useRef(null);

  // Handle language selection from status bar
  const handleLanguageSelect = (lang) => {
    onSelectLanguage(lang);
    setShowLanguageDropdown(false);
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

  // Keep currentFileRef in sync for event handlers
  useEffect(() => {
    currentFileRef.current = currentFile;
  }, [currentFile]);

  // Initialize CodeMirror 6
  useEffect(() => {
    if (!editorRef.current) return;

    // Get language mode
    const langMode = language.mode ? language.mode() : [];
    const completionExtension = getAutocompletionExtension(language.value);

    console.log(
      "Initializing editor with language:",
      language.label,
      language.value,
    );
    console.log("Language mode:", langMode);

    // Create update listener for cursor and selection
    const updateListener = EditorView.updateListener.of((update) => {
      if (update.selectionSet || update.docChanged) {
        const state = update.state;
        const selection = state.selection.main;
        const doc = state.doc;

        // Get cursor position (1-indexed)
        const line = doc.lineAt(selection.head);
        const position = {
          line: line.number,
          col: selection.head - line.from + 1,
        };

        setCursorPosition(position);
        setTotalLines(doc.lines);

        // Calculate selection info
        if (selection.empty) {
          setSelectionInfo({ chars: 0, lines: 0 });
        } else {
          const from = Math.min(selection.from, selection.to);
          const to = Math.max(selection.from, selection.to);
          const selectedText = doc.sliceString(from, to);
          const lines = doc.lineAt(from).number;
          const lineTo = doc.lineAt(to).number;

          setSelectionInfo({
            chars: selectedText.length,
            lines: lineTo - lines + 1,
          });

          // Notify parent about cursor movement
          if (onCursorMove) {
            onCursorMove({
              ...position,
              startLine: lines,
              endLine: lineTo,
            });
          }
        }
      }

      // Handle document changes
      if (update.docChanged && onChange) {
        // Check if this change was from user input
        // userEvent can be "input", "delete", "move", "select", or "undo"/"redo"
        const isUserInput = update.transactions.some((tr) => {
          const userEvent = tr.annotation(Transaction.userEvent);
          // User edits have userEvent like "input.type", "delete.backward", etc.
          return (
            userEvent &&
            (userEvent.startsWith("input") || userEvent.startsWith("delete"))
          );
        });

        const newCode = update.state.doc.toString();

        console.log(
          `📝 CodeEditor change detected, isUserInput: ${isUserInput}`,
        );

        // Pass information about whether this was a user edit
        onChange(null, { isUserInput }, newCode);

        // Track modifications
        if (initialContentRef.current !== null) {
          const isModifiedNow = newCode !== initialContentRef.current;
          setIsModified(isModifiedNow);
          // Auto-save removed - users must save manually with Cmd+S
        }
      }
    });

    // Create editor state
    const startState = EditorState.create({
      doc: Array.isArray(code) ? code.join("\n") : code || "",
      extensions: [
        gutters({ fixed: true }),
        lineNumbers(),
        indentationMarkers({
          colors: {
            light: "rgba(117, 117, 117, 0.15)",
            dark: "rgba(133, 133, 133, 0.12)",
            activeLight: "rgba(117, 117, 117, 0.25)",
            activeDark: "rgba(133, 133, 133, 0.2)",
          },
          thickness: 1,
          hideFirstIndent: false,
        }),
        codeFolding(),
        foldGutter(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        syntaxHighlighting(customHighlightStyle),
        bracketMatching({ afterCursor: true }),
        closeBrackets(),
        completionCompartment.current.of(completionExtension),
        rectangularSelection(),
        crosshairCursor(),
        highlightSelectionMatches(),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          ...lintKeymap,
          indentWithTab,
        ]),
        customTheme,
        languageCompartment.current.of(langMode),
        updateListener,
        EditorView.lineWrapping,
        lineHighlightField,
      ],
    });

    // Create editor view
    const view = new EditorView({
      state: startState,
      parent: editorRef.current,
    });

    editorViewRef.current = view;

    return () => {
      view.destroy();
    };
  }, []); // Only run on mount

  // Update editor content when switching files or when code changes externally
  useEffect(() => {
    if (!editorViewRef.current) return;

    const view = editorViewRef.current;
    const currentCode = view.state.doc.toString();
    const newCode = Array.isArray(code) ? code.join("\n") : code || "";

    // Only update if this is a completely different file (not just content changes)
    if (currentCode !== newCode && initialContentRef.current !== newCode) {
      view.dispatch({
        changes: {
          from: 0,
          to: currentCode.length,
          insert: newCode,
        },
      });

      // Update initial content reference and reset modification state
      initialContentRef.current = newCode;
      setIsModified(false);
    }
  }, [currentFile?.path, code]);

  // Update language mode when language changes
  useEffect(() => {
    if (!editorViewRef.current) return;

    const view = editorViewRef.current;
    const langMode = language.mode ? language.mode() : [];
    const completionExtension = getAutocompletionExtension(language.value);

    // Reconfigure language-specific extensions using compartments
    view.dispatch({
      effects: [
        languageCompartment.current.reconfigure(langMode),
        completionCompartment.current.reconfigure(completionExtension),
      ],
    });
  }, [language]);

  // Scroll to line when requested (e.g., from search results)
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(
      Events.EDITOR_SCROLL_TO_LINE,
      ({ line, file }) => {
        if (!editorViewRef.current) return;
        if (
          file &&
          currentFileRef.current?.path &&
          file !== currentFileRef.current.path
        )
          return;

        const view = editorViewRef.current;
        const doc = view.state.doc;
        const targetLine = Math.min(Math.max(1, line || 1), doc.lines);
        const lineInfo = doc.line(targetLine);
        const pos = lineInfo.from;

        // Scroll and highlight the line
        view.dispatch({
          selection: { anchor: pos },
          effects: [
            EditorView.scrollIntoView(pos, { y: "center" }),
            addLineHighlight.of(targetLine),
          ],
        });
        view.focus();

        // Clear any pending highlight removal timeout to prevent old timeouts
        // from clearing the new highlight if user clicks multiple results rapidly
        if (highlightTimeoutRef.current) {
          clearTimeout(highlightTimeoutRef.current);
        }

        // Remove highlight after animation completes
        highlightTimeoutRef.current = setTimeout(() => {
          if (editorViewRef.current) {
            editorViewRef.current.dispatch({
              effects: removeLineHighlight.of(null),
            });
          }
          highlightTimeoutRef.current = null;
        }, SEARCH_HIGHLIGHT_DURATION);
      },
    );

    return () => {
      if (unsubscribe) unsubscribe();
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []); // Empty array - handler checks file match at event time, avoiding unnecessary recreations

  // Resize editor when sidebar visibility changes, container resizes, or window resizes
  useEffect(() => {
    if (!editorRef.current || !editorViewRef.current) return;

    const resizeEditor = () => {
      if (editorViewRef.current) {
        editorViewRef.current.requestMeasure();
      }
    };

    // Use ResizeObserver to detect container size changes
    const resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(resizeEditor);
    });
    resizeObserver.observe(editorRef.current);

    // Also listen for window resize events
    window.addEventListener("resize", resizeEditor);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", resizeEditor);
    };
  }, [isSidebarVisible]);

  const renderPaywall = () => {
    if (isRateLimited) {
      return <RateLimitMessage className="debugPaywall" />;
    }
  };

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
                <span className="file-path">
                  {currentFile.path}
                  {isModified && <span className="modified-indicator"> ●</span>}
                </span>
                {currentDiffData && (
                  <button
                    className="diff-indicator-btn"
                    onClick={onViewDiff}
                    title={`View Changes (${currentDiffData.linesAdded}+ ${currentDiffData.linesRemoved}-) - Ctrl+D`}
                    style={{
                      background: "#007acc",
                      color: "white",
                      border: "none",
                      borderRadius: "4px",
                      padding: "4px 8px",
                      fontSize: "11px",
                      cursor: "pointer",
                      marginLeft: "8px",
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <BarChart
                      width={13}
                      height={13}
                      style={{ verticalAlign: "middle" }}
                    />{" "}
                    {currentDiffData.linesAdded}+/
                    {currentDiffData.linesRemoved}-
                  </button>
                )}
                <button
                  className={[
                    "save-button",
                    isModified && "modified",
                    isSaving && "saving",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={async () => {
                    setIsSaving(true);
                    try {
                      await onSaveFile();
                      setIsModified(false);
                      initialContentRef.current =
                        editorViewRef.current.state.doc.toString();
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  title={`Save File (${
                    navigator.platform.includes("Mac") ? "Cmd" : "Ctrl"
                  }+S)`}
                  disabled={!isModified || isSaving}
                >
                  {isSaving ? "Saving..." : isModified ? "Save*" : "Saved"}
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
          >
            {renderPaywall()}
            <div
              ref={editorRef}
              className={["codeEditor cm6-editor", isRateLimited && "blocked"]
                .filter(Boolean)
                .join(" ")}
              style={{ height: "100%", width: "100%" }}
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
            {showRuler ? "⌫80" : "80col"}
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
                    className={[
                      "language-dropdown-item",
                      language.value === lang.value && "active",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => handleLanguageSelect(lang)}
                  >
                    <span className="language-name">{lang.label}</span>
                    {language.value === lang.value && (
                      <CheckMark
                        className="language-checkmark"
                        width={14}
                        height={14}
                      />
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
