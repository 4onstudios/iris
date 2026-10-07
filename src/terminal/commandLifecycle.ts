import type { CommandTaskInfo, WaitForCommandOutputResult } from "./bridge";

const MAX_OUTPUT_CHARS = 12000;
const MAX_SIGNAL_CHARS = 4096;
const MAX_SETTLED_TASKS = 200;
const SHELL_COMMAND_GRACE_MS = 100;
// OSC shell-integration records necessarily contain terminal control bytes.
// eslint-disable-next-line no-control-regex
const SIGNAL = /\u001b\]633;(E;[^\u0007\u001b]*|D;-?\d+)(?:\u0007|\u001b\\)/g;

type TrackedCommand = {
  info: CommandTaskInfo;
  output: string;
  chunkCount: number;
  commandObserved: boolean;
  remainingLines: string[];
  terminalLost?: boolean;
  error?: string;
  onUpdate?: (info: CommandTaskInfo) => void;
  listeners: Set<() => void>;
};

const normalizeCommand = (command: string) =>
  command.trim().replace(/\r\n?/g, "\n");

export class CommandLifecycle {
  private tasks = new Map<string, TrackedCommand>();
  private activeTasks = new Map<string, string>();
  private signalBuffers = new Map<string, string>();
  private shellBusyTerminals = new Set<string>();
  private shellBusyTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private shellBusyWaiters = new Map<string, Set<() => void>>();

  start(info: CommandTaskInfo, onUpdate?: TrackedCommand["onUpdate"]): void {
    if (!info.terminalId) {
      throw new Error("Command tracking requires a terminal ID");
    }
    if (this.isBusy(info.terminalId)) {
      throw new Error(
        "A command is still running on this terminal; stop it or close the terminal first",
      );
    }
    this.tasks.set(info.taskId, {
      info: { ...info },
      output: "",
      chunkCount: 0,
      commandObserved: false,
      remainingLines: normalizeCommand(info.command)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
      onUpdate,
      listeners: new Set(),
    });
    this.activeTasks.set(info.terminalId, info.taskId);
    this.signalBuffers.delete(info.terminalId);
    this.prune();
  }

  isBusy(terminalId: string): boolean {
    return (
      this.activeTasks.has(terminalId) ||
      this.shellBusyTerminals.has(terminalId)
    );
  }

  async waitUntilAvailable(terminalId: string): Promise<boolean> {
    if (this.activeTasks.has(terminalId)) {
      return false;
    }
    if (!this.shellBusyTerminals.has(terminalId)) {
      return true;
    }
    if (!this.shellBusyTimers.has(terminalId)) {
      return false;
    }
    await new Promise<void>((resolve) => {
      const waiters = this.shellBusyWaiters.get(terminalId) ?? new Set();
      waiters.add(resolve);
      this.shellBusyWaiters.set(terminalId, waiters);
    });
    return !this.isBusy(terminalId);
  }

  getTask(taskId: string): CommandTaskInfo | undefined {
    const task = this.tasks.get(taskId);
    return task ? { ...task.info } : undefined;
  }

  output(terminalId: string, chunk: string): void {
    const initialTaskId = this.activeTasks.get(terminalId);
    const initialTask = initialTaskId
      ? this.tasks.get(initialTaskId)
      : undefined;
    if (initialTask) {
      initialTask.output = (initialTask.output + chunk).slice(
        -MAX_OUTPUT_CHARS,
      );
      initialTask.chunkCount += 1;
    }
    const buffer = (this.signalBuffers.get(terminalId) ?? "") + chunk;
    let consumed = 0;
    // Parse before clipping: completion can occur at the start of a large chunk.
    for (const match of buffer.matchAll(SIGNAL)) {
      consumed = (match.index ?? 0) + match[0].length;
      const taskId = this.activeTasks.get(terminalId);
      const task = taskId ? this.tasks.get(taskId) : undefined;
      if (match[1].startsWith("E;")) {
        if (!task) {
          this.markShellBusy(terminalId);
          continue;
        }
        const command = match[1]
          .slice(2)
          .replace(
            /\\x([0-9a-f]{2})|\\\\/gi,
            (_value, hex: string | undefined) =>
              hex ? String.fromCharCode(Number.parseInt(hex, 16)) : "\\",
          );
        const normalized = normalizeCommand(command);
        if (normalized === normalizeCommand(task.info.command)) {
          task.remainingLines = [];
          task.commandObserved = true;
        } else if (normalized === task.remainingLines[0]) {
          task.remainingLines.shift();
          task.commandObserved = true;
        } else {
          task.commandObserved = false;
        }
      } else if (task?.commandObserved) {
        task.commandObserved = false;
        if (task.remainingLines.length > 0) {
          continue;
        }
        const exitCode = Number.parseInt(match[1].slice(2), 10);
        this.finish(task, {
          status: exitCode === 0 ? "completed" : "failed",
          exitCode,
        });
        this.markShellBusy(terminalId, true);
      } else if (this.shellBusyTerminals.has(terminalId)) {
        this.clearShellBusy(terminalId);
      }
    }
    const remainder = buffer.slice(consumed);
    const escapeIndex = remainder.lastIndexOf("\u001b");
    this.signalBuffers.set(
      terminalId,
      escapeIndex < 0
        ? ""
        : remainder
            .slice(escapeIndex)
            .slice(
              -Math.max(
                MAX_SIGNAL_CHARS,
                (initialTask?.info.command.length ?? 0) * 4 + 64,
              ),
            ),
    );
  }

  cancelling(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (task && this.activeTasks.get(task.info.terminalId ?? "") === taskId) {
      task.info = { ...task.info, status: "cancelling", updatedAt: Date.now() };
      task.onUpdate?.({ ...task.info });
    }
  }

  launchFailed(taskId: string, error: string): void {
    const task = this.tasks.get(taskId);
    if (task) {
      task.error = error;
      this.finish(task, { status: "failed" });
    }
  }

  terminalEnded(terminalId: string, error: string): void {
    const taskId = this.activeTasks.get(terminalId);
    const task = taskId ? this.tasks.get(taskId) : undefined;
    if (task) {
      task.terminalLost = true;
      task.error = error;
      this.finish(task, { status: "failed" });
    }
    this.signalBuffers.delete(terminalId);
    this.clearShellBusy(terminalId);
  }

  async wait(
    taskId: string,
    { timeoutMs = 25000, signal }: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<WaitForCommandOutputResult> {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(`No tracked terminal command ${taskId}`);
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error(
        "Terminal observation timeout must be a positive finite number",
      );
    }
    const isSettled = () => task.info.finishedAt !== undefined;
    if (!isSettled() && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", done);
          task.listeners.delete(done);
          resolve();
        };
        const timer = setTimeout(done, timeoutMs);
        task.listeners.add(done);
        signal?.addEventListener("abort", done, { once: true });
      });
    }
    const completed = isSettled() && !task.error && !task.terminalLost;
    const aborted = !isSettled() && signal?.aborted === true;
    return {
      success: completed ? task.info.exitCode === 0 : !task.error,
      output: task.output,
      chunkCount: task.chunkCount,
      completed,
      exitCode: task.info.exitCode,
      timedOut: !isSettled() && !aborted,
      aborted,
      terminalLost: task.terminalLost,
      error: task.error,
    };
  }

  private finish(task: TrackedCommand, patch: Partial<CommandTaskInfo>): void {
    task.info = {
      ...task.info,
      ...patch,
      updatedAt: Date.now(),
      finishedAt: Date.now(),
    };
    if (task.info.terminalId) {
      this.activeTasks.delete(task.info.terminalId);
    }
    task.onUpdate?.({ ...task.info });
    for (const listener of task.listeners) {
      listener();
    }
    this.prune();
  }

  private markShellBusy(terminalId: string, releaseAfterGrace = false): void {
    const existingTimer = this.shellBusyTimers.get(terminalId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.shellBusyTimers.delete(terminalId);
    }
    this.shellBusyTerminals.add(terminalId);
    if (releaseAfterGrace) {
      const timer = setTimeout(() => {
        this.clearShellBusy(terminalId);
      }, SHELL_COMMAND_GRACE_MS);
      this.shellBusyTimers.set(terminalId, timer);
    }
  }

  private clearShellBusy(terminalId: string): void {
    const timer = this.shellBusyTimers.get(terminalId);
    if (timer) {
      clearTimeout(timer);
      this.shellBusyTimers.delete(terminalId);
    }
    this.shellBusyTerminals.delete(terminalId);
    const waiters = this.shellBusyWaiters.get(terminalId);
    if (waiters) {
      this.shellBusyWaiters.delete(terminalId);
      for (const resolve of waiters) {
        resolve();
      }
    }
  }

  private prune(): void {
    const settled = [...this.tasks.values()].filter(
      (task) => task.info.finishedAt !== undefined && task.listeners.size === 0,
    );
    for (const task of settled.slice(
      0,
      Math.max(0, settled.length - MAX_SETTLED_TASKS),
    )) {
      this.tasks.delete(task.info.taskId);
    }
  }
}

type TerminalTransport = {
  create: (workspaceRoot: string) => Promise<string>;
  listenOutput: (
    id: string,
    callback: (output: string) => void,
  ) => Promise<() => void>;
  listenExit: (id: string, callback: () => void) => Promise<() => void>;
  resume: (id: string) => Promise<unknown>;
  close: (id: string) => Promise<unknown>;
};

export type OwnedTerminal = {
  terminalId: string;
  chatSessionId: string;
  workspaceRoot: string;
};

export class OwnedTerminalRegistry {
  readonly lifecycle = new CommandLifecycle();
  private terminals = new Map<string, OwnedTerminal>();
  private pending = new Map<string, Promise<OwnedTerminal>>();
  private listeners = new Map<string, Array<() => void>>();

  constructor(private transport: TerminalTransport) {}

  owns(terminalId: string): boolean {
    return this.listeners.has(terminalId);
  }

  ensure(
    workspaceRoot: string,
    chatSessionId: string,
    onOutput: (terminal: OwnedTerminal, output: string) => void,
    panelScope = "default",
  ): Promise<OwnedTerminal> {
    if (!workspaceRoot.trim() || !chatSessionId.trim()) {
      return Promise.reject(
        new Error("Agent terminals require a workspace and chat session"),
      );
    }
    const key = JSON.stringify([panelScope, workspaceRoot, chatSessionId]);
    const existing = this.terminals.get(key);
    if (existing) {
      return Promise.resolve(existing);
    }
    const pending = this.pending.get(key);
    if (pending) {
      return pending;
    }
    const creation = (async () => {
      const terminalId = await this.transport.create(workspaceRoot);
      const terminal = { terminalId, workspaceRoot, chatSessionId };
      const unlisteners: Array<() => void> = [];
      this.listeners.set(terminalId, unlisteners);
      try {
        unlisteners.push(
          await this.transport.listenOutput(terminalId, (output) => {
            this.lifecycle.output(terminalId, output);
            onOutput(terminal, output);
          }),
        );
        let exited = false;
        unlisteners.push(
          await this.transport.listenExit(terminalId, () => {
            exited = true;
            this.lifecycle.terminalEnded(terminalId, "Terminal shell exited");
            this.terminals.delete(key);
            for (const unlisten of unlisteners) {
              unlisten();
            }
            this.listeners.delete(terminalId);
            void this.transport.close(terminalId).catch((error: unknown) => {
              console.error("Failed to clean up exited chat terminal:", error);
            });
          }),
        );
        await this.transport.resume(terminalId);
        if (exited) {
          throw new Error("Terminal shell exited during initialization");
        }
        this.terminals.set(key, terminal);
        return terminal;
      } catch (error) {
        for (const unlisten of unlisteners) {
          unlisten();
        }
        this.listeners.delete(terminalId);
        await this.transport.close(terminalId);
        throw error;
      }
    })();
    this.pending.set(key, creation);
    void creation.then(
      () => this.pending.delete(key),
      () => this.pending.delete(key),
    );
    return creation;
  }

  async close(terminalId: string): Promise<void> {
    try {
      await this.transport.close(terminalId);
    } finally {
      this.lifecycle.terminalEnded(terminalId, "Terminal was closed");
      for (const unlisten of this.listeners.get(terminalId) ?? []) {
        unlisten();
      }
      this.listeners.delete(terminalId);
      for (const [key, terminal] of this.terminals) {
        if (terminal.terminalId === terminalId) {
          this.terminals.delete(key);
        }
      }
    }
  }
}
