import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import MonacoEditor, { DiffEditor, useMonaco } from "@monaco-editor/react";
import type { Monaco } from "@monaco-editor/react";
import type * as MonacoType from "monaco-editor";
import { Edit, CheckMark } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import {
  EDITOR_THEMES,
  type EditorThemeId,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";

import type { DiffSessionHunk } from "../library/diffSession";
import { useTheme } from "../contexts/ThemeContext";
import { getTheme, normalizeThemeMode, THEME_MODES } from "../library/theme";
import { toMonacoColor } from "../library/monacoColors";
import MonacoTabEditor from "./MonacoTabEditor";

const LIGHT_MONACO_THEMES: Set<string> = new Set([
  THEME_MODES.light,
  THEME_MODES.quietLight,
  THEME_MODES.prismLight,
  THEME_MODES.coy,
  THEME_MODES.solarizedLight,
  THEME_MODES.tomorrow,
]);

const getMonacoThemeId = (themeMode: string) =>
  `iris-${normalizeThemeMode(themeMode)}`;

type DiffSide = "original" | "modified";
type DiffAction = "accept" | "reject";
type ViewMode = "inline" | "split" | "file";

type DiffViewerProps = {
  filePath: string;
  originalContent?: string;
  modifiedContent?: string;
  defaultContent?: string;
  hunks?: DiffSessionHunk[];
  activeHunkId?: string;
  // eslint-disable-next-line no-unused-vars
  onSelectHunk?: (...args: [string]) => void;
  // eslint-disable-next-line no-unused-vars
  onAcceptHunk?: (...args: [string, number]) => void;
  // eslint-disable-next-line no-unused-vars
  onRejectHunk?: (...args: [string, number]) => void;
  onAcceptAll?: () => void;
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
  if (resolvedTheme === EDITOR_THEMES.iris) {
    return getMonacoThemeId(appThemeMode);
  }

  return getMonacoThemeId(resolvedTheme);
};

const defineMonacoThemes = (monaco: Monaco): void => {
  (Object.values(THEME_MODES) as string[]).forEach((themeMode) => {
    const normalizedThemeMode = normalizeThemeMode(themeMode);
    const theme = getTheme(normalizedThemeMode);
    const isLightTheme = LIGHT_MONACO_THEMES.has(normalizedThemeMode);
    const functionColor = toMonacoColor(theme.syntax.function);
    const keywordColor = toMonacoColor(theme.syntax.keyword);
    const variableColor = toMonacoColor(theme.syntax.variable);
    const propertyColor = toMonacoColor(theme.syntax.property);
    const stringColor = toMonacoColor(theme.syntax.string);
    const numberColor = toMonacoColor(theme.syntax.number);
    // Monaco requires #RRGGBBAA hex — rgba() strings are silently ignored.
    const diffAddedLine = isLightTheme ? "#DCFCE780" : "#14532D66";
    const diffRemovedLine = isLightTheme ? "#FEE2E280" : "#7F1D1D66";
    const diffAddedText = isLightTheme ? "#16A34A66" : "#22C55E88";
    const diffRemovedText = isLightTheme ? "#DC262666" : "#F8717188";
    const overviewAdded = isLightTheme ? "#16A34A" : "#22C55E";
    const overviewRemoved = isLightTheme ? "#DC2626" : "#F87171";

    const monacoTheme: any = {
      base: isLightTheme ? "vs" : "vs-dark",
      inherit: false,
      semanticHighlighting: true,
      rules: [
        { token: "keyword", foreground: keywordColor },
        { token: "storage", foreground: keywordColor },
        { token: "function", foreground: functionColor },
        { token: "type", foreground: functionColor },
        { token: "class", foreground: functionColor },
        { token: "interface", foreground: functionColor },
        { token: "enum", foreground: functionColor },
        { token: "enumMember", foreground: numberColor },
        { token: "parameter", foreground: variableColor },
        { token: "variable", foreground: variableColor },
        { token: "property", foreground: propertyColor },
        { token: "string", foreground: stringColor },
        { token: "number", foreground: numberColor },
        { token: "regexp", foreground: stringColor },
        { token: "delimiter", foreground: variableColor },
      ],
      semanticTokenColors: {
        function: { foreground: functionColor },
        method: { foreground: functionColor },
        class: { foreground: functionColor },
        interface: { foreground: functionColor },
        type: { foreground: functionColor },
        enum: { foreground: functionColor },
        enumMember: { foreground: numberColor },
        parameter: { foreground: variableColor },
        property: { foreground: propertyColor },
        variable: { foreground: variableColor },
        string: { foreground: stringColor },
        number: { foreground: numberColor },
        keyword: { foreground: keywordColor },
        namespace: { foreground: functionColor },
        operator: { foreground: variableColor },
      },
      colors: {
        "editor.background": theme.bg.primary,
        "editor.foreground": theme.text.primary,
        "editorGutter.background": theme.bg.secondary,
        "diffEditor.insertedTextBackground": diffAddedText,
        "diffEditor.removedTextBackground": diffRemovedText,
        "diffEditor.insertedLineBackground": diffAddedLine,
        "diffEditor.removedLineBackground": diffRemovedLine,
        "diffEditorGutter.insertedLineBackground": diffAddedLine,
        "diffEditorGutter.removedLineBackground": diffRemovedLine,
        "diffEditorOverview.insertedForeground": overviewAdded,
        "diffEditorOverview.removedForeground": overviewRemoved,
        "editorOverviewRuler.addedForeground": overviewAdded,
        "editorOverviewRuler.deletedForeground": overviewRemoved,
        "minimap.background": theme.bg.primary,
        "editorHoverWidget.background": theme.bg.secondary,
        "editorHoverWidget.foreground": theme.text.primary,
        "editorHoverWidget.border": theme.border,
        "editorHoverWidget.statusBarBackground": theme.bg.tertiary,
      },
    };

    monaco.editor.defineTheme(getMonacoThemeId(normalizedThemeMode), monacoTheme);
  });
};

const DiffViewer = ({
  filePath,
  originalContent = "",
  modifiedContent = "",
  defaultContent = "",
  hunks = [],
  activeHunkId,
  onSelectHunk,
  onAcceptHunk,
  onRejectHunk,
  onAcceptAll,
  readOnly = true,
  isAccepted = false,
}: DiffViewerProps) => {
  const { mode: appThemeMode } = useTheme();
  const monaco = useMonaco();
  // Preserve intentional empty-string states (e.g., hunk/file undo to empty file).
  // Using nullish coalescing avoids falling back to defaultContent when modifiedContent === "".
  const displayedModifiedContent = modifiedContent ?? defaultContent ?? "";

  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() => getStoredEditorTheme());
  const [hideUnchangedRegions, setHideUnchangedRegions] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem("settings.diffCollapseUnchangedRegions");
      return stored !== null ? JSON.parse(stored) === true : false;
    } catch {
      return false;
    }
  });

  const diffEditorRef = useRef<MonacoType.editor.IStandaloneDiffEditor | null>(
    null,
  );
  const fileEditorRef = useRef<MonacoType.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const modifiedDecorationsRef = useRef<string[]>([]);
  const originalDecorationsRef = useRef<string[]>([]);
  const fileDecorationsRef = useRef<string[]>([]);
  const editorSubscriptionsRef = useRef<MonacoType.IDisposable[]>([]);
  const hunkWidgetsRef = useRef<
    Map<
      string,
      {
        zoneId: string;
        overlayWidget: MonacoType.editor.IOverlayWidget;
        layoutDisposer: MonacoType.IDisposable;
      }
    >
  >(new Map());

  const activeHunkIndex = useMemo(
    () => hunks.findIndex((hunk) => hunk.id === activeHunkId),
    [activeHunkId, hunks],
  );

  const activeHunk = useMemo(
    () => (activeHunkIndex >= 0 ? hunks[activeHunkIndex] : hunks[0]),
    [activeHunkIndex, hunks],
  );

  const monacoThemeName = useMemo(() => {
    const resolvedTheme = resolveEditorTheme(editorThemeId, appThemeMode);
    return getThemeName(resolvedTheme, appThemeMode);
  }, [appThemeMode, editorThemeId]);

  const canResolveHunks = Boolean(onAcceptHunk || onRejectHunk || onAcceptAll);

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

  const diffEditorOptions: any = {
    readOnly: true,
    renderSideBySide: viewMode === "split",
    useInlineViewWhenSpaceIsLimited: false,
    renderSideBySideInlineBreakpoint: Number.MAX_SAFE_INTEGER,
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
    semanticHighlighting: { enabled: true },
    hideUnchangedRegions: {
      enabled: hideUnchangedRegions,
      contextLineCount: 3,
      minimumLineCount: 3,
      revealLineCount: 12,
    },
  };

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
    if (!activeHunk) return;

    if (action === "accept") {
      onAcceptHunk?.(activeHunk.id, activeHunk.sessionVersion);
      return;
    }

    onRejectHunk?.(activeHunk.id, activeHunk.sessionVersion);
  };

  const getModifiedRangeForHunk = (
    hunk: DiffSessionHunk,
    model: MonacoType.editor.ITextModel,
  ) => {
    const start = Math.max(1, hunk.modifiedRangeStart || hunk.newStart || 1);
    const lineCount = Math.max(1, hunk.modifiedRangeLines || hunk.newLines || 1);
    const end = Math.min(model.getLineCount(), start + lineCount - 1);
    const endColumn = model.getLineMaxColumn(end);
    return { start, end, endColumn };
  };

  const getOriginalRangeForHunk = (
    hunk: DiffSessionHunk,
    model: MonacoType.editor.ITextModel,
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
    const fileEditor = fileEditorRef.current;
    const monacoNs = monacoRef.current;
    if (!monacoNs) return;

    if (fileEditor) {
      const fileModel = fileEditor.getModel();
      if (!fileModel) return;

      const fileDecorations = hunks.flatMap((hunk) => {
        const { start, end } = getModifiedRangeForHunk(hunk, fileModel);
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

      fileDecorationsRef.current = fileEditor.deltaDecorations(
        fileDecorationsRef.current,
        fileDecorations,
      );
      return;
    }

    if (!diffEditor) return;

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

  const clearHunkWidgets = React.useCallback(() => {
    const editor =
      viewMode === "file"
        ? fileEditorRef.current
        : diffEditorRef.current?.getModifiedEditor() || null;

    if (!editor) {
      hunkWidgetsRef.current.clear();
      return;
    }

    hunkWidgetsRef.current.forEach((widget) => {
      try {
        widget.layoutDisposer.dispose();
      } catch {
        // Ignore editor disposal races.
      }

      try {
        editor.removeOverlayWidget(widget.overlayWidget);
      } catch {
        // Ignore editor disposal races.
      }

      try {
        editor.changeViewZones((accessor) => {
          accessor.removeZone(widget.zoneId);
        });
      } catch {
        // Ignore editor disposal races.
      }
    });

    hunkWidgetsRef.current.clear();
  }, [viewMode]);

  const applyHunkFloatingWidgets = React.useCallback(() => {
    clearHunkWidgets();

    if (!canResolveHunks || isAccepted || hunks.length === 0 || !monacoRef.current) {
      return;
    }

    const editor =
      viewMode === "file"
        ? fileEditorRef.current
        : diffEditorRef.current?.getModifiedEditor() || null;

    const model = editor?.getModel();
    const monacoNs = monacoRef.current;
    if (!editor || !model) {
      return;
    }

    hunks.forEach((hunk, index) => {
      const lineNumber = Math.max(1, hunk.modifiedRangeStart || hunk.newStart || 1);
      const widgetId = `diff-hunk-widget-${filePath}-${hunk.id}-${viewMode}`;

      const container = document.createElement("div");
      container.className = `diff-hunk-float-widget ${hunk.id === activeHunkId ? "active" : ""}`;

      const keepButton = document.createElement("button");
      keepButton.type = "button";
      keepButton.className = "diff-hunk-float-btn accept";
      keepButton.title = `Keep change ${index + 1}`;
      keepButton.textContent = "Keep";
      keepButton.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onSelectHunk?.(hunk.id);
        onAcceptHunk?.(hunk.id, hunk.sessionVersion);
      };

      const undoButton = document.createElement("button");
      undoButton.type = "button";
      undoButton.className = "diff-hunk-float-btn reject";
      undoButton.title = `Undo change ${index + 1}`;
      undoButton.textContent = "Undo";
      undoButton.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onSelectHunk?.(hunk.id);
        onRejectHunk?.(hunk.id, hunk.sessionVersion);
      };

      container.appendChild(keepButton);
      container.appendChild(undoButton);

      if (onAcceptAll) {
        const plusButton = document.createElement("button");
        plusButton.type = "button";
        plusButton.className = "diff-hunk-float-btn more";
        plusButton.title = "Accept all changes";
        plusButton.textContent = "＋";
        plusButton.onclick = (event) => {
          event.preventDefault();
          event.stopPropagation();
          onAcceptAll?.();
        };
        container.appendChild(plusButton);
      }

      const overlayWidget: MonacoType.editor.IOverlayWidget = {
        getId: () => widgetId,
        getDomNode: () => container,
        getPosition: () => null,
      };

      const zoneDomNode = document.createElement("div");
      zoneDomNode.className = "diff-hunk-float-zone-placeholder";
      let zoneId = "";

      editor.changeViewZones((accessor) => {
        zoneId = accessor.addZone({
          domNode: zoneDomNode,
          afterLineNumber: Math.max(0, Math.min(model.getLineCount(), lineNumber) - 1),
          heightInPx: 24,
          ordinal: 50001,
          onDomNodeTop: (top) => {
            container.style.top = `${top}px`;
          },
        });
      });

      editor.addOverlayWidget(overlayWidget);

      const applyHorizontalLayout = () => {
        const layoutInfo = editor.getLayoutInfo();
        container.style.left = `${layoutInfo.contentLeft + 12}px`;
      };

      applyHorizontalLayout();
      const layoutDisposer = editor.onDidLayoutChange(() => applyHorizontalLayout());

      hunkWidgetsRef.current.set(widgetId, {
        zoneId,
        overlayWidget,
        layoutDisposer,
      });
    });
  }, [
    activeHunkId,
    canResolveHunks,
    clearHunkWidgets,
    filePath,
    hunks,
    isAccepted,
    onAcceptHunk,
    onAcceptAll,
    onRejectHunk,
    onSelectHunk,
    viewMode,
  ]);

  useEffect(() => {
    if (!monaco) return;

    defineMonacoThemes(monaco);
    monaco.editor.setTheme(monacoThemeName);
  }, [monaco, monacoThemeName]);

  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const settingsEvent = event as CustomEvent<{
        key?: string;
        value?: string | boolean;
      }>;
      const nextThemeId =
        settingsEvent?.detail?.key === "editorTheme"
          ? normalizeEditorTheme(
              typeof settingsEvent.detail.value === "string"
                ? settingsEvent.detail.value
                : undefined,
            )
          : getStoredEditorTheme();

      if (settingsEvent?.detail?.key === "diffCollapseUnchangedRegions") {
        setHideUnchangedRegions(settingsEvent.detail.value === true);
      }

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
    applyHunkFloatingWidgets();
  }, [applyHunkFloatingWidgets]);

  useEffect(() => {
    if (!hunks.length) return;
    const targetHunk = activeHunkIndex >= 0 ? hunks[activeHunkIndex] : hunks[0];
    if (!targetHunk) return;

    if (viewMode === "file") {
      const fileEditor = fileEditorRef.current;
      const fileModel = fileEditor?.getModel();
      if (!fileEditor || !fileModel) return;

      const modifiedRange = getModifiedRangeForHunk(targetHunk, fileModel);
      const selection = {
        startLineNumber: modifiedRange.start,
        startColumn: 1,
        endLineNumber: modifiedRange.end,
        endColumn: modifiedRange.endColumn,
      };

      fileEditor.setSelection(selection);
      fileEditor.revealRangeInCenter(selection);
      return;
    }

    if (!diffEditorRef.current) return;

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
  }, [activeHunkIndex, hunks, viewMode]);

  useLayoutEffect(() => {
    return () => {
      // Reset model before unmount/dispose to avoid Monaco race:
      // "TextModel got disposed before DiffEditorWidget model got reset".
      // We need to clear models synchronously BEFORE React unmounts the DOM,
      // using both direct setModel(null) and checking if editor is disposed.
      const diffEditor = diffEditorRef.current;
      const fileEditor = fileEditorRef.current;

      try {
        // Check if diff editor exists and isn't already disposed
        if (diffEditor) {
          // Attempt to check if the editor instance is still valid
          const originalEditor = diffEditor.getOriginalEditor?.();
          const modifiedEditor = diffEditor.getModifiedEditor?.();

          // Clear models from inner editors first if accessible
          if (originalEditor && typeof originalEditor.setModel === "function") {
            try {
              originalEditor.setModel(null);
            } catch {
              // Editor may already be disposed
            }
          }
          if (modifiedEditor && typeof modifiedEditor.setModel === "function") {
            try {
              modifiedEditor.setModel(null);
            } catch {
              // Editor may already be disposed
            }
          }

          // Then clear the diff editor model
          if (typeof diffEditor.setModel === "function") {
            diffEditor.setModel(null);
          }
        }

        if (fileEditor && typeof fileEditor.setModel === "function") {
          fileEditor.setModel(null);
        }
      } catch (error) {
        // Best-effort cleanup; ignore if editor is already disposed.
        // This error is expected in race conditions and is safe to ignore.
      }

      editorSubscriptionsRef.current.forEach((sub) => sub.dispose());
      editorSubscriptionsRef.current = [];
      clearHunkWidgets();
      modifiedDecorationsRef.current = [];
      originalDecorationsRef.current = [];
      fileDecorationsRef.current = [];
      diffEditorRef.current = null;
      fileEditorRef.current = null;
      monacoRef.current = null;
    };
  }, [clearHunkWidgets]);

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
      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.altKey && event.key.toLowerCase() === "u") {
      event.preventDefault();
      if (event.shiftKey) {
        setHideUnchangedRegions(false);
        return;
      }

      setHideUnchangedRegions((prev) => !prev);
    }
  };

  const handleBeforeMount = (monacoNs: Monaco): void => {
    defineMonacoThemes(monacoNs);
  };

  const handleMount = (
    editor: MonacoType.editor.IStandaloneDiffEditor,
    monacoNs: Monaco,
  ) => {
    diffEditorRef.current = editor;
    monacoRef.current = monacoNs;

    editorSubscriptionsRef.current.forEach((sub) => sub.dispose());
    editorSubscriptionsRef.current = [];

    const modifiedEditor = editor.getModifiedEditor();
    const originalEditor = editor.getOriginalEditor();

    const modifiedCursorSub = modifiedEditor.onDidChangeCursorPosition((event: MonacoType.editor.ICursorPositionChangedEvent) => {
      selectHunkByLine(event.position.lineNumber, "modified");
    });
    const originalCursorSub = originalEditor.onDidChangeCursorPosition((event: MonacoType.editor.ICursorPositionChangedEvent) => {
      selectHunkByLine(event.position.lineNumber, "original");
    });

    editorSubscriptionsRef.current.push(modifiedCursorSub, originalCursorSub);
    applyHunkDecorations();
    applyHunkFloatingWidgets();
  };

  const handleFileMount = (
    editor: MonacoType.editor.IStandaloneCodeEditor,
    monacoNs: Monaco,
  ) => {
    fileEditorRef.current = editor;
    monacoRef.current = monacoNs;

    editorSubscriptionsRef.current.forEach((sub) => sub.dispose());
    editorSubscriptionsRef.current = [];

    const cursorSub = editor.onDidChangeCursorPosition(
      (event: MonacoType.editor.ICursorPositionChangedEvent) => {
        selectHunkByLine(event.position.lineNumber, "modified");
      },
    );

    editorSubscriptionsRef.current.push(cursorSub);
    applyHunkDecorations();
    applyHunkFloatingWidgets();
  };

  return (
    <div className="diff-viewer" tabIndex={0} onKeyDown={handleKeyDown}>
      <div className="diff-viewer-header">
        <div className="diff-viewer-title">
          <Edit className="diff-icon" width={ICON_SIZE.control} height={ICON_SIZE.control} />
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
            {hunks.length} {hunks.length === 1 ? "change" : "changes"}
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
              hideUnchangedRegions ? "active" : ""
            }`}
            onClick={() => setHideUnchangedRegions((prev) => !prev)}
            title="Toggle Collapse Unchanged Regions (Cmd/Ctrl+Alt+U)"
          >
            ⇅
          </button>
          <button
            className="diff-float-mode-btn"
            onClick={() => setHideUnchangedRegions(false)}
            title="Show All Unchanged Regions (Cmd/Ctrl+Alt+Shift+U)"
          >
            ⤢
          </button>
          <button
            className={`diff-float-mode-btn ${
              viewMode === "file" ? "active" : ""
            }`}
            onClick={() => setViewMode("file")}
            title="File View"
          >
            ◫
          </button>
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
        {canResolveHunks && (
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
                {activeHunk && (
                  <>
                    <button
                      className="diff-float-btn accept"
                      onClick={() => resolveActiveHunk("accept")}
                      title="Accept Current Change (Cmd/Ctrl+Y)"
                    >
                      <CheckMark
                        width={11}
                        height={11}
                        className="diff-float-btn-icon"
                      />
                      <span className="diff-float-btn-label">Keep</span>
                    </button>
                    <button
                      className="diff-float-btn reject"
                      onClick={() => resolveActiveHunk("reject")}
                      title="Discard Current Change (Cmd/Ctrl+N)"
                    >
                      <span className="diff-float-btn-icon" aria-hidden="true">↺</span>
                      <span className="diff-float-btn-label">Undo</span>
                    </button>
                    <button
                      className="diff-float-btn accept"
                      onClick={onAcceptAll}
                      title="Accept All Changes"
                    >
                      <CheckMark
                        width={11}
                        height={11}
                        className="diff-float-btn-icon"
                      />
                      <span className="diff-float-btn-label">Accept All</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="diff-viewer-content monaco-diff-content">
        {viewMode === "file" ? (
          <MonacoTabEditor 
            tabPath={`diff-file://${filePath}`}
            language={mapLanguageFromPath(filePath)}
            theme={monacoThemeName}
            value={displayedModifiedContent}
            beforeMount={handleBeforeMount}
            onMount={handleFileMount}
            options={{
              ...diffEditorOptions,
              renderSideBySide: false,
              hideUnchangedRegions: undefined,
              minimap: {
                enabled: true,
                renderCharacters: false,
                showSlider: "mouseover",
                size: "proportional",
              },
            }}
          />
        ) : (
          <DiffEditor
            key={`diff-editor-${filePath}-${viewMode}`}
            original={originalContent || ""}
            modified={displayedModifiedContent}
            language={mapLanguageFromPath(filePath)}
            theme={monacoThemeName}
            beforeMount={handleBeforeMount}
            onMount={handleMount}
            options={diffEditorOptions}
          />
        )}
      </div>
    </div>
  );
};

export default DiffViewer;
