import {
  CommandLifecycle,
  OwnedTerminalRegistry,
} from "../src/terminal/commandLifecycle";
import type { CommandTaskInfo } from "../src/terminal/bridge";

const commandSignal = (command: string) => `\x1b]633;E;${command}\x07`;
const completionSignal = (code: number) => `\x1b]633;D;${code}\x07`;
const task = (
  terminalId = "terminal-a",
  taskId = "task-a",
): CommandTaskInfo => ({
  taskId,
  terminalId,
  command: "sleep 40",
  commandMarkerId: 1,
  status: "running",
  startedAt: 1,
  updatedAt: 1,
});

describe("CommandLifecycle", () => {
  it("does not finish a command when an observation window expires", async () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start(task());
    const result = await lifecycle.wait("task-a", { timeoutMs: 1 });
    expect(result).toMatchObject({ completed: false, timedOut: true });
    expect(lifecycle.getTask("task-a")).toMatchObject({ status: "running" });
    expect(lifecycle.getTask("task-a")?.finishedAt).toBeUndefined();
  });

  it("records completion independently of waits and clipped output", async () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start(task());
    lifecycle.output("terminal-a", commandSignal("sleep 40"));
    lifecycle.output("terminal-a", completionSignal(0) + "x".repeat(20000));
    const result = await lifecycle.wait("task-a", { timeoutMs: 1 });
    expect(result).toMatchObject({
      completed: true,
      timedOut: false,
      exitCode: 0,
    });
    expect(result.output.length).toBeLessThanOrEqual(12000);
    expect(lifecycle.getTask("task-a")?.status).toBe("completed");
  });

  it("ignores startup completion before the command and parses split signals", async () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start(task());
    lifecycle.output("terminal-a", completionSignal(0));
    expect(lifecycle.getTask("task-a")?.status).toBe("running");
    lifecycle.output("terminal-a", "\x1b]633;E;sleep\\x20");
    lifecycle.output("terminal-a", "40\x07\x1b]633;D;");
    lifecycle.output("terminal-a", "7\x07");
    expect(await lifecycle.wait("task-a", { timeoutMs: 1 })).toMatchObject({
      completed: true,
      exitCode: 7,
      success: false,
    });
  });

  it("preserves the first command's exit code when another command is in the same chunk", async () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start(task());
    lifecycle.output(
      "terminal-a",
      commandSignal("sleep 40") +
        completionSignal(2) +
        commandSignal("echo later") +
        completionSignal(0),
    );
    expect(lifecycle.getTask("task-a")?.exitCode).toBe(2);
  });

  it("waits for every submitted line of a multiline command", async () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start({ ...task(), command: "echo first\necho second" });
    lifecycle.output(
      "terminal-a",
      commandSignal("echo first") + completionSignal(0),
    );
    expect(lifecycle.getTask("task-a")?.status).toBe("running");
    lifecycle.output(
      "terminal-a",
      commandSignal("echo second") + completionSignal(3),
    );
    expect(await lifecycle.wait("task-a", { timeoutMs: 1 })).toMatchObject({
      completed: true,
      exitCode: 3,
      success: false,
    });
  });

  it("isolates terminals and refuses a second command while one is still running", () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start(task());
    lifecycle.start(task("terminal-b", "task-b"));
    expect(() => lifecycle.start(task("terminal-a", "task-c"))).toThrow(
      /still running/,
    );
    lifecycle.output(
      "terminal-b",
      commandSignal("sleep 40") + completionSignal(0),
    );
    expect(lifecycle.getTask("task-a")?.status).toBe("running");
    expect(lifecycle.getTask("task-b")?.status).toBe("completed");
  });

  it("keeps a terminal busy while a queued shell command runs after completion", () => {
    jest.useFakeTimers();
    try {
      const lifecycle = new CommandLifecycle();
      lifecycle.start(task());
      lifecycle.output(
        "terminal-a",
        commandSignal("sleep 40") + completionSignal(0),
      );
      expect(lifecycle.getTask("task-a")?.status).toBe("completed");
      expect(lifecycle.isBusy("terminal-a")).toBe(true);

      lifecycle.output("terminal-a", commandSignal("echo queued"));
      jest.advanceTimersByTime(100);
      expect(lifecycle.isBusy("terminal-a")).toBe(true);
      expect(() =>
        lifecycle.start(task("terminal-a", "task-b")),
      ).toThrow(/still running/);

      lifecycle.output("terminal-a", completionSignal(0));
      expect(lifecycle.isBusy("terminal-a")).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("releases a completed terminal after the queued-command grace period", () => {
    jest.useFakeTimers();
    try {
      const lifecycle = new CommandLifecycle();
      lifecycle.start(task());
      lifecycle.output(
        "terminal-a",
        commandSignal("sleep 40") + completionSignal(0),
      );
      expect(lifecycle.isBusy("terminal-a")).toBe(true);
      jest.advanceTimersByTime(100);
      expect(lifecycle.isBusy("terminal-a")).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("waits through speculative grace before allowing the next command", async () => {
    jest.useFakeTimers();
    try {
      const lifecycle = new CommandLifecycle();
      lifecycle.start(task());
      lifecycle.output(
        "terminal-a",
        commandSignal("sleep 40") + completionSignal(0),
      );

      const available = lifecycle.waitUntilAvailable("terminal-a");
      await jest.advanceTimersByTimeAsync(100);
      await expect(available).resolves.toBe(true);
      expect(() =>
        lifecycle.start(task("terminal-a", "task-b")),
      ).not.toThrow();
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps an approved command blocked when queued shell input is observed", async () => {
    jest.useFakeTimers();
    try {
      const lifecycle = new CommandLifecycle();
      lifecycle.start(task());
      lifecycle.output(
        "terminal-a",
        commandSignal("sleep 40") + completionSignal(0),
      );

      const available = lifecycle.waitUntilAvailable("terminal-a");
      lifecycle.output("terminal-a", commandSignal("echo queued"));
      await jest.advanceTimersByTimeAsync(100);
      expect(lifecycle.isBusy("terminal-a")).toBe(true);

      lifecycle.output("terminal-a", completionSignal(0));
      await expect(available).resolves.toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  describe("OwnedTerminalRegistry", () => {
    const setup = () => {
      const outputs = new Map<string, (output: string) => void>();
      const exits = new Map<string, () => void>();
      let counter = 0;
      const transport = {
        create: jest.fn(async () => `terminal-${++counter}`),
        listenOutput: jest.fn(
          async (id: string, callback: (output: string) => void) => {
            outputs.set(id, callback);
            return () => outputs.delete(id);
          },
        ),
        listenExit: jest.fn(async (id: string, callback: () => void) => {
          exits.set(id, callback);
          return () => exits.delete(id);
        }),
        resume: jest.fn(async () => undefined),
        close: jest.fn(async () => undefined),
      };
      return {
        registry: new OwnedTerminalRegistry(transport),
        outputs,
        exits,
        transport,
      };
    };

    it("serializes creation per owner, reuses shells, and isolates chats and workspaces", async () => {
      const { registry, transport } = setup();
      const callback = jest.fn();
      const [first, duplicate] = await Promise.all([
        registry.ensure("/workspace", "chat-a", callback),
        registry.ensure("/workspace", "chat-a", callback),
      ]);
      expect(first.terminalId).toBe(duplicate.terminalId);
      expect(
        (await registry.ensure("/workspace", "chat-a", callback)).terminalId,
      ).toBe(first.terminalId);
      const second = await registry.ensure("/workspace", "chat-b", callback);
      const third = await registry.ensure("/elsewhere", "chat-a", callback);
      expect(
        new Set([first.terminalId, second.terminalId, third.terminalId]).size,
      ).toBe(3);
      expect(transport.create).toHaveBeenCalledTimes(3);
      expect(transport.listenOutput.mock.invocationCallOrder[0]).toBeLessThan(
        transport.resume.mock.invocationCallOrder[0],
      );
      await Promise.all(
        [first, second, third].map((terminal) =>
          registry.close(terminal.terminalId),
        ),
      );
    });

    it("tracks a command without any renderer and releases listeners on closure", async () => {
      const { registry, outputs, exits } = setup();
      const terminal = await registry.ensure("/workspace", "chat-a", jest.fn());
      registry.lifecycle.start(task(terminal.terminalId));
      outputs.get(terminal.terminalId)?.(
        commandSignal("sleep 40") + completionSignal(0),
      );
      expect(
        await registry.lifecycle.wait("task-a", { timeoutMs: 1 }),
      ).toMatchObject({
        completed: true,
        exitCode: 0,
      });
      await registry.close(terminal.terminalId);
      expect(outputs.size).toBe(0);
      expect(exits.size).toBe(0);
    });

    it("reports shell loss and creates a new shell for the next command", async () => {
      const { registry, exits } = setup();
      const terminal = await registry.ensure("/workspace", "chat-a", jest.fn());
      registry.lifecycle.start(task(terminal.terminalId));
      exits.get(terminal.terminalId)?.();
      expect(
        await registry.lifecycle.wait("task-a", { timeoutMs: 1 }),
      ).toMatchObject({
        terminalLost: true,
        success: false,
      });
      const next = await registry.ensure("/workspace", "chat-a", jest.fn());
      expect(next.terminalId).not.toBe(terminal.terminalId);
      await registry.close(next.terminalId);
    });

    it("cleans up a native terminal when listener setup fails", async () => {
      const { registry, transport, outputs } = setup();
      transport.listenExit.mockRejectedValueOnce(new Error("Listener failed"));
      await expect(
        registry.ensure("/workspace", "chat-a", jest.fn()),
      ).rejects.toThrow("Listener failed");
      expect(transport.close).toHaveBeenCalledWith("terminal-1");
      expect(outputs.size).toBe(0);
      expect(registry.owns("terminal-1")).toBe(false);
    });

    it("isolates shells across panel scopes sharing a workspace and chat", async () => {
      const { registry, outputs } = setup();
      const firstPanel = jest.fn();
      const secondPanel = jest.fn();
      const first = await registry.ensure(
        "/workspace",
        "chat-a",
        firstPanel,
        "panel-1",
      );
      const second = await registry.ensure(
        "/workspace",
        "chat-a",
        secondPanel,
        "panel-2",
      );
      expect(second.terminalId).not.toBe(first.terminalId);
      outputs.get(second.terminalId)?.("from second panel");
      expect(secondPanel).toHaveBeenCalledWith(second, "from second panel");
      expect(firstPanel).not.toHaveBeenCalled();
      await registry.close(second.terminalId);
      expect(registry.owns(first.terminalId)).toBe(true);
      await registry.close(first.terminalId);
    });

    it("releases registry state even when the backend close rejects", async () => {
      const { registry, outputs, exits, transport } = setup();
      const terminal = await registry.ensure("/workspace", "chat-a", jest.fn());
      registry.lifecycle.start(task(terminal.terminalId));
      transport.close.mockRejectedValueOnce(new Error("Close failed"));
      await expect(registry.close(terminal.terminalId)).rejects.toThrow(
        "Close failed",
      );
      expect(registry.owns(terminal.terminalId)).toBe(false);
      expect(outputs.size).toBe(0);
      expect(exits.size).toBe(0);
      expect(
        await registry.lifecycle.wait("task-a", { timeoutMs: 1 }),
      ).toMatchObject({ terminalLost: true, success: false });
      const next = await registry.ensure("/workspace", "chat-a", jest.fn());
      expect(next.terminalId).not.toBe(terminal.terminalId);
      await registry.close(next.terminalId);
    });
  });

  it("returns an explicit terminal-loss result rather than waiting forever", async () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start(task());
    lifecycle.terminalEnded("terminal-a", "Shell exited");
    expect(await lifecycle.wait("task-a", { timeoutMs: 1 })).toMatchObject({
      success: false,
      terminalLost: true,
      error: "Shell exited",
      timedOut: false,
    });
  });

  it("wakes on completion or cancellation without waiting out the polling window", async () => {
    const lifecycle = new CommandLifecycle();
    lifecycle.start(task());
    const controller = new AbortController();
    const cancelled = lifecycle.wait("task-a", {
      timeoutMs: 25000,
      signal: controller.signal,
    });
    controller.abort();
    expect(await cancelled).toMatchObject({ aborted: true, timedOut: false });
    expect(lifecycle.getTask("task-a")?.status).toBe("running");
    const completed = lifecycle.wait("task-a", { timeoutMs: 25000 });
    lifecycle.output(
      "terminal-a",
      commandSignal("sleep 40") + completionSignal(0),
    );
    expect(await completed).toMatchObject({ completed: true, exitCode: 0 });
  });
});
