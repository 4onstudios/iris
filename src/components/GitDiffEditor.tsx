import React, { useEffect, useMemo, useState } from "react";
import { DiffEditor, useMonaco } from "@monaco-editor/react";
import type { Monaco } from "@monaco-editor/react";
import {
  EDITOR_THEMES,
  type EditorThemeId,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";
import { useTheme } from "../contexts/ThemeContext";
import { getTheme, normalizeThemeMode, THEME_MODES } from "../library/theme";
import { toMonacoColor } from "../library/monacoColors";

const LIGHT_MONACO_THEMES: Set<string> = new Set([
  THEME_MODES.light,
  THEME_MODES.quietLight,
  THEME_MODES.prismLight,
  THEME_MODES.coy,
  THEME_MODES.solarizedLight,
  THEME_MODES.tomorrow,
]);

const getMonacoThemeId = (themeMode: string) =>
  `iris-diff-${normalizeThemeMode(themeMode)}`;

const getThemeName = (resolvedTheme: string, appThemeMode: string): string => {
  if (resolvedTheme === EDITOR_THEMES.iris) {
    return getMonacoThemeId(appThemeMode);
  }

  return getMonacoThemeId(resolvedTheme);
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
    const diffAddedLine = isLightTheme ? "#DCFCE780" : "#14532D66";
    const diffRemovedLine = isLightTheme ? "#FEE2E280" : "#7F1D1D66";
    const diffAddedText = "#00000000";
    const diffRemovedText = "#00000000";
    const overviewAdded = isLightTheme ? "#16A34A" : "#22C55E";
    const overviewRemoved = isLightTheme ? "#DC2626" : "#F87171";

    const monacoTheme: any = {
      base: isLightTheme ? "vs" : "vs-dark",
      inherit: true,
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
        "diffEditor.diagonalFill": "#444444",
        "editorOverviewRuler.addedForeground": overviewAdded,
        "editorOverviewRuler.deletedForeground": overviewRemoved,
        "editor.selectionBackground": "#264F78",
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

type GitDiffEditorProps = {
  oldCode?: string;
  newCode?: string;
  language?: string;
  filePath?: string;
};

export default function GitDiffEditor({
  oldCode = "",
  newCode = "",
  language,
  filePath,
}: GitDiffEditorProps) {
  const { mode: appThemeMode } = useTheme();
  const monaco = useMonaco();
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() => getStoredEditorTheme());

  const monacoThemeName = useMemo(() => {
    const resolvedTheme = resolveEditorTheme(editorThemeId, appThemeMode);
    return getThemeName(resolvedTheme, appThemeMode);
  }, [appThemeMode, editorThemeId]);

  const editorLanguage = useMemo(
    () => language || mapLanguageFromPath(filePath || ""),
    [language, filePath],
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
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, []);

  return (
    <DiffEditor
      height="100%"
      language={editorLanguage}
      theme={monacoThemeName}
      original={oldCode}
      modified={newCode}
      options={{
        renderSideBySide: true,
        useInlineViewWhenSpaceIsLimited: false,
        renderSideBySideInlineBreakpoint: Number.MAX_SAFE_INTEGER,
        hideUnchangedRegions: { enabled: false },
        readOnly: true,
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
