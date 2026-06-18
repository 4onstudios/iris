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

export type TerminalBridgeHandle = {
  executeInTerminal: (command: string) => Promise<ExecuteInTerminalResult>;
  waitForCommandOutput: (
    params: WaitForCommandOutputParams,
  ) => Promise<WaitForCommandOutputResult>;
  isTerminalReady: () => boolean;
};

export type TerminalBridgeRef = {
  current?: TerminalBridgeHandle | null;
};
