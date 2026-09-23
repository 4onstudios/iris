import { runSerializedTerminalOperation } from "../src/components/TerminalPanel";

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
