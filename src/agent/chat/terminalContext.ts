import type { AnyRecord } from "./types";

export type TerminalContext = {
  lastCommand?: string;
  lastCommandOutput?: string;
  selectedText?: string;
};

export type TerminalContextProvider = {
  getTerminalContext: () => TerminalContext;
};

const MAX_CONTEXT_CHARS = 6000;

const sanitize = (value: string): string =>
  value
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u0000/g, "")
    .trim();

export const buildTerminalContextAttachment = (
  context: TerminalContext,
): AnyRecord | null => {
  const parts: string[] = [];

  if (context.lastCommand) {
    parts.push(`Last terminal command: ${context.lastCommand}`);
  }

  if (context.lastCommandOutput) {
    let output = sanitize(context.lastCommandOutput);
    if (output.length > MAX_CONTEXT_CHARS) {
      output = `${output.slice(0, MAX_CONTEXT_CHARS)}\n…[truncated]`;
    }
    parts.push(`Command output:\n\`\`\`\n${output}\n\`\`\``);
  }

  if (context.selectedText) {
    let selected = sanitize(context.selectedText);
    if (selected.length > MAX_CONTEXT_CHARS) {
      selected = `${selected.slice(0, MAX_CONTEXT_CHARS)}\n…[truncated]`;
    }
    parts.push(`Selected terminal text:\n\`\`\`\n${selected}\n\`\`\``);
  }

  if (parts.length === 0) {
    return null;
  }

  return {
    type: "terminal_context",
    name: "Terminal Context",
    content: parts.join("\n\n"),
  };
};
