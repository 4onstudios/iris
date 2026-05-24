import React, { useEffect, useState } from "react";
import { useMonaco } from "@monaco-editor/react";
import type { Monaco } from "@monaco-editor/react";
import { useTheme } from "../contexts/ThemeContext";
import {
  type EditorThemeId,
  EDITOR_THEMES,
  getStoredEditorTheme,
  normalizeEditorTheme,
  resolveEditorTheme,
} from "../library/editorTheme";
import { toMonacoColor } from "../library/monacoColors";
import { getTheme, normalizeThemeMode, THEME_MODES } from "../library/theme";
import { codeToHtml } from "shiki";
import {
  agentHeaders,
  initDesktopConnection,
  resolveApiUrl,
} from "../library/agentApi";
import { getDesktopWorkspacePath } from "../library/desktopWorkspace";

type LazySyntaxHighlighterProps = {
  children: string | string[];
  language?: string;
  sourceFilePath?: string;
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

const getMonacoThemeForEditorTheme = (
  resolvedTheme: string,
  appThemeMode: string,
) => {
  if (resolvedTheme === EDITOR_THEMES.iris) {
    return getMonacoThemeId(appThemeMode);
  }

  return getMonacoThemeId(resolvedTheme);
};

let monacoThemesDefined = false;

const defineMonacoThemes = (monaco: Monaco) => {
  if (monacoThemesDefined) {
    return;
  }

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

    monaco.editor.defineTheme(getMonacoThemeId(normalizedThemeMode), {
      base: isLightTheme ? "vs" : "vs-dark",
      inherit: true,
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
      colors: {
        "editor.background": theme.bg.primary,
        "editor.foreground": theme.text.primary,
        "editorGutter.background": theme.bg.secondary,
        "minimap.background": theme.bg.primary,
      },
    });
  });

  monacoThemesDefined = true;
};

const addLineNumbersToShikiHtml = (inputHtml: string, startingLineNumber: number) => {
  let currentLine = startingLineNumber;
  return inputHtml.replace(/<span class="line">/g, () => {
    const lineNumberMarkup = `<span class="shiki-line-number" aria-hidden="true">${currentLine}</span>`;
    currentLine += 1;
    return `<span class="line">${lineNumberMarkup}`;
  });
};

const addLineNumbersToMonacoHtml = (inputHtml: string, startingLineNumber: number) => {
  const rawLines = inputHtml.split("<br/>");

  if (rawLines[rawLines.length - 1] === "") {
    rawLines.pop();
  }

  let currentLine = startingLineNumber;
  return rawLines
    .map((lineHtml) => {
      const lineNumberMarkup = `<span class="shiki-line-number" aria-hidden="true">${currentLine}</span>`;
      currentLine += 1;
      return `<span class="line">${lineNumberMarkup}${lineHtml || "&nbsp;"}</span>`;
    })
    .join("");
};

// Comprehensive language alias mapping to Shiki IDs.
const SHIKI_LANGUAGE_MAP: Record<string, string> = {
  // C# variants
  "c#": "csharp",
  "c-sharp": "csharp",
  cs: "csharp",
  csharp: "csharp",

  // Objective-C variants
  "objective-c": "objc",
  "objective-c++": "objcpp",
  objc: "objc",
  "objc++": "objcpp",
  objcpp: "objcpp",

  // Python variants
  py: "python",
  python3: "python",

  // JavaScript variants
  js: "javascript",
  jsx: "jsx",
  typescript: "typescript",
  ts: "typescript",
  tsx: "tsx",

  // Common typos and aliases
  node: "javascript",
  bash: "bash",
  shell: "bash",
  sh: "bash",
  zsh: "bash",
  cmd: "powershell",
  cmdline: "powershell",
  powershell: "powershell",
  ps1: "powershell",

  // JSON/YAML variants
  json5: "json",
  jsonc: "json",
  yaml: "yaml",
  yml: "yaml",

  // Markup variants
  html: "html",
  htm: "html",
  xml: "xml",
  markdown: "md",
  mdown: "md",
  mkdn: "md",
  mdx: "mdx",

  // Config file variants
  conf: "text",
  config: "text",
  dockerfile: "dockerfile",
  makefile: "makefile",
  cmake: "cmake",
};

// Normalize language identifiers to valid Shiki language IDs.
// Returns "text" only when lang is falsy; unknown/unmapped identifiers are
// passed through as-is and handled by the codeToHtml retry logic.
const normalizeLanguageForShiki = (lang?: string | null): string => {
  if (!lang) return "text";

  const normalized = lang.trim().toLowerCase();

  return SHIKI_LANGUAGE_MAP[normalized] || normalized;
};

const MONACO_LANGUAGE_MAP: Record<string, string> = {
  text: "plaintext",
  jsx: "javascript",
  tsx: "typescript",
  md: "markdown",
  mdx: "markdown",
  bash: "shell",
};

const normalizeLanguageForMonaco = (lang: string): string => {
  return MONACO_LANGUAGE_MAP[lang] || lang;
};

const canUseMonacoColorizer = (monaco: Monaco, languageId: string) => {
  return monaco.languages.getLanguages().some((language) => language.id === languageId);
};

const getWorkspaceRootForSemanticTokens = (): string | undefined => {
  if (typeof window === "undefined") {
    return undefined;
  }

  const tauriRoot = getDesktopWorkspacePath() || undefined;
  if (tauriRoot) {
    return tauriRoot;
  }

  const contextRoot = window.workspaceRoot;
  if (!contextRoot || contextRoot.startsWith("/workspace/")) {
    return undefined;
  }

  return contextRoot;
};

type SemanticTokensLegend = {
  tokenTypes: string[];
  tokenModifiers: string[];
};

type SemanticTokenRange = {
  start: number;
  end: number;
  tokenType: string;
};

type SemanticTokensResponse = {
  success?: boolean;
  data?: number[];
  legend?: SemanticTokensLegend | null;
};

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const decodeSemanticRanges = (
  code: string,
  data: number[],
  legend: SemanticTokensLegend,
): SemanticTokenRange[] => {
  const lineStarts = [0];
  for (let index = 0; index < code.length; index += 1) {
    if (code[index] === "\n") {
      lineStarts.push(index + 1);
    }
  }

  const ranges: SemanticTokenRange[] = [];
  let line = 0;
  let character = 0;

  for (let index = 0; index + 4 < data.length; index += 5) {
    const deltaLine = data[index];
    const deltaStart = data[index + 1];
    const length = data[index + 2];
    const tokenTypeIndex = data[index + 3];

    line += deltaLine;
    character = deltaLine === 0 ? character + deltaStart : deltaStart;

    const lineStart = lineStarts[line];
    if (lineStart === undefined) {
      continue;
    }

    const start = lineStart + character;
    const end = start + length;
    if (start < 0 || end <= start || start >= code.length) {
      continue;
    }

    const tokenType = legend.tokenTypes[tokenTypeIndex];
    if (!tokenType) {
      continue;
    }

    ranges.push({
      start,
      end: Math.min(end, code.length),
      tokenType,
    });
  }

  ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  return ranges;
};

const buildSemanticHtml = (
  code: string,
  ranges: SemanticTokenRange[],
  semanticColorMap: Record<string, string>,
  showLineNumbers: boolean,
  startingLineNumber: number,
): string => {
  let cursor = 0;
  const chunks: string[] = [];

  for (const range of ranges) {
    if (range.end <= cursor) {
      continue;
    }

    const safeStart = Math.max(range.start, cursor);
    if (safeStart > cursor) {
      chunks.push(escapeHtml(code.slice(cursor, safeStart)));
    }

    const tokenText = code.slice(safeStart, range.end);
    const color = semanticColorMap[range.tokenType];
    if (color) {
      chunks.push(`<span style="color: ${color};">${escapeHtml(tokenText)}</span>`);
    } else {
      chunks.push(escapeHtml(tokenText));
    }

    cursor = range.end;
  }

  if (cursor < code.length) {
    chunks.push(escapeHtml(code.slice(cursor)));
  }

  const content = chunks.join("");
  if (!showLineNumbers) {
    return content.replace(/\n/g, "<br/>");
  }

  const lines = content.split("\n");
  let currentLine = startingLineNumber;
  return lines
    .map((lineHtml) => {
      const lineNumberMarkup = `<span class="shiki-line-number" aria-hidden="true">${currentLine}</span>`;
      currentLine += 1;
      return `<span class="line">${lineNumberMarkup}${lineHtml || "&nbsp;"}</span>`;
    })
    .join("");
};

const buildPlainTextHtml = (
  code: string,
  showLineNumbers: boolean,
  startingLineNumber: number,
): string => {
  const escaped = escapeHtml(code);

  if (!showLineNumbers) {
    return escaped.replace(/\n/g, "<br/>");
  }

  const lines = escaped.split("\n");
  let currentLine = startingLineNumber;
  return lines
    .map((lineHtml) => {
      const lineNumberMarkup = `<span class="shiki-line-number" aria-hidden="true">${currentLine}</span>`;
      currentLine += 1;
      return `<span class="line">${lineNumberMarkup}${lineHtml || "&nbsp;"}</span>`;
    })
    .join("");
};

// Budget for the semantic-tokens request. Needs to be generous enough to survive
// a cold-started language server (tsserver on a large project can take 3–8s for
// the first request). If the budget expires the component stays on the Shiki
// render until the next code/language change triggers a re-render.
const SEMANTIC_TOKENS_TIMEOUT_MS = 4000;

const fetchSemanticTokens = async (
  code: string,
  language: string,
  sourceFilePath?: string,
): Promise<SemanticTokensResponse | null> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEMANTIC_TOKENS_TIMEOUT_MS);

  try {
    await initDesktopConnection();

    const response = await fetch(resolveApiUrl("/api/agent/semantic-tokens"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...agentHeaders(),
      },
      body: JSON.stringify({
        code,
        language,
        filePath: sourceFilePath,
        workspaceRoot: getWorkspaceRootForSemanticTokens(),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    return (await response.json()) as SemanticTokensResponse;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      console.debug(
        `[LazySyntaxHighlighter] semantic-tokens request timed out after ${SEMANTIC_TOKENS_TIMEOUT_MS}ms`,
        { language, filePath: sourceFilePath },
      );
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const LazySyntaxHighlighter = ({
  children,
  sourceFilePath,
  className,
  customStyle,
  language = "text",
  showLineNumbers = false,
  startingLineNumber = 1,
  wrapLongLines = false,
  node: _node,
  ...restProps
}: LazySyntaxHighlighterProps & { node?: unknown }) => {
  const monaco = useMonaco();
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
  const monacoTheme = getMonacoThemeForEditorTheme(resolvedEditorTheme, mode);
  const code = Array.isArray(children) ? children.join("\n") : children || "";
  const normalizedStartingLineNumber = Number.isFinite(startingLineNumber)
    ? Math.max(1, Math.floor(startingLineNumber))
    : 1;

  const codeThemeMode =
    resolvedEditorTheme === EDITOR_THEMES.iris
      ? normalizeThemeMode(mode)
      : normalizeThemeMode(resolvedEditorTheme);

  const codeTheme = getTheme(codeThemeMode);

  const semanticColorMap: Record<string, string> = {
    class: codeTheme.syntax.function,
    interface: codeTheme.syntax.function,
    type: codeTheme.syntax.function,
    typeParameter: codeTheme.syntax.function,
    enum: codeTheme.syntax.function,
    namespace: codeTheme.syntax.function,
    function: codeTheme.syntax.function,
    method: codeTheme.syntax.function,
    property: codeTheme.syntax.property,
    parameter: codeTheme.syntax.variable,
    variable: codeTheme.syntax.variable,
    enumMember: codeTheme.syntax.number,
    keyword: codeTheme.syntax.keyword,
    string: codeTheme.syntax.string,
    number: codeTheme.syntax.number,
  };

  useEffect(() => {
    let cancelled = false;
    // Snapshot inputs so the semantic pass can verify nothing has changed
    // before applying its result, even if the outer closure re-captures new values.
    const capturedCode = code;
    const capturedLanguage = language;

    const highlightCode = async () => {
      try {
        const normalizedLang = normalizeLanguageForShiki(capturedLanguage);
        const monacoLang = normalizeLanguageForMonaco(normalizedLang);
        const canUseSemanticTokens =
          monacoLang === "typescript" ||
          monacoLang === "javascript" ||
          monacoLang === "python";
        const useMonacoColorizer =
          monaco != null && canUseMonacoColorizer(monaco, monacoLang);
        let highlighted = "";
        let usedMonacoColorizer = false;

        // Try to get a styled result from Monaco or Shiki before rendering anything
        if (useMonacoColorizer) {
          try {
            defineMonacoThemes(monaco);
            monaco.editor.setTheme(monacoTheme);
            highlighted = await monaco.editor.colorize(capturedCode, monacoLang, {});
            usedMonacoColorizer = true;
          } catch (_err) {
            usedMonacoColorizer = false;
          }
        }
        
        if (!usedMonacoColorizer) {
          try {
            highlighted = await codeToHtml(capturedCode, {
              lang: normalizedLang,
              theme: shikiTheme,
            });
          } catch (_err) {
            // If highlighting fails (e.g., unsupported language), silently retry with "text"
            // This avoids log spam and gracefully degrades to plain text rendering
            highlighted = await codeToHtml(capturedCode, {
              lang: "text",
              theme: shikiTheme,
            });
          }
        }

        const renderedHtml = showLineNumbers
          ? usedMonacoColorizer
            ? addLineNumbersToMonacoHtml(highlighted, normalizedStartingLineNumber)
            : addLineNumbersToShikiHtml(highlighted, normalizedStartingLineNumber)
          : highlighted;

        if (!cancelled) {
          setHtml(renderedHtml);
          setIsLoading(false);
        }

        // Guard before starting the semantic fetch — if the effect was already
        // cancelled (unmount or deps change) there is no point making the request.
        if (!cancelled && canUseSemanticTokens) {
          const semantic = await fetchSemanticTokens(capturedCode, monacoLang, sourceFilePath);
          const semanticData = Array.isArray(semantic?.data) ? semantic.data : [];
          const semanticLegend = semantic?.legend;

          // Re-check cancelled AND that inputs haven't changed since this effect
          // was created to avoid overwriting a newer render with stale semantic colors.
          if (
            !cancelled &&
            code === capturedCode &&
            language === capturedLanguage &&
            semantic?.success &&
            semanticLegend?.tokenTypes?.length &&
            semanticData.length >= 5
          ) {
            const semanticRanges = decodeSemanticRanges(capturedCode, semanticData, semanticLegend);

            if (semanticRanges.length > 0) {
              setHtml(
                buildSemanticHtml(
                  capturedCode,
                  semanticRanges,
                  semanticColorMap,
                  showLineNumbers,
                  normalizedStartingLineNumber,
                ),
              );
            }
          }
        }
      } catch (error) {
        if (!cancelled) {
          // Fallback to plain HTML only if Shiki completely fails
          setHtml(
            buildPlainTextHtml(capturedCode, showLineNumbers, normalizedStartingLineNumber),
          );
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
    monaco,
    monacoTheme,
    normalizedStartingLineNumber,
    shikiTheme,
    showLineNumbers,
    sourceFilePath,
  ]);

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
        wrapLongLines ? "shiki-wrap-long-lines" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={shikiContainerStyle}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

export default React.memo(LazySyntaxHighlighter);