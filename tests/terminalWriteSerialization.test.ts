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
});
