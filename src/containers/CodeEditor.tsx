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
  ViewPlugin,
  ViewUpdate,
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
import { oneDark } from "@codemirror/theme-one-dark";
import type { DiffSessionHunk } from "../library/diffSession";
import {
  EDITOR_THEMES,
  resolveEditorTheme,
  getStoredEditorTheme,
  normalizeEditorTheme,
} from "../library/editorTheme";
import { useTheme } from "../contexts/ThemeContext";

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

import RateLimitMessage from "./RateLimitMessage";
import Alert from "../components/Alert";
import { eventBus, Events } from "../library/eventBus";

import { CheckMark } from "../components/icons";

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

const createStandaloneEditorTheme = ({
  isDark,
  background,
  foreground,
  gutterBackground,
  gutterForeground,
  gutterBorder,
  activeLineGutter,
  caret,
  selection,
  activeLine,
  searchMatch,
  searchMatchSelected,
  matchingBracket,
  matchingBracketOutline,
  nonMatchingBracket,
  keyword,
  variable,
  functionColor,
  number,
  operator,
  comment,
  string,
  tag,
  attribute,
}) => [
  EditorView.theme(
    {
      ".cm-gutters": {
        backgroundColor: gutterBackground,
        color: gutterForeground,
        border: "none",
        borderRight: `1px solid ${gutterBorder}`,
        fontSize: "var(--app-code-font-size)",
      },
      ".cm-lineNumbers .cm-gutterElement": {
        padding: "0 8px",
        minWidth: "3ch",
        textAlign: "right",
        color: gutterForeground,
        fontSize: "var(--app-code-font-size)",
      },
      ".cm-lineNumbers .cm-gutterElement[style*='visibility: hidden']": {
        display: "none",
      },
      ".cm-activeLineGutter": {
        backgroundColor: activeLineGutter,
      },
      "&": {
        backgroundColor: background,
        color: foreground,
        height: "100%",
      },
      ".cm-content": {
        caretColor: caret,
        fontFamily: "'Menlo', 'Monaco', 'Courier New', monospace",
        fontSize: "var(--app-code-font-size)",
        paddingBottom: "150px",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: caret,
        borderLeftWidth: "2px",
      },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
        backgroundColor: selection,
      },
      ".cm-activeLine": {
        backgroundColor: activeLine,
      },
      ".cm-searchMatch": {
        backgroundColor: searchMatch,
        outline: `1px solid ${searchMatch}`,
      },
      ".cm-searchMatch.cm-searchMatch-selected": {
        backgroundColor: searchMatchSelected,
      },
      ".cm-matchingBracket": {
        backgroundColor: matchingBracket,
        outline: `1px solid ${matchingBracketOutline}`,
      },
      ".cm-nonmatchingBracket": {
        backgroundColor: nonMatchingBracket,
      },
      ".cm-scroller": {
        fontFamily: "'Menlo', 'Monaco', 'Courier New', monospace",
        fontSize: "var(--app-code-font-size)",
        lineHeight: "1.5",
        paddingBottom: "300px",
      },
    },
    { dark: isDark },
  ),
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: t.keyword, color: keyword },
      {
        tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName],
        color: variable,
      },
      {
        tag: [t.function(t.variableName), t.labelName],
        color: functionColor,
      },
      {
        tag: [t.color, t.constant(t.name), t.standard(t.name)],
        color: variable,
      },
      {
        tag: [t.definition(t.name), t.separator],
        color: variable,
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
        color: number,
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
        color: operator,
      },
      { tag: [t.meta, t.comment], color: comment },
      { tag: t.strong, fontWeight: "bold" },
      { tag: t.emphasis, fontStyle: "italic" },
      { tag: t.strikethrough, textDecoration: "line-through" },
      { tag: t.link, color: keyword, textDecoration: "underline" },
      { tag: t.heading, fontWeight: "bold", color: keyword },
      {
        tag: [t.atom, t.bool, t.special(t.variableName)],
        color: number,
      },
      {
        tag: [t.processingInstruction, t.string, t.inserted],
        color: string,
      },
      { tag: t.invalid, color: "#ff4d4f" },
      { tag: t.tagName, color: tag },
      { tag: t.attributeName, color: attribute },
    ]),
  ),
];

const githubDarkEditorTheme = createStandaloneEditorTheme({
  isDark: true,
  background: "#0d1117",
  foreground: "#e6edf3",
  gutterBackground: "#161b22",
  gutterForeground: "#6e7681",
  gutterBorder: "#30363d",
  activeLineGutter: "#21262d",
  caret: "#e6edf3",
  selection: "rgba(56, 139, 253, 0.28)",
  activeLine: "rgba(110, 118, 129, 0.12)",
  searchMatch: "rgba(210, 153, 34, 0.22)",
  searchMatchSelected: "rgba(47, 129, 247, 0.28)",
  matchingBracket: "rgba(88, 166, 255, 0.16)",
  matchingBracketOutline: "rgba(88, 166, 255, 0.36)",
  nonMatchingBracket: "rgba(255, 123, 114, 0.2)",
  keyword: "#ff7b72",
  variable: "#ffa657",
  functionColor: "#d2a8ff",
  number: "#79c0ff",
  operator: "#e6edf3",
  comment: "#8b949e",
  string: "#a5d6ff",
  tag: "#7ee787",
  attribute: "#d2a8ff",
});

const tokyoNightEditorTheme = createStandaloneEditorTheme({
  isDark: true,
  background: "#1a1b26",
  foreground: "#c0caf5",
  gutterBackground: "#16161e",
  gutterForeground: "#565f89",
  gutterBorder: "#2f3549",
  activeLineGutter: "#24283b",
  caret: "#c0caf5",
  selection: "rgba(122, 162, 247, 0.28)",
  activeLine: "rgba(65, 72, 104, 0.2)",
  searchMatch: "rgba(224, 175, 104, 0.22)",
  searchMatchSelected: "rgba(125, 207, 255, 0.24)",
  matchingBracket: "rgba(122, 162, 247, 0.18)",
  matchingBracketOutline: "rgba(122, 162, 247, 0.4)",
  nonMatchingBracket: "rgba(247, 118, 142, 0.22)",
  keyword: "#bb9af7",
  variable: "#f7768e",
  functionColor: "#7aa2f7",
  number: "#ff9e64",
  operator: "#c0caf5",
  comment: "#565f89",
  string: "#9ece6a",
  tag: "#7dcfff",
  attribute: "#e0af68",
});

const quietLightEditorTheme = createStandaloneEditorTheme({
  isDark: false,
  background: "#fafaf7",
  foreground: "#1f2937",
  gutterBackground: "#f1efea",
  gutterForeground: "#6b7280",
  gutterBorder: "#d6d3d1",
  activeLineGutter: "#e7e2da",
  caret: "#1f2937",
  selection: "rgba(37, 99, 235, 0.18)",
  activeLine: "rgba(37, 99, 235, 0.06)",
  searchMatch: "rgba(217, 119, 6, 0.18)",
  searchMatchSelected: "rgba(37, 99, 235, 0.22)",
  matchingBracket: "rgba(37, 99, 235, 0.12)",
  matchingBracketOutline: "rgba(37, 99, 235, 0.28)",
  nonMatchingBracket: "rgba(220, 38, 38, 0.16)",
  keyword: "#7c3aed",
  variable: "#be123c",
  functionColor: "#1d4ed8",
  number: "#b45309",
  operator: "#1f2937",
  comment: "#6b7280",
  string: "#047857",
  tag: "#1d4ed8",
  attribute: "#b45309",
});

const getEditorThemeExtension = (themeId) => {
  if (themeId === EDITOR_THEMES.oneDark) {
    return oneDark;
  }

  if (themeId === EDITOR_THEMES.githubDark) {
    return githubDarkEditorTheme;
  }

  if (themeId === EDITOR_THEMES.tokyoNight) {
    return tokyoNightEditorTheme;
  }

  if (themeId === EDITOR_THEMES.quietLight) {
    return quietLightEditorTheme;
  }

  return [customTheme, syntaxHighlighting(customHighlightStyle)];
};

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
const INLINE_PREVIEW_COLLAPSE_MIN_LINES = 7;
const INLINE_PREVIEW_VISIBLE_EDGE_LINES = 2;
const INLINE_PREVIEW_REVEAL_STEP = 6;
const setInlineDiffHunks = StateEffect.define<{
  hunks: DiffSessionHunk[];
  onAccept: (hunk: DiffSessionHunk) => void;
  onReject: (hunk: DiffSessionHunk) => void;
  onOpenDiff?: () => void;
  previewRevealState: Record<string, { top: number; bottom: number }>;
  onRevealContext: (blockId: string, direction: "top" | "bottom") => void;
  activeHunkId?: string;
}>();

type InlineDiffOverlayState = {
  hunks: DiffSessionHunk[];
  onAccept: (hunk: DiffSessionHunk) => void;
  onReject: (hunk: DiffSessionHunk) => void;
  onOpenDiff?: () => void;
  previewRevealState: Record<string, { top: number; bottom: number }>;
  onRevealContext: (blockId: string, direction: "top" | "bottom") => void;
  activeHunkId?: string;
};

const EMPTY_INLINE_DIFF_STATE: InlineDiffOverlayState = {
  hunks: [],
  onAccept: () => {},
  onReject: () => {},
  onOpenDiff: undefined,
  previewRevealState: {},
  onRevealContext: () => {},
  activeHunkId: undefined,
};

function createInlineDiffWidgetDOM(
  hunk: DiffSessionHunk,
  onAccept: (hunk: DiffSessionHunk) => void,
  onReject: (hunk: DiffSessionHunk) => void,
  onOpenDiff: (() => void) | undefined,
  previewRevealState: Record<string, { top: number; bottom: number }>,
  onRevealContext: (blockId: string, direction: "top" | "bottom") => void,
  isActive: boolean,
) {
  const container = document.createElement("div");
  container.className = ["cm-inline-diff-widget", isActive ? "active" : ""]
    .filter(Boolean)
    .join(" ");

  const meta = document.createElement("div");
  meta.className = "cm-inline-diff-meta";

  const label = document.createElement("span");
  label.className = "cm-inline-diff-label";
  label.textContent = "Pending change";

  const range = document.createElement("span");
  range.className = "cm-inline-diff-range";
  range.textContent = hunk.header;

  meta.append(label, range);

  const summary = document.createElement("div");
  summary.className = "cm-inline-diff-summary";
  summary.textContent = summarizeInlineDiffHunk(hunk);

  const preview = document.createElement("div");
  preview.className = "cm-inline-diff-preview";
  mountInlineDiffPreview(preview, hunk, previewRevealState, onRevealContext);

  const actions = document.createElement("div");
  actions.className = "cm-inline-diff-actions";

  const keepButton = document.createElement("button");
  keepButton.type = "button";
  keepButton.className = "cm-inline-diff-button keep";
  keepButton.textContent = "Keep";
  keepButton.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    onAccept(hunk);
  };

  const undoButton = document.createElement("button");
  undoButton.type = "button";
  undoButton.className = "cm-inline-diff-button undo";
  undoButton.textContent = "Undo";
  undoButton.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    onReject(hunk);
  };

  actions.append(keepButton, undoButton);

  if (onOpenDiff) {
    const openDiffButton = document.createElement("button");
    openDiffButton.type = "button";
    openDiffButton.className = "cm-inline-diff-button icon";
    openDiffButton.title = "Open full diff";
    openDiffButton.setAttribute("aria-label", "Open full diff");
    openDiffButton.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M7 2.25V11.75M2.25 7H11.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/><rect x="1.75" y="1.75" width="10.5" height="10.5" rx="2" stroke="currentColor" stroke-width="1.1" opacity="0.8"/></svg>';
    openDiffButton.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      onOpenDiff();
    };
    actions.append(openDiffButton);
  }

  container.append(meta, summary, preview, actions);
  return container;
}

function mountInlineDiffPreview(
  container: HTMLElement,
  hunk: DiffSessionHunk,
  revealState: Record<string, { top: number; bottom: number }>,
  onRevealContext: (blockId: string, direction: "top" | "bottom") => void,
) {
  const render = () => {
    container.replaceChildren();
    const lines = collapseInlinePreviewLines(hunk.id, hunk.lines, revealState);

    lines.forEach((line) => {
      if (line.type === "collapsed") {
        container.appendChild(
          createCollapsedPreviewControl(line, (direction) => {
            onRevealContext(line.id, direction);
          }),
        );
        return;
      }

      container.appendChild(createInlinePreviewLine(line));
    });
  };

  render();
}

function summarizeInlineDiffHunk(hunk: DiffSessionHunk) {
  if (hunk.linesAdded > 0 && hunk.linesRemoved > 0) {
    return `Modified ${hunk.linesAdded + hunk.linesRemoved} lines around ${hunk.preview}`;
  }

  if (hunk.linesAdded > 0) {
    return `Added ${hunk.linesAdded} ${hunk.linesAdded === 1 ? "line" : "lines"}: ${hunk.preview}`;
  }

  if (hunk.linesRemoved > 0) {
    return `Removed ${hunk.linesRemoved} ${hunk.linesRemoved === 1 ? "line" : "lines"}: ${hunk.preview}`;
  }

  return hunk.preview || "Pending change";
}

function createInlinePreviewLine(line: DiffSessionHunk["lines"][number]) {
  const row = document.createElement("div");
  row.className = ["cm-inline-diff-preview-line", `type-${line.type}`]
    .filter(Boolean)
    .join(" ");

  const indicator = document.createElement("span");
  indicator.className = "cm-inline-diff-preview-indicator";
  indicator.textContent =
    line.type === "added" ? "+" : line.type === "removed" ? "-" : " ";

  const content = document.createElement("code");
  content.className = "cm-inline-diff-preview-content";

  const segments = line.segments?.length
    ? line.segments
    : [{ text: line.content, changed: false }];

  segments.forEach((segment) => {
    const span = document.createElement("span");
    if (segment.changed) {
      span.className = "cm-inline-diff-segment";
    }
    span.textContent = segment.text;
    content.appendChild(span);
  });

  row.append(indicator, content);
  return row;
}

function createCollapsedPreviewControl(
  line: {
    id: string;
    hiddenLineCount: number;
  },
  onReveal: (direction: "top" | "bottom") => void,
) {
  const row = document.createElement("div");
  row.className = "cm-inline-diff-collapsed";

  const topButton = document.createElement("button");
  topButton.type = "button";
  topButton.className = "cm-inline-diff-collapsed-button";
  topButton.textContent = "Show more above";
  topButton.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    onReveal("top");
  };

  const label = document.createElement("span");
  label.className = "cm-inline-diff-collapsed-label";
  label.textContent = `${line.hiddenLineCount} unchanged ${line.hiddenLineCount === 1 ? "line" : "lines"} hidden`;

  const bottomButton = document.createElement("button");
  bottomButton.type = "button";
  bottomButton.className = "cm-inline-diff-collapsed-button";
  bottomButton.textContent = "Show more below";
  bottomButton.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    onReveal("bottom");
  };

  row.append(topButton, label, bottomButton);
  return row;
}

function collapseInlinePreviewLines(
  hunkId: string,
  lines: DiffSessionHunk["lines"],
  revealState: Record<string, { top: number; bottom: number }>,
) {
  const collapsed: Array<
    | DiffSessionHunk["lines"][number]
    | { type: "collapsed"; id: string; hiddenLineCount: number }
  > = [];
  let contextRun: DiffSessionHunk["lines"] = [];
  let blockCounter = 0;

  const flushContextRun = () => {
    if (!contextRun.length) {
      return;
    }

    if (contextRun.length < INLINE_PREVIEW_COLLAPSE_MIN_LINES) {
      collapsed.push(...contextRun);
      contextRun = [];
      return;
    }

    const blockId = `${hunkId}:context:${blockCounter}`;
    blockCounter += 1;
    const head = contextRun.slice(0, INLINE_PREVIEW_VISIBLE_EDGE_LINES);
    const tail = contextRun.slice(-INLINE_PREVIEW_VISIBLE_EDGE_LINES);
    const hidden = contextRun.slice(
      INLINE_PREVIEW_VISIBLE_EDGE_LINES,
      contextRun.length - INLINE_PREVIEW_VISIBLE_EDGE_LINES,
    );
    const expanded = revealState[blockId] || { top: 0, bottom: 0 };
    const revealedTopCount = Math.min(
      (expanded.top || 0) * INLINE_PREVIEW_REVEAL_STEP,
      hidden.length,
    );
    const revealedBottomCount = Math.min(
      (expanded.bottom || 0) * INLINE_PREVIEW_REVEAL_STEP,
      Math.max(0, hidden.length - revealedTopCount),
    );

    collapsed.push(...head);
    collapsed.push(...hidden.slice(0, revealedTopCount));
    if (hidden.length - revealedTopCount - revealedBottomCount > 0) {
      collapsed.push({
        type: "collapsed",
        id: blockId,
        hiddenLineCount: hidden.length - revealedTopCount - revealedBottomCount,
      });
    }
    collapsed.push(...hidden.slice(hidden.length - revealedBottomCount));
    collapsed.push(...tail);
    contextRun = [];
  };

  lines.forEach((line) => {
    if (line.type === "context") {
      contextRun.push(line);
      return;
    }

    flushContextRun();
    if (line.type !== "meta") {
      collapsed.push(line);
    }
  });

  flushContextRun();
  return collapsed;
}

function clampLineNumber(state: EditorState, lineNumber: number) {
  return Math.min(Math.max(1, lineNumber || 1), state.doc.lines || 1);
}

function buildInlineDiffDecorations(
  state: EditorState,
  hunks: DiffSessionHunk[],
  activeHunkId?: string,
) {
  if (!hunks.length) {
    return Decoration.none;
  }

  const decorations = [];

  hunks.forEach((hunk, index) => {
    const isActive = hunk.id === activeHunkId;
    const anchorLineNumber = clampLineNumber(
      state,
      hunk.modifiedRangeStart || hunk.newStart || 1,
    );

    const highlightLineCount = Math.max(1, hunk.modifiedRangeLines || 0);
    for (let offset = 0; offset < highlightLineCount; offset += 1) {
      const lineNumber = clampLineNumber(state, anchorLineNumber + offset);
      const line = state.doc.line(lineNumber);
      decorations.push(
        Decoration.line({
          attributes: {
            class: [
              "cm-inline-diff-line",
              hunk.linesRemoved > 0 ? "cm-inline-diff-line-mixed" : "cm-inline-diff-line-added",
              isActive ? "cm-inline-diff-line-active" : "",
              offset === 0 ? "cm-inline-diff-line-start" : "",
              index === hunks.length - 1 && offset === highlightLineCount - 1
                ? "cm-inline-diff-line-end"
                : "",
            ]
              .filter(Boolean)
              .join(" "),
          },
        }).range(line.from),
      );
    }

    let modifiedLineNumber = hunk.newStart;
    hunk.lines.forEach((line) => {
      if (line.type === "removed" || line.type === "meta") {
        return;
      }

      const lineNumber = clampLineNumber(state, modifiedLineNumber || 1);
      if (line.type === "added" && line.segments?.length) {
        const docLine = state.doc.line(lineNumber);
        let segmentOffset = 0;

        line.segments.forEach((segment) => {
          const nextOffset = segmentOffset + segment.text.length;
          if (segment.changed && nextOffset > segmentOffset) {
            decorations.push(
              Decoration.mark({
                class: [
                  "cm-inline-diff-text-change",
                  isActive ? "cm-inline-diff-text-change-active" : "",
                ]
                  .filter(Boolean)
                  .join(" "),
              }).range(
                Math.min(docLine.from + segmentOffset, docLine.to),
                Math.min(docLine.from + nextOffset, docLine.to),
              ),
            );
          }
          segmentOffset = nextOffset;
        });
      }

      modifiedLineNumber += 1;
    });
  });

  return Decoration.set(decorations, true);
}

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

const inlineDiffField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, transaction) {
    decorations = decorations.map(transaction.changes);

    for (const effect of transaction.effects) {
      if (effect.is(setInlineDiffHunks)) {
        const {
          hunks,
          activeHunkId,
        } = effect.value;
        decorations = buildInlineDiffDecorations(
          transaction.state,
          hunks,
          activeHunkId,
        );
      }
    }

    return decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const inlineDiffOverlayState = StateField.define<InlineDiffOverlayState>({
  create() {
    return EMPTY_INLINE_DIFF_STATE;
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setInlineDiffHunks)) {
        return effect.value;
      }
    }

    return value;
  },
});

class InlineDiffOverlayLayer {
  private readonly dom: HTMLElement;
  private readonly widgetNodes = new Map<string, HTMLElement>();
  private readonly resizeObserver: ResizeObserver;
  private readonly handleScroll = () => {
    this.scheduleLayout();
  };
  private measureScheduled = false;

  constructor(private readonly view: EditorView) {
    this.dom = document.createElement("div");
    this.dom.className = "cm-inline-diff-overlay-layer";
    this.view.scrollDOM.appendChild(this.dom);
    this.view.scrollDOM.addEventListener("scroll", this.handleScroll, {
      passive: true,
    });
    this.resizeObserver = new ResizeObserver(() => {
      this.scheduleLayout();
    });
    this.resizeObserver.observe(this.view.scrollDOM);
    this.syncWidgets();
    this.scheduleLayout();
  }

  update(update: ViewUpdate) {
    if (
      update.docChanged ||
      update.viewportChanged ||
      update.geometryChanged ||
      update.selectionSet ||
      update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(setInlineDiffHunks)),
      )
    ) {
      this.syncWidgets();
      this.scheduleLayout();
    }
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.view.scrollDOM.removeEventListener("scroll", this.handleScroll);
    this.dom.remove();
  }

  private get overlayState() {
    return this.view.state.field(inlineDiffOverlayState, false) || EMPTY_INLINE_DIFF_STATE;
  }

  private syncWidgets() {
    const { hunks, onAccept, onReject, onOpenDiff, previewRevealState, onRevealContext, activeHunkId } =
      this.overlayState;
    const nextIds = new Set(hunks.map((hunk) => hunk.id));

    this.widgetNodes.forEach((node, id) => {
      if (!nextIds.has(id)) {
        node.remove();
        this.widgetNodes.delete(id);
      }
    });

    hunks.forEach((hunk) => {
      const node = createInlineDiffWidgetDOM(
        hunk,
        onAccept,
        onReject,
        onOpenDiff,
        previewRevealState,
        onRevealContext,
        hunk.id === activeHunkId,
      );
      node.dataset.hunkId = hunk.id;

      const currentNode = this.widgetNodes.get(hunk.id);
      if (currentNode) {
        currentNode.replaceWith(node);
      } else {
        this.dom.appendChild(node);
      }

      this.widgetNodes.set(hunk.id, node);
    });
  }

  private scheduleLayout() {
    if (this.measureScheduled) {
      return;
    }

    this.measureScheduled = true;
    this.view.requestMeasure({
      read: (view) => {
        const scrollRect = view.scrollDOM.getBoundingClientRect();
        const scrollTop = view.scrollDOM.scrollTop;

        return this.overlayState.hunks.map((hunk) => {
          const anchorLineNumber = clampLineNumber(
            view.state,
            hunk.modifiedRangeStart || hunk.newStart || 1,
          );
          const anchorLine = view.state.doc.line(anchorLineNumber);
          const coords = view.coordsAtPos(anchorLine.from);

          if (!coords) {
            return { id: hunk.id, top: null };
          }

          return {
            id: hunk.id,
            top: coords.top - scrollRect.top + scrollTop + 2,
          };
        });
      },
      write: (positions) => {
        this.measureScheduled = false;

        positions.forEach(({ id, top }) => {
          const node = this.widgetNodes.get(id);
          if (!node) {
            return;
          }

          if (top === null) {
            node.style.display = "none";
            return;
          }

          node.style.display = "";
          node.style.top = `${Math.max(0, top)}px`;
        });
      },
    });
  }
}

const inlineDiffOverlayPlugin = ViewPlugin.fromClass(InlineDiffOverlayLayer);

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
  onRejectDiff,
  onSuggestChanges,
  currentFile,
  onSaveFile,
  onCursorMove,
  isSidebarVisible,
  currentDiffData,
  onViewDiff,
  activeHunkId,
  onActiveDiffChange = (_hunkId) => {},
  previewRevealState = {},
  onRevealPreviewContext = (_blockId, _direction) => {},
}) => {
  const { mode: appThemeMode } = useTheme();
  const [editorThemeId, setEditorThemeId] = useState(() =>
    getStoredEditorTheme(),
  );
  const [alertMessage, setAlertMessage] = useState("");
  const editorRef = useRef(null);
  const editorViewRef = useRef(null);
  const languageCompartment = useRef(new Compartment());
  const completionCompartment = useRef(new Compartment());
  const editorThemeCompartment = useRef(new Compartment());
  const highlightTimeoutRef = useRef(null); // Track highlight removal timeout to prevent conflicts
  const currentFileRef = useRef(null); // Track current file to avoid stale closures in event handlers
  const [cursorPosition, setCursorPosition] = useState({ line: 1, col: 1 });
  const [selectionInfo, setSelectionInfo] = useState({ chars: 0, lines: 0 });
  const [totalLines, setTotalLines] = useState(0);
  const [showLanguageDropdown, setShowLanguageDropdown] = useState(false);
  const [showRuler, setShowRuler] = useState(false);
  const [isModified, setIsModified] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [currentDiffIndex, setCurrentDiffIndex] = useState(-1);
  const languageDropdownRef = useRef(null);
  const initialContentRef = useRef(null);
  const diffsRef = useRef(diffs || []);
  const onResolveDiffRef = useRef(onResolveDiff);
  const onRejectDiffRef = useRef(onRejectDiff);
  const currentDiffIndexRef = useRef(-1);

  const clampDiffIndex = (index, nextDiffs = diffsRef.current || []) => {
    if (!nextDiffs.length) {
      return -1;
    }

    return Math.min(Math.max(index, 0), nextDiffs.length - 1);
  };

  const getDiffAnchorLine = (hunk) => {
    return Math.max(1, hunk?.modifiedRangeStart || hunk?.newStart || 1);
  };

  const revealDiffAtIndex = (index) => {
    const targetDiffs = diffsRef.current || [];
    const targetIndex = clampDiffIndex(index, targetDiffs);

    if (targetIndex < 0 || !editorViewRef.current) {
      setCurrentDiffIndex(-1);
      currentDiffIndexRef.current = -1;
      return false;
    }

    const hunk = targetDiffs[targetIndex];
    const lineNumber = clampLineNumber(
      editorViewRef.current.state,
      getDiffAnchorLine(hunk),
    );
    const line = editorViewRef.current.state.doc.line(lineNumber);

    setCurrentDiffIndex(targetIndex);
    currentDiffIndexRef.current = targetIndex;
    editorViewRef.current.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    editorViewRef.current.focus();
    return true;
  };

  const getNearestDiffIndex = () => {
    const targetDiffs = diffsRef.current || [];
    if (!targetDiffs.length || !editorViewRef.current) {
      return -1;
    }

    const head = editorViewRef.current.state.selection.main.head;
    const lineNumber = editorViewRef.current.state.doc.lineAt(head).number;

    const containingIndex = targetDiffs.findIndex((hunk) => {
      const start = getDiffAnchorLine(hunk);
      const end = start + Math.max(1, hunk.modifiedRangeLines || 1) - 1;
      return lineNumber >= start && lineNumber <= end;
    });

    if (containingIndex >= 0) {
      return containingIndex;
    }

    const nextIndex = targetDiffs.findIndex(
      (hunk) => lineNumber <= getDiffAnchorLine(hunk),
    );
    if (nextIndex >= 0) {
      return nextIndex;
    }

    return currentDiffIndexRef.current >= 0
      ? clampDiffIndex(currentDiffIndexRef.current, targetDiffs)
      : targetDiffs.length - 1;
  };

  const resolveNearestDiff = (action) => {
    const targetDiffs = diffsRef.current || [];
    const nearestIndex = getNearestDiffIndex();
    const hunk = nearestIndex >= 0 ? targetDiffs[nearestIndex] : undefined;

    if (!hunk) {
      return false;
    }

    if (action === "accept") {
      onResolveDiffRef.current?.(hunk);
    } else {
      onRejectDiffRef.current?.(hunk);
    }

    return true;
  };

  const navigateDiff = (direction) => {
    const targetDiffs = diffsRef.current || [];
    if (!targetDiffs.length) {
      return false;
    }

    const baseIndex =
      currentDiffIndexRef.current >= 0
        ? currentDiffIndexRef.current
        : getNearestDiffIndex();
    const nextIndex =
      direction > 0
        ? (baseIndex + 1 + targetDiffs.length) % targetDiffs.length
        : (baseIndex - 1 + targetDiffs.length) % targetDiffs.length;

    return revealDiffAtIndex(nextIndex);
  };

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

  useEffect(() => {
    diffsRef.current = diffs || [];
    onResolveDiffRef.current = onResolveDiff;
    onRejectDiffRef.current = onRejectDiff;
  }, [diffs, onResolveDiff, onRejectDiff]);

  useEffect(() => {
    if (!diffs?.length) {
      setCurrentDiffIndex(-1);
      currentDiffIndexRef.current = -1;
      return;
    }

    const nextIndex = clampDiffIndex(currentDiffIndexRef.current, diffs);
    setCurrentDiffIndex(nextIndex);
    currentDiffIndexRef.current = nextIndex;
  }, [diffs, currentFile?.path]);

  useEffect(() => {
    const nextHunkId =
      currentDiffIndex >= 0 && diffs?.[currentDiffIndex]
        ? diffs[currentDiffIndex].id
        : undefined;

    if (nextHunkId !== activeHunkId) {
      onActiveDiffChange(nextHunkId);
    }
  }, [activeHunkId, currentDiffIndex, diffs, onActiveDiffChange]);

  useEffect(() => {
    if (!activeHunkId || !diffs?.length) {
      return;
    }

    const targetIndex = diffs.findIndex((diff) => diff.id === activeHunkId);
    if (targetIndex < 0 || targetIndex === currentDiffIndexRef.current) {
      return;
    }

    revealDiffAtIndex(targetIndex);
  }, [activeHunkId, diffs]);

  // Initialize CodeMirror 6
  useEffect(() => {
    if (!editorRef.current) return;

    // Get language mode
    const langMode = language.mode ? language.mode() : [];
    const completionExtension = getAutocompletionExtension(language.value);
    const editorTheme = resolveEditorTheme(
      getStoredEditorTheme(),
      document.documentElement.getAttribute("data-theme"),
    );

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
          {
            key: "Mod-y",
            run: () => resolveNearestDiff("accept"),
          },
          {
            key: "Mod-n",
            run: () => resolveNearestDiff("reject"),
          },
          {
            key: "F7",
            run: () => navigateDiff(1),
          },
          {
            key: "Shift-F7",
            run: () => navigateDiff(-1),
          },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          ...lintKeymap,
          indentWithTab,
        ]),
        editorThemeCompartment.current.of(
          getEditorThemeExtension(editorTheme),
        ),
        languageCompartment.current.of(langMode),
        updateListener,
        EditorView.lineWrapping,
        lineHighlightField,
        inlineDiffOverlayState,
        inlineDiffField,
        inlineDiffOverlayPlugin,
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

  useEffect(() => {
    const handleSettingsChanged = (event) => {
      const changedThemeId =
        event?.detail?.key === "editorTheme"
          ? normalizeEditorTheme(event.detail.value)
          : getStoredEditorTheme();

      setEditorThemeId(changedThemeId);

      if (!editorViewRef.current) {
        return;
      }

      editorViewRef.current.dispatch({
        effects: editorThemeCompartment.current.reconfigure(
          getEditorThemeExtension(
            resolveEditorTheme(changedThemeId, appThemeMode),
          ),
        ),
      });
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);

    return () => {
      window.removeEventListener("settingsChanged", handleSettingsChanged);
    };
  }, [appThemeMode]);

  useEffect(() => {
    if (!editorViewRef.current) {
      return;
    }

    if (editorThemeId !== EDITOR_THEMES.appTheme) {
      return;
    }

    editorViewRef.current.dispatch({
      effects: editorThemeCompartment.current.reconfigure(
        getEditorThemeExtension(resolveEditorTheme(editorThemeId, appThemeMode)),
      ),
    });
  }, [appThemeMode, editorThemeId]);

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

  useEffect(() => {
    if (!editorViewRef.current) {
      return;
    }

    editorViewRef.current.dispatch({
      effects: setInlineDiffHunks.of({
        hunks: diffs || [],
        onAccept: (hunk) => onResolveDiff?.(hunk),
        onReject: (hunk) => onRejectDiff?.(hunk),
        onOpenDiff: onViewDiff,
        previewRevealState,
        onRevealContext: (blockId, direction) =>
          onRevealPreviewContext(blockId, direction),
        activeHunkId:
          currentDiffIndex >= 0 && diffs?.[currentDiffIndex]
            ? diffs[currentDiffIndex].id
            : undefined,
      }),
    });
  }, [
    diffs,
    onResolveDiff,
    onRejectDiff,
    currentFile?.path,
    currentDiffIndex,
    onViewDiff,
    onRevealPreviewContext,
    previewRevealState,
  ]);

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
            {/* Breadcrumb: folder segments + filename */}
            <div className="editor-breadcrumb">
              {currentFile && (() => {
                const parts = currentFile.path.replace(/\\/g, "/").split("/").filter(Boolean);
                return parts.map((part, i) => (
                  <span key={i} className="breadcrumb-segment">
                    {i < parts.length - 1 ? (
                      <span className="breadcrumb-dir">{part}</span>
                    ) : (
                      <span className={["breadcrumb-file", isModified && "unsaved"].filter(Boolean).join(" ")}>
                        {part}
                        {isModified && <span className="breadcrumb-dot" title={isSaving ? "Saving…" : "Unsaved changes"}>{isSaving ? "○" : "●"}</span>}
                      </span>
                    )}
                    {i < parts.length - 1 && <span className="breadcrumb-sep">›</span>}
                  </span>
                ));
              })()}
            </div>

            {/* Right side: diff controls when diffs are present */}
            {diffs.length !== 0 && (
              <div id="diffOptions">
                <button className="diff-nav-btn" onClick={() => navigateDiff(-1)} title="Previous Change (Shift+F7)">↑</button>
                <span className="diff-nav-pos">{currentDiffIndex >= 0 ? currentDiffIndex + 1 : 0}/{diffs.length}</span>
                <button className="diff-nav-btn" onClick={() => navigateDiff(1)} title="Next Change (F7)">↓</button>
                <button className="diff-nav-btn accept" onClick={onResolveAllDiffs} title="Accept All Changes">Keep All</button>
                <button className="diff-nav-btn reject" onClick={() => onResolveAllDiffs(false)} title="Reject All Changes">Undo All</button>
              </div>
            )}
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
              data-editor-theme={resolveEditorTheme(editorThemeId, appThemeMode)}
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
