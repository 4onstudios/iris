import type { Monaco } from "@monaco-editor/react";
import { getTheme, normalizeThemeMode, THEME_MODES } from "./theme";
import { toMonacoColor } from "./monacoColors";

// ── Light theme detection ─────────────────────────────────────────────────
export const LIGHT_MONACO_THEMES: Set<string> = new Set([
  THEME_MODES.light,
  THEME_MODES.quietLight,
  THEME_MODES.prismLight,
  THEME_MODES.coy,
  THEME_MODES.solarizedLight,
  THEME_MODES.tomorrow,
]);

// ── Theme naming ──────────────────────────────────────────────────────────
export const getMonacoThemeId = (themeMode: string): string =>
  `iris-${normalizeThemeMode(themeMode)}`;

export const getThemeName = (
  resolvedTheme: string,
  appThemeMode: string,
): string => getMonacoThemeId(resolvedTheme === "iris" ? appThemeMode : resolvedTheme);

// ── Generic-code language (syntax highlighting for unknown file types) ────
const GENERIC_MONACO_LANGUAGE_ID = "generic-code";

export const defineGenericMonacoLanguage = (monaco: Monaco): void => {
  if (
    monaco.languages
      .getLanguages()
      .some((language: { id: string }) => language.id === GENERIC_MONACO_LANGUAGE_ID)
  ) {
    return;
  }

  monaco.languages.register({ id: GENERIC_MONACO_LANGUAGE_ID });

  monaco.languages.setLanguageConfiguration(GENERIC_MONACO_LANGUAGE_ID, {
    comments: {
      lineComment: "//",
      blockComment: ["/*", "*/"],
    },
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "`", close: "`" },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "`", close: "`" },
    ],
  });

  monaco.languages.setMonarchTokensProvider(GENERIC_MONACO_LANGUAGE_ID, {
    defaultToken: "",
    tokenPostfix: ".generic",
    keywords: [
      "if", "else", "for", "while", "do", "switch", "case", "default",
      "break", "continue", "return", "func", "function", "fn", "def",
      "class", "struct", "enum", "interface", "trait", "extends",
      "implements", "var", "let", "const", "static", "public", "private",
      "protected", "internal", "export", "import", "from", "async",
      "await", "yield", "try", "catch", "finally", "throw", "new",
      "true", "false", "null", "nil", "void",
    ],
    operators: [
      "=", ">", "<", "!", "~", "?", ":", "==", "<=", ">=", "!=", "&&",
      "||", "++", "--", "+", "-", "*", "/", "&", "|", "^", "%", "<<",
      ">>", ">>>", "+=", "-=", "*=", "/=", "%=",
    ],
    symbols: /[=><!~?:&|+\-*\/\^%]+/,
    escapes: /\\(?:[abfnrtv\\"'`]|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4})/,
    tokenizer: {
      root: [
        [/#[^\n]*/, "comment"],
        [/\/\/.*$/, "comment"],
        [/\/\*/, "comment", "@comment"],
        [/[{}()[\]]/, "delimiter.bracket"],
        [/[;,\.]/, "delimiter"],
        [/\b(@?[A-Z][\w$]*)\b/, "type"],
        [/\b(@?[a-zA-Z_][\w$]*)\b(?=\s*\()/, "function"],
        [
          /[a-zA-Z_$][\w$]*/,
          {
            cases: {
              "@keywords": "keyword",
              "@default": "variable",
            },
          },
        ],
        [/[0-9]+(?:\.[0-9]+)?/, "number"],
        [/"([^"\\]|\\.)*$/, "string.invalid"],
        [/'([^'\\]|\\.)*$/, "string.invalid"],
        [/"/, "string", "@stringDouble"],
        [/'/, "string", "@stringSingle"],
        [/`/, "string", "@stringBacktick"],
        [
          /@symbols/,
          {
            cases: {
              "@operators": "operator",
              "@default": "delimiter",
            },
          },
        ],
      ],
      comment: [
        [/[^/*]+/, "comment"],
        [/\*\//, "comment", "@pop"],
        [/[/*]/, "comment"],
      ],
      stringDouble: [
        [/[^\\"]+/, "string"],
        [/@escapes/, "string.escape"],
        [/\\./, "string.escape.invalid"],
        [/"/, "string", "@pop"],
      ],
      stringSingle: [
        [/[^\\']+/, "string"],
        [/@escapes/, "string.escape"],
        [/\\./, "string.escape.invalid"],
        [/'/, "string", "@pop"],
      ],
      stringBacktick: [
        [/[^\\`]+/, "string"],
        [/@escapes/, "string.escape"],
        [/\\./, "string.escape.invalid"],
        [/`/, "string", "@pop"],
      ],
    },
  } as any);
};

// ── Unified Monaco theme registration ─────────────────────────────────────
// All three editor surfaces (CodeEditor, DiffEditor, GitDiffEditor) share
// this single definition so colors, gutters, scrollbars, and diff highlights
// are visually consistent everywhere.

const normalizeHex6 = (color: string, fallback: string): string => {
  const raw = (color || "").trim();
  const withHash = raw.startsWith("#") ? raw : `#${raw}`;

  if (/^#[0-9a-fA-F]{6}$/.test(withHash)) {
    return withHash.toUpperCase();
  }

  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    return (`#${withHash[1]}${withHash[1]}${withHash[2]}${withHash[2]}${withHash[3]}${withHash[3]}`).toUpperCase();
  }

  return fallback.toUpperCase();
};

const blendHex = (foreground: string, background: string, foregroundAmount: number): string => {
  const fg = normalizeHex6(foreground, "#3FB950");
  const bg = normalizeHex6(background, "#0C1118");
  const amount = Math.max(0, Math.min(1, foregroundAmount));

  const fgR = parseInt(fg.slice(1, 3), 16);
  const fgG = parseInt(fg.slice(3, 5), 16);
  const fgB = parseInt(fg.slice(5, 7), 16);
  const bgR = parseInt(bg.slice(1, 3), 16);
  const bgG = parseInt(bg.slice(3, 5), 16);
  const bgB = parseInt(bg.slice(5, 7), 16);

  const mix = (top: number, bottom: number) => Math.round(top * amount + bottom * (1 - amount));
  const toHex = (value: number) => value.toString(16).padStart(2, "0").toUpperCase();

  return `#${toHex(mix(fgR, bgR))}${toHex(mix(fgG, bgG))}${toHex(mix(fgB, bgB))}`;
};

export const defineMonacoThemes = (monaco: Monaco): void => {
  defineGenericMonacoLanguage(monaco);

  (Object.values(THEME_MODES) as string[]).forEach((themeMode) => {
    const normalizedThemeMode = normalizeThemeMode(themeMode);
    const theme = getTheme(normalizedThemeMode);
    const isLightTheme = LIGHT_MONACO_THEMES.has(normalizedThemeMode);

    // ── Syntax token colors ───────────────────────────────────────────
    const functionColor = toMonacoColor(theme.syntax.function);
    const keywordColor = toMonacoColor(theme.syntax.keyword);
    const variableColor = toMonacoColor(theme.syntax.variable);
    const propertyColor = toMonacoColor(theme.syntax.property);
    const stringColor = toMonacoColor(theme.syntax.string);
    const numberColor = toMonacoColor(theme.syntax.number);

    // ── Diff colors ───────────────────────────────────────────────────
    // Monaco alpha handling can vary by token/surface, so pre-blend with
    // editor background and provide opaque colors for reliable rendering.
    const diffAddedBase = normalizeHex6(theme.diff.added, "#3FB950");
    const diffRemovedBase = normalizeHex6(theme.diff.removed, "#F85149");
    const editorBackground = normalizeHex6(theme.bg.primary, "#0C1118");
    const selectedBackground = normalizeHex6(theme.bg.selected, theme.bg.primary);

    const diffAddedLine = blendHex(diffAddedBase, editorBackground, isLightTheme ? 0.12 : 0.28);
    const diffRemovedLine = blendHex(diffRemovedBase, editorBackground, isLightTheme ? 0.12 : 0.28);
    const diffAddedText = blendHex(diffAddedBase, editorBackground, isLightTheme ? 0.2 : 0.4);
    const diffRemovedText = blendHex(diffRemovedBase, editorBackground, isLightTheme ? 0.2 : 0.4);
    const activeLineBackground = blendHex(
      selectedBackground,
      editorBackground,
      isLightTheme ? 0.52 : 0.42,
    );
    const overviewAdded = diffAddedBase;
    const overviewRemoved = diffRemovedBase;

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
        // ── Editor chrome ──────────────────────────────────────────
        "editor.background": theme.bg.primary,
        "editor.foreground": theme.text.primary,
        "editor.lineHighlightBackground": activeLineBackground,
        "editor.lineHighlightBorder": "#00000000",
        "editorLineNumber.foreground": theme.text.tertiary,
        "editorLineNumber.activeForeground": theme.text.primary,
        "editorGutter.background": theme.bg.secondary,
        "editorGutter.addedBackground": theme.git.added,
        "editorGutter.deletedBackground": theme.git.deleted,
        "editorGutter.modifiedBackground": theme.git.modified,

        // ── Diff editor ────────────────────────────────────────────
        "diffEditor.insertedTextBackground": diffAddedText,
        "diffEditor.removedTextBackground": diffRemovedText,
        "diffEditor.insertedLineBackground": diffAddedLine,
        "diffEditor.removedLineBackground": diffRemovedLine,
        "diffEditorGutter.insertedLineBackground": diffAddedLine,
        "diffEditorGutter.removedLineBackground": diffRemovedLine,
        "diffEditorOverview.insertedForeground": overviewAdded,
        "diffEditorOverview.removedForeground": overviewRemoved,
        "diffEditor.diagonalFill": "#444444",

        // ── Overview ruler / minimap ───────────────────────────────
        "editorOverviewRuler.addedForeground": overviewAdded,
        "editorOverviewRuler.deletedForeground": overviewRemoved,
        "minimap.background": theme.bg.primary,

        // ── Scrollbar ──────────────────────────────────────────────
        "scrollbar.shadow": "#00000000",
        "scrollbarSlider.background": `${theme.text.tertiary}b3`,
        "scrollbarSlider.hoverBackground": `${theme.text.secondary}d9`,
        "scrollbarSlider.activeBackground": `${theme.text.primary}f0`,

        // ── Hover / suggest widgets ────────────────────────────────
        "editorHoverWidget.background": theme.bg.secondary,
        "editorHoverWidget.foreground": theme.text.primary,
        "editorHoverWidget.border": theme.border,
        "editorHoverWidget.statusBarBackground": theme.bg.tertiary,

        // ── Context menus ──────────────────────────────────────────
        "menu.background": theme.bg.secondary,
        "menu.foreground": theme.text.primary,
        "menu.border": theme.border,
        "menu.selectionBackground": theme.bg.hover ?? theme.bg.tertiary,
        "menu.selectionForeground": theme.text.primary,
        "menu.separatorBackground": theme.border,

        // ── Editor widgets (find, suggest, etc.) ───────────────────
        "editorWidget.background": theme.bg.secondary,
        "editorWidget.foreground": theme.text.primary,
        "editorWidget.border": theme.border,
      },
    };

    monaco.editor.defineTheme(getMonacoThemeId(normalizedThemeMode), monacoTheme);
  });
};