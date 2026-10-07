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
  executeCommandConfirmation,
  forwardAbortSignal,
  outputLikelyIndicatesInteractiveLoginPrompt,
} from "../src/containers/chat/useChatConversationController";
import type { ExecuteInTerminalResult, WaitForCommandOutputResult } from "../src/terminal/bridge";

describe("executeCommandConfirmation (Tauri terminal interrupt)", () => {
  it("interrupts the running command on abort and only settles once the wait itself resolves", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 5,
      taskId: "task-1",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));

    let resolveWait: ((value: WaitForCommandOutputResult) => void) | undefined;
    const waitForCommandOutput = jest.fn(
      () =>
        new Promise<WaitForCommandOutputResult>((resolve) => {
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
      completed: true,
      exitCode: 130,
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
    let resolveLaunch: ((value: ExecuteInTerminalResult) => void) | undefined;
    const executeInTerminal = jest.fn(
      () =>
        new Promise<ExecuteInTerminalResult>((resolve) => {
          resolveLaunch = resolve;
        }),
    );
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest.fn<Promise<WaitForCommandOutputResult>, []>(async () => ({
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

  it("keeps polling an ordinary command after a wait window without interrupting it", async () => {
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

    expect(interruptCommand).not.toHaveBeenCalled();
    expect(waitForCommandOutput).toHaveBeenCalledTimes(2);
    expect(result.result).toMatchObject({
      taskId: "task-timeout",
      completed: true,
      timedOut: false,
    });
  });

  it("treats an early abort signal return (aborted: true) the same as a timeout: interrupts and waits for real completion", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 13,
      taskId: "task-signal-abort",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest
      .fn()
      .mockResolvedValueOnce({
        // Simulates waitForCommandOutput itself reacting to the abort
        // signal and returning early, well before timeoutMs elapses.
        success: true,
        output: "still running",
        chunkCount: 1,
        completed: false,
        timedOut: false,
        aborted: true,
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

    const abortController = new AbortController();

    const result = await executeCommandConfirmation({
      confirmation: { command: "sleep 100", toolArgs: {} },
      terminalRef,
      abortSignal: abortController.signal,
    });

    expect(interruptCommand).toHaveBeenCalledWith("task-signal-abort");
    expect(waitForCommandOutput).toHaveBeenCalledTimes(2);
    expect(waitForCommandOutput).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ signal: abortController.signal }),
    );
    // The post-interrupt grace wait deliberately omits `signal` so it always
    // runs its full bounded window rather than being raced away again.
    expect(waitForCommandOutput).toHaveBeenNthCalledWith(
      2,
      expect.not.objectContaining({ signal: expect.anything() }),
    );
    expect(result.result).toMatchObject({
      taskId: "task-signal-abort",
      completed: true,
      timedOut: false,
    });
  });

  it("fails when ownership is lost during a subsequent wait window", async () => {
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

    expect(interruptCommand).not.toHaveBeenCalled();
    expect(waitForCommandOutput).toHaveBeenCalledTimes(2);
  });

  it("leaves a cancelled task reserved when completion never arrives", async () => {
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
    const waitForCommandOutput = jest.fn<Promise<WaitForCommandOutputResult>, []>(async () => ({
      ...timedOutResult,
      aborted: true,
      timedOut: false,
    })).mockResolvedValueOnce({
      ...timedOutResult,
      aborted: true,
      timedOut: false,
    }).mockResolvedValueOnce(timedOutResult);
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
    expect(markCommandTaskFailed).not.toHaveBeenCalled();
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

  it("keeps listening to a command showing an interactive login prompt through repeated timeouts instead of interrupting it", async () => {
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

  it("stops listening to a command showing an interactive login prompt and interrupts it once the user cancels", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 22,
      taskId: "task-login-cancelled",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));

    let waitCallCount = 0;
    let resolveSecondWait: ((value: WaitForCommandOutputResult) => void) | undefined;
    const abortController = new AbortController();
    const waitForCommandOutput = jest.fn(() => {
      waitCallCount += 1;
      if (waitCallCount === 1) {
        return Promise.resolve({
          success: true,
          output: "Opening browser to finish sign in...",
          chunkCount: 1,
          completed: false,
          timedOut: true,
        });
      }
      if (waitCallCount === 2) {
        // Represents the loop re-listening; only resolves once the
        // abort/interrupt has been observed below, breaking the loop.
        return new Promise<WaitForCommandOutputResult>((resolve) => {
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

  it("keeps polling a silent command through multiple observation windows", async () => {
    const executeInTerminal = jest.fn(async () => ({
      success: true,
      commandMarkerId: 23,
      taskId: "task-grep-login",
    }));
    const interruptCommand = jest.fn(async () => ({ success: true }));
    const waitForCommandOutput = jest
      .fn()
      .mockResolvedValueOnce({
        success: true,
        output: "",
        chunkCount: 0,
        completed: false,
        timedOut: true,
      })
      .mockResolvedValueOnce({
        success: true,
        output: "",
        chunkCount: 0,
        completed: false,
        timedOut: true,
      })
      .mockResolvedValueOnce({
        success: true,
        output: "finished",
        chunkCount: 1,
        completed: true,
        timedOut: false,
        exitCode: 0,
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
      confirmation: { command: "sleep 100", toolArgs: {} },
      terminalRef,
      chatSessionId: "chat-a",
      abortSignal: new AbortController().signal,
    });
    expect(waitForCommandOutput).toHaveBeenCalledTimes(3);
    expect(interruptCommand).not.toHaveBeenCalled();
    expect(executeInTerminal).toHaveBeenCalledWith(
      "sleep 100",
      expect.objectContaining({ chatSessionId: "chat-a" }),
    );
    expect(result.result).toMatchObject({ completed: true, exitCode: 0 });
  });
});

describe("outputLikelyIndicatesInteractiveLoginPrompt", () => {
  it.each([
    "Please visit the following URL to authenticate:\nhttps://example.com/device",
    "! First copy your one-time code: ABCD-1234\nPress Enter to open github.com in your browser...",
    "To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ABC-123 to authenticate.",
    "Attempting to automatically open the SSO authorization page in your default browser.\nThen enter the code:\n\nABCD-1234",
    "Go to the following link in your browser:\n\n    https://accounts.google.com/o/oauth2/auth\n\nEnter authorization code:",
    "Waiting for you to authorize this device...",
    "Opening browser to https://example.com/login",
    "Please sign in with your browser to continue.",
  ])("treats %s as an interactive login prompt", (output) => {
    expect(outputLikelyIndicatesInteractiveLoginPrompt(output)).toBe(true);
  });

  it.each([
    // Real commands that merely happen to have "login"/"auth" appear as a
    // plain argument, URL, or comment - none of these ever print a real
    // login-flow prompt, so the timeout must still apply normally.
    "",
    undefined,
    "Binary file /dev/zero matches",
    "total 0\ndrwxr-xr-x  2 user  staff   64 Jan  1 00:00 login",
    "curl: (7) Failed to connect to host/auth port 443",
    "Compiling... done.\nBuild succeeded.",
    "npm run build\n> tsc && webpack",
    "Logging in...",
    // A "code" noun alone, with no surrounding prompt/action language, is
    // not sufficient evidence - e.g. a log line that merely mentions one.
    "Verification code stored in cache for later use.",
    "This build includes device code support for the new SDK.",
    // A local dev/docs server that opens a browser tab as a convenience is
    // not an interactive login prompt - it keeps running normally afterward,
    // so matching this standalone would wrongly keep the retry loop engaged
    // forever on an otherwise healthy long-running server.
    "Compiled successfully!\n\nYou can now view app in the browser.\n\n  Local:            http://localhost:3000\n\nOpening the default browser at http://localhost:3000 ...",
    // Likewise, a docs/dev server that prints "visit the following URL" with
    // no auth wording nearby keeps running normally afterward - matching it
    // standalone would wrongly keep the retry loop engaged forever.
    "Serving documentation on http://localhost:8080\nVisit the following URL in your browser to view the docs.",
    // A generic "press Enter to continue" prompt (e.g. an installer pause)
    // isn't auth-specific either - it must not match on "continue" alone,
    // only on actual open/log-in/sign-in wording.
    "Installer paused. Press Enter to continue installation.",
  ])("does not treat %s as an interactive login prompt", (output) => {
    expect(outputLikelyIndicatesInteractiveLoginPrompt(output)).toBe(false);
  });

  it("does not treat a stalled command's own echoed comment as an interactive login prompt", () => {
    // Because the terminal echoes back what was typed, `output` for a
    // stalled, unrelated command includes the command text itself. A
    // trailing comment that happens to mention a login-flow noun (e.g.
    // "# device-code") must not be misread as the command having actually
    // printed a login prompt - the command is passed so its echoed line
    // can be excluded from classification.
    const command = "sleep 100 # device-code";
    const output = `$ ${command}`;
    expect(outputLikelyIndicatesInteractiveLoginPrompt(output, command)).toBe(
      false,
    );
  });

  it("still ignores an unrelated stalled command's own echoed line even without a command hint", () => {
    // Without the command text to strip against, "device-code" appearing
    // bare (no action verb, no colon+value) still doesn't match on its own
    // - the tightened noun patterns require actual prompt context.
    const output = "$ sleep 100 # device-code";
    expect(outputLikelyIndicatesInteractiveLoginPrompt(output)).toBe(false);
  });

  it("still detects a genuine login prompt once the echoed command line is excluded", () => {
    const command = "gh auth login";
    const output = [
      `$ ${command}`,
      "! First copy your one-time code: ABCD-1234",
      "Press Enter to open github.com in your browser...",
    ].join("\n");
    expect(outputLikelyIndicatesInteractiveLoginPrompt(output, command)).toBe(
      true,
    );
  });
});
