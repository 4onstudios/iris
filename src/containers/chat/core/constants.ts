export const UNKNOWN_TOOL_NAME = "unknown";
export const UNKNOWN_TOOL_FALLBACK_LABEL = "unknown_tool";
export const UNKNOWN_FILE_PATH = "unknown";
export const PENDING_TOOL_STATUS = "pending";
export const COMPLETED_TOOL_STATUS = "completed";

export const TOOL_RESULTS_CONTINUATION_PREFIX = "Tool execution results:";

export const CHAT_EDITING_REVEAL_NEXT_CHANGE_SETTING_KEY =
  "settings.chat.editing.revealNextChangeOnResolve";

export const ACTION_REQUEST_PATTERN =
  /\b(work on|edit|fix|update|change|refactor|add to|modify|debug|improve|implement in|create in|build|investigate|analyse|analyze|explore|research|review|examine|audit|explain)\b/i;

export const CHOICE_PROMPT_PATTERN =
  /which (one|file|option|index)/i;

export const INFO_FALLBACK_RESPONSE =
  "Based on the search results above, those are the files found. Let me know if you need more information!";

export const ACTION_CLARIFICATION_RESPONSE =
  "Please clarify what you'd like me to do.";
