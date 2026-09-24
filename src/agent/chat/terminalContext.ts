import type { AnyRecord } from "./types";

export type TerminalContext = {
  workingDirectory?: string;
  lastCommand?: string;
  lastCommandOutput?: string;
  selectedText?: string;
};

export type TerminalContextProvider = {
  getTerminalContext: () => TerminalContext;
};

const MAX_CONTEXT_CHARS = 12000;

const sanitize = (value: string): string =>
  value
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u0000/g, "")
    .trim();

const truncateToLatestOutput = (value: string): string => {
  if (value.length <= MAX_CONTEXT_CHARS) {
    return value;
  }

  const omittedChars = value.length - MAX_CONTEXT_CHARS;
  return `…[${omittedChars} earlier characters omitted; showing the most recent output]\n${value.slice(-MAX_CONTEXT_CHARS)}`;
};

export const buildTerminalContextAttachment = (
  context: TerminalContext,
): AnyRecord | null => {
  const parts: string[] = [];

  if (context.workingDirectory) {
    parts.push(`Terminal working directory: ${context.workingDirectory}`);
  }

  if (context.lastCommand) {
    parts.push(
      `Last terminal command (already executed): ${context.lastCommand}\n` +
        "Use the captured output as the result of that execution. Do not request or run this command again unless the user explicitly asks to rerun it.",
    );
  }

  if (context.lastCommandOutput) {
    const output = truncateToLatestOutput(sanitize(context.lastCommandOutput));
    parts.push(`Command output:\n\`\`\`\n${output}\n\`\`\``);
  }

  if (context.selectedText) {
    const selected = truncateToLatestOutput(sanitize(context.selectedText));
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
