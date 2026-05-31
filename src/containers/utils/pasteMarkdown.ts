const BLOCK_TAGS = new Set([
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DIV",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "LI",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "UL",
]);

function escapeMarkdownInline(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/\*/g, "\\*")
    .replace(/_/g, "\\_")
    .replace(/`/g, "\\`");
}

function renderChildren(node: ParentNode, depth = 0): string {
  return Array.from(node.childNodes)
    .map((child) => renderNode(child, depth))
    .join("");
}

function renderList(node: HTMLElement, depth: number): string {
  const indent = "  ".repeat(depth);
  const items = Array.from(node.children).filter((child): child is HTMLLIElement => child.tagName === "LI");

  return items
    .map((item, index) => {
      const marker = node.tagName === "OL" ? `${index + 1}.` : "-";
      const content = renderChildren(item, depth + 1)
        .replace(/\n{3,}/g, "\n\n")
        .trim();

      if (!content) {
        return `${indent}${marker}`;
      }

      const lines = content.split(/\n/);
      const [firstLine, ...restLines] = lines;
      const continuationIndent = `${indent}  `;

      return [
        `${indent}${marker} ${firstLine}`,
        ...restLines.map((line) => `${continuationIndent}${line}`),
      ].join("\n");
    })
    .join("\n");
}

function renderNode(node: ChildNode, depth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }

  const element = node as HTMLElement;
  const tagName = element.tagName;

  switch (tagName) {
    case "BR":
      return "\n";
    case "CODE":
      if (element.parentElement?.tagName === "PRE") {
        return element.textContent ?? "";
      }

      return `\`${escapeMarkdownInline(element.textContent ?? "")}\``;
    case "EM":
    case "I": {
      const content = renderChildren(element, depth).trim();
      return content ? `*${content}*` : "";
    }
    case "STRONG":
    case "B": {
      const content = renderChildren(element, depth).trim();
      return content ? `**${content}**` : "";
    }
    case "A": {
      const href = element.getAttribute("href")?.trim();
      const text = renderChildren(element, depth).trim() || href || "";
      return href ? `[${escapeMarkdownInline(text)}](${href})` : text;
    }
    case "IMG": {
      const alt = element.getAttribute("alt") ?? "";
      const src = element.getAttribute("src")?.trim();
      return src ? `![${escapeMarkdownInline(alt)}](${src})` : alt;
    }
    case "PRE": {
      const code = element.textContent ?? "";
      const trimmedCode = code.replace(/\n$/, "");
      return `\n\n\`\`\`\n${trimmedCode}\n\`\`\`\n\n`;
    }
    case "UL":
    case "OL":
      return `\n${renderList(element, depth)}\n`;
    case "LI":
      return renderChildren(element, depth + 1);
    default: {
      const content = renderChildren(element, depth);
      return BLOCK_TAGS.has(tagName) ? `\n${content}\n` : content;
    }
  }
}

export function convertHtmlPasteToMarkdown(html: string): string | null {
  const trimmed = html.trim();
  if (!trimmed) {
    return null;
  }

  const template = document.createElement("template");
  template.innerHTML = trimmed;

  const markdown = Array.from(template.content.childNodes)
    .map((node) => renderNode(node))
    .join("")
    .replace(/[ \t]+\n/g, "\n")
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
    return `\`\`\`\n${trimmed.replace(/\n+$/g, "")}\n\`\`\``;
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
