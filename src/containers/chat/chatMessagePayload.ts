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

export type ChatMessagePayload = {
  id?: string;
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
