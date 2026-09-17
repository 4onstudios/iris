export type AnyRecord = Record<string, any>;

export type ChatToolResult = {
  tool?: string;
  name?: string;
  args?: AnyRecord;
  status?: string;
  result?: AnyRecord | null;
};

export type ChatStreamHandlers = {
  // eslint-disable-next-line no-unused-vars
  onThoughtDelta?: (text: string) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onTextDelta?: (text: string) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onToolCall?: (payload: AnyRecord) => void | Promise<void>;
  // eslint-disable-next-line no-unused-vars
  onToolResult?: (payload: AnyRecord) => void | Promise<void>;
};

export type ChatConversationResult = {
  success: boolean;
  error?: string;
  response?: string;
  requiresConfirmation?: boolean;
  pendingConfirmations?: AnyRecord[];
  requiresQuestionConfirmation?: boolean;
  waitingForUserInput?: boolean;
  isMaxStepsPrompt?: boolean;
  questionRunValue?: string;
  questionSkipValue?: string;
  suspendedTools?: AnyRecord[];
  toolResults?: ChatToolResult[];
  conversationHistory?: AnyRecord[];
  [key: string]: any;
};

export type TerminalContext = {
  workingDirectory?: string;
  lastCommand?: string;
  lastCommandOutput?: string;
  selectedText?: string;
};

export type ChatConversationParams = {
  initialMessage: string;
  modelId: string;
  filesInContext: AnyRecord[];
  workspaceRoot: string | null;
  workspaceStructure: AnyRecord | null;
  abortSignal: AbortSignal;
  newMessages: any[];
  incomingToolResults?: ChatToolResult[];
  streamHandlers?: ChatStreamHandlers;
  terminalContext?: TerminalContext;
};
