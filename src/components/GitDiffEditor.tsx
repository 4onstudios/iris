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
import { MONACO_LOADING_SPINNER } from "./MonacoTabEditor";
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
import {
  getStoredDiffCollapseUnchangedRegions,
  getStoredDiffShowMovedBlocks,
} from "../library/diff";
import { getSharedMonacoDiffEditorOptions } from "../library/diff";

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
  editorZoom?: number;
  onModifiedCodeChange?: (value: string) => void;
};

export default function GitDiffEditor({
  oldCode = "",
  newCode = "",
  language,
  filePath,
  editorZoom = 0,
  onModifiedCodeChange,
}: GitDiffEditorProps) {
  const { mode: appThemeMode } = useTheme();
  const monaco = useMonaco();
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() => getStoredEditorTheme());
  const [fontSize, setFontSize] = useState(() => getCodeEditorFontSizePx(editorZoom));
  const [hideUnchangedRegions, setHideUnchangedRegions] = useState<boolean>(() =>
    getStoredDiffCollapseUnchangedRegions(false),
  );
  const [showMovedBlocks, setShowMovedBlocks] = useState<boolean>(() =>
    getStoredDiffShowMovedBlocks(false),
  );
  const diffEditorRef = useRef<MonacoDiffEditor | null>(null);
  const modelInstanceIdRef = useRef(
    `m${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  const modifiedChangeListenerRef = useRef<{ dispose: () => void } | null>(null);

  const diffStats = useMemo(() => {
    if (!oldCode && !newCode) return null;
    const oldLines = oldCode.split("\n");
    const newLines = newCode.split("\n");

    // Simple line-based diff stats
    let added = 0;
    let removed = 0;

    // Use LCS-based diff for accurate counts
    const m = oldLines.length;
    const n = newLines.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (oldLines[i - 1] === newLines[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
      }
    }

    // Backtrack to count added/removed
    let i = m;
    let j = n;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
        i--;
        j--;
      } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
        added++;
        j--;
      } else {
        removed++;
        i--;
      }
    }

    return { added, removed };
  }, [oldCode, newCode]);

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
    setFontSize(getCodeEditorFontSizePx(editorZoom));
  }, [editorZoom]);

  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const settingsEvent = event as CustomEvent<{ key?: string; value?: string | boolean }>;
      const nextThemeId =
        settingsEvent?.detail?.key === "editorTheme"
          ? normalizeEditorTheme(
              typeof settingsEvent.detail.value === "string"
                ? settingsEvent.detail.value
                : undefined,
            )
          : getStoredEditorTheme();

      setEditorThemeId(nextThemeId);

      if (settingsEvent?.detail?.key === "diffCollapseUnchangedRegions") {
        setHideUnchangedRegions(settingsEvent.detail.value === true);
      }

      if (settingsEvent?.detail?.key === "diffShowMovedBlocks") {
        setShowMovedBlocks(settingsEvent.detail.value === true);
      }

      // Re-read font size from the CSS variable on every settings change.
      const nextFontSize = getCodeEditorFontSizePx(editorZoom);
      setFontSize(nextFontSize);
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, [editorZoom]);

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
    <div className="codeEditorContainer">
      <div id="codeEditorContainerWithAlert">
        <div id="codeEditorSubContainer">
          {filePath && (
            <div className="codeEditorHeader">
              <div className="editor-breadcrumb">
                {(() => {
                  const parts = filePath.replace(/\\/g, "/").split("/").filter(Boolean);
                  return parts.map((part: string, i: number) => (
                    <span key={i} className="breadcrumb-segment">
                      {i < parts.length - 1 ? (
                        <span className="breadcrumb-dir">{part}</span>
                      ) : (
                        <span className="breadcrumb-file">
                          {part}
                          {diffStats && (
                            <span className="breadcrumb-diff-stats">
                              {diffStats.added > 0 && <span className="stat-added">+{diffStats.added}</span>}
                              {diffStats.removed > 0 && <span className="stat-removed">-{diffStats.removed}</span>}
                            </span>
                          )}
                        </span>
                      )}
                      {i < parts.length - 1 && <span className="breadcrumb-sep">&gt;</span>}
                    </span>
                  ));
                })()}
              </div>
            </div>
          )}
          <div id="codeMirrorContainer">
            <div
              className="codeEditor cm6-editor monaco-editor-host"
              style={{ height: "100%", width: "100%", position: "relative" }}
            >
              <DiffEditor
                height="100%"
                language={editorLanguage}
                theme={monacoThemeName}
                original={oldCode}
                modified={newCode}
                originalModelPath={originalModelPath}
                modifiedModelPath={modifiedModelPath}
                onMount={handleDiffEditorMount}
                loading={MONACO_LOADING_SPINNER}
                options={getSharedMonacoDiffEditorOptions(
                  getSharedMonacoEditorOptions(editorZoom),
                  {
                    originalAriaLabel: "Original file content",
                    modifiedAriaLabel: "Modified file content",
                    hideUnchangedRegions: {
                      enabled: hideUnchangedRegions,
                      contextLineCount: 3,
                      minimumLineCount: 3,
                      revealLineCount: 12,
                    },
                    experimental: {
                      showMoves: showMovedBlocks,
                    },
                  },
                )}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
