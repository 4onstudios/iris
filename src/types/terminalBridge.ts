export type ExecuteInTerminalResult = {
  success: boolean;
  error?: string;
  commandMarkerId?: number;
};

export type WaitForCommandOutputParams = {
  sinceChunkId: number;
  timeoutMs?: number;
  pollIntervalMs?: number;
  idleThresholdMs?: number;
  noOutputSettleMs?: number;
};

export type WaitForCommandOutputResult = {
  success: boolean;
  output: string;
  chunkCount: number;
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
  getOutput: (params?: GetTerminalOutputParams) => GetTerminalOutputResult;
  getTerminalContext: () => TerminalContext;
  isTerminalReady: () => boolean;
};

export type TerminalBridgeRef = {
  current?: TerminalBridgeHandle | null;
};
