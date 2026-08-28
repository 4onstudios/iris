import React, { useEffect, useRef, useState } from "react";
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
import {
  getThemeName,
  defineMonacoThemes,
} from "../library/monacoTheme";
import { getTheme, normalizeThemeMode } from "../library/theme";
import { codeToHtml } from "shiki";
import {
  agentHeaders,
  initDesktopConnection,
  resolveApiUrl,
} from "../library/agentApi";
import { getWorkspaceRoot } from "../library/workspaceIdentity";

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

const HIGHLIGHT_CACHE_MAX_ENTRIES = 120;
const SEMANTIC_TOKENS_MAX_CODE_LENGTH = 14000;
const SMALL_BLOCK_MAX_LENGTH = 1200;
const MEDIUM_BLOCK_MAX_LENGTH = 6000;
type HighlightCacheEntry = {
  html: string;
  hasSemanticTokens: boolean;
};

const highlightHtmlCache = new Map<string, HighlightCacheEntry>();

const getHydrationTuning = (codeLength: number): { rootMargin: string; idleTimeoutMs: number } => {
  if (codeLength <= SMALL_BLOCK_MAX_LENGTH) {
    return {
      // Small snippets should feel instant once they are near view.
      rootMargin: "420px 0px",
      idleTimeoutMs: 48,
    };
  }

  if (codeLength <= MEDIUM_BLOCK_MAX_LENGTH) {
    return {
      rootMargin: "300px 0px",
      idleTimeoutMs: 120,
    };
  }

  return {
    // Large blocks are expensive; wait until closer and allow longer idle budget.
    rootMargin: "160px 0px",
    idleTimeoutMs: 260,
  };
};

const hashText = (value: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash +=
      (hash << 1) +
      (hash << 4) +
      (hash << 7) +
      (hash << 8) +
      (hash << 24);
  }
  return (hash >>> 0).toString(36);
};

const buildCodeFingerprint = (code: string): string => {
  const EDGE_SAMPLE_LENGTH = 256;
  const prefix = code.slice(0, EDGE_SAMPLE_LENGTH);
  const suffix = code.slice(-EDGE_SAMPLE_LENGTH);

  return [
    String(code.length),
    hashText(code),
    hashText(prefix),
    hashText(suffix),
  ].join(":");
};

const getCachedHighlightHtml = (key: string): HighlightCacheEntry | null => {
  const cached = highlightHtmlCache.get(key);
  if (cached === undefined) {
    return null;
  }

  // LRU touch
  highlightHtmlCache.delete(key);
  highlightHtmlCache.set(key, cached);
  return cached;
};

const setCachedHighlightHtml = (
  key: string,
  html: string,
  hasSemanticTokens = false,
): void => {
  if (highlightHtmlCache.has(key)) {
    highlightHtmlCache.delete(key);
  }
  highlightHtmlCache.set(key, {
    html,
    hasSemanticTokens,
  });

  while (highlightHtmlCache.size > HIGHLIGHT_CACHE_MAX_ENTRIES) {
    const oldest = highlightHtmlCache.keys().next();
    if (oldest.done) {
      break;
    }
    highlightHtmlCache.delete(oldest.value);
  }
};

const buildHighlightCacheKey = (params: {
  code: string;
  shikiLanguage: string;
  monacoLanguage: string;
  shikiTheme: string;
  monacoTheme: string;
  renderer: "monaco" | "shiki";
  showLineNumbers: boolean;
  startingLineNumber: number;
  sourceFilePath?: string;
}): string => {
  const {
    code,
    shikiLanguage,
    monacoLanguage,
    shikiTheme,
    monacoTheme,
    renderer,
    showLineNumbers,
    startingLineNumber,
    sourceFilePath,
  } = params;

  const codeFingerprint = buildCodeFingerprint(code);

  return [
    codeFingerprint,
    shikiLanguage,
    monacoLanguage,
    shikiTheme,
    monacoTheme,
    renderer,
    showLineNumbers ? "ln1" : "ln0",
    String(startingLineNumber),
    sourceFilePath || "",
  ].join("|");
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
  return monaco.languages.getLanguages().some((language: { id: string }) => language.id === languageId);
};

const getWorkspaceRootForSemanticTokens = (): string | undefined => {
  return getWorkspaceRoot({ allowVirtualRoot: false });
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
  unavailable?: boolean;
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

// Budget for a single semantic-tokens request. A cold-started language server
// (tsserver/pyright on a large project) can exceed this on the very first call,
// so a timed-out attempt is retried rather than treated as a permanent failure —
// otherwise the first file opened from the explorer never gets semantic colours
// and only the second click (warm server) does.
const SEMANTIC_TOKENS_TIMEOUT_MS = 4000;
// Total attempts, including the first. Retries only happen when the attempt
// failed in a way that a warm server would fix (timeout / transport error).
const SEMANTIC_TOKENS_MAX_ATTEMPTS = 3;
const SEMANTIC_TOKENS_RETRY_DELAY_MS = 750;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const fetchSemanticTokensOnce = async (
  code: string,
  language: string,
  sourceFilePath?: string,
): Promise<{ response: SemanticTokensResponse | null; retryable: boolean }> => {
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
      // 4xx means the request itself is wrong (unsupported language, bad body) —
      // retrying cannot help. 5xx may be transient.
      return { response: null, retryable: response.status >= 500 };
    }

    const payload = (await response.json()) as SemanticTokensResponse;

    // The server reports `unavailable` when no language server can start for
    // this workspace at all — retrying would just repeat a guaranteed failure.
    if (payload?.unavailable === true) {
      return { response: payload, retryable: false };
    }

    // The server answers `success: false` while the language server is still
    // initializing, which is exactly the cold-start case worth retrying.
    const hasTokens =
      payload?.success === true && Array.isArray(payload.data) && payload.data.length > 0;

    return { response: payload, retryable: !hasTokens };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      console.debug(
        `[LazySyntaxHighlighter] semantic-tokens request timed out after ${SEMANTIC_TOKENS_TIMEOUT_MS}ms`,
        { language, filePath: sourceFilePath },
      );
    }
    return { response: null, retryable: true };
  } finally {
    clearTimeout(timeout);
  }
};

const fetchSemanticTokens = async (
  code: string,
  language: string,
  sourceFilePath?: string,
  isCancelled?: () => boolean,
): Promise<SemanticTokensResponse | null> => {
  let lastResponse: SemanticTokensResponse | null = null;

  for (let attempt = 0; attempt < SEMANTIC_TOKENS_MAX_ATTEMPTS; attempt += 1) {
    if (isCancelled?.()) {
      return null;
    }

    const { response, retryable } = await fetchSemanticTokensOnce(
      code,
      language,
      sourceFilePath,
    );
    lastResponse = response ?? lastResponse;

    if (!retryable) {
      return response;
    }

    if (attempt < SEMANTIC_TOKENS_MAX_ATTEMPTS - 1) {
      // Linear backoff gives the language server time to finish initializing.
      await delay(SEMANTIC_TOKENS_RETRY_DELAY_MS * (attempt + 1));
    }
  }

  return lastResponse;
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [editorThemeId, setEditorThemeId] = useState<EditorThemeId>(() =>
    getStoredEditorTheme(),
  );
  const [html, setHtml] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);
  const [shouldHydrate, setShouldHydrate] = useState(false);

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
  const monacoTheme = getThemeName(resolvedEditorTheme, mode);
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
  const hydrationTuning = getHydrationTuning(code.length);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setShouldHydrate(true);
      return;
    }

    const node = containerRef.current;
    if (!node) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldHydrate(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        root: null,
        rootMargin: hydrationTuning.rootMargin,
        threshold: 0.01,
      },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hydrationTuning.rootMargin]);

  useEffect(() => {
    if (!shouldHydrate) {
      return;
    }

    let cancelled = false;
    let idleHandle: number | null = null;
    let timeoutHandle: number | null = null;
    // Snapshot inputs so the semantic pass can verify nothing has changed
    // before applying its result, even if the outer closure re-captures new values.
    const capturedCode = code;
    const capturedLanguage = language;
    const normalizedLang = normalizeLanguageForShiki(capturedLanguage);
    const monacoLang = normalizeLanguageForMonaco(normalizedLang);
    const useMonacoColorizer =
      monaco != null && canUseMonacoColorizer(monaco, monacoLang);
    const canUseSemanticTokens =
      monacoLang === "typescript" ||
      monacoLang === "javascript" ||
      monacoLang === "python";
    const shouldFetchSemanticTokens =
      canUseSemanticTokens &&
      capturedCode.length <= SEMANTIC_TOKENS_MAX_CODE_LENGTH;
    const cacheKey = buildHighlightCacheKey({
      code: capturedCode,
      shikiLanguage: normalizedLang,
      monacoLanguage: monacoLang,
      shikiTheme,
      monacoTheme,
      renderer: useMonacoColorizer ? "monaco" : "shiki",
      showLineNumbers,
      startingLineNumber: normalizedStartingLineNumber,
      sourceFilePath,
    });

    const cachedEntry = getCachedHighlightHtml(cacheKey);

    const fetchAndApplySemanticTokens = async () => {
      if (cancelled || !shouldFetchSemanticTokens) {
        return;
      }

      const semantic = await fetchSemanticTokens(
        capturedCode,
        monacoLang,
        sourceFilePath,
        () => cancelled,
      );
      const semanticData = Array.isArray(semantic?.data) ? semantic.data : [];
      const semanticLegend = semantic?.legend;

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
          const semanticHtml = buildSemanticHtml(
            capturedCode,
            semanticRanges,
            semanticColorMap,
            showLineNumbers,
            normalizedStartingLineNumber,
          );
          setHtml(semanticHtml);
          setCachedHighlightHtml(cacheKey, semanticHtml, true);
        }
      }
    };

    if (cachedEntry !== null) {
      setHtml(cachedEntry.html);
      setIsLoading(false);

      // A cached base highlight should not permanently block semantic hydration.
      if (!cachedEntry.hasSemanticTokens && shouldFetchSemanticTokens) {
        void fetchAndApplySemanticTokens();
      }

      return () => {
        cancelled = true;
      };
    }

    const highlightCode = async () => {
      try {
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
          setCachedHighlightHtml(cacheKey, renderedHtml, false);
          setIsLoading(false);
        }

        // Guard before starting the semantic fetch — if the effect was already
        // cancelled (unmount or deps change) there is no point making the request.
        await fetchAndApplySemanticTokens();
      } catch (error) {
        if (!cancelled) {
          // Fallback to plain HTML only if Shiki completely fails
          const fallbackHtml = buildPlainTextHtml(
            capturedCode,
            showLineNumbers,
            normalizedStartingLineNumber,
          );
          setHtml(fallbackHtml);
          setCachedHighlightHtml(cacheKey, fallbackHtml, false);
          setIsLoading(false);
        }
      }
    };

    const runHighlight = () => {
      if (cancelled) {
        return;
      }
      setIsLoading(true);
      highlightCode();
    };

    const requestIdle = (window as Window & {
      requestIdleCallback?: (
        callback: IdleRequestCallback,
        options?: IdleRequestOptions,
      ) => number;
    }).requestIdleCallback;

    if (typeof requestIdle === "function") {
      idleHandle = requestIdle(() => {
        idleHandle = null;
        runHighlight();
      }, { timeout: hydrationTuning.idleTimeoutMs });
    } else {
      timeoutHandle = window.setTimeout(() => {
        timeoutHandle = null;
        runHighlight();
      }, hydrationTuning.idleTimeoutMs);
    }

    return () => {
      cancelled = true;
      const cancelIdle = (window as Window & {
        cancelIdleCallback?: (id: number) => void;
      }).cancelIdleCallback;

      if (idleHandle !== null && typeof cancelIdle === "function") {
        cancelIdle(idleHandle);
        idleHandle = null;
      }

      if (timeoutHandle !== null) {
        window.clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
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
    shouldHydrate,
    hydrationTuning.idleTimeoutMs,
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
        ref={containerRef}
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
      ref={containerRef}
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