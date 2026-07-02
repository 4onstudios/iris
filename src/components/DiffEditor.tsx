import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as MonacoReact from "@monaco-editor/react";
import type { Monaco } from "@monaco-editor/react";
import type * as MonacoType from "monaco-editor";
import { CheckMark } from "./icons";
import "../styles/DiffEditor.css";
import {
  type EditorThemeId,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";
import { getSharedMonacoEditorOptions, getCodeEditorFontSizePx } from "../containers/CodeEditor";

import type { DiffSessionHunk } from "../library/diff";
import { useTheme } from "../contexts/ThemeContext";
import {
  getThemeName,
  defineMonacoThemes,
} from "../library/monacoTheme";
import MonacoTabEditor, { MONACO_LOADING_SPINNER } from "./MonacoTabEditor";
import {
  getStoredDiffCollapseUnchangedRegions,
  getStoredDiffShowMovedBlocks,
  persistDiffShowMovedBlocks,
} from "../library/diff";
import { getSharedMonacoDiffEditorOptions } from "../library/diff";

type DiffSide = "original" | "modified";
type DiffAction = "accept" | "reject";
type ViewMode = "auto" | "inline" | "split" | "file";

type DiffEditorProps = {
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
  onUndoAll?: () => void;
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

const IrisDiffEditor = ({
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
  onUndoAll,
  readOnly = true,
  isAccepted = false,
}: DiffEditorProps) => {
  const { mode: appThemeMode } = useTheme();
  const monaco = MonacoReact.useMonaco();
  // Preserve intentional empty-string states (e.g., hunk/file undo to empty file).
  // Using nullish coalescing avoids falling back to defaultContent when modifiedContent === "".
  const displayedModifiedContent = modifiedContent ?? defaultContent ?? "";

  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() => getStoredEditorTheme());
  const [fontSize, setFontSize] = useState(() => getCodeEditorFontSizePx());
  const [reviewMode, setReviewMode] = useState(false);
  const [hideUnchangedRegions, setHideUnchangedRegions] = useState<boolean>(() =>
    getStoredDiffCollapseUnchangedRegions(false),
  );
  const [showMovedBlocks, setShowMovedBlocks] = useState<boolean>(() =>
    getStoredDiffShowMovedBlocks(false),
  );
  const [containerWidth, setContainerWidth] = useState<number>(0);

  const diffEditorRef = useRef<MonacoType.editor.IStandaloneDiffEditor | null>(
    null,
  );
  const fileEditorRef = useRef<MonacoType.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const modifiedDecorationsRef = useRef<string[]>([]);
  const originalDecorationsRef = useRef<string[]>([]);
  const fileDecorationsRef = useRef<string[]>([]);
  const editorSubscriptionsRef = useRef<MonacoType.IDisposable[]>([]);
  const contentVersionRef = useRef(0);
  const prevOriginalRef = useRef(originalContent);
  const prevModifiedRef = useRef(displayedModifiedContent);
  const navigateHunksRef = useRef<(direction: number) => void>(() => {});
  const prevHunkIdsRef = useRef(hunks.map((h) => h.id).join(","));
  const hostContainerRef = useRef<HTMLDivElement | null>(null);

  // Bump content version when props change so Monaco re-mounts with fresh models.
  // Skip the bump when all hunks are resolved (original === modified) —
  // remounting in that case causes a jarring scroll reset with no visual benefit.
  if (prevOriginalRef.current !== originalContent || prevModifiedRef.current !== displayedModifiedContent) {
    const isFullyResolved = originalContent === displayedModifiedContent;
    prevOriginalRef.current = originalContent;
    prevModifiedRef.current = displayedModifiedContent;
    if (!isFullyResolved) {
      contentVersionRef.current += 1;
    }
  }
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

  const liveAnnouncement = useMemo(() => {
    if (hunks.length === 0) {
      return "No remaining changes.";
    }

    const resolvedIndex = activeHunkIndex >= 0 ? activeHunkIndex : 0;
    const hunk = hunks[resolvedIndex];
    if (!hunk) {
      return "";
    }

    const changeType =
      (hunk.linesAdded || 0) > 0 && (hunk.linesRemoved || 0) === 0
        ? "insertion"
        : (hunk.linesRemoved || 0) > 0 && (hunk.linesAdded || 0) === 0
          ? "deletion"
          : "modification";

    return `Change ${resolvedIndex + 1} of ${hunks.length}, ${changeType}.`;
  }, [activeHunkIndex, hunks]);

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

  // Review mode: show file view instead of diff
  const autoResolvedViewMode: Exclude<ViewMode, "auto"> =
    containerWidth > 0 && containerWidth < 980 ? "inline" : "split";
  const effectiveViewMode: Exclude<ViewMode, "auto"> = reviewMode
    ? "file"
    : viewMode === "auto"
      ? autoResolvedViewMode
      : viewMode;

  const diffEditorOptions: any = getSharedMonacoDiffEditorOptions(
    getSharedMonacoEditorOptions(),
    {
      renderSideBySide: effectiveViewMode === "split",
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
  );

  const navigateHunks = React.useCallback((direction: number): void => {
    if (!hunks.length) return;
    const baseIndex = activeHunkIndex >= 0 ? activeHunkIndex : direction > 0 ? -1 : 0;
    const normalizedIndex = ((baseIndex + direction) % hunks.length + hunks.length) % hunks.length;
    onSelectHunk?.(hunks[normalizedIndex].id);
  }, [hunks, activeHunkIndex, onSelectHunk]);

  // Keep a stable ref for overlay widget click handlers (avoids stale closures)
  navigateHunksRef.current = navigateHunks;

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
      effectiveViewMode === "file"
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
  }, [effectiveViewMode]);

  const applyHunkFloatingWidgets = React.useCallback(() => {
    clearHunkWidgets();

    if (!canResolveHunks || isAccepted || hunks.length === 0 || !monacoRef.current) {
      return;
    }

    const editor =
      effectiveViewMode === "file"
        ? fileEditorRef.current
        : diffEditorRef.current?.getModifiedEditor() || null;

    const model = editor?.getModel();
    const monacoNs = monacoRef.current;
    if (!editor || !model) {
      return;
    }

    hunks.forEach((hunk, index) => {
      const lineNumber = Math.max(1, hunk.modifiedRangeStart || hunk.newStart || 1);
      const widgetId = `diff-hunk-widget-${filePath}-${hunk.id}-${effectiveViewMode}`;

      const container = document.createElement("div");
      container.className = `diff-hunk-float-widget ${hunk.id === activeHunkId ? "active" : ""}`;

      // ── Previous hunk button ──
      const prevButton = document.createElement("button");
      prevButton.type = "button";
      prevButton.className = "diff-hunk-float-btn nav";
      prevButton.title = `Previous Change (Shift+F7)`;
      prevButton.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M3.5 10.5a.75.75 0 0 1-1.5 0v-5a.75.75 0 0 1 .75-.75h5a.75.75 0 0 1 0 1.5H4.56l6.22 6.22a.75.75 0 1 1-1.06 1.06L3.5 7.56v2.94z"/></svg>`;
      prevButton.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        navigateHunksRef.current(-1);
      };

      // ── Keep button ──
      const keepButton = document.createElement("button");
      keepButton.type = "button";
      keepButton.className = "diff-hunk-float-btn accept";
      keepButton.title = `Keep change ${index + 1} (Cmd/Ctrl+Y)`;
      keepButton.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0z"/></svg>`;
      keepButton.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onSelectHunk?.(hunk.id);
        onAcceptHunk?.(hunk.id, hunk.sessionVersion);
      };

      // ── Undo button ──
      const undoButton = document.createElement("button");
      undoButton.type = "button";
      undoButton.className = "diff-hunk-float-btn reject";
      undoButton.title = `Undo change ${index + 1} (Cmd/Ctrl+N)`;
      undoButton.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06z"/></svg>`;
      undoButton.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onSelectHunk?.(hunk.id);
        onRejectHunk?.(hunk.id, hunk.sessionVersion);
      };

      // ── Next hunk button ──
      const nextButton = document.createElement("button");
      nextButton.type = "button";
      nextButton.className = "diff-hunk-float-btn nav";
      nextButton.title = `Next Change (F7)`;
      nextButton.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M12.5 5.5a.75.75 0 0 1 1.5 0v5a.75.75 0 0 1-.75.75h-5a.75.75 0 0 1 0-1.5h2.94L5.47 3.53a.75.75 0 0 1 1.06-1.06l6.22 6.22V5.5z"/></svg>`;
      nextButton.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        navigateHunksRef.current(1);
      };

      container.appendChild(prevButton);
      container.appendChild(keepButton);
      container.appendChild(undoButton);
      container.appendChild(nextButton);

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
    effectiveViewMode,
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

      if (settingsEvent?.detail?.key === "diffShowMovedBlocks") {
        setShowMovedBlocks(settingsEvent.detail.value === true);
      }

      setEditorThemeId(nextThemeId);

      if (monacoRef.current) {
        const resolvedTheme = resolveEditorTheme(nextThemeId, appThemeMode);
        monacoRef.current.editor.setTheme(getThemeName(resolvedTheme, appThemeMode));
      }

      // Re-read font size from the CSS variable on every settings change
      // so fontSize updates immediately when the user changes it in settings.
      const nextFontSize = getCodeEditorFontSizePx();
      setFontSize(nextFontSize);
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, [appThemeMode]);

  useEffect(() => {
    persistDiffShowMovedBlocks(showMovedBlocks);
  }, [showMovedBlocks]);

  useEffect(() => {
    if (!monacoRef.current) return;
    monacoRef.current.editor.setTheme(monacoThemeName);
  }, [monacoThemeName]);

  // Push font-size updates to the live editor when settings change.
  useEffect(() => {
    const diffEditor = diffEditorRef.current;
    const fileEditor = fileEditorRef.current;
    if (diffEditor) {
      diffEditor.getModifiedEditor().updateOptions({ fontSize });
      diffEditor.getOriginalEditor().updateOptions({ fontSize });
    }
    if (fileEditor) {
      fileEditor.updateOptions({ fontSize });
    }
  }, [fontSize]);

  useEffect(() => {
    applyHunkDecorations();
  }, [applyHunkDecorations]);

  useEffect(() => {
    const host = hostContainerRef.current;
    if (!host || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setContainerWidth(entry.contentRect.width);
    });

    observer.observe(host);
    setContainerWidth(host.clientWidth || 0);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    applyHunkFloatingWidgets();
  }, [applyHunkFloatingWidgets]);

  // Auto-advance to the next hunk after accepting/rejecting the current one.
  // When a hunk is resolved, it disappears from the hunks array. We detect this
  // by comparing the previous hunk IDs with the current ones.
  useEffect(() => {
    const prevIds = prevHunkIdsRef.current;
    const currentIds = hunks.map((h) => h.id).join(",");

    // Skip initial render and cases where hunks were fully replaced (e.g., new diff)
    if (prevIds === currentIds) return;

    const prevIdSet = new Set(prevIds.split(",").filter(Boolean));
    const currentIdSet = new Set(currentIds.split(",").filter(Boolean));

    // Find which hunk was resolved (present in prev but not in current)
    const resolvedIds = [...prevIdSet].filter((id) => !currentIdSet.has(id));

    if (resolvedIds.length > 0 && hunks.length > 0) {
      // The active hunk was resolved — auto-advance to the next one
      if (resolvedIds.includes(activeHunkId || "")) {
        // Use a microtask to let React finish rendering the new hunks first
        queueMicrotask(() => {
          // Try to stay at the same index (the next hunk slid into this position)
          const nextIndex = Math.min(activeHunkIndex, hunks.length - 1);
          const nextHunk = hunks[nextIndex];
          if (nextHunk) {
            onSelectHunk?.(nextHunk.id);
          }
        });
      }
    }

    prevHunkIdsRef.current = currentIds;
  }, [hunks, activeHunkId, activeHunkIndex, onSelectHunk]);

  // Keyboard shortcuts matching VS Code chat editing actions.
  // Scoped to the diff editor: they only fire when the event originates from
  // (or focus is inside) this editor's host container, so app-wide shortcuts
  // like Cmd/Ctrl+N keep working while typing in the chat or other inputs.
  useEffect(() => {
    const isEventInScope = (e: KeyboardEvent) => {
      const host = hostContainerRef.current;
      if (!host) {
        return false;
      }

      const target = e.target;
      if (target instanceof Node && host.contains(target)) {
        return true;
      }

      const active = document.activeElement;
      return Boolean(active && host.contains(active));
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isEventInScope(e)) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const shift = e.shiftKey;
      const alt = e.altKey;

      // Cmd/Ctrl+Y — Accept current hunk (AcceptHunkAction)
      if (mod && !shift && !alt && e.key === 'y') {
        e.preventDefault();
        e.stopPropagation();
        if (canResolveHunks && activeHunk) {
          onAcceptHunk?.(activeHunk.id, activeHunk.sessionVersion);
        }
        return;
      }

      // Cmd/Ctrl+N — Reject current hunk (RejectHunkAction)
      if (mod && !shift && !alt && e.key === 'n') {
        e.preventDefault();
        e.stopPropagation();
        if (canResolveHunks && activeHunk) {
          onRejectHunk?.(activeHunk.id, activeHunk.sessionVersion);
        }
        return;
      }

      // Cmd/Ctrl+Shift+Y — Accept all (AcceptAction)
      if (mod && shift && !alt && e.key === 'Y') {
        e.preventDefault();
        e.stopPropagation();
        onAcceptAll?.();
        return;
      }

      // Cmd/Ctrl+Shift+N — Reject all (RejectAction)
      if (mod && shift && !alt && e.key === 'N') {
        e.preventDefault();
        e.stopPropagation();
        onUndoAll?.();
        return;
      }

      // Alt+F5 — Next change (NavigateAction)
      if (!mod && !shift && alt && e.key === 'F5') {
        e.preventDefault();
        e.stopPropagation();
        navigateHunks(1);
        return;
      }

      // Alt+Shift+F5 — Previous change
      if (!mod && shift && alt && e.key === 'F5') {
        e.preventDefault();
        e.stopPropagation();
        navigateHunks(-1);
        return;
      }

      // Alt+Shift+F7 — Toggle diff view (ToggleDiffAction)
      if (!mod && shift && alt && e.key === 'F7') {
        e.preventDefault();
        e.stopPropagation();
        setViewMode((prev) => {
          if (prev === 'split') return 'inline';
          if (prev === 'inline') return 'split';
          return 'split';
        });
        return;
      }

      // F7 — Next change
      if (!mod && !shift && !alt && e.key === 'F7') {
        e.preventDefault();
        e.stopPropagation();
        navigateHunks(1);
        return;
      }

      // Shift+F7 — Previous change
      if (!mod && shift && !alt && e.key === 'F7') {
        e.preventDefault();
        e.stopPropagation();
        navigateHunks(-1);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [canResolveHunks, activeHunk, onAcceptHunk, onRejectHunk, onAcceptAll, onUndoAll, navigateHunks]);

  useEffect(() => {
    if (!hunks.length) return;
    const targetHunk = activeHunkIndex >= 0 ? hunks[activeHunkIndex] : hunks[0];
    if (!targetHunk) return;

    if (effectiveViewMode === "file") {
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
  }, [activeHunkIndex, hunks, effectiveViewMode]);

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
    <div className="codeEditorContainer">
      <div id="codeEditorContainerWithAlert">
        <div id="codeEditorSubContainer">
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
                        {stats && (
                          <span className="breadcrumb-diff-stats">
                            {stats.added > 0 && <span className="stat-added">+{stats.added}</span>}
                            {stats.removed > 0 && <span className="stat-removed">-{stats.removed}</span>}
                          </span>
                        )}
                      </span>
                    )}
                    {i < parts.length - 1 && <span className="breadcrumb-sep">&gt;</span>}
                  </span>
                ));
              })()}
            </div>
            {(canResolveHunks || hunks.length > 0) && (
              <div id="diffOptions" className="diff-review-toolbar">
                {/* ── Navigation group (only when hunks exist) ── */}
                {hunks.length > 0 && (
                  <div className="diff-toolbar-group">
                    <button
                      className="diff-nav-btn"
                      onClick={() => navigateHunks(-1)}
                      title="Previous Change (Shift+F7)"
                      aria-label="Previous Change (Shift+F7)"
                    >
                      <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M8 12L3 7l1.06-1.06L8 9.88l3.94-3.94L13 7z"/></svg>
                    </button>
                    <span className="diff-nav-pos">
                      {activeHunkIndex >= 0 ? activeHunkIndex + 1 : 0} / {hunks.length}
                    </span>
                    <button
                      className="diff-nav-btn"
                      onClick={() => navigateHunks(1)}
                      title="Next Change (F7)"
                      aria-label="Next Change (F7)"
                    >
                      <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M8 4l5 5-1.06 1.06L8 6.12l-3.94 3.94L3 9z"/></svg>
                    </button>
                  </div>
                )}

                {/* ── View options group ── */}
                <div className="diff-toolbar-group">
                  <button
                    className={`diff-nav-btn ${hideUnchangedRegions ? "active" : ""}`}
                    onClick={() => setHideUnchangedRegions((prev) => !prev)}
                    title="Toggle Collapse Unchanged Regions"
                  >
                    ⇅
                  </button>
                  <button
                    className={`diff-nav-btn ${showMovedBlocks ? "active" : ""}`}
                    onClick={() => setShowMovedBlocks((prev) => !prev)}
                    title="Toggle Show Moved Code Blocks"
                  >
                    ⇄
                  </button>
                  <button
                    className={`diff-nav-btn ${viewMode === "auto" ? "active" : ""}`}
                    onClick={() => setViewMode("auto")}
                    title="Auto Diff View"
                  >
                    Auto
                  </button>
                  <button
                    className={`diff-nav-btn ${viewMode === "split" ? "active" : ""}`}
                    onClick={() => setViewMode("split")}
                    title="Split View"
                  >
                    ⧉
                  </button>
                  <button
                    className={`diff-nav-btn ${viewMode === "inline" ? "active" : ""}`}
                    onClick={() => setViewMode("inline")}
                    title="Inline View"
                  >
                    ≡
                  </button>
                  <button
                    className={`diff-nav-btn ${viewMode === "file" ? "active" : ""}`}
                    onClick={() => setViewMode("file")}
                    title="File View"
                  >
                    ◫
                  </button>
                  {canResolveHunks && (
                    <button
                      className={`diff-nav-btn ${reviewMode ? "active" : ""}`}
                      onClick={() => setReviewMode((prev) => !prev)}
                      title="Review Changes"
                    >
                      👁
                    </button>
                  )}
                </div>

                {/* ── Resolve actions group ── */}
                {canResolveHunks && (
                  <div className="diff-toolbar-group diff-toolbar-actions">
                    {isAccepted ? (
                      <span className="diff-nav-accepted">
                        <CheckMark
                          width={12}
                          height={12}
                          style={{ verticalAlign: "middle", marginRight: 3 }}
                        />
                        Accepted
                      </span>
                    ) : hunks.length === 0 ? (
                      <span className="diff-nav-accepted">All resolved</span>
                    ) : (
                      <>
                        <button
                          className="diff-nav-btn accept"
                          onClick={() => resolveActiveHunk("accept")}
                          title="Accept Current Change (Cmd/Ctrl+Y)"
                        >
                          Accept
                        </button>
                        <button
                          className="diff-nav-btn reject"
                          onClick={() => resolveActiveHunk("reject")}
                          title="Discard Current Change (Cmd/Ctrl+N)"
                        >
                          Discard
                        </button>
                        <span className="diff-toolbar-sep" />
                        <button
                          className="diff-nav-btn accept-all"
                          onClick={onAcceptAll}
                          title="Accept All Changes (Cmd/Ctrl+Shift+Y)"
                        >
                          Accept All
                        </button>
                        {onUndoAll && (
                          <button
                            className="diff-nav-btn reject-all"
                            onClick={onUndoAll}
                            title="Undo All Changes (Cmd/Ctrl+Shift+N)"
                          >
                            Undo All
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <div id="codeMirrorContainer">
            <div
              ref={hostContainerRef}
              className="codeEditor cm6-editor monaco-editor-host"
              data-editor-theme={resolveEditorTheme(editorThemeId, appThemeMode)}
              style={{ height: "100%", width: "100%", position: "relative" }}
            >
              <div className="diff-viewer-sr-only" aria-live="polite" aria-atomic="true">
                {liveAnnouncement}
              </div>
              {effectiveViewMode === "file" ? (
                <MonacoTabEditor
                  key={`diff-file-${filePath}-${contentVersionRef.current}`}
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
                <MonacoReact.DiffEditor
                  key={`diff-editor-${filePath}-${viewMode}-${contentVersionRef.current}`}
                  original={originalContent || ""}
                  modified={displayedModifiedContent}
                  language={mapLanguageFromPath(filePath)}
                  theme={monacoThemeName}
                  beforeMount={handleBeforeMount}
                  onMount={handleMount}
                  options={diffEditorOptions}
                  loading={MONACO_LOADING_SPINNER}
                />
              )}
              {canResolveHunks && !isAccepted && hunks.length > 0 && (
                <div className="diff-float-toolbar">
                  <div className="diff-float-actions">
                    <button
                      className="diff-float-btn accept"
                      onClick={onAcceptAll}
                      title="Accept all changes"
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" className="diff-float-btn-icon">
                        <path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0z"/>
                      </svg>
                      <span className="diff-float-btn-label">Accept All</span>
                    </button>
                    {onUndoAll && (
                      <button
                        className="diff-float-btn reject"
                        onClick={onUndoAll}
                        title="Undo all changes"
                      >
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" className="diff-float-btn-icon">
                          <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06z"/>
                        </svg>
                        <span className="diff-float-btn-label">Undo All</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default IrisDiffEditor;
