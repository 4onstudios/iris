import React, { useEffect, useMemo, useState } from "react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { useTheme } from "../contexts/ThemeContext";
import {
  type EditorThemeId,
  EDITOR_THEMES,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";
import { getTheme, THEME_MODES } from "../library/theme";
import * as prismStyles from "react-syntax-highlighter/dist/esm/styles/prism";

type LazySyntaxHighlighterProps = {
  children: string | string[];
  language?: string;
  className?: string;
  PreTag?: React.ElementType;
  showLineNumbers?: boolean;
  startingLineNumber?: number;
  customStyle?: React.CSSProperties;
  [key: string]: any;
};

// Map theme IDs to Prism style imports
const getPrismStyleForTheme = (themeId: string) => {
  const styleMap: Record<string, any> = {
    [EDITOR_THEMES.prismDark]: prismStyles.dark,
    [EDITOR_THEMES.prismLight]: prismStyles.prism,
    [EDITOR_THEMES.coy]: prismStyles.coy,
    [EDITOR_THEMES.funky]: prismStyles.funky,
    [EDITOR_THEMES.okaidia]: prismStyles.okaidia,
    [EDITOR_THEMES.solarizedLight]: prismStyles.solarizedlight,
    [EDITOR_THEMES.tomorrow]: prismStyles.tomorrow,
    [EDITOR_THEMES.twilight]: prismStyles.twilight,
    [EDITOR_THEMES.atomDark]: prismStyles.atomDark,
    [EDITOR_THEMES.dracula]: prismStyles.dracula,
    [EDITOR_THEMES.hopscotch]: prismStyles.hopscotch,
    [EDITOR_THEMES.pojoaque]: prismStyles.pojoaque,
    [EDITOR_THEMES.xonokai]: prismStyles.xonokai,
  };
  return styleMap[themeId];
};

const LazySyntaxHighlighter = ({
  children,
  className,
  customStyle,
  ...restProps
}: LazySyntaxHighlighterProps) => {
  const { mode } = useTheme();
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() =>
    getStoredEditorTheme(),
  );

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

  const themeModeForCode = useMemo(() => {
    if (resolvedEditorTheme === EDITOR_THEMES.oneDark) {
      return THEME_MODES.oneDark;
    }

    if (resolvedEditorTheme === EDITOR_THEMES.githubDark) {
      return THEME_MODES.githubDark;
    }

    if (resolvedEditorTheme === EDITOR_THEMES.tokyoNight) {
      return THEME_MODES.tokyoNight;
    }

    if (resolvedEditorTheme === EDITOR_THEMES.quietLight) {
      return THEME_MODES.quietLight;
    }

    return mode === THEME_MODES.light ? THEME_MODES.light : THEME_MODES.dark;
  }, [mode, resolvedEditorTheme]);

  const codeTheme = getTheme(themeModeForCode);

  // Check if this is a Prism theme
  const prismStyle = getPrismStyleForTheme(resolvedEditorTheme);

  const syntaxThemeStyle = useMemo(
    () => ({
      "code[class*=\"language-\"]": {
        color: codeTheme.text.primary,
        background: "none",
        fontFamily: "Menlo, Monaco, 'Courier New', monospace",
        textAlign: "left",
      },
      "pre[class*=\"language-\"]": {
        color: codeTheme.text.primary,
        background: codeTheme.bg.input,
        margin: 0,
      },
      comment: {
        color: codeTheme.syntax.comment,
      },
      prolog: {
        color: codeTheme.syntax.comment,
      },
      doctype: {
        color: codeTheme.syntax.comment,
      },
      cdata: {
        color: codeTheme.syntax.comment,
      },
      punctuation: {
        color: codeTheme.syntax.operator,
      },
      property: {
        color: codeTheme.syntax.property,
      },
      tag: {
        color: codeTheme.syntax.tag,
      },
      constant: {
        color: codeTheme.syntax.variable,
      },
      symbol: {
        color: codeTheme.syntax.variable,
      },
      deleted: {
        color: codeTheme.status.error,
      },
      boolean: {
        color: codeTheme.syntax.number,
      },
      number: {
        color: codeTheme.syntax.number,
      },
      selector: {
        color: codeTheme.syntax.tag,
      },
      "attr-name": {
        color: codeTheme.syntax.attribute,
      },
      string: {
        color: codeTheme.syntax.string,
      },
      char: {
        color: codeTheme.syntax.string,
      },
      builtin: {
        color: codeTheme.syntax.function,
      },
      inserted: {
        color: codeTheme.status.success,
      },
      operator: {
        color: codeTheme.syntax.operator,
      },
      entity: {
        color: codeTheme.syntax.variable,
      },
      url: {
        color: codeTheme.syntax.variable,
      },
      atrule: {
        color: codeTheme.syntax.keyword,
      },
      "attr-value": {
        color: codeTheme.syntax.string,
      },
      keyword: {
        color: codeTheme.syntax.keyword,
      },
      function: {
        color: codeTheme.syntax.function,
      },
      "class-name": {
        color: codeTheme.syntax.function,
      },
      regex: {
        color: codeTheme.syntax.string,
      },
      important: {
        color: codeTheme.syntax.keyword,
      },
      variable: {
        color: codeTheme.syntax.variable,
      },
      bold: {
        fontWeight: "bold",
      },
      italic: {
        fontStyle: "italic",
      },
    }),
    [codeTheme],
  );

  // Use Prism style if available, otherwise use custom style
  const finalStyle = prismStyle || syntaxThemeStyle;

  const mergedCustomStyle = useMemo(
    () => {
      // If using a Prism style, don't add custom background/color override
      if (prismStyle) {
        return customStyle || {};
      }
      return {
        ...(customStyle || {}),
        background: codeTheme.bg.input,
        color: codeTheme.text.primary,
      };
    },
    [codeTheme.bg.input, codeTheme.text.primary, customStyle, prismStyle],
  );

  return (
    <SyntaxHighlighter
      {...restProps}
      style={finalStyle}
      className={className}
      customStyle={mergedCustomStyle}
      useInlineStyles={true}
    >
      {children}
    </SyntaxHighlighter>
  );
};

export default LazySyntaxHighlighter;