import { spawn, type ChildProcess } from "child_process";
import { z } from "zod";

export type BackgroundTaskStatus =
  | "running"
  | "completed"
  | "failed"
  | "stopped";

type BackgroundTaskRecord = {
  id: string;
  command: string;
  cwd: string;
  description: string;
  status: BackgroundTaskStatus;
  startedAt: number;
  endedAt?: number;
  exitCode?: number | null;
  signal?: NodeJS.Signals | null;
  output: string;
  outputTruncated: boolean;
  pid?: number;
  process?: ChildProcess;
  stopReason?: string;
};

type StartBackgroundTaskParams = {
  command: string;
  cwd: string;
  env?: NodeJS.ProcessEnv;
  description?: string;
};

const OUTPUT_LIMIT_BYTES = 64 * 1024;
const tasks = new Map<string, BackgroundTaskRecord>();

export const __resetBackgroundTasksForTests = () => {
  for (const task of tasks.values()) {
    if (task.status === "running") {
      task.process?.kill("SIGTERM");
    }
  }
  tasks.clear();
};

const appendTaskOutput = (task: BackgroundTaskRecord, chunk: string) => {
  if (!chunk) return;
  const nextOutput = task.output + chunk;
  if (Buffer.byteLength(nextOutput, "utf8") <= OUTPUT_LIMIT_BYTES) {
    task.output = nextOutput;
    return;
  }

  task.outputTruncated = true;
  const maxChars = Math.floor(OUTPUT_LIMIT_BYTES / 2);
  task.output = nextOutput.slice(-maxChars);
};

const makeTaskId = (): string =>
  `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const startBackgroundTask = ({
  command,
  cwd,
  env = {},
  description,
}: StartBackgroundTaskParams) => {
  const id = makeTaskId();
  const child = spawn(command, {
    cwd,
    env: { ...process.env, ...env },
    shell: true,
    detached: false,
  });

  const task: BackgroundTaskRecord = {
    id,
    command,
    cwd,
    description: description || command,
    status: "running",
    startedAt: Date.now(),
    output: "",
    outputTruncated: false,
    pid: child.pid,
    process: child,
  };

  tasks.set(id, task);

  child.stdout?.on("data", (data: Buffer | string) => {
    appendTaskOutput(task, data.toString());
  });

  child.stderr?.on("data", (data: Buffer | string) => {
    appendTaskOutput(task, data.toString());
  });

  child.on("error", (error) => {
    appendTaskOutput(task, `\n[background-task-error] ${error.message}\n`);
    task.status = "failed";
    task.endedAt = Date.now();
    task.exitCode = 1;
  });

  child.on("close", (code, signal) => {
    if (task.status === "stopped") {
      task.endedAt = task.endedAt || Date.now();
      task.exitCode = code;
      task.signal = signal;
      task.process = undefined;
      return;
    }

    task.status = code === 0 ? "completed" : "failed";
    task.endedAt = Date.now();
    task.exitCode = code;
    task.signal = signal;
    task.process = undefined;
  });

  return {
    success: true,
    status: "in_progress",
    taskId: id,
    pid: child.pid,
    command,
    cwd,
    description: task.description,
    startedAt: task.startedAt,
    message: `Started background task ${id}`,
  };
};

export const listBackgroundTasks = ({
  activeOnly = true,
  limit = 20,
}: {
  activeOnly?: boolean;
  limit?: number;
}) => {
  const ordered = Array.from(tasks.values())
    .filter((task) => (activeOnly ? task.status === "running" : true))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, Math.max(1, Math.min(limit, 100)));

  return ordered.map((task) => ({
    taskId: task.id,
    command: task.command,
    description: task.description,
    cwd: task.cwd,
    status: task.status,
    startedAt: task.startedAt,
    endedAt: task.endedAt,
    pid: task.pid,
    exitCode: task.exitCode,
    signal: task.signal,
  }));
};

export const getBackgroundTaskOutput = ({
  taskId,
  tailChars = 3000,
}: {
  taskId: string;
  tailChars?: number;
}) => {
  const task = tasks.get(taskId);
  if (!task) {
    return {
      success: false,
      error: `Background task '${taskId}' not found`,
    };
  }

  const normalizedTailChars = Math.max(256, Math.min(tailChars, 20000));
  return {
    success: true,
    taskId,
    status: task.status,
    command: task.command,
    description: task.description,
    startedAt: task.startedAt,
    endedAt: task.endedAt,
    exitCode: task.exitCode,
    signal: task.signal,
    output: task.output.slice(-normalizedTailChars),
    outputTruncated: task.outputTruncated || task.output.length > normalizedTailChars,
    totalOutputChars: task.output.length,
  };
};

export const stopBackgroundTask = ({
  taskId,
  reason = "Stopped by TaskStop",
}: {
  taskId: string;
  reason?: string;
}) => {
  const task = tasks.get(taskId);
  if (!task) {
    return {
      success: false,
      error: `Background task '${taskId}' not found`,
    };
  }

  if (task.status !== "running") {
    return {
      success: true,
      taskId,
      status: task.status,
      message: `Task ${taskId} is already in terminal status '${task.status}'`,
    };
  }

  task.status = "stopped";
  task.endedAt = Date.now();
  task.stopReason = reason;
  appendTaskOutput(task, `\n[background-task-stop] ${reason}\n`);

  const killed = task.process?.kill("SIGTERM") ?? false;

  return {
    success: true,
    taskId,
    status: task.status,
    killed,
    reason,
    message: `Stop signal sent to task ${taskId}`,
  };
};

export const taskListTool = {
  description:
    "List background tasks started with run_in_background. Use activeOnly=true by default.",
  parameters: z.object({
    activeOnly: z.boolean().default(true),
    limit: z.number().min(1).max(100).default(20),
  }),
  execute: async ({ activeOnly = true, limit = 20 }: { activeOnly?: boolean; limit?: number }) => ({
    success: true,
    tasks: listBackgroundTasks({ activeOnly, limit }),
  }),
};

export const taskOutputTool = {
  description:
    "Get non-blocking status and output snapshot for a background task.",
  parameters: z.object({
    taskId: z.string().describe("Background task ID"),
    tailChars: z.number().min(256).max(20000).default(3000),
  }),
  execute: async ({ taskId, tailChars = 3000 }: { taskId: string; tailChars?: number }) =>
    getBackgroundTaskOutput({ taskId, tailChars }),
};

export const taskStopTool = {
  description:
    "Stop a running background task by task ID.",
  parameters: z.object({
    taskId: z.string().describe("Background task ID"),
    reason: z.string().default("Stopped by TaskStop"),
  }),
  execute: async ({ taskId, reason = "Stopped by TaskStop" }: { taskId: string; reason?: string }) =>
    stopBackgroundTask({ taskId, reason }),
};
