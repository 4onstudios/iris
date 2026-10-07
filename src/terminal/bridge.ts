export type CommandTaskStatus =
  | "started"
  | "running"
  | "cancelling"
  | "completed"
  | "timed_out"
  | "failed";

export type CommandTaskInfo = {
  taskId: string;
  command: string;
  commandMarkerId: number;
  terminalId?: string;
  status: CommandTaskStatus;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  exitCode?: number;
  inputGeneration?: number;
  chatSessionId?: string;
  workspaceRoot?: string;
  panelScope?: string;
};

export type ExecuteInTerminalResult = {
  success: boolean;
  error?: string;
  commandMarkerId?: number;
  taskId?: string;
};

export type WaitForCommandOutputParams = {
  sinceChunkId: number;
  taskId?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  // When provided, the wait wakes up and resolves as soon as this signal
  // fires (reporting `aborted: true`) instead of continuing to poll for
  // the remainder of timeoutMs. This only shortens how long the caller
  // stays blocked on this particular wait - it does not itself send any
  // interrupt to the running command, so callers that need the process to
  // actually stop still have to do that themselves (see interruptCommand).
  signal?: AbortSignal;
};

export type WaitForCommandOutputResult = {
  success: boolean;
  output: string;
  chunkCount: number;
  completed?: boolean;
  exitCode?: number;
  timedOut: boolean;
  superseded?: boolean;
  // True when this wait returned early because the caller's signal fired,
  // rather than because the command completed, ownership was lost, or
  // timeoutMs elapsed. Mutually exclusive with completed/superseded/timedOut.
  aborted?: boolean;
  terminalLost?: boolean;
  error?: string;
};

export type GetTerminalOutputParams = {
  sinceChunkId?: number;
  maxChars?: number;
  taskId?: string;
};

export type GetTerminalOutputResult = {
  output: string;
  chunkCount: number;
};

export type TerminalContext = {
  workingDirectory?: string;
  lastCommand?: string;
  lastCommandOutput?: string;
  selectedText?: string;
};

export type InterruptCommandResult = {
  success: boolean;
  error?: string;
};

export type TerminalBridgeHandle = {
  executeInTerminal: (
    command: string,
    options?: { signal?: AbortSignal; chatSessionId?: string },
  ) => Promise<ExecuteInTerminalResult>;
  waitForCommandOutput: (
    params: WaitForCommandOutputParams,
  ) => Promise<WaitForCommandOutputResult>;
  // Sends a terminal interrupt (Ctrl+C / SIGINT) to the PTY running the
  // given task's command, the same signal a user pressing Ctrl+C in the
  // terminal would send. Best-effort: this asks the process to stop but
  // can't guarantee it does (e.g. a process trapping SIGINT), and it's the
  // caller's responsibility to still bound how long it waits for the
  // command to actually finish afterwards.
  interruptCommand?: (taskId?: string) => Promise<InterruptCommandResult>;
  markCommandTaskFailed?: (taskId: string, error?: string) => void;
  getCommandTaskStatus?: (taskId: string) => CommandTaskInfo | null;
  listCommandTasks?: () => CommandTaskInfo[];
  getOutput: (params?: GetTerminalOutputParams) => GetTerminalOutputResult;
  getTerminalContext: () => TerminalContext;
  isTerminalReady: () => boolean;
};

export type TerminalBridgeRef = {
  current?: TerminalBridgeHandle | null;
};
