import React, { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import {
  type EditorThemeId,
  EDITOR_THEMES,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";
import { getTheme, THEME_MODES } from "../library/theme";
import { codeToHtml } from "shiki";

type LazySyntaxHighlighterProps = {
  children: string | string[];
  language?: string;
  className?: string;
  showLineNumbers?: boolean;
  startingLineNumber?: number;
  wrapLongLines?: boolean;
  customStyle?: React.CSSProperties;
  [key: string]: any;
};

// Map editor theme IDs to Shiki theme names (which use VS Code's TextMate grammars)
const getShikiThemeForEditorTheme = (themeId: string): string => {
  const themeMap: Record<string, string> = {
    // Force VS Code token themes for consistent function/class coloring
    [EDITOR_THEMES.iris]: "dark-plus",
    [EDITOR_THEMES.appTheme]: "dark-plus",
    [EDITOR_THEMES.prismDark]: "dark-plus",
    [EDITOR_THEMES.prismLight]: "light-plus",
    [EDITOR_THEMES.githubDark]: "dark-plus",
    [EDITOR_THEMES.oneDark]: "dark-plus",
    [EDITOR_THEMES.dracula]: "dark-plus",
    [EDITOR_THEMES.tokyoNight]: "dark-plus",
    [EDITOR_THEMES.atomDark]: "dark-plus",
    [EDITOR_THEMES.solarizedLight]: "light-plus",
    [EDITOR_THEMES.okaidia]: "dark-plus",
    [EDITOR_THEMES.pojoaque]: "dark-plus",
    [EDITOR_THEMES.xonokai]: "dark-plus",
    [EDITOR_THEMES.hopscotch]: "dark-plus",
    [EDITOR_THEMES.funky]: "dark-plus",
    [EDITOR_THEMES.twilight]: "dark-plus",
    [EDITOR_THEMES.quietLight]: "light-plus",
    [EDITOR_THEMES.coy]: "light-plus",
    [EDITOR_THEMES.tomorrow]: "light-plus",
  };
  return themeMap[themeId] || "dark-plus";
};

const addLineNumbersToShikiHtml = (inputHtml: string, startingLineNumber: number) => {
  let currentLine = startingLineNumber;
  return inputHtml.replace(/<span class="line">/g, () => {
    const lineNumberMarkup = `<span class="shiki-line-number" aria-hidden="true">${currentLine}</span>`;
    currentLine += 1;
    return `<span class="line">${lineNumberMarkup}`;
  });
};

// Normalize language identifiers to valid Shiki language IDs
const normalizeLanguageForShiki = (lang?: string | null): string => {
  if (!lang) return "text";

  const normalized = lang.trim().toLowerCase();
  const languageMap: Record<string, string> = {
    "c#": "csharp",
    cs: "csharp",
    "objective-c": "objc",
    "objective-c++": "objcpp",
  };

  return languageMap[normalized] || normalized;
};

const LazySyntaxHighlighter = ({
  children,
  className,
  customStyle,
  language = "text",
  showLineNumbers = false,
  startingLineNumber = 1,
  wrapLongLines = false,
  node: _node,
  ...restProps
}: LazySyntaxHighlighterProps & { node?: unknown }) => {
  const { mode } = useTheme();
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() =>
    getStoredEditorTheme(),
  );
  const [html, setHtml] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const handleSettingsChanged = (event: Event) => {
      const settingsEvent = event as CustomEvent<{ key?: string; value?: string }>;

      if (settingsEvent?.detail?.key === "editorTheme") {
        setEditorThemeId(normalizeEditorTheme(settingsEvent.detail.value));
        return;
      }

      setEditorThemeId(getStoredEditorTheme());
    };

    window.addEventListener("settingsChanged", handleSettingsChanged);
    return () => window.removeEventListener("settingsChanged", handleSettingsChanged);
  }, []);

  const resolvedEditorTheme = resolveEditorTheme(editorThemeId, mode);
  const shikiTheme = getShikiThemeForEditorTheme(resolvedEditorTheme);
  const code = Array.isArray(children) ? children.join("\n") : children || "";
  const normalizedStartingLineNumber = Number.isFinite(startingLineNumber)
    ? Math.max(1, Math.floor(startingLineNumber))
    : 1;

  useEffect(() => {
    let cancelled = false;

    const highlightCode = async () => {
      try {
        const normalizedLang = normalizeLanguageForShiki(language);
        const highlighted = await codeToHtml(code, {
          lang: normalizedLang,
          theme: shikiTheme,
        });
        const renderedHtml = showLineNumbers
          ? addLineNumbersToShikiHtml(highlighted, normalizedStartingLineNumber)
          : highlighted;
        if (!cancelled) {
          setHtml(renderedHtml);
          setIsLoading(false);
        }
      } catch (error) {
        if (!cancelled) {
          console.warn(`Failed to highlight code for language '${language}':`, error);
          const escaped = code
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
          setHtml(`<pre><code>${escaped}</code></pre>`);
          setIsLoading(false);
        }
      }
    };

    setIsLoading(true);
    highlightCode();

    return () => {
      cancelled = true;
    };
  }, [
    code,
    language,
    normalizedStartingLineNumber,
    shikiTheme,
    showLineNumbers,
  ]);

  const codeTheme = getTheme(
    resolvedEditorTheme === EDITOR_THEMES.oneDark
      ? THEME_MODES.oneDark
      : resolvedEditorTheme === EDITOR_THEMES.githubDark
        ? THEME_MODES.githubDark
        : resolvedEditorTheme === EDITOR_THEMES.tokyoNight
          ? THEME_MODES.tokyoNight
          : resolvedEditorTheme === EDITOR_THEMES.quietLight
            ? THEME_MODES.quietLight
            : mode === THEME_MODES.light
              ? THEME_MODES.light
              : THEME_MODES.dark,
  );

  const shikiContainerStyle: React.CSSProperties = {
    ...customStyle,
    background: codeTheme.bg.input,
    color: codeTheme.text.primary,
    fontFamily: "Menlo, Monaco, 'Courier New', monospace",
    fontSize: "inherit",
    lineHeight: "1.5",
    overflow: "auto",
    whiteSpace: wrapLongLines ? "pre-wrap" : "pre",
    wordBreak: wrapLongLines ? "break-word" : "normal",
  };

  if (isLoading) {
    return (
      <div
        style={{
          ...shikiContainerStyle,
          minHeight: "1.5em",
        }}
      />
    );
  }

  return (
    <div
      {...restProps}
      className={[
        className,
        showLineNumbers ? "shiki-show-line-numbers" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={shikiContainerStyle}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

export default React.memo(LazySyntaxHighlighter);