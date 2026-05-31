import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

const turndown = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  emDelimiter: "*",
});

turndown.use(gfm);

export function convertHtmlPasteToMarkdown(html: string): string | null {
  const trimmed = html.trim();
  if (!trimmed) {
    return null;
  }

  const markdown = turndown.turndown(trimmed)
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
    const fence = trimmed.includes("```") ? "````" : "```";
    return `${fence}\n${trimmed.replace(/\n+$/g, "")}\n${fence}`;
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
