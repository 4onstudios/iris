import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DiffEditor, useMonaco } from "@monaco-editor/react";
import type { MonacoDiffEditor } from "@monaco-editor/react";
import {
  type EditorThemeId,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";
import { getSharedMonacoEditorOptions, getCodeEditorFontSizePx } from "../containers/CodeEditor";
import { useTheme } from "../contexts/ThemeContext";
import {
  getThemeName,
  defineMonacoThemes,
} from "../library/monacoTheme";

const mapLanguageFromPath = (filePath = "") => {
  const extension = filePath.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "typescript",
    js: "javascript",
    jsx: "javascript",
    py: "python",
    java: "java",
    cpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    c: "c",
    cs: "csharp",
    go: "go",
    rs: "rust",
    php: "php",
    sql: "sql",
    json: "json",
    md: "markdown",
    markdown: "markdown",
    html: "html",
    css: "css",
    xml: "xml",
    sh: "shell",
    yml: "yaml",
    yaml: "yaml",
  };

  if (!extension) {
    return "plaintext";
  }

  return map[extension] || "plaintext";
};

type GitDiffEditorProps = {
  oldCode?: string;
  newCode?: string;
  language?: string;
  filePath?: string;
  onModifiedCodeChange?: (value: string) => void;
};

export default function GitDiffEditor({
  oldCode = "",
  newCode = "",
  language,
  filePath,
  onModifiedCodeChange,
}: GitDiffEditorProps) {
  const { mode: appThemeMode } = useTheme();
  const monaco = useMonaco();
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() => getStoredEditorTheme());
  const [fontSize, setFontSize] = useState(() => getCodeEditorFontSizePx());
  const diffEditorRef = useRef<MonacoDiffEditor | null>(null);
  const modelInstanceIdRef = useRef(
    `m${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  const modifiedChangeListenerRef = useRef<{ dispose: () => void } | null>(null);

  const monacoThemeName = useMemo(() => {
    const resolvedTheme = resolveEditorTheme(editorThemeId, appThemeMode);
    return getThemeName(resolvedTheme, appThemeMode);
  }, [appThemeMode, editorThemeId]);

  const editorLanguage = useMemo(
    () => language || mapLanguageFromPath(filePath || ""),
    [language, filePath],
  );

  const originalModelPath = useMemo(
    () =>
      filePath
        ? `${filePath}#original:${modelInstanceIdRef.current}`
        : `inmemory://diff/original:${modelInstanceIdRef.current}`,
    [filePath],
  );

  const modifiedModelPath = useMemo(
    () =>
      filePath
        ? `${filePath}#modified:${modelInstanceIdRef.current}`
        : `inmemory://diff/modified:${modelInstanceIdRef.current}`,
    [filePath],
  );

  const handleDiffEditorMount = useCallback(
    (editor: MonacoDiffEditor) => {
      diffEditorRef.current = editor;
      modifiedChangeListenerRef.current?.dispose();
      modifiedChangeListenerRef.current = null;

      if (!onModifiedCodeChange) {
        return;
      }

      const modifiedEditor = editor.getModifiedEditor();
      const emitLatest = () => {
        onModifiedCodeChange(modifiedEditor.getValue());
      };

      // Sync current value on mount so parent state and diff editor are aligned.
      emitLatest();
      modifiedChangeListenerRef.current = modifiedEditor.onDidChangeModelContent(emitLatest);
    },
    [onModifiedCodeChange],
  );

  useEffect(() => {
    if (!monaco) {
      return;
    }

    defineMonacoThemes(monaco);
    monaco.editor.setTheme(monacoThemeName);
  }, [monaco, monacoThemeName]);

  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const settingsEvent = event as CustomEvent<{ key?: string; value?: string }>;
      const nextThemeId =
        settingsEvent?.detail?.key === "editorTheme"
          ? normalizeEditorTheme(settingsEvent.detail.value)
          : getStoredEditorTheme();

      setEditorThemeId(nextThemeId);

      // Re-read font size from the CSS variable on every settings change.
      const nextFontSize = getCodeEditorFontSizePx();
      setFontSize(nextFontSize);
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, []);

  // Push font-size updates to the live editor when settings change.
  useEffect(() => {
    const diffEditor = diffEditorRef.current;
    if (!diffEditor) return;
    diffEditor.getModifiedEditor().updateOptions({ fontSize });
    diffEditor.getOriginalEditor().updateOptions({ fontSize });
  }, [fontSize]);

  useLayoutEffect(
    () => () => {
      // Reset models before unmount to avoid Monaco race:
      // "TextModel got disposed before DiffEditorWidget model got reset".
      const diffEditor = diffEditorRef.current;

      try {
        if (diffEditor) {
          const originalEditor = diffEditor.getOriginalEditor?.();
          const modifiedEditor = diffEditor.getModifiedEditor?.();

          if (originalEditor && typeof originalEditor.setModel === "function") {
            try {
              originalEditor.setModel(null);
            } catch {
              // Best effort.
            }
          }

          if (modifiedEditor && typeof modifiedEditor.setModel === "function") {
            try {
              modifiedEditor.setModel(null);
            } catch {
              // Best effort.
            }
          }

          if (typeof diffEditor.setModel === "function") {
            diffEditor.setModel(null);
          }
        }
      } catch {
        // Best effort.
      }

      modifiedChangeListenerRef.current?.dispose();
      modifiedChangeListenerRef.current = null;
      diffEditorRef.current = null;
    },
    [],
  );

  return (
    <DiffEditor
      height="100%"
      language={editorLanguage}
      theme={monacoThemeName}
      original={oldCode}
      modified={newCode}
      originalModelPath={originalModelPath}
      modifiedModelPath={modifiedModelPath}
      onMount={handleDiffEditorMount}
      options={{
        ...getSharedMonacoEditorOptions(),
        renderSideBySide: true,
        renderIndicators: true,
        renderMarginRevertIcon: true,
        enableSplitViewResizing: true,
        useInlineViewWhenSpaceIsLimited: false,
        renderSideBySideInlineBreakpoint: Number.MAX_SAFE_INTEGER,
        hideUnchangedRegions: { enabled: false },
        ignoreTrimWhitespace: true,
        diffWordWrap: "on",
        originalAriaLabel: "Original file content",
        modifiedAriaLabel: "Modified file content",
        readOnly: false,
        originalEditable: false,
        wordWrap: "on",
        lineNumbers: "on",
        automaticLayout: true,
        scrollBeyondLastLine: true,
        minimap: {
          enabled: true,
          renderCharacters: false,
          showSlider: "mouseover",
          size: "proportional",
        },
      }}
    />
  );
}
