/**
 * Covers the terminal-interrupt behavior of executeCommandConfirmation's
 * Tauri branch: once a command has actually been written to the PTY,
 * aborting must (a) send a real terminal interrupt (Ctrl+C) instead of
 * merely abandoning the JS-side wait, and (b) keep awaiting that same wait
 * so callers only settle once the command's own output reflects that it
 * actually finished (or the wait's own timeout elapses) rather than the
 * moment cancellation was requested.
 */

jest.mock("../src/library/tauri", () => ({
  __esModule: true,
  isTauri: jest.fn(() => true),
}));

import {
  commandLikelyRequiresInteractiveInput,
  executeCommandConfirmation,
  forwardAbortSignal,
} from "../src/containers/chat/useChatConversationController";

describe("executeCommandConfirmation (Tauri terminal interrupt)", () => {
  it("interrupts the running command on abort and only settles once the wait itself resolves", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 5,
      taskId: "task-1",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));

    let resolveWait: ((value: unknown) => void) | undefined;
    const waitForCommandOutput = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveWait = resolve;
        }),
    );

    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    const abortController = new AbortController();

    let settled = false;
    let settledError: unknown;
    const resultPromise = executeCommandConfirmation({
      confirmation: { command: "sleep 100", toolArgs: {} },
      terminalRef,
      abortSignal: abortController.signal,
    }).catch((error) => {
      settled = true;
      settledError = error;
      throw error;
    });
    // Swallow the eventual rejection so it doesn't surface as an unhandled
    // rejection before the assertions below get a chance to await it.
    resultPromise.catch(() => undefined);

    // Let the microtask queue drain so executeInTerminal and the initial
    // waitForCommandOutput call are reached.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(executeInTerminal).toHaveBeenCalledWith(
      "sleep 100",
      expect.objectContaining({ signal: abortController.signal }),
    );
    expect(waitForCommandOutput).toHaveBeenCalledWith(
      expect.objectContaining({ sinceChunkId: 5, taskId: "task-1" }),
    );

    abortController.abort();
    await Promise.resolve();
    await Promise.resolve();

    // The abort must trigger a real interrupt of the still-running command...
    expect(interruptCommand).toHaveBeenCalledWith("task-1");
    // ...but must not itself settle the call — the guard this feeds should
    // stay up until the command's own wait resolves.
    expect(settled).toBe(false);

    resolveWait?.({
      success: true,
      output: "",
      chunkCount: 0,
      timedOut: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    await expect(resultPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(settled).toBe(true);
    expect((settledError as Error)?.name).toBe("AbortError");
  });

  it("abandons the wait immediately when aborted before the command has been sent (nothing to interrupt yet)", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 5,
      taskId: "task-2",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));

    const abortController = new AbortController();
    abortController.abort();

    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput: jest.fn(),
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    await expect(
      executeCommandConfirmation({
        confirmation: { command: "echo never-runs", toolArgs: {} },
        terminalRef,
        abortSignal: abortController.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    // Nothing was launched yet, so there's no running command to interrupt.
    expect(executeInTerminal).not.toHaveBeenCalled();
    expect(interruptCommand).not.toHaveBeenCalled();
  });

  it("interrupts when abort occurs after the PTY write but before launch metadata resolves", async () => {
    let resolveLaunch: ((value: unknown) => void) | undefined;
    const executeInTerminal = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveLaunch = resolve;
        }),
    );
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest.fn(async () => ({
      success: true,
      output: "",
      chunkCount: 0,
      timedOut: false,
    }));
    const originalBridge = {
      isTerminalReady: () => true,
      executeInTerminal,
      waitForCommandOutput,
      interruptCommand,
      getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
    };
    const terminalRef = {
      current: originalBridge,
    };
    const replacementInterrupt = jest.fn(async () => ({ success: true }));
    const replacementBridge = {
      ...originalBridge,
      interruptCommand: replacementInterrupt,
    };
    const abortController = new AbortController();

    const resultPromise = executeCommandConfirmation({
      confirmation: { command: "sleep 100", toolArgs: {} },
      terminalRef,
      abortSignal: abortController.signal,
    });
    resultPromise.catch(() => undefined);

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(executeInTerminal).toHaveBeenCalledWith(
      "sleep 100",
      expect.objectContaining({ signal: abortController.signal }),
    );

    terminalRef.current = replacementBridge;
    abortController.abort();
    resolveLaunch?.({
      success: true,
      commandMarkerId: 9,
      taskId: "task-launch-race",
    });

    await expect(resultPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(interruptCommand).toHaveBeenCalledTimes(1);
    expect(interruptCommand).toHaveBeenCalledWith("task-launch-race");
    expect(replacementInterrupt).not.toHaveBeenCalled();
    expect(waitForCommandOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        sinceChunkId: 9,
        taskId: "task-launch-race",
      }),
    );
  });

  describe("forwardAbortSignal", () => {
    it("synchronously aborts the child when the parent is already aborted", () => {
      const parent = new AbortController();
      parent.abort();
      const child = new AbortController();

      const removeListener = forwardAbortSignal(parent.signal, child);

      expect(child.signal.aborted).toBe(true);
      removeListener();
    });
  });

  it("passes cancellation into a queued launch so it can stop before writing", async () => {
    let releaseQueuedLaunch: (() => void) | undefined;
    const queuedLaunchBarrier = new Promise<void>((resolve) => {
      releaseQueuedLaunch = resolve;
    });
    const executeInTerminal = jest.fn(
      async (_command: string, options?: { signal?: AbortSignal }) => {
        await queuedLaunchBarrier;
        if (options?.signal?.aborted) {
          return { success: false, error: "Terminal command launch was cancelled" };
        }
        return {
          success: true,
          commandMarkerId: 10,
          taskId: "task-should-not-launch",
        };
      },
    );
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest.fn();
    const abortController = new AbortController();
    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    const resultPromise = executeCommandConfirmation({
      confirmation: { command: "echo must-not-run", toolArgs: {} },
      terminalRef,
      abortSignal: abortController.signal,
    });
    resultPromise.catch(() => undefined);

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    abortController.abort();
    releaseQueuedLaunch?.();

    await expect(resultPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(executeInTerminal).toHaveBeenCalledWith(
      "echo must-not-run",
      expect.objectContaining({ signal: abortController.signal }),
    );
    expect(interruptCommand).not.toHaveBeenCalled();
    expect(waitForCommandOutput).not.toHaveBeenCalled();
  });

  it("interrupts a timed-out task and keeps waiting for actual completion", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 12,
      taskId: "task-timeout",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest
      .fn()
      .mockResolvedValueOnce({
        success: true,
        output: "still running",
        chunkCount: 1,
        completed: false,
        timedOut: true,
      })
      .mockResolvedValueOnce({
        success: true,
        output: "interrupted",
        chunkCount: 2,
        completed: true,
        timedOut: false,
      });
    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    const result = await executeCommandConfirmation({
      confirmation: { command: "sleep 100", toolArgs: { timeout: 1 } },
      terminalRef,
      abortSignal: new AbortController().signal,
    });

    expect(interruptCommand).toHaveBeenCalledWith("task-timeout");
    expect(waitForCommandOutput).toHaveBeenCalledTimes(2);
    expect(result.result).toMatchObject({
      taskId: "task-timeout",
      completed: true,
      timedOut: false,
    });
  });

  it("fails when ownership is lost during the post-interrupt grace wait", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 14,
      taskId: "task-grace-superseded",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest
      .fn()
      .mockResolvedValueOnce({
        success: true,
        output: "still running",
        chunkCount: 1,
        completed: false,
        timedOut: true,
      })
      .mockResolvedValueOnce({
        success: true,
        output: "manual command output",
        chunkCount: 2,
        completed: false,
        timedOut: false,
        superseded: true,
      });
    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    await expect(
      executeCommandConfirmation({
        confirmation: { command: "sleep 100", toolArgs: { timeout: 1 } },
        terminalRef,
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toThrow("lost terminal ownership");

    expect(interruptCommand).toHaveBeenCalledWith("task-grace-superseded");
    expect(waitForCommandOutput).toHaveBeenCalledTimes(2);
  });

  it("fails after the bounded post-interrupt wait when completion never arrives", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 15,
      taskId: "task-stuck",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const timedOutResult = {
      success: true,
      output: "still running",
      chunkCount: 1,
      completed: false,
      timedOut: true,
    };
    const waitForCommandOutput = jest.fn(async () => timedOutResult);
    const markCommandTaskFailed = jest.fn();
    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        markCommandTaskFailed,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    await expect(
      executeCommandConfirmation({
        confirmation: { command: "trap '' INT; sleep 100", toolArgs: { timeout: 1 } },
        terminalRef,
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toThrow("did not finish after interruption");

    expect(interruptCommand).toHaveBeenCalledTimes(1);
    expect(waitForCommandOutput).toHaveBeenCalledTimes(2);
    expect(markCommandTaskFailed).toHaveBeenCalledWith(
      "task-stuck",
      "Command did not finish after interruption",
    );
  });

  it("fails without interrupting when terminal ownership was superseded", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 18,
      taskId: "task-superseded",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest.fn(async () => ({
      success: true,
      output: "partial output",
      chunkCount: 1,
      completed: false,
      timedOut: false,
      superseded: true,
    }));
    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    await expect(
      executeCommandConfirmation({
        confirmation: { command: "sleep 100", toolArgs: {} },
        terminalRef,
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toThrow("lost terminal ownership");

    expect(interruptCommand).not.toHaveBeenCalled();
  });

  it("keeps listening to a login-style command through repeated timeouts instead of interrupting it", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 20,
      taskId: "task-login",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest
      .fn()
      .mockResolvedValueOnce({
        success: true,
        output: "Logging in... open the browser to finish",
        chunkCount: 1,
        completed: false,
        timedOut: true,
      })
      .mockResolvedValueOnce({
        success: true,
        output: "Logging in... waiting for browser",
        chunkCount: 1,
        completed: false,
        timedOut: true,
      })
      .mockResolvedValueOnce({
        success: true,
        output: "Logged in as user@example.com",
        chunkCount: 2,
        completed: true,
        timedOut: false,
      });
    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    const result = await executeCommandConfirmation({
      confirmation: { command: "heroku login", toolArgs: {} },
      terminalRef,
      abortSignal: new AbortController().signal,
    });

    // Two timeouts were re-listened to (not treated as failure/interrupted)
    // before the third call reported completion.
    expect(waitForCommandOutput).toHaveBeenCalledTimes(3);
    expect(interruptCommand).not.toHaveBeenCalled();
    expect(result.result).toMatchObject({
      taskId: "task-login",
      completed: true,
      timedOut: false,
    });
  });

  it("stops listening to a login-style command and interrupts it once the user cancels", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 22,
      taskId: "task-login-cancelled",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));

    let waitCallCount = 0;
    let resolveSecondWait: ((value: unknown) => void) | undefined;
    const abortController = new AbortController();
    const waitForCommandOutput = jest.fn(() => {
      waitCallCount += 1;
      if (waitCallCount === 1) {
        return Promise.resolve({
          success: true,
          output: "Logging in...",
          chunkCount: 1,
          completed: false,
          timedOut: true,
        });
      }
      if (waitCallCount === 2) {
        // Represents the loop re-listening; only resolves once the
        // abort/interrupt has been observed below, breaking the loop.
        return new Promise((resolve) => {
          resolveSecondWait = resolve;
        });
      }
      // The post-interrupt grace wait (triggered once the loop exits after
      // cancellation) never sees completion either, so the command is
      // reported as failed rather than left hanging forever.
      return Promise.resolve({
        success: true,
        output: "",
        chunkCount: 0,
        completed: false,
        timedOut: true,
      });
    });

    const terminalRef = {
      current: {
        isTerminalReady: () => true,
        executeInTerminal,
        waitForCommandOutput,
        interruptCommand,
        getOutput: jest.fn(() => ({ output: "", chunkCount: 0 })),
      },
    };

    const resultPromise = executeCommandConfirmation({
      confirmation: { command: "gh auth login", toolArgs: {} },
      terminalRef,
      abortSignal: abortController.signal,
    });
    resultPromise.catch(() => undefined);

    // Let the first wait cycle (timeout, no completion) resolve and the loop
    // re-enter waitForCommandOutput a second time.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(waitForCommandOutput).toHaveBeenCalledTimes(2);
    expect(interruptCommand).not.toHaveBeenCalled();

    abortController.abort();
    await Promise.resolve();
    await Promise.resolve();

    // The explicit cancel is the only thing allowed to interrupt a
    // login-style command.
    expect(interruptCommand).toHaveBeenCalledWith("task-login-cancelled");

    resolveSecondWait?.({
      success: true,
      output: "",
      chunkCount: 0,
      completed: false,
      timedOut: true,
    });

    await expect(resultPromise).rejects.toThrow(
      "did not finish after interruption",
    );
  });
});

describe("commandLikelyRequiresInteractiveInput", () => {
  it.each([
    "heroku login",
    "gh auth login",
    "az login",
    "npm login",
    "docker login",
    "gcloud auth login",
    "aws sso login",
    "sudo heroku login",
    "FOO=bar gh auth login",
    "heroku login && echo done",
    "aws --profile work sso login",
    "aws --profile=work sso login",
    "aws --profile work --region us-east-1 sso login",
    "gh --hostname github.com auth login",
    "docker --debug login",
    "gcloud --verbosity=debug auth login",
    "aws --profile work --debug sso login",
  ])("detects %s as an interactive login command", (command) => {
    expect(commandLikelyRequiresInteractiveInput(command)).toBe(true);
  });

  it.each([
    "curl https://host/auth",
    "sleep 100 # login",
    "docker auth",
    "echo signing-in soon",
    "ls -la",
    "npm run build",
    undefined,
    "",
  ])(
    "does not treat %s as an interactive login command",
    (command) => {
      expect(commandLikelyRequiresInteractiveInput(command)).toBe(false);
    },
  );
});
