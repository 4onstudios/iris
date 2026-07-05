import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { escapeRegExp } from "../../library/regexEscape";

const turndown = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  fence: "~~~",
  emDelimiter: "*",
});

turndown.use(gfm);

const NON_CONTENT_SELECTOR = [
  "head",
  "style",
  "script",
  "noscript",
  "meta",
  "link",
  "title",
  "template",
  "iframe",
  "object",
  "embed",
].join(",");

const MARKDOWN_ESCAPE_PLACEHOLDERS: Record<string, string> = {
  "\\": "IRISMDESCBACKSLASHTOKEN",
  "`": "IRISMDESCBACKTICKTOKEN",
  "*": "IRISMDESCSTARTOKEN",
  "_": "IRISMDESCUNDERSCORETOKEN",
  "[": "IRISMDESCLBRACKETTOKEN",
  "]": "IRISMDESCRBRACKETTOKEN",
};

const PLACEHOLDER_TO_ESCAPED_MARKDOWN: Record<string, string> = {
  IRISMDESCBACKSLASHTOKEN: "\\\\",
  IRISMDESCBACKTICKTOKEN: "\\`",
  IRISMDESCSTARTOKEN: "\\*",
  IRISMDESCUNDERSCORETOKEN: "\\_",
  IRISMDESCLBRACKETTOKEN: "\\[",
  IRISMDESCRBRACKETTOKEN: "\\]",
};

function escapeMarkdownText(value: string): string {
  return value.replace(/[\\`*_\[\]]/g, (character) => MARKDOWN_ESCAPE_PLACEHOLDERS[character]);
}

function restoreMarkdownEscapes(value: string): string {
  return Object.entries(PLACEHOLDER_TO_ESCAPED_MARKDOWN).reduce(
    (current, [placeholder, escapedValue]) => current.replace(new RegExp(placeholder, "g"), escapedValue),
    value,
  );
}

function escapeVisibleTextNodes(root: ParentNode): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];

  while (walker.nextNode()) {
    textNodes.push(walker.currentNode as Text);
  }

  for (const node of textNodes) {
    const parentElement = node.parentElement;
    if (!parentElement) {
      continue;
    }

    // Leave code blocks and inline code untouched so copied code remains exact.
    if (parentElement.closest("pre, code")) {
      continue;
    }

    node.textContent = escapeMarkdownText(node.textContent ?? "");
  }
}

function sanitizeClipboardHtml(html: string): string {
  const parser = new DOMParser();
  const document = parser.parseFromString(html, "text/html");

  document.querySelectorAll(NON_CONTENT_SELECTOR).forEach((node) => node.remove());
  escapeVisibleTextNodes(document.body);

  return document.body?.innerHTML ?? "";
}

export function convertHtmlPasteToMarkdown(html: string): string | null {
  const trimmed = html.trim();
  if (!trimmed) {
    return null;
  }

  const sanitizedHtml = sanitizeClipboardHtml(trimmed).trim();
  if (!sanitizedHtml) {
    return null;
  }

  const markdown = restoreMarkdownEscapes(turndown.turndown(sanitizedHtml))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/^(\s*[-*+]\s)\s+/gm, "$1")
    .replace(/^(\s*\d+\.\s)\s+/gm, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return markdown || null;
}

function looksLikeMarkdownList(value: string): boolean {
  return /^\s*([-*+]\s|\d+\.\s)/m.test(value);
}

function looksLikeCode(value: string): boolean {
  return /[{}();<>]|\b(const|let|var|function|class|return|import|from|export|if|else|for|while|switch|case|async|await)\b/.test(value);
}

function maxRunLength(value: string, character: string): number {
  const escapedCharacter = escapeRegExp(character);
  const matches = value.match(new RegExp(`${escapedCharacter}+`, "g"));
  if (!matches) {
    return 0;
  }

  return Math.max(...matches.map((token) => token.length));
}

function wrapWithSafeFence(value: string): string {
  const content = value.replace(/\n+$/g, "");
  const fenceLength = Math.max(3, maxRunLength(content, "~") + 1);
  const fence = "~".repeat(fenceLength);
  return `${fence}\n${content}\n${fence}`;
}

export function convertPlainTextPasteToMarkdown(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }

  if (!trimmed.includes("\n")) {
    return trimmed;
  }

  if (looksLikeMarkdownList(trimmed)) {
    return trimmed;
  }

  const lines = trimmed.split("\n");
  const hasIndentation = lines.some((line) => /^\s{2,}|^\t+/.test(line));
  if (hasIndentation || looksLikeCode(trimmed)) {
    return wrapWithSafeFence(trimmed);
  }

  return trimmed;
}

export function convertClipboardPasteToMarkdown(html: string | undefined, text: string | undefined): string | null {
  if (html) {
    const markdown = convertHtmlPasteToMarkdown(html);
    if (markdown) {
      return markdown;
    }
  }

  if (text) {
    return convertPlainTextPasteToMarkdown(text);
  }

  return null;
}
