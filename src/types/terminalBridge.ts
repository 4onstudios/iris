export type CommandTaskStatus =
  | "started"
  | "running"
  | "completed"
  | "timed_out"
  | "failed";

export type CommandTaskInfo = {
  taskId: string;
  command: string;
  commandMarkerId: number;
  terminalId?: string;
  completionToken?: string;
  status: CommandTaskStatus;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  exitCode?: number;
};

export type ExecuteInTerminalResult = {
  success: boolean;
  error?: string;
  commandMarkerId?: number;
  completionToken?: string;
  taskId?: string;
};

export type WaitForCommandOutputParams = {
  sinceChunkId: number;
  taskId?: string;
  completionToken?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  idleThresholdMs?: number;
  noOutputSettleMs?: number;
};

export type WaitForCommandOutputResult = {
  success: boolean;
  output: string;
  chunkCount: number;
  completed?: boolean;
  exitCode?: number;
  timedOut: boolean;
};

export type GetTerminalOutputParams = {
  sinceChunkId?: number;
  maxChars?: number;
};

export type GetTerminalOutputResult = {
  output: string;
  chunkCount: number;
};

export type TerminalContext = {
  lastCommand?: string;
  lastCommandOutput?: string;
  selectedText?: string;
};

export type TerminalBridgeHandle = {
  executeInTerminal: (command: string) => Promise<ExecuteInTerminalResult>;
  waitForCommandOutput: (
    params: WaitForCommandOutputParams,
  ) => Promise<WaitForCommandOutputResult>;
  getCommandTaskStatus?: (taskId: string) => CommandTaskInfo | null;
  listCommandTasks?: () => CommandTaskInfo[];
  getOutput: (params?: GetTerminalOutputParams) => GetTerminalOutputResult;
  getTerminalContext: () => TerminalContext;
  isTerminalReady: () => boolean;
};

export type TerminalBridgeRef = {
  current?: TerminalBridgeHandle | null;
};
