import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useMonaco } from "@monaco-editor/react";
import DiffEditor from "../components/MonacoDiffEditor";
import type { Monaco } from "@monaco-editor/react";
import type * as MonacoType from "monaco-editor";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { type DiffSessionHunk } from "../library/diff";
import {
  type EditorThemeId,
  resolveEditorTheme,
  getStoredEditorTheme,
  normalizeEditorTheme,
} from "../library/editorTheme";
import { getSettings } from "../components/Settings";
import { getTheme, normalizeThemeMode } from "../library/theme";
import {
  getThemeName,
  defineMonacoThemes,
} from "../library/monacoTheme";
import {
  getStoredDiffCollapseUnchangedRegions,
  getStoredDiffShowMovedBlocks,
} from "../library/diff";
import { getSharedMonacoDiffEditorOptions } from "../library/diff";
import { toFileUri } from "../library/monacoFileUri";
import { useTheme } from "../contexts/ThemeContext";
import RateLimitMessage from "./RateLimitMessage";
import Alert from "../components/Alert";
import { eventBus, Events } from "../library/eventBus";
import { editorZoomLevelToScale } from "../library/appZoom";
import LazySyntaxHighlighter from "../components/LazySyntaxHighlighter";
import { resolveApiUrl, agentHeaders, initDesktopConnection } from "../library/agentApi";
import { tauriImport } from "../library/tauriImport";
import { isTauri } from "../library/tauri";
import { getWorkspaceRoot } from "../library/workspaceIdentity";
import { openDefinitionLocation } from "../library/lsp/navigation";
import { normalizeFormattingEdits } from "../library/lsp/edits";
import MonacoTabEditor, { MONACO_LOADING_SPINNER } from "../components/MonacoTabEditor";
import { gitBlameProvider, formatBlameRelativeTime, type BlameInfo } from "../library/gitBlame";
import {
  registerMergeConflictCodeLensProvider,
  notifyMergeConflictThemeChanged,
} from "../library/mergeConflictCodeLens";
import {
  parseMergeConflicts,
  areMergeConflictBlocksEqual,
  type MergeConflictBlock,
} from "../library/mergeConflicts";

type LanguageOption = {
  label: string;
  value: string;
  compilerId: number | null;
  mode: null;
};

type CurrentFile = {
  path: string;
  type?: string;
  content?: string;
  name?: string;
  [key: string]: any;
};

type GdScriptLintDiagnostic = {
  line: number;
  severity: "error" | "warning";
  message: string;
  ruleId: string | null;
};

type LspDiagnostic = {
  range?: {
    start?: { line?: number; character?: number };
    end?: { line?: number; character?: number };
  };
  severity?: number;
  code?: string | number;
  source?: string;
  message?: string;
};

type LspNavigationLocation = {
  uri?: string;
  filePath?: string;
  line?: number;
  character?: number;
};

export const isGitDiffTrackableFile = (file?: CurrentFile | null): boolean => {
  const filePath = file?.path;
  if (!filePath || typeof filePath !== "string") {
    return false;
  }

  if (
    file?.isDiff ||
    file?.skipGitDiffTracking ||
    filePath.startsWith("diff://") ||
    filePath.startsWith("release://") ||
    filePath.startsWith("blob:") ||
    file?.type === "image" ||
    file?.type === "video" ||
    file?.type === "audio" ||
    file?.type === "pdf"
  ) {
    return false;
  }

  return true;
};

export const getGitGutterChangeKind = (
  hunk: Pick<DiffSessionHunk, "linesAdded" | "linesRemoved">,
): "added" | "modified" | "deleted" => {
  if (hunk.linesAdded === 0 && hunk.linesRemoved > 0) {
    return "deleted";
  }

  if (hunk.linesRemoved > 0) {
    return "modified";
  }

  return "added";
};

export const fetchGitDiffHunks = async (filePath: string): Promise<DiffSessionHunk[]> => {
  let payload: { hunks?: DiffSessionHunk[] } = {};

  if (isTauri()) {
    const { invoke } = await tauriImport("@tauri-apps/api/tauri");
    payload = await invoke("get_git_file_diff", {
      filePath,
    }) as {
      hunks?: DiffSessionHunk[];
    };
  } else {
    const response = await fetch(
      `${resolveApiUrl("/api/git/file-diff")}?path=${encodeURIComponent(filePath)}`,
      { cache: "no-store" },
    );

    if (!response.ok) {
      throw new Error(`git diff request failed: ${response.status}`);
    }

    payload = await response.json() as { hunks?: DiffSessionHunk[] };
  }

  return Array.isArray(payload?.hunks) ? payload.hunks : [];
};

export const fetchGdScriptDiagnostics = async (
  filePath: string,
  code: string,
  signal?: AbortSignal,
): Promise<GdScriptLintDiagnostic[]> => {
  await initDesktopConnection().catch(() => undefined);
  const desktopHeaders = agentHeaders();
  if (!desktopHeaders["X-Desktop-Token"]) {
    return [];
  }

  const response = await fetch(resolveApiUrl("/api/gdscript/lint"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...desktopHeaders,
    },
    body: JSON.stringify({ filePath, code }),
    signal,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : `gdscript lint request failed: ${response.status}`,
    );
  }

  if (payload?.available === false) {
    return [];
  }

  return Array.isArray(payload?.diagnostics) ? payload.diagnostics : [];
};

const LSP_SUPPORTED_FILE_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".py",
  ".java",
  ".cpp",
  ".c",
  ".go",
  ".rs",
  ".rb",
  ".php",
]);

const isLspTrackablePath = (filePath?: string | null): boolean => {
  if (!filePath || typeof filePath !== "string") {
    return false;
  }

  const normalizedPath = filePath.toLowerCase();
  for (const extension of LSP_SUPPORTED_FILE_EXTENSIONS) {
    if (normalizedPath.endsWith(extension)) {
      return true;
    }
  }

  return false;
};

const postLspRequest = async (
  endpoint: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown> | null> => {
  await initDesktopConnection().catch(() => undefined);
  const desktopHeaders = agentHeaders();
  if (!desktopHeaders["X-Desktop-Token"]) {
    return null;
  }

  const workspaceRoot =
    typeof payload.workspaceRoot === "string" && payload.workspaceRoot.trim().length > 0
      ? payload.workspaceRoot
      : getWorkspaceRoot({ allowVirtualRoot: false });

  const response = await fetch(resolveApiUrl(endpoint), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...desktopHeaders,
    },
    body: JSON.stringify(
      workspaceRoot
        ? { ...payload, workspaceRoot }
        : payload,
    ),
  });

  const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      typeof result.error === "string"
        ? result.error
        : `LSP request failed: ${response.status}`,
    );
  }

  return result;
};

const fetchLspDiagnostics = async (filePath: string): Promise<LspDiagnostic[]> => {
  const result = await postLspRequest("/api/agent/lsp/diagnostics", {
    filePath,
  });

  if (!result || !Array.isArray(result.diagnostics)) {
    return [];
  }

  return result.diagnostics as LspDiagnostic[];
};

const GIT_DIFF_POLL_BASE_INTERVAL_MS = 2000;
const GIT_DIFF_POLL_MAX_INTERVAL_MS = 30000;
const GIT_DIFF_POLL_MAX_BACKOFF_LEVEL = 4;

export const getGitDiffPollIntervalMs = (backoffLevel: number): number => {
  const normalizedLevel = Math.max(0, Math.min(backoffLevel, GIT_DIFF_POLL_MAX_BACKOFF_LEVEL));
  return Math.min(
    GIT_DIFF_POLL_BASE_INTERVAL_MS * (2 ** normalizedLevel),
    GIT_DIFF_POLL_MAX_INTERVAL_MS,
  );
};

export const dismissEditorOverlayMessage = (
  container?: ParentNode | null,
): boolean => {
  if (!container) {
    return false;
  }

  const overlayMessage = container.querySelector<HTMLElement>(
    ".monaco-editor-overlaymessage",
  );

  if (!overlayMessage) {
    return false;
  }

  overlayMessage.style.display = "none";
  overlayMessage.setAttribute("aria-hidden", "true");
  return true;
};

export const areGitDiffHunksEqual = (
  left: DiffSessionHunk[],
  right: DiffSessionHunk[],
): boolean => {
  if (left === right) {
    return true;
  }

  if (left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    const l = left[index];
    const r = right[index];

    if (
      l.id !== r.id ||
      l.newStart !== r.newStart ||
      l.newLines !== r.newLines ||
      l.oldStart !== r.oldStart ||
      l.oldLines !== r.oldLines ||
      l.modifiedRangeStart !== r.modifiedRangeStart ||
      l.modifiedRangeLines !== r.modifiedRangeLines
    ) {
      return false;
    }
  }

  return true;
};

type CursorMovePayload = {
  line: number;
  col: number;
  startLine: number;
  endLine: number;
};

type RevealDirection = "up" | "down";

type CodeEditorProps = {
  onEditorMount?: (editor: MonacoType.editor.IStandaloneCodeEditor, monaco: Monaco) => void;
  language: LanguageOption;
  code: string | string[];
  // eslint-disable-next-line no-unused-vars
  onChange?: (editor: unknown, data: { isUserInput: boolean }, newCode: string) => void;
  // eslint-disable-next-line no-unused-vars
  onSelectLanguage: (language: LanguageOption) => void;
  isRateLimited: boolean;
  diffs: DiffSessionHunk[];
  // eslint-disable-next-line no-unused-vars
  onResolveAllDiffs?: (acceptAll?: boolean) => void;
  waitingForDiffResolution?: boolean;
  onCloseDiffAlert?: () => void;
  // eslint-disable-next-line no-unused-vars
  onResolveDiff?: (hunk: DiffSessionHunk, ...args: any[]) => void;
  // eslint-disable-next-line no-unused-vars
  onRejectDiff?: (hunk: DiffSessionHunk, ...args: any[]) => void;
  onSuggestChanges?: unknown;
  currentFile?: CurrentFile | null;
  onSaveFile?: () => Promise<void | boolean> | void | boolean;
  // eslint-disable-next-line no-unused-vars
  onCursorMove?: (payload: CursorMovePayload) => void;
  isSidebarVisible?: boolean;
  currentDiffData?: unknown;
  onViewDiff?: () => void;
  activeHunkId?: string;
  // eslint-disable-next-line no-unused-vars
  onActiveDiffChange?: (hunkId?: string) => void;
  previewRevealState?: Record<string, unknown>;
  // eslint-disable-next-line no-unused-vars
  onRevealPreviewContext?: (blockId: string, direction: RevealDirection) => void;
  editorZoom?: number;
  onDirtyStateChange?: (filePath: string, isDirty: boolean) => void;
  // LSP status callbacks
  // eslint-disable-next-line no-unused-vars
  onLspStatusChange?: (status: "off" | "loading" | "ready" | "error") => void;
  // eslint-disable-next-line no-unused-vars
  onLspStatusMessageChange?: (message: string) => void;
  // eslint-disable-next-line no-unused-vars
  onLspLanguageChange?: (language: string) => void;
  // Footer state callbacks
  // eslint-disable-next-line no-unused-vars
  onCursorPositionChange?: (pos: { line: number; col: number }) => void;
  // eslint-disable-next-line no-unused-vars
  onSelectionInfoChange?: (info: { chars: number; lines: number }) => void;
  // eslint-disable-next-line no-unused-vars
  onTotalLinesChange?: (lines: number) => void;
  // eslint-disable-next-line no-unused-vars
  onOvertypeModeChange?: (mode: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onWordWrapChange?: (mode: "on" | "off") => void;
  // eslint-disable-next-line no-unused-vars
  onRenderWhitespaceChange?: (mode: "none" | "selection" | "all") => void;
  // eslint-disable-next-line no-unused-vars
  onTabSizeChange?: (size: number) => void;
  // eslint-disable-next-line no-unused-vars
  onInsertSpacesChange?: (value: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onFormatOnSaveChange?: (value: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onAutoSaveChange?: (value: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onShowRulerChange?: (value: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onShowLanguageDropdownChange?: (value: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onShowTabSizeDropdownChange?: (value: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onShowMarkdownPreviewChange?: (value: boolean) => void;
  // eslint-disable-next-line no-unused-vars
  onShowSvgPreviewChange?: (value: boolean) => void;
};

const SEARCH_HIGHLIGHT_DURATION =
  parseInt(
    getComputedStyle(document.documentElement)
      .getPropertyValue("--search-highlight-duration")
      .trim(),
  ) || 2000;

const DEFAULT_CODE_FONT_SIZE_BASE_PX = 12;

const getCodeFontSizeBasePx = (): number => {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--app-code-font-size-base")
    .trim();
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_CODE_FONT_SIZE_BASE_PX;
};

const getCodeEditorFontSizePx = (editorZoom = 0): number =>
  getCodeFontSizeBasePx() * editorZoomLevelToScale(editorZoom);

const readCssColorVar = (name: string, fallback: string): string => {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
};

const withAlpha = (color: string, alpha: number): string => {
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    const red = parseInt(color.slice(1, 3), 16);
    const green = parseInt(color.slice(3, 5), 16);
    const blue = parseInt(color.slice(5, 7), 16);
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  }

  if (/^#[0-9a-f]{3}$/i.test(color)) {
    const red = parseInt(`${color[1]}${color[1]}`, 16);
    const green = parseInt(`${color[2]}${color[2]}`, 16);
    const blue = parseInt(`${color[3]}${color[3]}`, 16);
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  }

  return color;
};

const getGitIndicatorColor = (
  kind: "added" | "modified" | "deleted",
): string => {
  if (kind === "deleted") {
    return readCssColorVar("--color-git-deleted", "#f85149");
  }

  if (kind === "modified") {
    return readCssColorVar("--color-git-modified", "#e3b341");
  }

  return readCssColorVar("--color-git-added", "#3fb950");
};

export const getActiveLineIndicatorColor = (themeMode: string): string =>
  withAlpha(getTheme(normalizeThemeMode(themeMode)).text.secondary, 0.45);

export const getScrollThumbLine = (
  scrollTop: number,
  scrollHeight: number,
  viewportHeight: number,
  lineCount: number,
): number | undefined => {
  if (lineCount < 1) {
    return undefined;
  }

  const maxScrollTop = Math.max(0, scrollHeight - viewportHeight);
  if (maxScrollTop <= 0) {
    return 1;
  }

  const normalizedScrollTop = Math.min(Math.max(0, scrollTop), maxScrollTop);
  const ratio = normalizedScrollTop / maxScrollTop;
  return Math.min(lineCount, Math.max(1, Math.round(ratio * (lineCount - 1)) + 1));
};

const LANGUAGES: LanguageOption[] = [
  { label: "Python", value: "python", compilerId: 116, mode: null },
  { label: "JavaScript", value: "javascript", compilerId: 112, mode: null },
  { label: "GDScript", value: "gdscript", compilerId: null, mode: null },
  { label: "Generic Code", value: "genericcode", compilerId: null, mode: null },
  { label: "TypeScript", value: "typescript", compilerId: null, mode: null },
  { label: "Node.js", value: "javascript", compilerId: 56, mode: null },
  { label: "Java", value: "java", compilerId: 10, mode: null },
  { label: "Ruby", value: "ruby", compilerId: 17, mode: null },
  { label: "PHP", value: "php", compilerId: 29, mode: null },
  { label: "C++", value: "cpp", compilerId: 1, mode: null },
  { label: "C", value: "c", compilerId: 11, mode: null },
  { label: "R", value: "r", compilerId: 117, mode: null },
  { label: "Bash", value: "shell", compilerId: 28, mode: null },
  { label: "C#", value: "csharp", compilerId: 86, mode: null },
  { label: "Objective-C", value: "objectivec", compilerId: 43, mode: null },
  { label: "Go", value: "go", compilerId: 114, mode: null },
  { label: "Perl", value: "perl", compilerId: 54, mode: null },
  { label: "Scala", value: "scala", compilerId: 39, mode: null },
  { label: "Haskell", value: "haskell", compilerId: 21, mode: null },
  { label: "Kotlin", value: "kotlin", compilerId: 47, mode: null },
  { label: "Rust", value: "rust", compilerId: 93, mode: null },
  { label: "SQL", value: "sql", compilerId: 52, mode: null },
  { label: "Swift", value: "swift", compilerId: 85, mode: null },
  { label: "XML", value: "xml", compilerId: null, mode: null },
  { label: "HTML", value: "html", compilerId: null, mode: null },
  { label: "CSS", value: "css", compilerId: null, mode: null },
  { label: "JSON", value: "json", compilerId: null, mode: null },
  { label: "Markdown", value: "markdown", compilerId: null, mode: null },
  { label: "Plain Text", value: "plaintext", compilerId: null, mode: null },
];

// Precomputed lookups keep detectLanguageFromFilename fast without per-call scans.
const LANGUAGE_BY_VALUE = new Map<string, LanguageOption>();
for (const language of LANGUAGES) {
  if (!LANGUAGE_BY_VALUE.has(language.value)) {
    LANGUAGE_BY_VALUE.set(language.value, language);
  }
}
const PLAINTEXT_LANGUAGE: LanguageOption =
  LANGUAGE_BY_VALUE.get("plaintext") ??
  { label: "Plain Text", value: "plaintext", compilerId: null, mode: null };
const GENERIC_CODE_LANGUAGE: LanguageOption =
  LANGUAGE_BY_VALUE.get("genericcode") ??
  { label: "Generic Code", value: "genericcode", compilerId: null, mode: null };
const JSON_LANGUAGE: LanguageOption =
  LANGUAGE_BY_VALUE.get("json") ?? LANGUAGES[0];

const PLAINTEXT_FILENAMES = new Set([
  ".gitignore", ".gitattributes", ".gitmodules", ".dockerignore",
  ".npmignore", ".eslintignore", ".prettierignore", ".stylelintignore",
  ".env", ".env.local", ".env.development", ".env.production", ".env.test",
  ".npmrc", ".yarnrc", ".nvmrc", ".node-version", ".editorconfig",
  ".htaccess", "Makefile", "Dockerfile", "Procfile", "Vagrantfile",
]);
const JSON_FILENAMES = new Set([
  ".eslintrc", ".prettierrc", ".stylelintrc", ".babelrc",
  ".browserslistrc", ".huskyrc", ".lintstagedrc",
]);
const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  py: "python", pyw: "python", gd: "gdscript", js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", mjs: "javascript", cjs: "javascript", java: "java", kt: "kotlin", scala: "scala", cpp: "cpp", cc: "cpp", cxx: "cpp", c: "c", h: "cpp", hpp: "cpp", hxx: "cpp", html: "html", htm: "html", css: "css", scss: "css", sass: "css", less: "css", xml: "xml", svg: "xml", json: "json", md: "markdown", markdown: "markdown", php: "php", rs: "rust", sql: "sql", rb: "ruby", sh: "shell", bash: "shell", zsh: "shell", cs: "csharp", go: "go", swift: "swift", m: "objectivec", r: "r", pl: "perl", hs: "haskell",
};

const detectLanguageFromFilename = (filename?: string | null): LanguageOption => {
  if (!filename) return PLAINTEXT_LANGUAGE;

  const lastSlashIndex = filename.lastIndexOf("/");
  const basename = lastSlashIndex >= 0 ? filename.slice(lastSlashIndex + 1) : filename;

  if (PLAINTEXT_FILENAMES.has(basename)) {
    return PLAINTEXT_LANGUAGE;
  }
  if (JSON_FILENAMES.has(basename)) {
    return JSON_LANGUAGE;
  }

  const lastDotIndex = basename.lastIndexOf(".");
  const extension =
    lastDotIndex > 0 ? basename.slice(lastDotIndex + 1).toLowerCase() : undefined;

  const detectedValue = extension ? EXTENSION_LANGUAGE_MAP[extension] : undefined;
  if (detectedValue) {
    const language = LANGUAGE_BY_VALUE.get(detectedValue);
    if (language) return language;
  }

  if (["package.json", "tsconfig.json", ".eslintrc"].some((f) => basename === f)) {
    return JSON_LANGUAGE;
  }

  if (extension) {
    return GENERIC_CODE_LANGUAGE;
  }

  return PLAINTEXT_LANGUAGE;
};

export { detectLanguageFromFilename, LANGUAGES, getCodeEditorFontSizePx };

/**
 * Shared Monaco editor options used across CodeEditor, DiffEditor, and
 * GitDiffEditor so font, scrollbar, padding, and rendering features are
 * visually consistent everywhere.
 */
export const getSharedMonacoEditorOptions = (
  editorZoom = 0,
  options?: { mouseWheelZoom?: boolean },
): Record<string, unknown> => ({
  // Keep Monaco aligned with the bundled font used by the terminal and code blocks.
  fontFamily: "JetBrains Mono",
  fontSize: getCodeEditorFontSizePx(editorZoom),
  mouseWheelZoom: options?.mouseWheelZoom ?? false,
  scrollbar: {
    vertical: "auto",
    horizontal: "auto",
    verticalScrollbarSize: 8,
    horizontalScrollbarSize: 8,
    useShadows: false,
    alwaysConsumeMouseWheel: false,
  },
  padding: { top: 10, bottom: 10 },
  find: { addExtraSpaceOnTop: false },
  renderLineHighlight: "all",
  bracketPairColorization: { enabled: true },
  folding: true,
  guides: { indentation: true, bracketPairs: true },
  stickyScroll: { enabled: true, defaultModel: "outlineModel" },
  smoothScrolling: true,
  cursorBlinking: "blink",
  cursorSmoothCaretAnimation: "off",
  fontLigatures: true,
  renderFinalNewline: "on",
  semanticHighlighting: { enabled: true },
});

export const getMonacoOverflowWidgetOptions = (): {
  fixedOverflowWidgets: boolean;
  overflowWidgetsDomNode?: HTMLElement;
} => {
  if (typeof document === "undefined") {
    return {
      fixedOverflowWidgets: false,
    };
  }

  // Always use fixedOverflowWidgets so hover/suggest widgets escape any
  // overflow:auto containers (including #codeMirrorContainer in Tauri mode).
  // position:fixed inside Tauri's WKWebView works correctly.
  return {
    fixedOverflowWidgets: true,
    overflowWidgetsDomNode: document.body,
  };
};

const mapLanguageToMonaco = (value?: string | null): string => {
  const map: Record<string, string> = {
    python: "python", javascript: "javascript", gdscript: "generic-code", genericcode: "generic-code", typescript: "typescript", java: "java", ruby: "ruby", php: "php", cpp: "cpp", c: "c", r: "plaintext", shell: "shell", csharp: "csharp", objectivec: "objective-c", go: "go", perl: "plaintext", scala: "plaintext", haskell: "plaintext", kotlin: "kotlin", rust: "rust", sql: "sql", swift: "swift", xml: "xml", html: "html", css: "css", json: "json", markdown: "markdown",
  };
  if (!value) return "plaintext";
  return map[value] || "plaintext";
};

const DECLARATION_DECORATION_LANGUAGES = new Set<string>([
  "python",
  "javascript",
  "typescript",
  "java",
  "php",
  "go",
  "kotlin",
  "rust",
  "csharp",
  "swift",
  "cpp",
  "c",
]);

const MAX_DECORATION_LINE_COUNT = 2000;
const MAX_DECORATION_TEXT_LENGTH = 200000;
const GDSCRIPT_MARKER_OWNER = "gdscript-lint";
const LSP_MARKER_OWNER = "lsp-diagnostics";
const SCRIPT_DIAGNOSTIC_MARKER_OWNERS = ["typescript", "javascript"] as const;
const GENERIC_MONACO_LANGUAGE_ID = "generic-code";

const configureMonacoScriptDiagnostics = (monacoNs: Monaco): void => {
  const defaults = (monacoNs.languages as MonacoType.languages.ILanguageExtensionPoint & {
    typescript?: {
      typescriptDefaults?: { setDiagnosticsOptions?: (options: unknown) => void };
      javascriptDefaults?: { setDiagnosticsOptions?: (options: unknown) => void };
    };
  }).typescript;
  const diagnosticOptions = {
    noSemanticValidation: true,
    noSyntaxValidation: true,
  };

  defaults?.typescriptDefaults?.setDiagnosticsOptions?.(diagnosticOptions);
  defaults?.javascriptDefaults?.setDiagnosticsOptions?.(diagnosticOptions);
};

const clearMonacoScriptMarkers = (
  monacoNs: Monaco,
  model: MonacoType.editor.ITextModel,
): void => {
  SCRIPT_DIAGNOSTIC_MARKER_OWNERS.forEach((owner) => {
    monacoNs.editor.setModelMarkers(model, owner, []);
  });
};

const createInlineWidget = (
  hunk: DiffSessionHunk,
  isActive: boolean,
  // eslint-disable-next-line no-unused-vars
  onAccept: (hunk: DiffSessionHunk) => void,
  // eslint-disable-next-line no-unused-vars
  onReject: (hunk: DiffSessionHunk) => void,
  onOpenDiff?: () => void,
) => {
  const container = document.createElement("div");
  container.className = ["cm-inline-diff-widget", isActive ? "active" : ""].filter(Boolean).join(" ");

  const summary = document.createElement("div");
  summary.className = "cm-inline-diff-summary";
  summary.textContent = hunk.preview || hunk.header || "Pending change";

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
    openDiffButton.textContent = "+";
    openDiffButton.title = "Open full diff";
    openDiffButton.setAttribute("aria-label", "Open full diff");
    openDiffButton.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      onOpenDiff();
    };
    actions.append(openDiffButton);
  }

  container.append(summary, actions);
  return container;
};

const CodeEditor = ({ language, code, onChange, onSelectLanguage, isRateLimited, diffs, onResolveAllDiffs, waitingForDiffResolution, onCloseDiffAlert, onResolveDiff, onRejectDiff, currentFile, onSaveFile, onCursorMove, isSidebarVisible, currentDiffData, onViewDiff, activeHunkId, onActiveDiffChange = () => {}, editorZoom, onDirtyStateChange, onLspStatusChange, onLspStatusMessageChange, onLspLanguageChange, onCursorPositionChange, onSelectionInfoChange, onTotalLinesChange, onOvertypeModeChange, onWordWrapChange, onRenderWhitespaceChange, onTabSizeChange, onInsertSpacesChange, onFormatOnSaveChange, onAutoSaveChange, onShowRulerChange, onShowLanguageDropdownChange, onShowTabSizeDropdownChange, onShowMarkdownPreviewChange, onShowSvgPreviewChange, onEditorMount }: CodeEditorProps) => {

  const { mode: appThemeMode } = useTheme();
  const monaco = useMonaco();
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() => getStoredEditorTheme());
  const [alertMessage, setAlertMessage] = useState("");
  const [cursorPosition, setCursorPosition] = useState({ line: 1, col: 1 });
  const [selectionInfo, setSelectionInfo] = useState({ chars: 0, lines: 0 });
  const [totalLines, setTotalLines] = useState(0);
  const [mergeConflictBlocks, setMergeConflictBlocks] = useState<MergeConflictBlock[]>([]);
  const mergeConflictBlocksRef = useRef<MergeConflictBlock[]>([]);
  const [activeMergeConflictIndex, setActiveMergeConflictIndex] = useState(0);
  // Parses conflict markers from `text` and only replaces the
  // `mergeConflictBlocks` state (which would otherwise trigger a rerender on
  // every keystroke, even for conflict-free files) when the block metadata
  // actually changed. `onDidChangeModelContent` fires per edit, so this keeps
  // typing from being a document-size-dependent rerender storm.
  const syncMergeConflictBlocks = useCallback((text: string) => {
    const parsed = parseMergeConflicts(text);
    if (!areMergeConflictBlocksEqual(mergeConflictBlocksRef.current, parsed)) {
      setMergeConflictBlocks(parsed);
    }
  }, []);
  const [showLanguageDropdown, setShowLanguageDropdown] = useState(false);
  const [showRuler, setShowRuler] = useState(false);
  const [isModified, setIsModified] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [currentDiffIndex, setCurrentDiffIndex] = useState(-1);
  const [wordWrap, setWordWrap] = useState<"on" | "off">("off");
  const [renderWhitespace, setRenderWhitespace] = useState<"none" | "selection" | "all">("none");
  const [tabSize, setTabSize] = useState(() => {
    try { return Number(getSettings().composerTabSize) || 2; } catch { return 2; }
  });
  const [insertSpaces, setInsertSpaces] = useState(() => {
    try { return Boolean(getSettings().composerInsertSpaces ?? true); } catch { return true; }
  });
  const [overtypeMode, setOvertypeMode] = useState(false);
  const [formatOnSave, setFormatOnSave] = useState(false);
  const [autoSave, setAutoSave] = useState(() => {
    try { return Boolean(getSettings().autoSave); } catch { return false; }
  });
  const [editorMouseWheelZoom, setEditorMouseWheelZoom] = useState(() => {
    try { return Boolean(getSettings().editorMouseWheelZoom); } catch { return false; }
  });
  const [columnSelection, setColumnSelection] = useState(false);
  const [showTabSizeDropdown, setShowTabSizeDropdown] = useState(false);
  const [showMarkdownPreview, setShowMarkdownPreview] = useState(false);
  const [showSvgPreview, setShowSvgPreview] = useState(false);
  const [gitTerminalDiffs, setGitTerminalDiffs] = useState<DiffSessionHunk[]>([]);
  const [gitDiffRefreshVersion, setGitDiffRefreshVersion] = useState(0);
  const [gitDiffPollBackoffLevel, setGitDiffPollBackoffLevel] = useState(0);
  const [diffCollapseUnchangedRegions, setDiffCollapseUnchangedRegions] = useState<boolean>(() =>
    getStoredDiffCollapseUnchangedRegions(false),
  );
  const [diffShowMovedBlocks, setDiffShowMovedBlocks] = useState<boolean>(() =>
    getStoredDiffShowMovedBlocks(false),
  );

  const activeMonacoTheme = useMemo(
    () => getThemeName(resolveEditorTheme(editorThemeId, appThemeMode), appThemeMode),
    [editorThemeId, appThemeMode],
  );
  const activeLineIndicatorColor = useMemo(
    () => getActiveLineIndicatorColor(resolveEditorTheme(editorThemeId, appThemeMode)),
    [editorThemeId, appThemeMode],
  );

  const editorRef = useRef<MonacoType.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const languageDropdownRef = useRef<HTMLDivElement | null>(null);
  const currentFileRef = useRef(currentFile);
  const diffsRef = useRef(diffs || []);
  const currentDiffIndexRef = useRef(-1);
  const onResolveDiffRef = useRef(onResolveDiff);
  const onRejectDiffRef = useRef(onRejectDiff);
  const onSaveFileRef = useRef(onSaveFile);
  const onViewDiffRef = useRef(onViewDiff);
  // eslint-disable-next-line no-unused-vars
  const navigateDiffRef = useRef<(direction: number) => boolean>(() => false);
  const resolveNearestDiffRef = useRef<
    // eslint-disable-next-line no-unused-vars
    (action: "accept" | "reject") => boolean
  >(() => false);
  const initialContentRef = useRef<string | null>(null);
  const highlightTimeoutRef = useRef<number | null>(null);
  const scrollIndicatorAnimationFrameRef = useRef<number | null>(null);
  const pendingScrollIndicatorLineRef = useRef<number | undefined>(undefined);
  const suppressChangeRef = useRef(false);

  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;

    const viewportPadding = 8;
    let animationFrameId: number | null = null;

    const keepCompactHelpInView = () => {
      animationFrameId = null;
      const editorContainer = document.querySelector<HTMLElement>("#codeMirrorContainer");
      const editorRect = editorContainer?.getBoundingClientRect();
      const bounds = editorRect ?? {
        top: 0,
        right: window.innerWidth,
        bottom: window.innerHeight,
        left: 0,
      };

      const minimap = document.querySelector<HTMLElement>(
        "#codeMirrorContainer .monaco-editor .minimap",
      );
      const minimapRect = minimap?.getBoundingClientRect();
      const rightEdgeBeforeMinimap =
        minimapRect && editorRect
          ? Math.max(0, editorRect.right - minimapRect.left)
          : 0;

      document
        .querySelectorAll<HTMLElement>(
          "#codeMirrorContainer .find-widget.visible",
        )
        .forEach((findWidget) => {
          findWidget.style.right = `${rightEdgeBeforeMinimap}px`;
        });

      document
        .querySelectorAll<HTMLElement>(
          ".workbench-hover-container .monaco-hover.workbench-hover.compact",
        )
        .forEach((hover) => {
          const findWidget = document.querySelector<HTMLElement>(
            "#codeMirrorContainer .find-widget.visible",
          );
          const findRect = findWidget?.getBoundingClientRect();
          hover.style.translate = "";
          const rect = hover.getBoundingClientRect();
          const translateX = Math.max(
            bounds.left + viewportPadding - rect.left,
            Math.min(0, bounds.right - viewportPadding - rect.right),
          );
          const viewportTranslateY = Math.max(
            bounds.top + viewportPadding - rect.top,
            Math.min(0, bounds.bottom - viewportPadding - rect.bottom),
          );
          const overlapsFindWidget =
            findRect && rect.bottom > findRect.top && rect.top < findRect.bottom;
          const collisionTranslateY = overlapsFindWidget
            ? findRect.top - rect.bottom - viewportPadding
            : 0;
          const translateY = Math.min(viewportTranslateY, collisionTranslateY);

          if (translateX !== 0 || translateY !== 0) {
            hover.style.translate = `${translateX}px ${translateY}px`;
          }
        });
    };

    const scheduleCorrection = () => {
      if (animationFrameId !== null) return;
      animationFrameId = requestAnimationFrame(keepCompactHelpInView);
    };

    const observer = new MutationObserver(scheduleCorrection);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", scheduleCorrection);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", scheduleCorrection);
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
    };
  }, []);
  const searchHighlightDecorationsRef = useRef<string[]>([]);
  const diffDecorationsRef = useRef<string[]>([]);
  const diffDecorationSignatureRef = useRef("");
  const activeLineIndicatorDecorationsRef = useRef<string[]>([]);
  const declarationNameDecorationsRef = useRef<string[]>([]);
  const inlineBlameDecorationsRef = useRef<string[]>([]);
  const inlineBlameRequestRef = useRef(0);
  const inlineBlameTimerRef = useRef<number | null>(null);
  const declarationDecorationTimerRef = useRef<number | null>(null);
  const declarationDecorationIdleCallbackRef = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const markdownPreviewByPathRef = useRef<Record<string, boolean>>({});
  const svgPreviewByPathRef = useRef<Record<string, boolean>>({});
  const formatOnSaveRef = useRef(false);
  const autoSaveRef = useRef(false);
  const tabSizeDropdownRef = useRef<HTMLDivElement | null>(null);
  const gitDiffsRef = useRef<DiffSessionHunk[]>([]);
  const gitDiffPathRef = useRef<string | null>(null);
  const lspDiagnosticsTimerRef = useRef<number | null>(null);
  const lspChangeTimerRef = useRef<number | null>(null);
  const lspOpenPathRef = useRef<string | null>(null);
  const lspNavigationProvidersRef = useRef<MonacoType.IDisposable[]>([]);
  const mergeConflictCodeLensProviderRef = useRef<MonacoType.IDisposable | null>(null);
  const resizeLayoutFrameRef = useRef<number | null>(null);
  const lastEditorLayoutSizeRef = useRef<{ width: number; height: number } | null>(null);
  const diffUIUpdateDebounceRef = useRef<number | null>(null);
  const [editorMountVersion, setEditorMountVersion] = useState(0);

  useEffect(() => {
    return () => {
      mergeConflictCodeLensProviderRef.current?.dispose();
      mergeConflictCodeLensProviderRef.current = null;
    };
  }, []);

  useEffect(() => {
    mergeConflictBlocksRef.current = mergeConflictBlocks;
    setActiveMergeConflictIndex((prev) =>
      mergeConflictBlocks.length === 0 ? 0 : Math.min(prev, mergeConflictBlocks.length - 1),
    );
  }, [mergeConflictBlocks]);

  // Memoize derived strings so they aren't recomputed on every render.
  // These are used by effects and JSX below; computing them once per content
  // change avoids redundant string joins and Monaco re-syncs.
  const markdownContent = useMemo(
    () => (Array.isArray(code) ? code.join("\n") : code || ""),
    [code],
  );
  const monacoLanguage = useMemo(
    () => mapLanguageToMonaco(language.value),
    [language.value],
  );

  const refreshGitTerminalDiffs = useCallback(() => {
    setGitDiffRefreshVersion((version) => version + 1);
  }, []);

  const clearLspMarkers = useCallback(() => {
    const editor = editorRef.current;
    const monacoNs = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monacoNs || !model) {
      return;
    }

    monacoNs.editor.setModelMarkers(model, LSP_MARKER_OWNER, []);
  }, []);

  const refreshLspDiagnostics = useCallback(async (filePath: string) => {
    const editor = editorRef.current;
    const monacoNs = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monacoNs || !model) {
      return;
    }

    try {
      const diagnostics = await fetchLspDiagnostics(filePath);
      if (
        currentFileRef.current?.path !== filePath ||
        editorRef.current?.getModel() !== model
      ) {
        return;
      }

      const markers = diagnostics.map((diagnostic) => {
        const startLine = (diagnostic.range?.start?.line ?? 0) + 1;
        const startCharacter = (diagnostic.range?.start?.character ?? 0) + 1;
        const endLine = (diagnostic.range?.end?.line ?? diagnostic.range?.start?.line ?? 0) + 1;
        const endCharacter = (diagnostic.range?.end?.character ?? diagnostic.range?.start?.character ?? 0) + 1;

        return {
          startLineNumber: Math.max(1, startLine),
          startColumn: Math.max(1, startCharacter),
          endLineNumber: Math.max(1, endLine),
          endColumn: Math.max(1, endCharacter),
          message:
            typeof diagnostic.message === "string" && diagnostic.message.length > 0
              ? diagnostic.message
              : "LSP diagnostic",
          severity:
            diagnostic.severity === 1
              ? monacoNs.MarkerSeverity.Error
              : diagnostic.severity === 2
                ? monacoNs.MarkerSeverity.Warning
                : diagnostic.severity === 3
                  ? monacoNs.MarkerSeverity.Info
                  : monacoNs.MarkerSeverity.Hint,
          source: diagnostic.source,
          code: diagnostic.code,
        };
      });

      monacoNs.editor.setModelMarkers(model, LSP_MARKER_OWNER, markers);
    } catch (error) {
      console.warn("LSP diagnostics refresh failed:", (error as Error).message);
    }
  }, []);

  const scheduleLspDiagnosticsRefresh = useCallback((filePath: string) => {
    if (lspDiagnosticsTimerRef.current !== null) {
      window.clearTimeout(lspDiagnosticsTimerRef.current);
    }

    lspDiagnosticsTimerRef.current = window.setTimeout(() => {
      lspDiagnosticsTimerRef.current = null;
      void refreshLspDiagnostics(filePath);
    }, 200);
  }, [refreshLspDiagnostics]);

  const openLspDocument = useCallback(async (filePath: string, text: string) => {
    onLspStatusChange?.("loading");
    onLspStatusMessageChange?.(`Starting ${language.label} server...`);
    onLspLanguageChange?.(language.label);
    try {
      const result = await postLspRequest("/api/agent/lsp/document/open", {
        filePath,
        text,
      });
      if (!result) {
        onLspStatusChange?.("off");
        onLspStatusMessageChange?.("Desktop token unavailable");
        return;
      }

      if (result.success === false) {
        onLspStatusChange?.("error");
        onLspStatusMessageChange?.("Language server unavailable for this file");
        return;
      }

      lspOpenPathRef.current = filePath;
      onLspStatusChange?.("ready");
      onLspStatusMessageChange?.(`${language.label} language server ready`);
    } catch (error) {
      onLspStatusChange?.("error");
      onLspStatusMessageChange?.((error as Error).message || "Failed to start language server");
      console.warn("LSP document open failed:", (error as Error).message);
    }
  }, [language.label, onLspStatusChange, onLspStatusMessageChange, onLspLanguageChange]);

  const closeLspDocument = useCallback(async (filePath: string) => {
    try {
      await postLspRequest("/api/agent/lsp/document/close", {
        filePath,
      });
      onLspStatusChange?.("off");
      onLspStatusMessageChange?.("");
    } catch (error) {
      console.warn("LSP document close failed:", (error as Error).message);
    }
  }, [onLspStatusChange, onLspStatusMessageChange]);

  const changeLspDocument = useCallback(async (filePath: string, text: string) => {
    try {
      const result = await postLspRequest("/api/agent/lsp/document/change", {
        filePath,
        text,
      });
      if (!result) {
        onLspStatusChange?.("off");
        onLspStatusMessageChange?.("Desktop token unavailable");
        return;
      }
      if (result.success === false) {
        onLspStatusChange?.("error");
        onLspStatusMessageChange?.("LSP sync failed");
      }
    } catch (error) {
      onLspStatusChange?.("error");
      onLspStatusMessageChange?.((error as Error).message || "LSP sync failed");
      console.warn("LSP document change failed:", (error as Error).message);
    }
  }, [onLspStatusChange, onLspStatusMessageChange]);

  const requestLspNavigationLocations = useCallback(async (
    endpoint: string,
    filePath: string,
    line: number,
    character: number,
    text?: string,
  ): Promise<LspNavigationLocation[]> => {
    const result = await postLspRequest(endpoint, {
      filePath,
      line,
      character,
      text,
    }).catch(() => null);

    const locations = result?.locations;
    return Array.isArray(locations) ? locations as LspNavigationLocation[] : [];
  }, []);

  const toMonacoUri = useCallback((monacoNs: Monaco, location: LspNavigationLocation) => {
    const uri = typeof location.uri === "string" && location.uri.length > 0
      ? location.uri
      : typeof location.filePath === "string" && location.filePath.length > 0
        ? toFileUri(location.filePath)
        : "";

    if (!uri) {
      return null;
    }

    try {
      return monacoNs.Uri.parse(uri);
    } catch {
      return null;
    }
  }, []);

  const toMonacoLocations = useCallback((monacoNs: Monaco, locations: LspNavigationLocation[]) => {
    return locations.flatMap((location) => {
      const uri = toMonacoUri(monacoNs, location);
      if (!uri) {
        return [];
      }

      const lineNumber = Math.max(1, location.line ?? 1);
      const column = Math.max(1, location.character ?? 1);

      return [{
        uri,
        range: new monacoNs.Range(lineNumber, column, lineNumber, column),
      }];
    });
  }, [toMonacoUri]);

  useEffect(() => {
    const monacoNs = monacoRef.current ?? monaco;
    if (!monacoNs) {
      return;
    }

    const monacoLanguage = mapLanguageToMonaco(language.value);
    if (!monacoLanguage || monacoLanguage === "plaintext") {
      lspNavigationProvidersRef.current.forEach((provider) => provider.dispose());
      lspNavigationProvidersRef.current = [];
      return;
    }

    lspNavigationProvidersRef.current.forEach((provider) => provider.dispose());

    const definitionProvider = monacoNs.languages.registerDefinitionProvider(monacoLanguage, {
      provideDefinition: async (
        model: MonacoType.editor.ITextModel,
        position: MonacoType.Position,
      ) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) {
          return [];
        }

        const locations = await requestLspNavigationLocations(
          "/api/agent/lsp/definition",
          filePath,
          position.lineNumber,
          position.column,
          model.getValue(),
        );

        return toMonacoLocations(monacoNs, locations);
      },
    });

    const declarationProviderRegistration = (monacoNs.languages as typeof monacoNs.languages & {
      registerDeclarationProvider?: typeof monacoNs.languages.registerDefinitionProvider;
    }).registerDeclarationProvider;

    const declarationProvider = declarationProviderRegistration?.call(monacoNs.languages, monacoLanguage, {
      provideDeclaration: async (
        model: MonacoType.editor.ITextModel,
        position: MonacoType.Position,
      ) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) {
          return [];
        }

        const locations = await requestLspNavigationLocations(
          "/api/agent/lsp/declaration",
          filePath,
          position.lineNumber,
          position.column,
          model.getValue(),
        );

        return toMonacoLocations(monacoNs, locations);
      },
    });

    lspNavigationProvidersRef.current = [definitionProvider, declarationProvider].filter(
      (provider): provider is MonacoType.IDisposable => Boolean(provider),
    );

    return () => {
      lspNavigationProvidersRef.current.forEach((provider) => provider.dispose());
      lspNavigationProvidersRef.current = [];
    };
  }, [language.value, monaco, requestLspNavigationLocations, toMonacoLocations]);

  const saveLspDocument = useCallback(async (filePath: string) => {
    try {
      const result = await postLspRequest("/api/agent/lsp/document/save", {
        filePath,
      });
      if (!result) {
        onLspStatusChange?.("off");
        onLspStatusMessageChange?.("Desktop token unavailable");
        return;
      }
      if (result.success === false) {
        onLspStatusChange?.("error");
        onLspStatusMessageChange?.("LSP save notification failed");
      }
    } catch (error) {
      onLspStatusChange?.("error");
      onLspStatusMessageChange?.((error as Error).message || "LSP save notification failed");
      console.warn("LSP document save failed:", (error as Error).message);
    }
  }, [onLspStatusChange, onLspStatusMessageChange]);

  useEffect(() => {
    if (!isGitDiffTrackableFile(currentFile) || diffs.length > 0) {
      return;
    }

    const intervalMs = getGitDiffPollIntervalMs(gitDiffPollBackoffLevel);

    // Back off polling when the file repeatedly reports no git diffs to avoid
    // unnecessary steady-state git endpoint load while keeping periodic refreshes.
    const intervalId = window.setInterval(() => {
      refreshGitTerminalDiffs();
    }, intervalMs);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    currentFile?.isDiff,
    currentFile?.path,
    currentFile?.type,
    diffs.length,
    gitDiffPollBackoffLevel,
    refreshGitTerminalDiffs,
  ]);

  const markdownFileName = currentFile?.name || currentFile?.path || "";
  const isMarkdownFile = /\.(md|markdown|mdx)$/i.test(markdownFileName) || language.value === "markdown";
  const isSvgFile = /\.svg$/i.test(markdownFileName) || language.value === "svg";

  useEffect(() => {
    if (!isMarkdownFile) {
      setShowMarkdownPreview(false);
      return;
    }

    const filePath = currentFile?.path;
    const defaultPreviewState = Boolean(currentFile?.preferMarkdownPreview);

    if (!filePath) {
      setShowMarkdownPreview(defaultPreviewState);
      return;
    }

    const rememberedPreviewState = markdownPreviewByPathRef.current[filePath];
    if (typeof rememberedPreviewState === "boolean") {
      setShowMarkdownPreview(rememberedPreviewState);
      return;
    }

    markdownPreviewByPathRef.current[filePath] = defaultPreviewState;
    setShowMarkdownPreview(defaultPreviewState);
  }, [isMarkdownFile, currentFile?.path, currentFile?.preferMarkdownPreview]);

  useEffect(() => {
    if (!isSvgFile) {
      setShowSvgPreview(false);
      return;
    }

    const filePath = currentFile?.path;
    const defaultPreviewState = Boolean(currentFile?.preferSvgPreview);

    if (!filePath) {
      setShowSvgPreview(defaultPreviewState);
      return;
    }

    const rememberedPreviewState = svgPreviewByPathRef.current[filePath];
    if (typeof rememberedPreviewState === "boolean") {
      setShowSvgPreview(rememberedPreviewState);
      return;
    }

    svgPreviewByPathRef.current[filePath] = defaultPreviewState;
    setShowSvgPreview(defaultPreviewState);
  }, [isSvgFile, currentFile?.path, currentFile?.preferSvgPreview]);

  const clampDiffIndex = (index: number, nextDiffs = diffsRef.current || []): number => {
    if (!nextDiffs.length) return -1;
    return Math.min(Math.max(index, 0), nextDiffs.length - 1);
  };

  const getDiffAnchorLine = (hunk: DiffSessionHunk) => Math.max(1, hunk?.modifiedRangeStart || hunk?.newStart || 1);

  const revealMergeConflictAtIndex = useCallback((index: number) => {
    const editor = editorRef.current;
    const blocks = mergeConflictBlocksRef.current;
    if (!editor || blocks.length === 0) return;
    const clamped = ((index % blocks.length) + blocks.length) % blocks.length;
    const lineNumber = blocks[clamped].startLine;
    editor.setPosition({ lineNumber, column: 1 });
    editor.revealLineInCenter(lineNumber);
    editor.focus();
    setActiveMergeConflictIndex(clamped);
  }, []);

  const revealDiffAtIndex = useCallback((index: number): boolean => {    const targetDiffs = diffsRef.current || [];
    const targetIndex = clampDiffIndex(index, targetDiffs);
    const editor = editorRef.current;
    if (targetIndex < 0 || !editor) {
      setCurrentDiffIndex(-1);
      currentDiffIndexRef.current = -1;
      return false;
    }

    const lineNumber = getDiffAnchorLine(targetDiffs[targetIndex]);
    editor.setPosition({ lineNumber, column: 1 });
    editor.revealLineInCenter(lineNumber);
    editor.focus();
    setCurrentDiffIndex(targetIndex);
    currentDiffIndexRef.current = targetIndex;
    return true;
  }, []);

  const getNearestDiffIndex = useCallback((): number => {
    const targetDiffs = diffsRef.current || [];
    const editor = editorRef.current;
    if (!targetDiffs.length || !editor) return -1;
    const lineNumber = editor.getPosition()?.lineNumber || 1;
    const containingIndex = targetDiffs.findIndex((hunk: DiffSessionHunk) => {
      const start = getDiffAnchorLine(hunk);
      const end = start + Math.max(1, hunk.modifiedRangeLines || 1) - 1;
      return lineNumber >= start && lineNumber <= end;
    });
    if (containingIndex >= 0) return containingIndex;
    const nextIndex = targetDiffs.findIndex((hunk: DiffSessionHunk) => lineNumber <= getDiffAnchorLine(hunk));
    if (nextIndex >= 0) return nextIndex;
    return currentDiffIndexRef.current >= 0 ? clampDiffIndex(currentDiffIndexRef.current, targetDiffs) : targetDiffs.length - 1;
  }, []);

  const navigateDiff = useCallback((direction: number): boolean => {
    const targetDiffs = diffsRef.current || [];
    if (!targetDiffs.length) return false;
    const baseIndex = currentDiffIndexRef.current >= 0 ? currentDiffIndexRef.current : getNearestDiffIndex();
    const nextIndex = direction > 0 ? (baseIndex + 1 + targetDiffs.length) % targetDiffs.length : (baseIndex - 1 + targetDiffs.length) % targetDiffs.length;
    return revealDiffAtIndex(nextIndex);
  }, [getNearestDiffIndex, revealDiffAtIndex]);

  const resolveNearestDiff = useCallback((action: "accept" | "reject") => {
    const nearestIndex = getNearestDiffIndex();
    const hunk = nearestIndex >= 0 ? (diffsRef.current || [])[nearestIndex] : undefined;
    if (!hunk) return false;
    if (action === "accept") onResolveDiffRef.current?.(hunk);
    else onRejectDiffRef.current?.(hunk);
    return true;
  }, [getNearestDiffIndex]);

  const resolveCurrentDiff = useCallback((action: "accept" | "reject") => {
    const targetDiffIndex =
      currentDiffIndexRef.current >= 0
        ? currentDiffIndexRef.current
        : getNearestDiffIndex();
    const targetDiff =
      targetDiffIndex >= 0 ? (diffsRef.current || [])[targetDiffIndex] : undefined;
    if (!targetDiff) return false;
    if (action === "accept") onResolveDiffRef.current?.(targetDiff);
    else onRejectDiffRef.current?.(targetDiff);
    return true;
  }, [getNearestDiffIndex]);

  const updateDiffUI = useCallback(() => {
    const editor = editorRef.current;
    const overlay = overlayRef.current;
    const monacoNs = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !overlay || !model || !monacoNs) return;

    const displayedDiffs =
      diffsRef.current.length > 0 ? diffsRef.current : gitDiffsRef.current;
    const nextDecorationSignature = displayedDiffs
      .map((hunk) => {
        const changeKind = getGitGutterChangeKind(hunk);
        const lineCount = Math.max(1, hunk.modifiedRangeLines || 1);
        const isActive = diffsRef.current.length > 0 && hunk.id === activeHunkId ? 1 : 0;
        return `${hunk.id}:${getDiffAnchorLine(hunk)}:${lineCount}:${changeKind}:${isActive}`;
      })
      .join("|");

    if (nextDecorationSignature !== diffDecorationSignatureRef.current) {
      const lineDecorations: MonacoType.editor.IModelDeltaDecoration[] = [];

      displayedDiffs.forEach((hunk: DiffSessionHunk, index: number) => {
        const isActive = hunk.id === activeHunkId;
        const startLine = getDiffAnchorLine(hunk);
        const lineCount = Math.max(1, hunk.modifiedRangeLines || 1);
        const changeKind = getGitGutterChangeKind(hunk);
        const indicatorColor = getGitIndicatorColor(changeKind);
        for (let offset = 0; offset < lineCount; offset += 1) {
          const lineNumber = Math.min(Math.max(1, startLine + offset), model.getLineCount());
          lineDecorations.push({
            range: new monacoNs.Range(lineNumber, 1, lineNumber, 1),
            options: {
              isWholeLine: true,
              className: [
                "cm-inline-diff-line",
                changeKind === "added"
                  ? "cm-inline-diff-line-added"
                  : changeKind === "deleted"
                    ? "cm-inline-diff-line-deleted"
                    : "cm-inline-diff-line-mixed",
                diffsRef.current.length > 0 && isActive ? "cm-inline-diff-line-active" : "",
                offset === 0 ? "cm-inline-diff-line-start" : "",
                index === displayedDiffs.length - 1 && offset === lineCount - 1 ? "cm-inline-diff-line-end" : "",
              ].filter(Boolean).join(" "),
              linesDecorationsClassName: [
                "cm-inline-diff-gutter",
                "dirty-diff-glyph",
                changeKind === "deleted"
                  ? "dirty-diff-deleted primary"
                  : changeKind === "modified"
                    ? "dirty-diff-modified primary"
                    : "dirty-diff-added primary",
                diffsRef.current.length > 0 && isActive ? "cm-inline-diff-gutter-active" : "",
                offset === 0 ? "cm-inline-diff-gutter-start" : "",
                index === displayedDiffs.length - 1 && offset === lineCount - 1 ? "cm-inline-diff-gutter-end" : "",
              ].filter(Boolean).join(" "),
              overviewRuler: {
                color: indicatorColor,
                position: monacoNs.editor.OverviewRulerLane.Right,
              },
              minimap: {
                color: indicatorColor,
                position: monacoNs.editor.MinimapPosition.Gutter,
              },
            },
          });
        }
      });

      diffDecorationsRef.current = editor.deltaDecorations(diffDecorationsRef.current, lineDecorations);
      diffDecorationSignatureRef.current = nextDecorationSignature;
    }

    const widgets: HTMLElement[] = [];
    (diffsRef.current || []).forEach((hunk: DiffSessionHunk) => {
      const widget = createInlineWidget(
        hunk,
        hunk.id === activeHunkId,
        (resolvedHunk: DiffSessionHunk) => onResolveDiffRef.current?.(resolvedHunk),
        (rejectedHunk: DiffSessionHunk) => onRejectDiffRef.current?.(rejectedHunk),
        onViewDiffRef.current,
      );
      const top = editor.getTopForLineNumber(getDiffAnchorLine(hunk)) + 2;
      widget.style.position = "absolute";
      widget.style.top = `${Math.max(0, top)}px`;
      widget.style.right = "12px";
      widgets.push(widget);
    });
    overlay.replaceChildren(...widgets);
    overlay.style.height = `${Math.max(editor.getScrollHeight(), editor.getLayoutInfo().height)}px`;
  }, [activeHunkId]);

  const updateDeclarationNameDecorations = useCallback(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const monacoNs = monacoRef.current;
    const monacoLanguage = mapLanguageToMonaco(language.value);

    if (!editor || !model || !monacoNs) {
      if (editor) {
        declarationNameDecorationsRef.current = editor.deltaDecorations(declarationNameDecorationsRef.current, []);
      }
      return;
    }

    const shouldDecorate =
      DECLARATION_DECORATION_LANGUAGES.has(monacoLanguage) &&
      model.getLineCount() <= MAX_DECORATION_LINE_COUNT &&
      model.getValueLength() <= MAX_DECORATION_TEXT_LENGTH;

    if (!shouldDecorate) {
      declarationNameDecorationsRef.current = editor.deltaDecorations(declarationNameDecorationsRef.current, []);
      return;
    }

    const decorations: MonacoType.editor.IModelDeltaDecoration[] = [];
    const definitionPatterns = [
      /^(\s*(?:async\s+)?)def\s+([A-Za-z_]\w*)/,
      /^(\s*)class\s+([A-Za-z_]\w*)/,
      /^(\s*)(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/,
      /^(\s*)(?:export\s+)?(?:class|interface|type)\s+([A-Za-z_$][\w$]*)/,
      /^(\s*)(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/,
      /^(\s*)(?:(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:const\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]+"\s+)?)?(?:fn|func|fun)\s+([A-Za-z_$][\w$]*)/,
      /^(\s*)(?:pub\s+)?(?:struct|enum|trait)\s+([A-Za-z_$][\w$]*)/,
      /^(\s*)(?:class|interface|struct|enum|record)\s+([A-Za-z_$][\w$]*)/,
    ];

    for (let lineNumber = 1; lineNumber <= model.getLineCount(); lineNumber += 1) {
      const lineText = model.getLineContent(lineNumber);

      for (const pattern of definitionPatterns) {
        const match = lineText.match(pattern);
        if (!match || match.index === undefined) continue;

        const name = match[2];
        if (!name) continue;

        const nameOffset = match[0].lastIndexOf(name);
        if (nameOffset < 0) continue;

        const startColumn = match.index + nameOffset + 1;
        decorations.push({
          range: new monacoNs.Range(lineNumber, startColumn, lineNumber, startColumn + name.length),
          options: {
            inlineClassName: "cm-declaration-name",
          },
        });

        // Patterns are ordered from specific to broad; decorate at most once per line.
        break;
      }
    }

    declarationNameDecorationsRef.current = editor.deltaDecorations(declarationNameDecorationsRef.current, decorations);
  }, [language.value]);

  const updateActiveLineIndicator = useCallback((lineNumber?: number) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const monacoNs = monacoRef.current;

    if (!editor || !model || !monacoNs) {
      return;
    }

    if (!lineNumber || lineNumber < 1) {
      activeLineIndicatorDecorationsRef.current = editor.deltaDecorations(
        activeLineIndicatorDecorationsRef.current,
        [],
      );
      return;
    }

    const clampedLineNumber = Math.min(lineNumber, model.getLineCount());
    activeLineIndicatorDecorationsRef.current = editor.deltaDecorations(
      activeLineIndicatorDecorationsRef.current,
      [
        {
          range: new monacoNs.Range(clampedLineNumber, 1, clampedLineNumber, 1),
          options: {
            overviewRuler: {
              color: activeLineIndicatorColor,
              position: monacoNs.editor.OverviewRulerLane.Full,
            },
          },
        },
      ],
    );
  }, [activeLineIndicatorColor]);

  const clearInlineBlame = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    inlineBlameDecorationsRef.current = editor.deltaDecorations(inlineBlameDecorationsRef.current, []);
  }, []);

  const scheduleInlineBlameClear = useCallback(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) {
      return;
    }

    queueMicrotask(() => {
      if (editorRef.current === editor && editor.getModel() === model) {
        clearInlineBlame();
      }
    });
  }, [clearInlineBlame]);

  const updateInlineBlame = useCallback((lineNumber?: number) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const monacoNs = monacoRef.current;
    const filePath = currentFileRef.current?.path;

    if (!editor || !model || !monacoNs || !lineNumber || lineNumber < 1 || !filePath) {
      clearInlineBlame();
      return;
    }

    const requestId = ++inlineBlameRequestRef.current;
    gitBlameProvider
      .blameLine(filePath, lineNumber)
      .then((blame: BlameInfo | null) => {
        // Ignore stale responses from a since-superseded cursor move or file switch.
        if (requestId !== inlineBlameRequestRef.current || currentFileRef.current?.path !== filePath) {
          return;
        }

        if (!blame) {
          clearInlineBlame();
          return;
        }

        const label = blame.isUncommitted
          ? "Uncommitted changes"
          : `${blame.author}, ${formatBlameRelativeTime(blame.timestamp)} • ${blame.summary}`;

        const clampedLineNumber = Math.min(lineNumber, model.getLineCount());
        const lineLength = model.getLineMaxColumn(clampedLineNumber);
        inlineBlameDecorationsRef.current = editor.deltaDecorations(
          inlineBlameDecorationsRef.current,
          [
            {
              range: new monacoNs.Range(clampedLineNumber, lineLength, clampedLineNumber, lineLength),
              options: {
                isWholeLine: false,
                showIfCollapsed: true,
                after: {
                  content: `\u2003${label}`,
                  inlineClassName: "cm-inline-blame",
                },
              },
            },
          ],
        );
      })
      .catch(() => {
        if (requestId === inlineBlameRequestRef.current) {
          clearInlineBlame();
        }
      });
  }, [clearInlineBlame]);

  const scheduleInlineBlame = useCallback((lineNumber?: number) => {
    if (inlineBlameTimerRef.current !== null) {
      window.clearTimeout(inlineBlameTimerRef.current);
    }
    // Debounce so rapid cursor movement (e.g. holding an arrow key) doesn't
    // trigger a blame lookup per line.
    inlineBlameTimerRef.current = window.setTimeout(() => {
      inlineBlameTimerRef.current = null;
      updateInlineBlame(lineNumber);
    }, 150);
  }, [updateInlineBlame]);

  const scheduleActiveLineIndicator = useCallback((lineNumber?: number) => {
    pendingScrollIndicatorLineRef.current = lineNumber;

    if (scrollIndicatorAnimationFrameRef.current !== null) {
      return;
    }

    scrollIndicatorAnimationFrameRef.current = window.requestAnimationFrame(() => {
      scrollIndicatorAnimationFrameRef.current = null;
      updateActiveLineIndicator(pendingScrollIndicatorLineRef.current);
    });
  }, [updateActiveLineIndicator]);

  const scheduleDeclarationNameDecorations = useCallback(() => {
    const win = window as Window & {
      requestIdleCallback?: (
        callback: IdleRequestCallback,
        options?: IdleRequestOptions,
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    if (declarationDecorationTimerRef.current) {
      win.clearTimeout(declarationDecorationTimerRef.current);
    }
    if (declarationDecorationIdleCallbackRef.current) {
      win.cancelIdleCallback?.(declarationDecorationIdleCallbackRef.current);
      declarationDecorationIdleCallbackRef.current = null;
    }

    // Debounce decoration updates with 200ms delay to avoid jank during rapid typing.
    // Use requestIdleCallback when available so scans yield to user interactions.
    const scheduleCallback = () => {
      if (win.requestIdleCallback) {
        // requestIdleCallback yields to user interactions; timeout ensures scan completes
        declarationDecorationIdleCallbackRef.current = win.requestIdleCallback(() => {
          declarationDecorationIdleCallbackRef.current = null;
          updateDeclarationNameDecorations();
        }, { timeout: 500 });
      } else {
        // Fallback: defer with 50ms instead of 0 to reduce jank on slower devices
        // Allows browser more time to handle user input before regex scan
        declarationDecorationTimerRef.current = win.setTimeout(() => {
          declarationDecorationTimerRef.current = null;
          updateDeclarationNameDecorations();
        }, 50);
      }
    };
    // Initial 200ms debounce ensures we batch rapid edits before scheduling
    declarationDecorationTimerRef.current = win.setTimeout(scheduleCallback, 200);
  }, [updateDeclarationNameDecorations]);

  useEffect(() => {
    diffsRef.current = diffs || [];
  }, [diffs]);

  useEffect(() => {
    const filePath = currentFile?.path;
    if (
      diffs.length > 0 ||
      !isGitDiffTrackableFile(currentFile) ||
      !filePath ||
      typeof filePath !== "string"
    ) {
      gitDiffPathRef.current = null;
      setGitTerminalDiffs([]);
      setGitDiffPollBackoffLevel(0);
      return;
    }

    let isCancelled = false;

    // Only clear when switching files; do not clear on each refresh tick.
    if (gitDiffPathRef.current !== filePath) {
      gitDiffPathRef.current = filePath;
      setGitTerminalDiffs([]);
      setGitDiffPollBackoffLevel(0);
    }

    fetchGitDiffHunks(filePath)
      .then((hunks) => {
        if (isCancelled) {
          return;
        }

        setGitDiffPollBackoffLevel((previousLevel) => {
          if (hunks.length > 0) {
            return previousLevel === 0 ? previousLevel : 0;
          }

          return previousLevel >= GIT_DIFF_POLL_MAX_BACKOFF_LEVEL
            ? previousLevel
            : previousLevel + 1;
        });

        setGitTerminalDiffs((previous) =>
          areGitDiffHunksEqual(previous, hunks) ? previous : hunks,
        );
      })
      .catch(() => {
        if (!isCancelled) {
          // Failed requests (e.g. backend down) back off to the slowest tier.
          setGitDiffPollBackoffLevel(GIT_DIFF_POLL_MAX_BACKOFF_LEVEL);
          setGitTerminalDiffs((previous) =>
            previous.length === 0 ? previous : [],
          );
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [currentFile?.isDiff, currentFile?.path, currentFile?.type, diffs.length, gitDiffRefreshVersion]);

  useEffect(() => {
    if (diffs.length > 0) {
      gitDiffsRef.current = [];
      updateDiffUI();
      return;
    }

    if (gitTerminalDiffs.length > 0) {
      gitDiffsRef.current = gitTerminalDiffs;
      updateDiffUI();
      return;
    }

    gitDiffsRef.current = [];
    updateDiffUI();
  }, [diffs.length, gitTerminalDiffs, updateDiffUI]);

  useEffect(() => {
    onResolveDiffRef.current = onResolveDiff;
  }, [onResolveDiff]);

  useEffect(() => {
    onRejectDiffRef.current = onRejectDiff;
  }, [onRejectDiff]);

  useEffect(() => {
    onSaveFileRef.current = onSaveFile;
  }, [onSaveFile]);

  useEffect(() => {
    onViewDiffRef.current = onViewDiff;
  }, [onViewDiff]);

  useEffect(() => {
    navigateDiffRef.current = navigateDiff;
  }, [navigateDiff]);

  useEffect(() => {
    resolveNearestDiffRef.current = resolveNearestDiff;
  }, [resolveNearestDiff]);

  useEffect(() => {
    currentFileRef.current = currentFile;
  }, [currentFile]);

  useEffect(() => { formatOnSaveRef.current = formatOnSave; }, [formatOnSave]);
  useEffect(() => { autoSaveRef.current = autoSave; }, [autoSave]);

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
    const nextHunkId = currentDiffIndex >= 0 && diffs?.[currentDiffIndex] ? diffs[currentDiffIndex].id : undefined;
    if (nextHunkId !== activeHunkId) onActiveDiffChange(nextHunkId);
  }, [activeHunkId, currentDiffIndex, diffs, onActiveDiffChange]);

  useEffect(() => {
    if (!activeHunkId || !diffs?.length) return;
    const targetIndex = diffs.findIndex((diff: DiffSessionHunk) => diff.id === activeHunkId);
    if (targetIndex >= 0 && targetIndex !== currentDiffIndexRef.current) revealDiffAtIndex(targetIndex);
  }, [activeHunkId, diffs, revealDiffAtIndex]);

  useEffect(() => { editorRef.current?.updateOptions({ wordWrap }); }, [wordWrap]);
  useEffect(() => { editorRef.current?.updateOptions({ renderWhitespace }); }, [renderWhitespace]);
  useEffect(() => { editorRef.current?.updateOptions({ columnSelection }); }, [columnSelection]);
  useEffect(() => { editorRef.current?.updateOptions({ mouseWheelZoom: editorMouseWheelZoom }); }, [editorMouseWheelZoom]);
  useEffect(() => { editorRef.current?.updateOptions({ cursorStyle: overtypeMode ? "block" : "line" }); }, [overtypeMode]);
  useEffect(() => {
    if (editorZoom === undefined) return;
    const fontSize = getCodeEditorFontSizePx(editorZoom);
    editorRef.current?.updateOptions({ fontSize });
  }, [editorZoom]);
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (model) model.updateOptions({ tabSize, insertSpaces });
  }, [tabSize, insertSpaces]);

  useEffect(() => {
    if (!monaco) return;

    defineMonacoThemes(monaco);
    monaco.editor.setTheme(activeMonacoTheme);
    // Overview-ruler/minimap merge-conflict marks are resolved from CSS
    // custom properties, not `var(...)`, so switching themes doesn't
    // repaint them on its own — force a CodeLens refresh here. This effect
    // is a descendant of ThemeProvider, and React flushes passive effects
    // bottom-up (children before ancestors), so if we called
    // notifyMergeConflictThemeChanged synchronously here it would run
    // before ThemeProvider's own effect has written the new CSS custom
    // properties to the document root, sampling stale colors. Defer to a
    // rAF so it runs after all passive effects (including the ancestor's)
    // have committed.
    const rafId = requestAnimationFrame(() => notifyMergeConflictThemeChanged(monaco));
    return () => cancelAnimationFrame(rafId);
  }, [activeMonacoTheme, monaco]);

  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const settingsEvent = event as CustomEvent<{ key?: string; value?: unknown }>;
      const key = settingsEvent?.detail?.key;
      const value = settingsEvent?.detail?.value;

      // Handle editor theme changes
      if (key === "editorTheme") {
        const changedThemeId = normalizeEditorTheme(value as string);
        setEditorThemeId(changedThemeId);
        monacoRef.current?.editor.setTheme(getThemeName(resolveEditorTheme(changedThemeId, appThemeMode), appThemeMode));
        if (monacoRef.current) notifyMergeConflictThemeChanged(monacoRef.current);
      }

      // Handle auto-save toggle
      if (key === "autoSave") {
        setAutoSave(Boolean(value));
      }

      if (key === "editorMouseWheelZoom") {
        setEditorMouseWheelZoom(Boolean(value));
      }

      // Handle tab size changes (shared with composer)
      if (key === "composerTabSize") {
        const parsed = parseInt(String(value), 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          setTabSize(parsed);
        }
      }

      // Handle insert-spaces toggle
      if (key === "composerInsertSpaces") {
        setInsertSpaces(Boolean(value));
      }

      if (key === "diffCollapseUnchangedRegions") {
        setDiffCollapseUnchangedRegions(value === true);
      }

      if (key === "diffShowMovedBlocks") {
        setDiffShowMovedBlocks(value === true);
      }
    };
    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, [appThemeMode, editorZoom]);

  // Sync footer state to parent (App)
  useEffect(() => { onCursorPositionChange?.(cursorPosition); }, [cursorPosition, onCursorPositionChange]);
  useEffect(() => { onSelectionInfoChange?.(selectionInfo); }, [selectionInfo, onSelectionInfoChange]);
  useEffect(() => { onTotalLinesChange?.(totalLines); }, [totalLines, onTotalLinesChange]);
  useEffect(() => { onOvertypeModeChange?.(overtypeMode); }, [overtypeMode, onOvertypeModeChange]);
  useEffect(() => { onWordWrapChange?.(wordWrap); }, [wordWrap, onWordWrapChange]);
  useEffect(() => { onRenderWhitespaceChange?.(renderWhitespace); }, [renderWhitespace, onRenderWhitespaceChange]);
  useEffect(() => { onTabSizeChange?.(tabSize); }, [tabSize, onTabSizeChange]);
  useEffect(() => { onInsertSpacesChange?.(insertSpaces); }, [insertSpaces, onInsertSpacesChange]);
  useEffect(() => { onFormatOnSaveChange?.(formatOnSave); }, [formatOnSave, onFormatOnSaveChange]);
  useEffect(() => { onAutoSaveChange?.(autoSave); }, [autoSave, onAutoSaveChange]);
  useEffect(() => { onShowRulerChange?.(showRuler); }, [showRuler, onShowRulerChange]);
  useEffect(() => { onShowLanguageDropdownChange?.(showLanguageDropdown); }, [showLanguageDropdown, onShowLanguageDropdownChange]);
  useEffect(() => { onShowTabSizeDropdownChange?.(showTabSizeDropdown); }, [showTabSizeDropdown, onShowTabSizeDropdownChange]);
  useEffect(() => { onShowMarkdownPreviewChange?.(showMarkdownPreview); }, [showMarkdownPreview, onShowMarkdownPreviewChange]);
  useEffect(() => { onShowSvgPreviewChange?.(showSvgPreview); }, [showSvgPreview, onShowSvgPreviewChange]);

  useEffect(() => {
    monacoRef.current?.editor.setTheme(activeMonacoTheme);
    // See the comment on the defineMonacoThemes effect above: defer past
    // this render's passive-effect flush so ThemeProvider's ancestor effect
    // (which writes the new CSS custom properties) has already committed.
    const rafId = requestAnimationFrame(() => {
      if (monacoRef.current) notifyMergeConflictThemeChanged(monacoRef.current);
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeMonacoTheme]);

  const handleEditorBeforeMount = useCallback((monacoNs: Monaco) => {
    defineMonacoThemes(monacoNs);
    configureMonacoScriptDiagnostics(monacoNs);
    monacoNs.editor.setTheme(activeMonacoTheme);
  }, [activeMonacoTheme]);

  useEffect(() => {
    const normalizePathForCompare = (value: string) => {
      const withoutUri = value.replace(/^file:\/\//, "");
      const decoded = (() => {
        try {
          return decodeURIComponent(withoutUri);
        } catch {
          return withoutUri;
        }
      })();
      return decoded.replace(/\\/g, "/");
    };

    const isSamePath = (a: string, b: string) => {
      const na = normalizePathForCompare(a);
      const nb = normalizePathForCompare(b);
      if (na === nb) return true;
      return na.endsWith(`/${nb}`) || nb.endsWith(`/${na}`);
    };

    const unsubscribe = eventBus.subscribe(Events.EDITOR_SCROLL_TO_LINE, (payload) => {
      const { line, file } = (payload || {}) as { line?: number; file?: string };
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!editor || !model) return;
      if (
        file &&
        currentFileRef.current?.path &&
        !isSamePath(file, currentFileRef.current.path)
      ) return;

      const targetLine = Math.min(Math.max(1, line || 1), model.getLineCount());
      editor.setPosition({ lineNumber: targetLine, column: 1 });
      editor.revealLineInCenter(targetLine);
      editor.focus();

      const monacoNs = monacoRef.current;
      if (!monacoNs) return;
      searchHighlightDecorationsRef.current = editor.deltaDecorations(searchHighlightDecorationsRef.current, [{ range: new monacoNs.Range(targetLine, 1, targetLine, 1), options: { isWholeLine: true, className: "cm-search-highlight-line" } }]);
      if (highlightTimeoutRef.current) window.clearTimeout(highlightTimeoutRef.current);
      highlightTimeoutRef.current = window.setTimeout(() => {
        searchHighlightDecorationsRef.current = editor.deltaDecorations(searchHighlightDecorationsRef.current, []);
      }, SEARCH_HIGHLIGHT_DURATION);
    });

    return () => {
      if (unsubscribe) unsubscribe();
      if (highlightTimeoutRef.current) window.clearTimeout(highlightTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.EDITOR_ALERT, (payload) => {
      if (typeof payload === "string") {
        setAlertMessage(payload);
        return;
      }

      const message =
        payload &&
          typeof payload === "object" &&
          "message" in (payload as { message?: unknown })
          ? (payload as { message?: unknown }).message
          : undefined;

      if (typeof message === "string" && message.length > 0) {
        setAlertMessage(message);
      }
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const newCode = markdownContent;
    const model = editor.getModel();
    if (!model) return;
    // Skip the expensive pushEditOperations when the model already has the
    // correct content — @monaco-editor/react's `value` prop already handles
    // syncing, so this effect only needs to run for path changes / external
    // overrides. Checking model.getValue() first avoids a full-document
    // replace on every keystroke-driven re-render.
    if (model.getValue() === newCode) {
      scheduleDeclarationNameDecorations();
      updateActiveLineIndicator(editor.getPosition()?.lineNumber || 1);
      scheduleInlineBlame(editor.getPosition()?.lineNumber || 1);
      return;
    }
    if (initialContentRef.current !== newCode) {
      const activeModel = editor.getModel();
      if (!activeModel) return;
      suppressChangeRef.current = true;
      activeModel.pushEditOperations([], [{ range: activeModel.getFullModelRange(), text: newCode }], () => null);
      suppressChangeRef.current = false;
      initialContentRef.current = newCode;
      setIsModified(false);
    }
    scheduleDeclarationNameDecorations();
    updateActiveLineIndicator(editor.getPosition()?.lineNumber || 1);
    scheduleInlineBlame(editor.getPosition()?.lineNumber || 1);
    // `editorMountVersion` re-runs this effect once Monaco has actually mounted.
    // Without it the first file opened from the explorer bails out at the
    // `editorRef.current` guard above and never gets declaration decorations.
  }, [markdownContent, currentFile?.path, editorMountVersion, scheduleDeclarationNameDecorations, updateActiveLineIndicator, scheduleInlineBlame]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const monacoNs = monacoRef.current;
    if (!editor || !model || !monacoNs) return;
    monacoNs.editor.setModelLanguage(model, mapLanguageToMonaco(language.value));
    clearMonacoScriptMarkers(monacoNs, model);
    scheduleDeclarationNameDecorations();
    updateActiveLineIndicator(editor.getPosition()?.lineNumber || 1);
  }, [language, editorMountVersion, scheduleDeclarationNameDecorations, updateActiveLineIndicator]);

  useEffect(() => {
    updateActiveLineIndicator(editorRef.current?.getPosition()?.lineNumber || 1);
  }, [activeLineIndicatorColor, updateActiveLineIndicator]);

  useEffect(() => {
    const editor = editorRef.current;
    const filePath = currentFile?.path;
    if (!editor || !filePath || !isLspTrackablePath(filePath)) {
      clearLspMarkers();
      onLspStatusChange?.("off");
      onLspStatusMessageChange?.(filePath ? "No LSP for this file type" : "No file open");
      return;
    }

    const text = editor.getValue();
    const previousPath = lspOpenPathRef.current;

    if (previousPath && previousPath !== filePath) {
      void closeLspDocument(previousPath);
    }

    void openLspDocument(filePath, text);
    scheduleLspDiagnosticsRefresh(filePath);

    return () => {
      if (lspOpenPathRef.current === filePath) {
        void closeLspDocument(filePath);
        lspOpenPathRef.current = null;
      }
    };
  }, [
    clearLspMarkers,
    closeLspDocument,
    currentFile?.path,
    openLspDocument,
    scheduleLspDiagnosticsRefresh,
  ]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const monacoNs = monacoRef.current;
    if (!editor || !model || !monacoNs) {
      return;
    }

    const filePath = currentFile?.path || currentFile?.name || "";
    const isGdScriptFile = /\.gd$/i.test(filePath);

    if (!isGdScriptFile) {
      monacoNs.editor.setModelMarkers(model, GDSCRIPT_MARKER_OWNER, []);
      return;
    }

    monacoNs.editor.setModelMarkers(model, LSP_MARKER_OWNER, []);

    // GDScript files use custom server-side linting. Ensure JS/TS diagnostics
    // don't leak into this model when language mappings change.
    SCRIPT_DIAGNOSTIC_MARKER_OWNERS.forEach((owner) => {
      monacoNs.editor.setModelMarkers(model, owner, []);
    });

    const codeText = Array.isArray(code) ? code.join("\n") : code || "";
    const controller = new AbortController();
    const timeoutId = window.setTimeout(async () => {
      try {
        const diagnostics = await fetchGdScriptDiagnostics(
          filePath,
          codeText,
          controller.signal,
        );

        if (
          controller.signal.aborted ||
          currentFileRef.current?.path !== currentFile?.path ||
          editorRef.current?.getModel() !== model
        ) {
          return;
        }

        monacoNs.editor.setModelMarkers(
          model,
          GDSCRIPT_MARKER_OWNER,
          diagnostics.map((diagnostic) => {
            const lineNumber = Math.min(
              Math.max(1, diagnostic.line || 1),
              model.getLineCount(),
            );
            const endColumn = model.getLineMaxColumn(lineNumber);
            const message = diagnostic.ruleId
              ? `${diagnostic.message} (${diagnostic.ruleId})`
              : diagnostic.message;

            return {
              startLineNumber: lineNumber,
              startColumn: 1,
              endLineNumber: lineNumber,
              endColumn,
              message,
              severity:
                diagnostic.severity === "warning"
                  ? monacoNs.MarkerSeverity.Warning
                  : monacoNs.MarkerSeverity.Error,
            };
          }),
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          console.warn("GDScript linting failed:", (error as Error).message);
        }
      }
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [code, currentFile?.name, currentFile?.path]);

  useEffect(() => {
    const win = window as Window & {
      cancelIdleCallback?: (handle: number) => void;
    };

    return () => {
      if (declarationDecorationTimerRef.current) {
        win.clearTimeout(declarationDecorationTimerRef.current);
      }
      if (declarationDecorationIdleCallbackRef.current) {
        win.cancelIdleCallback?.(declarationDecorationIdleCallbackRef.current);
      }
      if (scrollIndicatorAnimationFrameRef.current !== null) {
        win.cancelAnimationFrame(scrollIndicatorAnimationFrameRef.current);
      }
      if (resizeLayoutFrameRef.current !== null) {
        win.cancelAnimationFrame(resizeLayoutFrameRef.current);
      }
      if (lspDiagnosticsTimerRef.current !== null) {
        win.clearTimeout(lspDiagnosticsTimerRef.current);
      }
      if (lspChangeTimerRef.current !== null) {
        win.clearTimeout(lspChangeTimerRef.current);
      }
      if (inlineBlameTimerRef.current !== null) {
        win.clearTimeout(inlineBlameTimerRef.current);
      }

      const openPath = lspOpenPathRef.current;
      if (openPath) {
        void closeLspDocument(openPath);
        lspOpenPathRef.current = null;
      }
    };
  }, [closeLspDocument]);

  useEffect(() => {
    // Debounce updateDiffUI calls to prevent minimap flicker during rapid updates (streaming, etc)
    if (diffUIUpdateDebounceRef.current !== null) {
      clearTimeout(diffUIUpdateDebounceRef.current);
    }
    diffUIUpdateDebounceRef.current = window.setTimeout(() => {
      updateDiffUI();
      diffUIUpdateDebounceRef.current = null;
    }, 16); // ~1 frame at 60fps

    return () => {
      if (diffUIUpdateDebounceRef.current !== null) {
        clearTimeout(diffUIUpdateDebounceRef.current);
        diffUIUpdateDebounceRef.current = null;
      }
    };
  }, [diffs, currentDiffIndex, activeHunkId, updateDiffUI]);

  useEffect(() => {
    const path = currentFile?.path;
    if (!path || currentFile?.isDiff) {
      return;
    }

    onDirtyStateChange?.(path, isModified);
  }, [currentFile?.isDiff, currentFile?.path, isModified, onDirtyStateChange]);

  // Recompute conflict-marker blocks when switching files (the content-change
  // listener only fires on this model's own edits, not on model swaps).
  useEffect(() => {
    const model = editorRef.current?.getModel();
    syncMergeConflictBlocks(model ? model.getValue() : "");
    setActiveMergeConflictIndex(0);
  }, [currentFile?.path, editorMountVersion, syncMergeConflictBlocks]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    const getEditorNode = () => {
      if (typeof (editor as any).getDomNode !== "function") {
        return null;
      }
      return editor.getDomNode();
    };

    const clearFrozenRightEdgePosition = () => {
      const container = editorContainerRef.current;
      const editorNode = getEditorNode();
      const rightEdgeElements = editorNode?.querySelectorAll<HTMLElement>(
        ".minimap, .decorationsOverviewRuler, .monaco-scrollable-element > .scrollbar.vertical",
      );
      rightEdgeElements?.forEach((element) => element.style.removeProperty("transform"));
      container?.classList.remove("editor-resize-frozen");
    };

    const moveFrozenRightEdge = (width: number) => {
      const container = editorContainerRef.current;
      const previousSize = lastEditorLayoutSizeRef.current;
      if (!container || !previousSize) return;

      const editorNode = getEditorNode();
      const overflowGuard = editorNode?.querySelector<HTMLElement>(".overflow-guard");
      if (!editorNode || !overflowGuard) return;

      editorNode.style.width = `${width}px`;
      overflowGuard.style.width = `${width}px`;
      const transform = `translateX(${width - previousSize.width}px)`;
      editorNode.querySelectorAll<HTMLElement>(
        ".minimap, .decorationsOverviewRuler, .monaco-scrollable-element > .scrollbar.vertical",
      ).forEach((element) => {
        element.style.transform = transform;
      });
      container.classList.add("editor-resize-frozen");
    };

    const scheduleLayout = () => {
      if (resizeLayoutFrameRef.current !== null) {
        return;
      }

      resizeLayoutFrameRef.current = window.requestAnimationFrame(() => {
        resizeLayoutFrameRef.current = null;

        const container = editorContainerRef.current;
        if (!container) {
          return;
        }

        const nextSize = {
          width: Math.round(container.clientWidth),
          height: Math.round(container.clientHeight),
        };
        const previousSize = lastEditorLayoutSizeRef.current;
        if (
          previousSize &&
          previousSize.width === nextSize.width &&
          previousSize.height === nextSize.height
        ) {
          return;
        }

        lastEditorLayoutSizeRef.current = nextSize;
        editor.layout(nextSize);
        clearFrozenRightEdgePosition();
        updateDiffUI();
      });
    };

    const resizeObserver = new ResizeObserver((entries) => {
      if (document.body.classList.contains("resizing")) {
        const width = Math.round(entries[0]?.contentRect.width ?? 0);
        if (width > 0) moveFrozenRightEdge(width);
        return;
      }
      scheduleLayout();
    });
    if (editorContainerRef.current) resizeObserver.observe(editorContainerRef.current);
    const onResize = () => {
      scheduleLayout();
    };
    const onPanelResizeEnd = () => {
      scheduleLayout();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("iris-panel-resize-end", onPanelResizeEnd);
    scheduleLayout();

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("iris-panel-resize-end", onPanelResizeEnd);
      if (resizeLayoutFrameRef.current !== null) {
        window.cancelAnimationFrame(resizeLayoutFrameRef.current);
        resizeLayoutFrameRef.current = null;
      }
      clearFrozenRightEdgePosition();
      lastEditorLayoutSizeRef.current = null;
    };
  }, [editorMountVersion, updateDiffUI]);

  const handleEditorMount = (editor: MonacoType.editor.IStandaloneCodeEditor, monacoNs: Monaco) => {
    editorRef.current = editor;
    monacoRef.current = monacoNs;
    onEditorMount?.(editor, monacoNs);
    setEditorMountVersion((version) => version + 1);

    // Merge-conflict CodeLens ("Accept Current/Incoming/Both Changes") is
    // registered once per Monaco instance — Monaco has no built-in Git
    // merge awareness, so this parses conflict markers itself.
    mergeConflictCodeLensProviderRef.current?.dispose();
    mergeConflictCodeLensProviderRef.current = registerMergeConflictCodeLensProvider(monacoNs);

    const dismissOverlayMessage = () => {
      dismissEditorOverlayMessage(editorContainerRef.current);
    };

    const model = editor.getModel();
    if (model) {
      const modelValue = model.getValue();
      initialContentRef.current = modelValue;
      setTotalLines(model.getLineCount());
      syncMergeConflictBlocks(modelValue);
      monacoNs.editor.setModelLanguage(model, mapLanguageToMonaco(language.value));
      model.updateOptions({ tabSize, insertSpaces });
      clearMonacoScriptMarkers(monacoNs, model);
    }

    monacoNs.editor.setTheme(activeMonacoTheme);

    editor.addCommand(monacoNs.KeyMod.CtrlCmd | monacoNs.KeyCode.KeyY, () => resolveNearestDiffRef.current("accept"));
    editor.addCommand(monacoNs.KeyMod.CtrlCmd | monacoNs.KeyCode.KeyN, () => resolveNearestDiffRef.current("reject"));
    editor.addCommand(monacoNs.KeyCode.F7, () => navigateDiffRef.current(1));
    editor.addCommand(monacoNs.KeyMod.Shift | monacoNs.KeyCode.F7, () => navigateDiffRef.current(-1));
    // Word wrap toggle (Alt+Z)
    editor.addCommand(monacoNs.KeyMod.Alt | monacoNs.KeyCode.KeyZ, () => {
      setWordWrap(prev => prev === "on" ? "off" : "on");
    });
    // Overtype mode toggle (Cmd+Alt+O)
    editor.addCommand(monacoNs.KeyMod.CtrlCmd | monacoNs.KeyMod.Alt | monacoNs.KeyCode.KeyO, () => {
      setOvertypeMode(prev => !prev);
    });
    // Column selection toggle (Shift+Alt+Insert or via status bar)
    editor.addCommand(monacoNs.KeyMod.Shift | monacoNs.KeyMod.Alt | monacoNs.KeyCode.Insert, () => {
      setColumnSelection(prev => !prev);
    });
    editor.addCommand(monacoNs.KeyMod.CtrlCmd | monacoNs.KeyCode.KeyS, async () => {
      if (currentFileRef.current?.readOnly) return;
      if (!onSaveFileRef.current) return;
      if (formatOnSaveRef.current) {
        try { await editor.getAction("editor.action.formatDocument")?.run(); } catch (_e) { /* formatter unavailable */ }
      }
      setIsSaving(true);
      try {
        await onSaveFileRef.current();
        initialContentRef.current = editor.getValue();
        setIsModified(false);
        refreshGitTerminalDiffs();
        if (currentFileRef.current?.path && isLspTrackablePath(currentFileRef.current.path)) {
          await saveLspDocument(currentFileRef.current.path);
          scheduleLspDiagnosticsRefresh(currentFileRef.current.path);
        }
      } catch (_error) {
        setAlertMessage("Failed to save file.");
      } finally {
        setIsSaving(false);
      }
    });

    // ── LSP context-menu actions ───────────────────────────────────────────
    // These appear in the right-click menu and bind keyboard shortcuts for all
    // languages whose LSP server is registered. They supplement Monaco's built-in
    // actions which only cover TypeScript/JavaScript via the in-browser worker.

    const runDefinition = async (ed: MonacoType.editor.ICodeEditor) => {
      const filePath = currentFileRef.current?.path;
      if (!filePath || !isLspTrackablePath(filePath)) return;
      const model = ed.getModel();
      const pos = ed.getPosition();
      if (!pos) return;
      try {
        const locations = await requestLspNavigationLocations(
          "/api/agent/lsp/definition",
          filePath,
          pos.lineNumber,
          pos.column,
          model?.getValue(),
        );
        if (!locations || locations.length === 0) {
          eventBus.emit(Events.EDITOR_ALERT, "No definition found");
          return;
        }
        const primary = locations[0];
        const targetPath = primary.filePath || primary.uri?.replace("file://", "") || "";
        const targetLine = primary.line ?? 1;
        openDefinitionLocation(filePath, targetPath, targetLine);
      } catch {
        // ignore
      }
    };

    editor.addAction({
      id: "lsp.goToDeclaration",
      label: "Go to Declaration",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.15,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const model = ed.getModel();
        const pos = ed.getPosition();
        if (!pos) return;
        try {
          const locations = await requestLspNavigationLocations(
            "/api/agent/lsp/declaration",
            filePath,
            pos.lineNumber,
            pos.column,
            model?.getValue(),
          );
          if (!locations || locations.length === 0) {
            eventBus.emit(Events.EDITOR_ALERT, "No declaration found");
            return;
          }
          const primary = locations[0];
          const targetPath = primary.filePath || primary.uri?.replace("file://", "") || "";
          const targetLine = primary.line ?? 1;
          openDefinitionLocation(filePath, targetPath, targetLine);
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.goToTypeDefinition",
      label: "Go to Type Definition",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.16,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const pos = ed.getPosition();
        if (!pos) return;
        try {
          const typeDefResult = await postLspRequest("/api/agent/lsp/type-definition", {
            filePath,
            line: pos.lineNumber,
            character: pos.column,
          }).catch(() => null);

          const locations = typeDefResult?.locations as Array<{ uri?: string; filePath?: string; line?: number }> | null;
          if (!locations || locations.length === 0) {
            eventBus.emit(Events.EDITOR_ALERT, "No type definition found");
            return;
          }
          const primary = locations[0];
          const targetPath = primary.filePath || primary.uri?.replace("file://", "") || "";
          const targetLine = primary.line ?? 1;
          openDefinitionLocation(filePath, targetPath, targetLine);
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.goToImplementation",
      label: "Go to Implementation",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.17,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const pos = ed.getPosition();
        if (!pos) return;
        try {
          const implResult = await postLspRequest("/api/agent/lsp/implementation", {
            filePath,
            line: pos.lineNumber,
            character: pos.column,
          }).catch(() => null);

          const locations = implResult?.locations as Array<{ uri?: string; filePath?: string; line?: number }> | null;
          if (!locations || locations.length === 0) {
            eventBus.emit(Events.EDITOR_ALERT, "No implementation found");
            return;
          }
          const primary = locations[0];
          const targetPath = primary.filePath || primary.uri?.replace("file://", "") || "";
          const targetLine = primary.line ?? 1;
          openDefinitionLocation(filePath, targetPath, targetLine);
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.findAllReferences",
      label: "Find All References",
      keybindings: [monacoNs.KeyMod.Shift | monacoNs.KeyCode.F12],
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.2,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const pos = ed.getPosition();
        if (!pos) return;
        try {
          const result = await postLspRequest("/api/agent/lsp/references", {
            filePath,
            line: pos.lineNumber,
            character: pos.column,
          }).catch(() => null);
          const refs = result?.references as Array<{ filePath?: string; line?: number }> | null;
          if (!refs || refs.length === 0) {
            eventBus.emit(Events.EDITOR_ALERT, "No references found");
            return;
          }
          const summary = refs
            .slice(0, 10)
            .map((r) => `${r.filePath ?? ""}:${r.line ?? 1}`)
            .join("\n");
          eventBus.emit(Events.EDITOR_ALERT, `${refs.length} reference${refs.length === 1 ? "" : "s"} found:\n${summary}`);
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.renameSymbol",
      label: "Rename Symbol",
      keybindings: [monacoNs.KeyCode.F2],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.5,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const pos = ed.getPosition();
        if (!pos) return;
        try {
          const prepareResult = await postLspRequest("/api/agent/lsp/prepare-rename", {
            filePath,
            line: pos.lineNumber,
            character: pos.column,
          }).catch(() => null);
          if (!prepareResult?.success || !prepareResult?.range) {
            eventBus.emit(Events.EDITOR_ALERT, "Symbol is not renameable at this location");
            return;
          }
        } catch {
          eventBus.emit(Events.EDITOR_ALERT, "Rename is not available here");
          return;
        }
        const newName = window.prompt("Rename symbol to:");
        if (!newName || newName.trim().length === 0) return;
        try {
          const result = await postLspRequest("/api/agent/lsp/rename", {
            filePath,
            line: pos.lineNumber,
            character: pos.column,
            newName: newName.trim(),
          });
          if (!result?.success) {
            eventBus.emit(Events.EDITOR_ALERT, `Rename failed: ${result?.error ?? "no result"}`);
            return;
          }
          // Apply edits to current file's model if present in the workspace edit
          const edit = result.edit as { changes?: Record<string, Array<{ range: { start: { line: number; character: number }; end: { line: number; character: number } }; newText: string }>> } | null;
          if (edit?.changes) {
            const model = ed.getModel();
            if (model) {
              for (const [uri, edits] of Object.entries(edit.changes)) {
                const editFilePath = uri.replace("file://", "");
                if (editFilePath === filePath || uri === filePath) {
                  model.pushEditOperations(
                    [],
                    edits.map((e) => ({
                      range: new monacoNs.Range(
                        e.range.start.line + 1,
                        e.range.start.character + 1,
                        e.range.end.line + 1,
                        e.range.end.character + 1,
                      ),
                      text: e.newText,
                    })),
                    () => null,
                  );
                }
              }
            }
          }
          eventBus.emit(Events.EDITOR_ALERT, `Renamed to "${newName.trim()}"`);
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.formatDocument",
      label: "Format Document",
      keybindings: [monacoNs.KeyMod.Shift | monacoNs.KeyMod.Alt | monacoNs.KeyCode.KeyF],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.6,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const model = ed.getModel();
        if (!model) return;
        const selection = ed.getSelection();
        const hasSelection =
          !!selection &&
          (selection.startLineNumber !== selection.endLineNumber ||
            selection.startColumn !== selection.endColumn);
        try {
          const result = hasSelection
            ? await postLspRequest("/api/agent/lsp/range-format", {
                filePath,
                startLine: selection.startLineNumber,
                startCharacter: selection.startColumn,
                endLine: selection.endLineNumber,
                endCharacter: selection.endColumn,
                options: { tabSize, insertSpaces },
              })
            : await postLspRequest("/api/agent/lsp/format", {
                filePath,
                options: { tabSize, insertSpaces },
              });
          if (!result?.success) {
            return;
          }
          const formattingEdits = normalizeFormattingEdits(result.edits);
          if (formattingEdits.length === 0) {
            return;
          }
          model.pushEditOperations(
            [],
            formattingEdits.map((e) => ({
              range: new monacoNs.Range(e.startLine, e.startCharacter, e.endLine, e.endCharacter),
              text: e.newText,
            })),
            () => null,
          );
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.codeActions",
      label: "Code Actions…",
      keybindings: [monacoNs.KeyMod.CtrlCmd | monacoNs.KeyCode.Period],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.7,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const pos = ed.getPosition();
        if (!pos) return;
        const sel = ed.getSelection();
        try {
          const result = await postLspRequest("/api/agent/lsp/code-actions", {
            filePath,
            startLine: sel?.startLineNumber ?? pos.lineNumber,
            startCharacter: sel?.startColumn ?? pos.column,
            endLine: sel?.endLineNumber ?? pos.lineNumber,
            endCharacter: sel?.endColumn ?? pos.column,
          });
          const actions = result?.actions as Array<{ title: string; kind: string }> | null;
          if (!actions || actions.length === 0) {
            eventBus.emit(Events.EDITOR_ALERT, "No code actions available");
            return;
          }
          const summary = actions
            .slice(0, 10)
            .map((a, i) => `${i + 1}. [${a.kind}] ${a.title}`)
            .join("\n");
          eventBus.emit(Events.EDITOR_ALERT, `Available code actions:\n${summary}`);
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.callHierarchy",
      label: "Show Call Hierarchy",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.8,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const pos = ed.getPosition();
        if (!pos) return;

        try {
          const prepResult = await postLspRequest("/api/agent/lsp/call-hierarchy/prepare", {
            filePath,
            line: pos.lineNumber,
            character: pos.column,
          }).catch(() => null);

          const items = prepResult?.items as Array<Record<string, unknown>> | null;
          if (!items || items.length === 0) {
            eventBus.emit(Events.EDITOR_ALERT, "No call hierarchy available");
            return;
          }

          const item = items[0];
          const [incomingResult, outgoingResult] = await Promise.all([
            postLspRequest("/api/agent/lsp/call-hierarchy/incoming", { item }).catch(() => null),
            postLspRequest("/api/agent/lsp/call-hierarchy/outgoing", { item }).catch(() => null),
          ]);

          const incoming = (incomingResult?.calls as Array<{ from?: { name?: string } }> | null) || [];
          const outgoing = (outgoingResult?.calls as Array<{ to?: { name?: string } }> | null) || [];
          const incomingSummary = incoming.slice(0, 5).map((c) => c.from?.name || "(unknown)").join(", ");
          const outgoingSummary = outgoing.slice(0, 5).map((c) => c.to?.name || "(unknown)").join(", ");

          eventBus.emit(
            Events.EDITOR_ALERT,
            `Call hierarchy: ${incoming.length} incoming, ${outgoing.length} outgoing` +
              `${incomingSummary ? `\nIncoming: ${incomingSummary}` : ""}` +
              `${outgoingSummary ? `\nOutgoing: ${outgoingSummary}` : ""}`,
          );
        } catch {
          // Silently ignore
        }
      },
    });

    editor.addAction({
      id: "lsp.inlayHints",
      label: "Show Inlay Hints",
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.75,
      run: async (ed) => {
        const filePath = currentFileRef.current?.path;
        if (!filePath || !isLspTrackablePath(filePath)) return;
        const pos = ed.getPosition();
        if (!pos) return;
        const sel = ed.getSelection();

        try {
          const result = await postLspRequest("/api/agent/lsp/inlay-hints", {
            filePath,
            startLine: sel?.startLineNumber ?? pos.lineNumber,
            startCharacter: sel?.startColumn ?? pos.column,
            endLine: sel?.endLineNumber ?? pos.lineNumber,
            endCharacter: sel?.endColumn ?? pos.column,
          }).catch(() => null);

          const hints = (result?.hints as Array<{ label?: string | Array<{ value?: string }> }> | null) || [];
          if (hints.length === 0) {
            eventBus.emit(Events.EDITOR_ALERT, "No inlay hints available");
            return;
          }

          const preview = hints
            .slice(0, 8)
            .map((hint) => {
              if (typeof hint.label === "string") {
                return hint.label;
              }
              if (Array.isArray(hint.label)) {
                return hint.label.map((part) => part.value || "").join("");
              }
              return "(hint)";
            })
            .join(" | ");

          eventBus.emit(
            Events.EDITOR_ALERT,
            `${hints.length} inlay hint${hints.length === 1 ? "" : "s"} found${preview ? `\n${preview}` : ""}`,
          );
        } catch {
          // Silently ignore
        }
      },
    });
    // ── End LSP context-menu actions ───────────────────────────────────────

    editor.onDidChangeCursorPosition((event) => {
      setCursorPosition({ line: event.position.lineNumber, col: event.position.column });
      scheduleActiveLineIndicator(event.position.lineNumber);
      scheduleInlineBlame(event.position.lineNumber);
    });

    editor.onDidFocusEditorText(() => {
      dismissOverlayMessage();
    });

    editor.onMouseDown(() => {
      dismissOverlayMessage();
    });

    editor.onDidChangeCursorSelection((event) => {
      const selection = event.selection;
      const currentModel = editor.getModel();
      const selectedText = currentModel?.getValueInRange(selection) || "";
      const selectedLines = Math.abs(selection.endLineNumber - selection.startLineNumber) + 1;
      if (selection.isEmpty()) {
        setSelectionInfo({ chars: 0, lines: 0 });
      } else {
        setSelectionInfo({ chars: selectedText.length, lines: selectedLines });
      }
      onCursorMove?.({
        line: selection.positionLineNumber,
        col: selection.positionColumn,
        startLine: selection.startLineNumber,
        endLine: selection.endLineNumber,
      });
    });

    editor.onDidChangeModelContent(() => {
      const currentModel = editor.getModel();
      if (!currentModel) return;
      const newCode = currentModel.getValue();
      setTotalLines(currentModel.getLineCount());
      syncMergeConflictBlocks(newCode);
      if (!suppressChangeRef.current) onChange?.(null, { isUserInput: true }, newCode);
      if (initialContentRef.current !== null) setIsModified(newCode !== initialContentRef.current);
      updateDiffUI();
      scheduleDeclarationNameDecorations();
      const filePath = currentFileRef.current?.path;
      if (!suppressChangeRef.current && filePath) {
        // Local edits invalidate cached blame for this file so the inline
        // annotation reflects "uncommitted changes" once typing settles.
        // Advance the request id before deferring the clear until Monaco has
        // finished dispatching this content event; otherwise deltaDecorations
        // re-enters Monaco's decoration-change dispatch.
        inlineBlameRequestRef.current += 1;
        scheduleInlineBlameClear();
        gitBlameProvider.invalidate(filePath);
        scheduleInlineBlame(editor.getPosition()?.lineNumber);
      }
      if (!suppressChangeRef.current && filePath && isLspTrackablePath(filePath)) {
        if (lspChangeTimerRef.current !== null) {
          window.clearTimeout(lspChangeTimerRef.current);
        }

        lspChangeTimerRef.current = window.setTimeout(() => {
          lspChangeTimerRef.current = null;
          void changeLspDocument(filePath, newCode);
          scheduleLspDiagnosticsRefresh(filePath);
        }, 250);
      }
      // Auto-save with configurable debounce delay (default 2s, reads from settings)
      if (autoSaveRef.current && !suppressChangeRef.current) {
        if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
        const autoSaveDelay = (() => {
          try {
            const raw = localStorage.getItem("settings.autoSaveDelay");
            const parsed = raw !== null ? parseInt(raw, 10) : 2000;
            return Number.isFinite(parsed) && parsed > 0 ? parsed : 2000;
          } catch { return 2000; }
        })();
        autoSaveTimerRef.current = window.setTimeout(async () => {
          if (currentFileRef.current?.readOnly) {
            return;
          }
          if (onSaveFileRef.current) {
            setIsSaving(true);
            try {
              await onSaveFileRef.current();
              initialContentRef.current = editorRef.current?.getValue() ?? null;
              setIsModified(false);
              refreshGitTerminalDiffs();
              if (currentFileRef.current?.path && isLspTrackablePath(currentFileRef.current.path)) {
                await saveLspDocument(currentFileRef.current.path);
                scheduleLspDiagnosticsRefresh(currentFileRef.current.path);
              }
            } catch (_e) { /* silent fail for auto-save */ } finally {
              setIsSaving(false);
            }
          }
        }, autoSaveDelay);
      }
    });

    editor.onDidScrollChange(() => {
      dismissOverlayMessage();
      scheduleActiveLineIndicator(
        getScrollThumbLine(
          editor.getScrollTop(),
          editor.getScrollHeight(),
          editor.getLayoutInfo().height,
          editor.getModel()?.getLineCount() || 0,
        ),
      );
      if (overlayRef.current) {
        overlayRef.current.style.transform = `translateY(${-editor.getScrollTop()}px)`;
      }
    });

    editor.onDidLayoutChange(() => {
      updateDiffUI();
    });

    updateDiffUI();
    updateActiveLineIndicator(editor.getPosition()?.lineNumber || 1);
    dismissOverlayMessage();
  };

  const handleDiffEditorMount = (
    editor: MonacoType.editor.IStandaloneDiffEditor,
    monacoNs: Monaco,
  ) => {
    handleEditorMount(editor.getModifiedEditor(), monacoNs);
  };

  const handleLanguageSelect = (lang: LanguageOption) => {
    onSelectLanguage(lang);
    setShowLanguageDropdown(false);
  };

  const handleEditorContainerMouseDownCapture = useCallback(() => {
    dismissEditorOverlayMessage(editorContainerRef.current);
  }, []);

  const handleEditorContainerWheelCapture = useCallback(() => {
    dismissEditorOverlayMessage(editorContainerRef.current);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (languageDropdownRef.current && target && !languageDropdownRef.current.contains(target)) {
        setShowLanguageDropdown(false);
      }
    };
    if (showLanguageDropdown) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showLanguageDropdown]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (tabSizeDropdownRef.current && target && !tabSizeDropdownRef.current.contains(target)) {
        setShowTabSizeDropdown(false);
      }
    };
    if (showTabSizeDropdown) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showTabSizeDropdown]);

  const renderPaywall = () => (isRateLimited ? <RateLimitMessage className="debugPaywall" /> : null);

  const overflowWidgetOptions = useMemo(() => getMonacoOverflowWidgetOptions(), []);

  const editorOptions: any = useMemo(() => ({
    ...getSharedMonacoEditorOptions(editorZoom ?? 0, {
      mouseWheelZoom: editorMouseWheelZoom,
    }),
    automaticLayout: false,
    lineNumbers: "on",
    lineDecorationsWidth: 4,
    minimap: { enabled: true, renderCharacters: false, showSlider: "mouseover", size: "fit", maxColumn: 110 },
    overviewRulerLanes: 3,
    scrollBeyondLastLine: true,
    wordWrap,
    contextmenu: true,
    rulers: showRuler ? [80] : [],
    readOnly: Boolean(isRateLimited || currentFile?.readOnly),
    linkedEditing: true,
    dragAndDrop: true,
    lightbulb: { enabled: "onCode" as MonacoType.editor.ShowLightbulbIconMode },
    ...overflowWidgetOptions,
    formatOnPaste: true,
    snippetSuggestions: "top",
    tabCompletion: "on",
    quickSuggestions: { other: true, comments: false, strings: false },
    inlayHints: { enabled: "on" },
    autoIndent: "full",
    accessibilitySupport: "auto",
    occurrencesHighlight: "singleFile",
    selectionHighlight: true,
    matchBrackets: "always",
    multiCursorModifier: "alt",
    multiCursorMergeOverlapping: true,
    columnSelection,
    renderWhitespace,
    cursorStyle: overtypeMode ? "block" : "line",
    tabSize,
    insertSpaces,
  }), [editorZoom, editorMouseWheelZoom, wordWrap, showRuler, isRateLimited, currentFile?.readOnly, overflowWidgetOptions, columnSelection, renderWhitespace, overtypeMode, tabSize, insertSpaces]);

  const previewSrc =
    currentFile?.content ||
    currentFile?.previewUrl ||
    currentFile?.imageUrl ||
    currentFile?.blobUrl;

  const inlineDiffData = useMemo(() => {
    if (!currentDiffData || typeof currentDiffData !== "object") {
      return null;
    }

    const payload = currentDiffData as {
      filePath?: unknown;
      originalContent?: unknown;
      modifiedContent?: unknown;
      session?: {
        originalContent?: unknown;
        modifiedContent?: unknown;
      };
    };

    if (!currentFile?.path || payload.filePath !== currentFile.path) {
      return null;
    }

    const sessionOriginal = payload.session?.originalContent;
    const sessionModified = payload.session?.modifiedContent;
    const originalContent =
      typeof sessionOriginal === "string"
        ? sessionOriginal
        : payload.originalContent;
    const modifiedContent =
      typeof sessionModified === "string"
        ? sessionModified
        : payload.modifiedContent;

    if (typeof originalContent !== "string") {
      return null;
    }

    const result = {
      originalContent,
      modifiedContent:
        typeof modifiedContent === "string"
          ? modifiedContent
          : markdownContent,
    };

    console.log("[DIFF-SOURCE] CodeEditor inlineDiffData", {
      filePath: currentFile.path,
      originalFrom: typeof sessionOriginal === "string" ? "session" : "payload",
      modifiedFrom: typeof sessionModified === "string" ? "session" : "payload_or_editor",
      originalLength: result.originalContent.length,
      modifiedLength: result.modifiedContent.length,
    });

    return result;
  }, [currentDiffData, currentFile?.path, markdownContent]);
  const shouldUseDiffEditor = diffs.length > 0 && !!inlineDiffData;

  const svgPreviewDataUri = useMemo(() => {
    if (!isSvgFile || !showSvgPreview) {
      return "";
    }

    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markdownContent)}`;
  }, [isSvgFile, showSvgPreview, markdownContent]);

  const toggleSvgPreview = () => {
    setShowSvgPreview((value) => {
      const nextValue = !value;
      const filePath = currentFile?.path;

      if (filePath) {
        svgPreviewByPathRef.current[filePath] = nextValue;
      }

      return nextValue;
    });
  };

  const handleSvgPreviewToggleKeyDown = (
    event: React.KeyboardEvent<HTMLSpanElement>,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleSvgPreview();
    }
  };

  if (currentFile?.type === "image") {
    return <div className="file-viewer"><div className="image-viewer"><img src={previewSrc} alt={currentFile.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} /><div className="image-info"><p>{currentFile.name}</p><p>Image file</p></div></div></div>;
  }
  if (currentFile?.type === "video") {
    return <div className="file-viewer"><div className="video-viewer"><video controls style={{ maxWidth: "100%", maxHeight: "100%" }}><source src={previewSrc} />Your browser does not support video playback.</video></div></div>;
  }
  if (currentFile?.type === "audio") {
    return <div className="file-viewer"><div className="video-viewer"><audio controls style={{ width: "100%" }}><source src={previewSrc} />Your browser does not support audio playback.</audio></div></div>;
  }
  if (currentFile?.type === "pdf") {
    return <div className="file-viewer"><iframe src={previewSrc} style={{ width: "100%", height: "100%", border: "none" }} title={currentFile.name} /></div>;
  }

  return (
    <div className="codeEditorContainer">
      <div id="codeEditorContainerWithAlert">
        <div id="codeEditorSubContainer">
          <div className="codeEditorHeader">
            <div className="editor-breadcrumb">
              {currentFile && (() => {
                const parts = currentFile.path.replace(/\\/g, "/").split("/").filter(Boolean);
                return parts.map((part: string, i: number) => (
                  <span key={i} className="breadcrumb-segment">
                    {i < parts.length - 1 ? <span className="breadcrumb-dir">{part}</span> : <span className={["breadcrumb-file", isModified && "unsaved"].filter(Boolean).join(" ")}>{part}{isModified && <span className="breadcrumb-dot" title={isSaving ? "Saving..." : "Unsaved changes"}>{isSaving ? "o" : "*"}</span>}</span>}
                    {i < parts.length - 1 && <span className="breadcrumb-sep">&gt;</span>}
                  </span>
                ));
              })()}
            </div>
            {diffs.length !== 0 && <div id="diffOptions"><button className="diff-nav-btn" onClick={() => navigateDiff(-1)} title="Previous Change (Shift+F7)" aria-label="Previous Change (Shift+F7)">^</button><span className="diff-nav-pos">{currentDiffIndex >= 0 ? currentDiffIndex + 1 : 0}/{diffs.length}</span><button className="diff-nav-btn" onClick={() => navigateDiff(1)} title="Next Change (F7)" aria-label="Next Change (F7)">v</button><button className="diff-nav-btn accept" onClick={() => resolveCurrentDiff("accept")} title="Accept Current Change (Cmd/Ctrl+Y)" aria-label="Accept Current Change">Accept Current Change</button><button className="diff-nav-btn reject" onClick={() => resolveCurrentDiff("reject")} title="Discard Current Change (Cmd/Ctrl+N)" aria-label="Discard Current Change">Discard Current Change</button><button className="diff-nav-btn accept" onClick={() => onResolveAllDiffs?.()} title="Accept All Changes" aria-label="Accept All Changes">Accept All Changes</button><button className="diff-nav-btn reject" onClick={() => onResolveAllDiffs?.(false)} title="Discard All Changes" aria-label="Discard All Changes">Discard All Changes</button></div>}
          </div>
          <div id={!isRateLimited ? "codeMirrorContainer" : "rateLimitedCodeMirrorContainer"}>
            {renderPaywall()}
            {isMarkdownFile && showMarkdownPreview ? (
              <div className="file-viewer markdown-file-viewer">
                <div className="markdown-file-preview markdown-body">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkBreaks]}
                    components={{
                      code({ inline, className, children, ...props }: any) {
                        const match = /language-([\w-]+)/.exec(className || "");
                        const detectedLanguage = match ? match[1] : "text";

                        if (inline) {
                          return (
                            <code className={className} {...props}>
                              {children}
                            </code>
                          );
                        }

                        return (
                          <LazySyntaxHighlighter
                            language={detectedLanguage}
                            className="markdown-preview-code"
                            showLineNumbers={false}
                          >
                            {String(children).replace(/\n$/, "")}
                          </LazySyntaxHighlighter>
                        );
                      },
                      img({ src, alt }) {
                        if (!src) {
                          return null;
                        }

                        return (
                          <img
                            src={src}
                            alt={alt ?? "Markdown image"}
                            loading="lazy"
                            className="markdown-preview-image"
                          />
                        );
                      },
                    }}
                  >
                    {markdownContent}
                  </ReactMarkdown>
                </div>
              </div>
            ) : isSvgFile && showSvgPreview ? (
              <div className="file-viewer markdown-file-viewer">
                <div
                  className="markdown-file-preview"
                  style={{ display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                  <img
                    src={svgPreviewDataUri}
                    alt={currentFile?.name || "SVG preview"}
                    style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                  />
                </div>
              </div>
            ) : (
              <div ref={editorContainerRef} className={["codeEditor", "cm6-editor", "monaco-editor-host", isRateLimited && "blocked"].filter(Boolean).join(" ")} data-editor-theme={resolveEditorTheme(editorThemeId, appThemeMode)} style={{ height: "100%", width: "100%", position: "relative" }} onMouseDownCapture={handleEditorContainerMouseDownCapture} onWheelCapture={handleEditorContainerWheelCapture}>
                {shouldUseDiffEditor ? (
                  <DiffEditor
                    key={`inline-diff-${currentFile?.path || "untitled"}`}
                    original={inlineDiffData.originalContent}
                    modified={inlineDiffData.modifiedContent}
                    language={monacoLanguage}
                    theme={activeMonacoTheme}
                    beforeMount={handleEditorBeforeMount}
                    onMount={handleDiffEditorMount}
                    loading={MONACO_LOADING_SPINNER}
                    options={getSharedMonacoDiffEditorOptions(editorOptions, {
                      renderSideBySide: true,
                      renderSideBySideInlineBreakpoint: Number.MAX_SAFE_INTEGER,
                      hideUnchangedRegions: {
                        enabled: diffCollapseUnchangedRegions,
                        contextLineCount: 3,
                        minimumLineCount: 3,
                        revealLineCount: 12,
                      },
                      experimental: {
                        showMoves: diffShowMovedBlocks,
                      },
                      readOnly: Boolean(isRateLimited || currentFile?.readOnly),
                      originalEditable: false,
                    })}
                  />
                ) : (
                  <>
                    <MonacoTabEditor
                      tabPath={currentFile?.path || "untitled://editor"}
                      language={monacoLanguage}
                      theme={activeMonacoTheme}
                      beforeMount={handleEditorBeforeMount}
                      value={markdownContent}
                      onMount={handleEditorMount}
                      options={editorOptions}
                      keepCurrentModel={true}
                      loading={MONACO_LOADING_SPINNER}
                    />
                    <div ref={overlayRef} className="cm-inline-diff-overlay-layer monaco-inline-overlay" />
                    {mergeConflictBlocks.length > 0 && (
                      <div className="merge-conflict-navigator">
                        <span className="merge-conflict-navigator-count" role="status">
                          {activeMergeConflictIndex + 1} of {mergeConflictBlocks.length} Conflict
                          {mergeConflictBlocks.length === 1 ? "" : "s"}
                        </span>
                        <button
                          type="button"
                          className="merge-conflict-navigator-button"
                          onClick={() => revealMergeConflictAtIndex(activeMergeConflictIndex - 1)}
                          title="Previous Conflict"
                          aria-label="Previous Conflict"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="merge-conflict-navigator-button"
                          onClick={() => revealMergeConflictAtIndex(activeMergeConflictIndex + 1)}
                          title="Next Conflict"
                          aria-label="Next Conflict"
                        >
                          ↓
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {alertMessage === "" ? null : <Alert onClose={() => setAlertMessage("")}>{alertMessage}</Alert>}
        {waitingForDiffResolution ? <Alert onClose={onCloseDiffAlert}>Please resolve all changes before debugging.</Alert> : null}
      </div>

    </div>
  );
};

// Memoize CodeEditor to prevent re-renders from parent state changes during
// streaming. This stops the minimap canvas from reloading when chat is streaming.
// The editor only re-renders when its own props (code, diffs, language) actually change.
const memoizedCodeEditor = React.memo(CodeEditor, (prevProps, nextProps) => {
  // Compare all props except functions. Callback references are frequently
  // recreated by the parent during unrelated state churn (e.g. chat streaming)
  // and don't affect visible editor content, so ignoring them prevents
  // unnecessary re-renders and minimap repaints. All data props (code,
  // language, currentFile, diffs, activeHunkId, ...) must still trigger a
  // re-render when they change — a previous allow-list comparator ignored
  // currentFile and broke file/viewer switching.
  const prevRecord = prevProps as Record<string, unknown>;
  const nextRecord = nextProps as Record<string, unknown>;
  const keys = new Set([...Object.keys(prevRecord), ...Object.keys(nextRecord)]);

  for (const key of keys) {
    const prevValue = prevRecord[key];
    const nextValue = nextRecord[key];
    if (typeof prevValue === "function" && typeof nextValue === "function") {
      continue;
    }
    if (key === "code") {
      // Normalize string[] vs string so equivalent content doesn't re-render
      const prevCode = Array.isArray(prevValue) ? prevValue.join("\n") : prevValue;
      const nextCode = Array.isArray(nextValue) ? nextValue.join("\n") : nextValue;
      if (prevCode !== nextCode) {
        return false;
      }
      continue;
    }
    if (!Object.is(prevValue, nextValue)) {
      return false;
    }
  }

  return true;
});

export default memoizedCodeEditor;
