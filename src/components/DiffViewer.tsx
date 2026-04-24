import React, { useEffect, useMemo, useRef, useState } from "react";
import { DiffEditor, useMonaco } from "@monaco-editor/react";
import type { Monaco } from "@monaco-editor/react";
import type { editor as MonacoEditor, IDisposable } from "monaco-editor";
import { Edit, CheckMark } from "./icons";
import {
  EDITOR_THEMES,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";

import type { DiffSessionHunk } from "../library/diffSession";
import { useTheme } from "../contexts/ThemeContext";

const MONACO_THEME_IDS = {
  irisDark: "iris-dark",
  irisLight: "iris-light",
  oneDark: "one-dark",
  githubDark: "github-dark",
  tokyoNight: "tokyo-night",
  quietLight: "quiet-light",
};

type DiffSide = "original" | "modified";
type DiffAction = "accept" | "reject";
type ViewMode = "inline" | "split";

type DiffViewerProps = {
  filePath: string;
  originalContent?: string;
  modifiedContent?: string;
  hunks?: DiffSessionHunk[];
  activeHunkId?: string;
  // eslint-disable-next-line no-unused-vars
  onSelectHunk?: (...args: [string]) => void;
  onAccept?: () => void;
  onReject?: () => void;
  // eslint-disable-next-line no-unused-vars
  onAcceptHunk?: (...args: [string, number]) => void;
  // eslint-disable-next-line no-unused-vars
  onRejectHunk?: (...args: [string, number]) => void;
  readOnly?: boolean;
  isAccepted?: boolean;
};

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

const getThemeName = (resolvedTheme: string, appThemeMode: string): string => {
  if (resolvedTheme === EDITOR_THEMES.oneDark) return MONACO_THEME_IDS.oneDark;
  if (resolvedTheme === EDITOR_THEMES.githubDark)
    return MONACO_THEME_IDS.githubDark;
  if (resolvedTheme === EDITOR_THEMES.tokyoNight)
    return MONACO_THEME_IDS.tokyoNight;
  if (resolvedTheme === EDITOR_THEMES.quietLight)
    return MONACO_THEME_IDS.quietLight;

  const isLight = appThemeMode === "light" || appThemeMode === "quiet-light";
  return isLight ? MONACO_THEME_IDS.irisLight : MONACO_THEME_IDS.irisDark;
};

const defineMonacoThemes = (monaco: Monaco): void => {
  monaco.editor.defineTheme(MONACO_THEME_IDS.irisDark, {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#1E1E1E",
      "editor.foreground": "#E0E0E0",
      "editorGutter.background": "#1E1E1E",
      "diffEditor.insertedTextBackground": "#2ea04333",
      "diffEditor.removedTextBackground": "#f8514933",
      "diffEditor.insertedLineBackground": "#2ea0431f",
      "diffEditor.removedLineBackground": "#f851491f",
      "minimap.background": "#1E1E1E",
    },
  });

  monaco.editor.defineTheme(MONACO_THEME_IDS.irisLight, {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#FFFFFF",
      "editor.foreground": "#1E1E1E",
      "editorGutter.background": "#FFFFFF",
      "diffEditor.insertedTextBackground": "#2da44e33",
      "diffEditor.removedTextBackground": "#cf222e33",
      "diffEditor.insertedLineBackground": "#2da44e1a",
      "diffEditor.removedLineBackground": "#cf222e1a",
      "minimap.background": "#FFFFFF",
    },
  });

  monaco.editor.defineTheme(MONACO_THEME_IDS.oneDark, {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#282C34",
      "editor.foreground": "#ABB2BF",
      "editorGutter.background": "#282C34",
      "minimap.background": "#282C34",
    },
  });

  monaco.editor.defineTheme(MONACO_THEME_IDS.githubDark, {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#0d1117",
      "editor.foreground": "#e6edf3",
      "editorGutter.background": "#161b22",
      "minimap.background": "#0d1117",
    },
  });

  monaco.editor.defineTheme(MONACO_THEME_IDS.tokyoNight, {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#1a1b26",
      "editor.foreground": "#c0caf5",
      "editorGutter.background": "#16161e",
      "minimap.background": "#1a1b26",
    },
  });

  monaco.editor.defineTheme(MONACO_THEME_IDS.quietLight, {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#fafaf7",
      "editor.foreground": "#1f2937",
      "editorGutter.background": "#f1efea",
      "minimap.background": "#fafaf7",
    },
  });
};

const DiffViewer = ({
  filePath,
  originalContent = "",
  modifiedContent = "",
  hunks = [],
  activeHunkId,
  onSelectHunk,
  onAccept,
  onReject,
  onAcceptHunk,
  onRejectHunk,
  readOnly = true,
  isAccepted = false,
}: DiffViewerProps) => {
  const { mode: appThemeMode } = useTheme();
  const monaco = useMonaco();

  const [viewMode, setViewMode] = useState<ViewMode>("inline");
  const [editorThemeId, setEditorThemeId] = useState(() => getStoredEditorTheme());

  const diffEditorRef = useRef<MonacoEditor.IStandaloneDiffEditor | null>(
    null,
  );
  const monacoRef = useRef<Monaco | null>(null);
  const modifiedDecorationsRef = useRef<string[]>([]);
  const originalDecorationsRef = useRef<string[]>([]);
  const editorSubscriptionsRef = useRef<IDisposable[]>([]);

  const activeHunkIndex = useMemo(
    () => hunks.findIndex((hunk) => hunk.id === activeHunkId),
    [activeHunkId, hunks],
  );

  const monacoThemeName = useMemo(() => {
    const resolvedTheme = resolveEditorTheme(editorThemeId, appThemeMode);
    return getThemeName(resolvedTheme, appThemeMode);
  }, [appThemeMode, editorThemeId]);

  const stats = useMemo(() => {
    if (!hunks.length) return null;
    return hunks.reduce(
      (acc, hunk) => {
        acc.added += hunk.linesAdded || 0;
        acc.removed += hunk.linesRemoved || 0;
        return acc;
      },
      { added: 0, removed: 0 },
    );
  }, [hunks]);

  const selectHunkAtIndex = (index: number): void => {
    if (!hunks.length) return;
    const normalizedIndex = ((index % hunks.length) + hunks.length) % hunks.length;
    onSelectHunk?.(hunks[normalizedIndex].id);
  };

  const navigateHunks = (direction: number): void => {
    if (!hunks.length) return;
    const baseIndex = activeHunkIndex >= 0 ? activeHunkIndex : direction > 0 ? -1 : 0;
    selectHunkAtIndex(baseIndex + direction);
  };

  const resolveActiveHunk = (action: DiffAction): void => {
    if (readOnly || !hunks.length) return;

    const targetHunk = activeHunkIndex >= 0 ? hunks[activeHunkIndex] : hunks[0];
    if (!targetHunk) return;

    if (action === "accept") {
      onAcceptHunk?.(targetHunk.id, targetHunk.sessionVersion);
      return;
    }

    onRejectHunk?.(targetHunk.id, targetHunk.sessionVersion);
  };

  const getModifiedRangeForHunk = (
    hunk: DiffSessionHunk,
    model: MonacoEditor.ITextModel,
  ) => {
    const start = Math.max(1, hunk.modifiedRangeStart || hunk.newStart || 1);
    const lineCount = Math.max(1, hunk.modifiedRangeLines || hunk.newLines || 1);
    const end = Math.min(model.getLineCount(), start + lineCount - 1);
    const endColumn = model.getLineMaxColumn(end);
    return { start, end, endColumn };
  };

  const getOriginalRangeForHunk = (
    hunk: DiffSessionHunk,
    model: MonacoEditor.ITextModel,
  ) => {
    const start = Math.max(1, hunk.originalRangeStart || hunk.oldStart || 1);
    const lineCount = Math.max(1, hunk.originalRangeLines || hunk.oldLines || 1);
    const end = Math.min(model.getLineCount(), start + lineCount - 1);
    const endColumn = model.getLineMaxColumn(end);
    return { start, end, endColumn };
  };

  const selectHunkByLine = (
    lineNumber: number,
    side: DiffSide = "modified",
  ): void => {
    if (!hunks.length) {
      return;
    }

    const index = hunks.findIndex((hunk) => {
      const start =
        side === "original"
          ? Math.max(1, hunk.originalRangeStart || hunk.oldStart || 1)
          : Math.max(1, hunk.modifiedRangeStart || hunk.newStart || 1);
      const lineCount =
        side === "original"
          ? Math.max(1, hunk.originalRangeLines || hunk.oldLines || 1)
          : Math.max(1, hunk.modifiedRangeLines || hunk.newLines || 1);
      const end = start + lineCount - 1;
      return lineNumber >= start && lineNumber <= end;
    });

    if (index < 0) {
      return;
    }

    const selectedHunk = hunks[index];
    if (!selectedHunk || selectedHunk.id === activeHunkId) {
      return;
    }

    onSelectHunk?.(selectedHunk.id);
  };

  const applyHunkDecorations = React.useCallback(() => {
    const diffEditor = diffEditorRef.current;
    const monacoNs = monacoRef.current;
    if (!diffEditor || !monacoNs) return;

    const modifiedEditor = diffEditor.getModifiedEditor();
    const originalEditor = diffEditor.getOriginalEditor();
    const modifiedModel = modifiedEditor.getModel();
    const originalModel = originalEditor.getModel();
    if (!modifiedModel || !originalModel) return;

    const modifiedDecorations = hunks.flatMap((hunk) => {
      const { start, end } = getModifiedRangeForHunk(hunk, modifiedModel);
      const isActive = hunk.id === activeHunkId;

      return [
        {
          range: new monacoNs.Range(start, 1, end, 1),
          options: {
            isWholeLine: true,
            className: isActive
              ? "monaco-diff-hunk-active"
              : "monaco-diff-hunk-range",
          },
        },
      ];
    });

    const originalDecorations = hunks.flatMap((hunk) => {
      const { start, end } = getOriginalRangeForHunk(hunk, originalModel);
      const isActive = hunk.id === activeHunkId;

      return [
        {
          range: new monacoNs.Range(start, 1, end, 1),
          options: {
            isWholeLine: true,
            className: isActive
              ? "monaco-diff-hunk-active-original"
              : "monaco-diff-hunk-range-original",
          },
        },
      ];
    });

    modifiedDecorationsRef.current = modifiedEditor.deltaDecorations(
      modifiedDecorationsRef.current,
      modifiedDecorations,
    );

    originalDecorationsRef.current = originalEditor.deltaDecorations(
      originalDecorationsRef.current,
      originalDecorations,
    );
  }, [activeHunkId, hunks]);

  useEffect(() => {
    if (!monaco) return;

    defineMonacoThemes(monaco);
    monaco.editor.setTheme(monacoThemeName);
  }, [monaco, monacoThemeName]);

  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const settingsEvent = event as CustomEvent<{
        key?: string;
        value?: string;
      }>;
      const nextThemeId =
        settingsEvent?.detail?.key === "editorTheme"
          ? normalizeEditorTheme(settingsEvent.detail.value)
          : getStoredEditorTheme();

      setEditorThemeId(nextThemeId);

      if (monacoRef.current) {
        const resolvedTheme = resolveEditorTheme(nextThemeId, appThemeMode);
        monacoRef.current.editor.setTheme(getThemeName(resolvedTheme, appThemeMode));
      }
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, [appThemeMode]);

  useEffect(() => {
    if (!monacoRef.current) return;
    monacoRef.current.editor.setTheme(monacoThemeName);
  }, [monacoThemeName]);

  useEffect(() => {
    applyHunkDecorations();
  }, [applyHunkDecorations]);

  useEffect(() => {
    if (!hunks.length) return;
    const targetHunk = activeHunkIndex >= 0 ? hunks[activeHunkIndex] : hunks[0];
    if (!targetHunk || !diffEditorRef.current) return;

    const modifiedEditor = diffEditorRef.current.getModifiedEditor();
    const originalEditor = diffEditorRef.current.getOriginalEditor();
    const modifiedModel = modifiedEditor.getModel();
    const originalModel = originalEditor.getModel();
    if (!modifiedModel || !originalModel) return;

    const modifiedRange = getModifiedRangeForHunk(targetHunk, modifiedModel);
    const originalRange = getOriginalRangeForHunk(targetHunk, originalModel);

    const modifiedSelection = {
      startLineNumber: modifiedRange.start,
      startColumn: 1,
      endLineNumber: modifiedRange.end,
      endColumn: modifiedRange.endColumn,
    };
    const originalSelection = {
      startLineNumber: originalRange.start,
      startColumn: 1,
      endLineNumber: originalRange.end,
      endColumn: originalRange.endColumn,
    };

    modifiedEditor.setSelection(modifiedSelection);
    originalEditor.setSelection(originalSelection);
    modifiedEditor.revealRangeInCenter(modifiedSelection);
    originalEditor.revealRangeInCenter(originalSelection);
  }, [activeHunkIndex, hunks]);

  useEffect(() => {
    return () => {
      // Reset model before unmount/dispose to avoid Monaco race:
      // "TextModel got disposed before DiffEditorWidget model got reset".
      try {
        diffEditorRef.current?.setModel(null);
      } catch (error) {
        // Best-effort cleanup; ignore if editor is already disposed.
        console.warn("DiffViewer cleanup setModel(null) failed", error);
      }

      editorSubscriptionsRef.current.forEach((sub) => sub.dispose());
      editorSubscriptionsRef.current = [];
      modifiedDecorationsRef.current = [];
      originalDecorationsRef.current = [];
      diffEditorRef.current = null;
      monacoRef.current = null;
    };
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!hunks.length) return;

    if (event.key === "F7") {
      event.preventDefault();
      navigateHunks(event.shiftKey ? -1 : 1);
      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
      event.preventDefault();
      resolveActiveHunk("accept");
      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
      event.preventDefault();
      resolveActiveHunk("reject");
    }
  };

  const handleMount = (
    editor: MonacoEditor.IStandaloneDiffEditor,
    monacoNs: Monaco,
  ) => {
    diffEditorRef.current = editor;
    monacoRef.current = monacoNs;

    editorSubscriptionsRef.current.forEach((sub) => sub.dispose());
    editorSubscriptionsRef.current = [];

    const modifiedEditor = editor.getModifiedEditor();
    const originalEditor = editor.getOriginalEditor();

    const modifiedCursorSub = modifiedEditor.onDidChangeCursorPosition((event: MonacoEditor.ICursorPositionChangedEvent) => {
      selectHunkByLine(event.position.lineNumber, "modified");
    });
    const originalCursorSub = originalEditor.onDidChangeCursorPosition((event: MonacoEditor.ICursorPositionChangedEvent) => {
      selectHunkByLine(event.position.lineNumber, "original");
    });

    editorSubscriptionsRef.current.push(modifiedCursorSub, originalCursorSub);
    applyHunkDecorations();
  };

  return (
    <div className="diff-viewer" tabIndex={0} onKeyDown={handleKeyDown}>
      <div className="diff-viewer-header">
        <div className="diff-viewer-title">
          <Edit className="diff-icon" width={16} height={16} />
          <span className="diff-file-path">{filePath}</span>
        </div>
        {stats && (
          <div className="diff-viewer-stats">
            {stats.added > 0 && <span className="stat-added">+{stats.added}</span>}
            {stats.removed > 0 && <span className="stat-removed">-{stats.removed}</span>}
          </div>
        )}
      </div>

      <div className="diff-float-toolbar">
        {hunks.length > 0 && (
          <span className="diff-float-badge">
            {hunks.length} pending {hunks.length === 1 ? "change" : "changes"}
          </span>
        )}
        {hunks.length > 0 && (
          <div className="diff-float-nav">
            <button
              className="diff-float-nav-btn"
              onClick={() => navigateHunks(-1)}
              title="Previous Change (Shift+F7)"
            >
              Prev
            </button>
            <span className="diff-float-nav-pos">
              {activeHunkIndex >= 0 ? activeHunkIndex + 1 : 0}/{hunks.length}
            </span>
            <button
              className="diff-float-nav-btn"
              onClick={() => navigateHunks(1)}
              title="Next Change (F7)"
            >
              Next
            </button>
          </div>
        )}
        <div className="diff-float-view-toggle">
          <button
            className={`diff-float-mode-btn ${
              viewMode === "inline" ? "active" : ""
            }`}
            onClick={() => setViewMode("inline")}
            title="Inline View"
          >
            ≡
          </button>
          <button
            className={`diff-float-mode-btn ${
              viewMode === "split" ? "active" : ""
            }`}
            onClick={() => setViewMode("split")}
            title="Split View"
          >
            ⧉
          </button>
        </div>
        {!readOnly && (
          <div className="diff-float-actions">
            {isAccepted ? (
              <span className="diff-float-accepted">
                <CheckMark
                  width={12}
                  height={12}
                  style={{ verticalAlign: "middle", marginRight: 3 }}
                />
                Accepted
              </span>
            ) : hunks.length === 0 ? (
              <span className="diff-float-accepted">All resolved</span>
            ) : (
              <>
                <button
                  className="diff-float-btn accept"
                  onClick={onAccept}
                  title="Accept Remaining Changes"
                >
                  <CheckMark
                    width={11}
                    height={11}
                    style={{ verticalAlign: "middle", marginRight: 3 }}
                  />
                  Keep All
                </button>
                <button
                  className="diff-float-btn reject"
                  onClick={onReject}
                  title="Discard Remaining Changes"
                >
                  Undo All
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="diff-viewer-content monaco-diff-content">
        <DiffEditor
          original={originalContent || ""}
          modified={modifiedContent || ""}
          language={mapLanguageFromPath(filePath)}
          theme={monacoThemeName}
          onMount={handleMount}
          options={{
            readOnly: true,
            renderSideBySide: viewMode === "split",
            originalEditable: false,
            wordWrap: "on",
            minimap: {
              enabled: true,
              renderCharacters: false,
              showSlider: "mouseover",
              size: "proportional",
            },
            lineNumbers: "on",
            scrollBeyondLastLine: true,
            automaticLayout: true,
            renderOverviewRuler: true,
          }}
        />
      </div>
    </div>
  );
};

export default DiffViewer;
