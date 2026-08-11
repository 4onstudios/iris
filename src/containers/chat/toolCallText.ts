const TOOL_CALL_XML_RE = /<tool_call\b[^>]*>[\s\S]*?(?:<\/tool_call\s*>|(?=<tool_call\b[^>]*>)|$)/gi;

export const stripRawToolCallXml = (text: string): string =>
  text.replace(TOOL_CALL_XML_RE, "");
