import type { ChatToolResult } from "./core";

export type GitSafetyPayload = {
  enabled?: boolean;
  gitDetected?: boolean;
  policyMode?: "off" | "suggest" | "enforce";
  undoHint?: string;
  checkpointHint?: string;
};

export type TokenUsagePayload = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
};

export type ContextMessageAttachment = {
  id: string;
  kind: "image";
  name?: string;
  path?: string;
  previewUrl?: string;
};

// ─── Discriminated content parts ───────────────────────

export type TextContentPart = {
  kind: "text";
  content: string;
};

export type ThoughtContentPart = {
  kind: "thought";
  steps: string[];
};

export type ToolCallContentPart = {
  kind: "tool_call";
  tool: string;
  name?: string;
  args: Record<string, unknown>;
  status: string;
  result?: Record<string, unknown> | null;
};

export type ConfirmationContentPart = {
  kind: "confirmation";
  command: string;
  description?: string;
  pendingCount?: number;
  mode?: "command" | "question";
  onApprove: () => Promise<void> | void;
  onSkip: () => void;
  onAlwaysAllow?: () => Promise<void> | void;
};

export type ContentPart =
  | TextContentPart
  | ThoughtContentPart
  | ToolCallContentPart
  | ConfirmationContentPart;

// ─────────────────────────────────────────────────────────────────────────────

export type ChatMessagePayload = {
  id?: string;
  /** Ordered discriminated parts. When present, renderers use this as source of truth. */
  content?: ContentPart[];
  contextAttachments?: ContextMessageAttachment[];
  // Flat fields used by API serialization and conversation history.
  message?: string;
  modelId?: string;
  usage?: TokenUsagePayload;
  thoughtSteps?: string[];
  isUserSubmitted?: boolean;
  isComplete?: boolean;
  isLoading?: boolean;
  isTemporary?: boolean;
  isStreaming?: boolean;
  autoFixAttempted?: boolean;
  autoFixFailureCount?: number;
  reflectionAttemptCount?: number;
  gitSafety?: GitSafetyPayload;
  toolResults?: ChatToolResult[];
  codeReferences?: any[];
  type?: string;
  command?: string;
  onApprove?: () => Promise<void> | void;
  onSkip?: () => Promise<void> | void;
  onAlwaysAllow?: () => Promise<void> | void;
  confirmationMode?: "command" | "question";
  waitingForUserInput?: boolean;
  streamRecovery?: "timeout-recovered" | "partial-recovered";
  [key: string]: any;
};
