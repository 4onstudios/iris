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

export const stripRawToolCallXml = (text: string): string =>
  text.replace(TOOL_CALL_XML_RE, "");
