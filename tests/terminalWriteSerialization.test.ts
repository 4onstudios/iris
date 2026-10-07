import {
  canDiscardTerminalOwnership,
  flushDeferredTerminalCleanup,
  findLatestCommandTask,
  getTerminalTabsAfterClose,
  isCommandTaskOwnershipCurrent,
  pruneSettledCommandTasks,
  runSerializedTerminalOperation,
} from "../src/terminal/TerminalPanel";
import type { CommandTaskInfo } from "../src/terminal/bridge";

describe("runSerializedTerminalOperation", () => {
  it("orders a newer terminal claim after an in-flight interrupt write", async () => {
    const queue = new Map<string, Promise<void>>();
    const writes: string[] = [];
    let owner = "task-old";
    let releaseInterrupt: (() => void) | undefined;
    const interruptBarrier = new Promise<void>((resolve) => {
      releaseInterrupt = resolve;
    });

    const interrupt = runSerializedTerminalOperation(queue, "terminal-1", async () => {
      expect(owner).toBe("task-old");
      await interruptBarrier;
      writes.push("interrupt");
    });
    const manualInput = runSerializedTerminalOperation(queue, "terminal-1", async () => {
      owner = "manual";
      writes.push("manual");
    });

    await Promise.resolve();
    expect(owner).toBe("task-old");

    releaseInterrupt?.();
    await Promise.all([interrupt, manualInput]);

    expect(writes).toEqual(["interrupt", "manual"]);
    expect(owner).toBe("manual");
    expect(queue.size).toBe(0);
  });

  it("does not create command bookkeeping before an earlier queued write completes", async () => {
    const queue = new Map<string, Promise<void>>();
    const events: string[] = [];
    let releaseManualWrite: (() => void) | undefined;
    const manualWriteBarrier = new Promise<void>((resolve) => {
      releaseManualWrite = resolve;
    });

    const manualWrite = runSerializedTerminalOperation(queue, "terminal-1", async () => {
      events.push("manual-write-start");
      await manualWriteBarrier;
      events.push("manual-write-end");
    });
    const commandWrite = runSerializedTerminalOperation(queue, "terminal-1", async () => {
      events.push("command-marker");
      events.push("command-write");
    });

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual(["manual-write-start"]);

    releaseManualWrite?.();
    await Promise.all([manualWrite, commandWrite]);

    expect(events).toEqual([
      "manual-write-start",
      "manual-write-end",
      "command-marker",
      "command-write",
    ]);
  });
});

describe("getTerminalTabsAfterClose", () => {
  const replacement = { id: "manual-replacement" };

  it("replaces a sole chat-owned tab with a manual tab", () => {
    expect(
      getTerminalTabsAfterClose(
        [{ id: "chat-a", chatSessionId: "chat-a" }],
        "chat-a",
        replacement,
      ),
    ).toEqual([replacement]);
  });

  it("retains a sole manual tab", () => {
    const manualTab = { id: "manual-a" };
    expect(
      getTerminalTabsAfterClose([manualTab], "manual-a", replacement),
    ).toEqual([manualTab]);
  });
});

describe("pruneSettledCommandTasks", () => {
  it("retains active and timed-out tasks while pruning the oldest settled tasks", () => {
    const makeTask = (
      taskId: string,
      status: "running" | "timed_out" | "completed" | "failed",
      updatedAt: number,
    ) => ({
      taskId,
      command: taskId,
      commandMarkerId: updatedAt,
      terminalId: "terminal-1",
      status,
      startedAt: updatedAt,
      updatedAt,
    });

    const tasks = new Map([
      ["completed-old", makeTask("completed-old", "completed", 1)],
      ["failed-newer", makeTask("failed-newer", "failed", 2)],
      ["running", makeTask("running", "running", 3)],
      ["timed-out", makeTask("timed-out", "timed_out", 4)],
    ]);

    pruneSettledCommandTasks(tasks, 2);

    expect(Array.from(tasks.keys())).toEqual(["running", "timed-out"]);
  });

  it("allows the registry to exceed its soft limit rather than evict active tasks", () => {
    const tasks = new Map([
      [
        "running-1",
        {
          taskId: "running-1",
          command: "one",
          commandMarkerId: 1,
          terminalId: "terminal-1",
          status: "running" as const,
          startedAt: 1,
          updatedAt: 1,
        },
      ],
      [
        "running-2",
        {
          taskId: "running-2",
          command: "two",
          commandMarkerId: 2,
          terminalId: "terminal-2",
          status: "running" as const,
          startedAt: 2,
          updatedAt: 2,
        },
      ],
    ]);

    pruneSettledCommandTasks(tasks, 1);

    expect(tasks.size).toBe(2);
  });
});

describe("isCommandTaskOwnershipCurrent", () => {
  const task: CommandTaskInfo = {
    taskId: "task-1",
    command: "sleep 10",
    commandMarkerId: 1,
    terminalId: "terminal-1",
    status: "running",
    startedAt: 1,
    updatedAt: 1,
    inputGeneration: 3,
  };

  it("requires both the task id and input generation to remain current", () => {
    expect(
      isCommandTaskOwnershipCurrent({
        taskId: "task-1",
        task,
        activeTaskId: "task-1",
        inputGeneration: 3,
      }),
    ).toBe(true);

    expect(
      isCommandTaskOwnershipCurrent({
        taskId: "task-1",
        task,
        activeTaskId: "manual-input",
        inputGeneration: 4,
      }),
    ).toBe(false);
  });

  describe("findLatestCommandTask", () => {
    it("isolates task status by panel scope", () => {
      const baseTask: CommandTaskInfo = {
        taskId: "task-panel-1",
        command: "sleep 10",
        commandMarkerId: 1,
        terminalId: "terminal-1",
        status: "running",
        startedAt: 1,
        updatedAt: 1,
        chatSessionId: "chat-a",
        workspaceRoot: "/workspace",
        panelScope: "panel-1",
      };
      const otherPanelTask: CommandTaskInfo = {
        ...baseTask,
        taskId: "task-panel-2",
        terminalId: "terminal-2",
        panelScope: "panel-2",
      };
      const tasks = new Map<string, CommandTaskInfo>([
        [baseTask.taskId, baseTask],
        [otherPanelTask.taskId, otherPanelTask],
      ]);

      expect(
        findLatestCommandTask(tasks, {
          chatSessionId: "chat-a",
          workspaceRoot: "/workspace",
          panelScope: "panel-1",
        })?.taskId,
      ).toBe("task-panel-1");
    });
  });

  describe("canDiscardTerminalOwnership", () => {
    it("retains ownership while a serialized write is still queued", () => {
      const pendingWrite = new Promise<void>(() => undefined);

      expect(
        canDiscardTerminalOwnership({
          terminalId: "terminal-1",
          tasks: new Map(),
          activeTaskIds: new Map(),
          writeQueues: new Map([["terminal-1", pendingWrite]]),
        }),
      ).toBe(false);
    });

    describe("flushDeferredTerminalCleanup", () => {
      it("does not detach an active write queue before cleaning after it settles", () => {
        const queueTail = Promise.resolve();
        const writeQueues = new Map([["terminal-1", queueTail]]);
        const outputChunks = [
          {
            id: 1,
            text: "output",
            timestamp: 1,
            source: "terminal" as const,
            terminalId: "terminal-1",
          },
        ];
        const state = {
          tasks: new Map(),
          activeTaskIds: new Map<string, string>(),
          inputGenerations: new Map([["terminal-1", 1]]),
          writeQueues,
          outputChunks,
          outputChunkCounts: new Map([["terminal-1", 1]]),
          pendingCleanupIds: new Set(["terminal-1"]),
        };

        expect(flushDeferredTerminalCleanup("terminal-1", state)).toBe(false);
        expect(writeQueues.get("terminal-1")).toBe(queueTail);

        writeQueues.delete("terminal-1");

        expect(flushDeferredTerminalCleanup("terminal-1", state)).toBe(true);
        expect(outputChunks).toEqual([]);
        expect(state.inputGenerations.has("terminal-1")).toBe(false);
      });

      it("retains state while active, then removes global terminal state after settlement", () => {
        const task = {
          taskId: "task-1",
          command: "sleep 10",
          commandMarkerId: 1,
          terminalId: "terminal-1",
          status: "running" as const,
          startedAt: 1,
          updatedAt: 1,
          inputGeneration: 2,
        };
        const tasks = new Map<string, CommandTaskInfo>([["task-1", task]]);
        const activeTaskIds = new Map([["terminal-1", "task-1"]]);
        const inputGenerations = new Map([["terminal-1", 2]]);
        const writeQueues = new Map<string, Promise<void>>();
        const outputChunks = [
          {
            id: 1,
            text: "output",
            timestamp: 1,
            source: "terminal" as const,
            terminalId: "terminal-1",
          },
        ];
        const outputChunkCounts = new Map([["terminal-1", 1]]);
        const pendingCleanupIds = new Set(["terminal-1"]);
        const state = {
          tasks,
          activeTaskIds,
          inputGenerations,
          writeQueues,
          outputChunks,
          outputChunkCounts,
          pendingCleanupIds,
        };

        expect(flushDeferredTerminalCleanup("terminal-1", state)).toBe(false);

        tasks.set("task-1", {
          ...task,
          status: "completed",
          updatedAt: 2,
          finishedAt: 2,
        });

        expect(flushDeferredTerminalCleanup("terminal-1", state)).toBe(true);
        expect(tasks.size).toBe(0);
        expect(activeTaskIds.has("terminal-1")).toBe(false);
        expect(inputGenerations.has("terminal-1")).toBe(false);
        expect(outputChunks).toEqual([]);
        expect(outputChunkCounts.has("terminal-1")).toBe(false);
        expect(pendingCleanupIds.has("terminal-1")).toBe(false);
      });
    });

    it("allows cleanup after the queue and tracked task have settled", () => {
      expect(
        canDiscardTerminalOwnership({
          terminalId: "terminal-1",
          tasks: new Map([
            [
              "task-1",
              {
                taskId: "task-1",
                command: "echo done",
                commandMarkerId: 1,
                terminalId: "terminal-1",
                status: "completed",
                startedAt: 1,
                updatedAt: 2,
                finishedAt: 2,
              },
            ],
          ]),
          activeTaskIds: new Map([["terminal-1", "task-1"]]),
          writeQueues: new Map(),
        }),
      ).toBe(true);
    });
  });
});
