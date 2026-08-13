const TOOL_CALL_XML_RE = /<tool_call\b[^>]*>[\s\S]*?(?:<\/tool_call\s*>|(?=<tool_call\b[^>]*>)|$)/gi;

const TOOL_CALL_OPEN = "<tool_call";
const TOOL_CALL_CLOSE = "</tool_call";

export type ToolCallXmlStreamState = {
  buffer: string;
  insideToolCall: boolean;
};

export type ToolCallXmlStreamResult = ToolCallXmlStreamState & {
  text: string;
  strippedToolCall: boolean;
};

export type ToolCallTranscriptStreamState = {
  buffer: string;
};

export type ToolCallTranscriptStreamResult = ToolCallTranscriptStreamState & {
  text: string;
  strippedToolCall: boolean;
};

const TOOL_TRANSCRIPT_HEADER_RE = /(^|\n)to=[A-Za-z][\w.-]*[^\r\n]*?\bjson\b[ \t]*(?:\r?\n[ \t]*)*(?=\{)/i;
const TOOL_TRANSCRIPT_PENDING_RE = /(^|\n)to=[A-Za-z][\w.-]*[^\r\n]*(?:\r?\n[ \t]*)*$/i;

const findJsonObjectEnd = (text: string, start: number): number => {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }

    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}" && --depth === 0) return index + 1;
  }

  return -1;
};

export const filterRawToolCallTranscriptDelta = (
  text: string,
  state: ToolCallTranscriptStreamState,
): ToolCallTranscriptStreamResult => {
  let remaining = `${state.buffer}${text}`;
  let visibleText = "";
  let strippedToolCall = false;

  while (remaining.length > 0) {
    const header = TOOL_TRANSCRIPT_HEADER_RE.exec(remaining);
    if (!header) {
      const pending = TOOL_TRANSCRIPT_PENDING_RE.exec(remaining);
      if (pending) {
        visibleText += remaining.slice(0, pending.index);
        return {
          text: visibleText,
          buffer: remaining.slice(pending.index),
          strippedToolCall,
        };
      }
      return { text: `${visibleText}${remaining}`, buffer: "", strippedToolCall };
    }

    const headerStart = header.index;
    visibleText += remaining.slice(0, headerStart);
    const jsonStart = remaining.indexOf("{", header.index + header[0].length);
    const jsonEnd = findJsonObjectEnd(remaining, jsonStart);
    if (jsonEnd < 0) {
      return { text: visibleText, buffer: remaining.slice(headerStart), strippedToolCall: true };
    }

    remaining = remaining.slice(jsonEnd);
    strippedToolCall = true;
  }

  return { text: visibleText, buffer: "", strippedToolCall };
};

const longestTagPrefixSuffix = (text: string, tag: string): string => {
  const lowerText = text.toLowerCase();
  for (let length = Math.min(text.length, tag.length); length > 0; length -= 1) {
    if (lowerText.endsWith(tag.slice(0, length))) {
      return text.slice(-length);
    }
  }
  return "";
};

export const filterRawToolCallXmlDelta = (
  text: string,
  state: ToolCallXmlStreamState,
): ToolCallXmlStreamResult => {
  let remaining = `${state.buffer}${text}`;
  let insideToolCall = state.insideToolCall;
  let visibleText = "";
  let strippedToolCall = insideToolCall;

  while (remaining.length > 0) {
    if (insideToolCall) {
      const closingMatch = /<\/tool_call\s*>/i.exec(remaining);
      if (closingMatch) {
        remaining = remaining.slice(closingMatch.index + closingMatch[0].length);
        insideToolCall = false;
        strippedToolCall = true;
        continue;
      }

      const closeStart = remaining.toLowerCase().lastIndexOf(TOOL_CALL_CLOSE);
      const possibleClose = closeStart >= 0 ? remaining.slice(closeStart) : "";
      const buffer = /^<\/tool_call\s*$/i.test(possibleClose)
        ? possibleClose
        : longestTagPrefixSuffix(remaining, TOOL_CALL_CLOSE);
      return { text: visibleText, buffer, insideToolCall, strippedToolCall: true };
    }

    const lowerRemaining = remaining.toLowerCase();
    let openStart = lowerRemaining.indexOf(TOOL_CALL_OPEN);
    while (openStart >= 0) {
      const boundary = remaining[openStart + TOOL_CALL_OPEN.length];
      if (boundary === undefined) {
        visibleText += remaining.slice(0, openStart);
        return {
          text: visibleText,
          buffer: remaining.slice(openStart),
          insideToolCall,
          strippedToolCall,
        };
      }
      if (/\W/.test(boundary)) break;
      openStart = lowerRemaining.indexOf(TOOL_CALL_OPEN, openStart + TOOL_CALL_OPEN.length);
    }

    if (openStart >= 0) {
      visibleText += remaining.slice(0, openStart);
      remaining = remaining.slice(openStart + TOOL_CALL_OPEN.length);
      insideToolCall = true;
      strippedToolCall = true;
      continue;
    }

    const buffer = longestTagPrefixSuffix(remaining, TOOL_CALL_OPEN);
    visibleText += buffer ? remaining.slice(0, -buffer.length) : remaining;
    return { text: visibleText, buffer, insideToolCall, strippedToolCall };
  }

  return { text: visibleText, buffer: "", insideToolCall, strippedToolCall };
};

export const stripRawToolCallXml = (text: string): string => {
  const withoutXml = text.replace(TOOL_CALL_XML_RE, "");
  const filtered = filterRawToolCallTranscriptDelta(withoutXml, { buffer: "" });
  return filtered.text.replace(/(^|\n)[^\n]*\*{4,}[\s\S]*?\*{2}(?=\n|$)/g, "$1");
};
