/**
 * @jest-environment jsdom
 */

import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";

const mockFns = {
  invoke: jest.fn(),
  listen: jest.fn(),
  isAbsolute: jest.fn(),
  exists: jest.fn(),
  fit: jest.fn(),
};

const terminalInstances: any[] = [];
const terminalOutputListeners = new Map<
  string,
  (event: { payload: string }) => void
>();

jest.mock("@xterm/xterm", () => ({
  Terminal: jest.fn().mockImplementation(() => {
    const instance = {
      options: {},
      loadAddon: jest.fn(),
      open: jest.fn(),
      write: jest.fn(),
      writeln: jest.fn(),
      clear: jest.fn(),
      refresh: jest.fn(),
      dispose: jest.fn(),
      rows: 24,
      cols: 80,
      onData: jest.fn(() => ({
        dispose: jest.fn(),
      })),
    };
    terminalInstances.push(instance);
    return instance;
  }),
}));

jest.mock("../src/terminal/Xterm.css", () => ({}), { virtual: true });
jest.mock("../src/terminal/TerminalPanel.css", () => ({}), { virtual: true });
jest.mock("../src/terminal/TerminalSecurity.css", () => ({}), { virtual: true });

jest.mock("@xterm/addon-fit", () => ({
  FitAddon: jest.fn().mockImplementation(() => ({
    activate: jest.fn(),
    dispose: jest.fn(),
    fit: mockFns.fit,
  })),
}));

jest.mock("@xterm/addon-web-links", () => ({
  WebLinksAddon: jest.fn().mockImplementation(() => ({
    activate: jest.fn(),
    dispose: jest.fn(),
  })),
}));

jest.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockFns.invoke(...args),
}));

jest.mock("@tauri-apps/api/event", () => ({
  listen: (...args: unknown[]) => mockFns.listen(...args),
}));

jest.mock("@tauri-apps/api/path", () => ({
  isAbsolute: (...args: unknown[]) => mockFns.isAbsolute(...args),
}));

jest.mock("../src/contexts/ObservabilityContext", () => ({
  useObservability: () => ({ logs: [] }),
}));

jest.mock("../src/contexts/ThemeContext", () => ({
  useTheme: () => ({ mode: "dark" }),
}));

jest.mock("../src/library/tauri", () => ({
  isTauri: () => true,
  fileSystem: {
    exists: (...args: unknown[]) => mockFns.exists(...args),
  },
}));

jest.mock("../src/components/icons", () => ({
  Folder: "span",
  Warning: "span",
  Zap: "span",
  Edit: "span",
  Refresh: "span",
  Close: "span",
  Minimize: "span",
  PlusCircle: "span",
}));

const cssVars: Record<string, string> = {
  "--app-chat-terminal-font-size-base": "10",
  "--app-mono-font-family": "Menlo",
};

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: (name: string) => cssVars[name] || "",
  }),
});

Object.defineProperty(window, "requestAnimationFrame", {
  value: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
});

class MockMutationObserver {
  observe() {}
  disconnect() {}
}

Object.defineProperty(window, "MutationObserver", {
  value: MockMutationObserver,
});

import TerminalPanel from "../src/terminal/TerminalPanel";
import type { TerminalBridgeHandle, ExecuteInTerminalResult } from "../src/terminal/bridge";

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("TerminalPanel workspace changes", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    terminalInstances.length = 0;
    mockFns.invoke.mockReset();
    mockFns.listen.mockReset();
    mockFns.isAbsolute.mockReset();
    mockFns.exists.mockReset();
    mockFns.fit.mockReset();
    terminalOutputListeners.clear();

    localStorage.clear();
    sessionStorage.clear();
    sessionStorage.setItem("tauriDirectoryPath", "/workspace/one");
    localStorage.setItem("terminalSecurityWarningDismissed", "true");

    mockFns.isAbsolute.mockResolvedValue(true);
    mockFns.exists.mockResolvedValue(true);
    mockFns.listen.mockImplementation(
      (eventName: string, callback: (event: { payload: string }) => void) => {
        terminalOutputListeners.set(eventName, callback);
        return Promise.resolve(jest.fn());
      },
    );

    mockFns.invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "create_terminal") {
        return Promise.resolve(`terminal:${String(args?.workingDir)}`);
      }
      if (command === "close_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "resize_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "pause_terminal_output") {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      if (command === "write_to_terminal") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("uses session-owned shells and tracks completion after selecting another terminal", async () => {
    let terminalCounter = 0;
    mockFns.invoke.mockImplementation((command: string) =>
      Promise.resolve(
        command === "create_terminal" ? `owned-test-${++terminalCounter}` : 0,
      ),
    );
    const listeners = new Map<
      string,
      Set<(event: { payload: string }) => void>
    >();
    mockFns.listen.mockImplementation(
      (name: string, callback: (event: { payload: string }) => void) => {
        const callbacks = listeners.get(name) ?? new Set();
        callbacks.add(callback);
        listeners.set(name, callbacks);
        return Promise.resolve(() => callbacks.delete(callback));
      },
    );
    const bridgeRef = React.createRef<TerminalBridgeHandle>();
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          ref: bridgeRef,
          isOpen: true,
          instanceId: "owned-wiring",
        }),
      );
    });
    await flushPromises();
    let launch: ExecuteInTerminalResult = { success: false };
    await act(async () => {
      launch = await bridgeRef.current!.executeInTerminal("sleep 40", {
        chatSessionId: "chat-a",
      });
    });
    await flushPromises();
    expect(launch.success).toBe(true);
    expect(mockFns.invoke).toHaveBeenCalledWith("create_terminal", {
      workingDir: "/workspace/one",
      startPaused: true,
    });
    const task = bridgeRef.current!.getCommandTaskStatus!(launch.taskId!);
    expect(task).toMatchObject({
      chatSessionId: "chat-a",
      workspaceRoot: "/workspace/one",
      terminalId: "owned-test-2",
      status: "running",
    });
    expect(terminalCounter).toBe(2);

    await act(async () => {
      container.querySelector<HTMLElement>("[role=tab]")!.click();
    });
    await flushPromises();
    expect(mockFns.invoke).not.toHaveBeenCalledWith("pause_terminal_output", {
      terminalId: "owned-test-2",
    });
    await act(async () => {
      for (const listener of listeners.get("terminal-output-owned-test-2") ??
        []) {
        listener({ payload: "\x1b]633;E;sleep\\x2040\x07\x1b]633;D;0\x07" });
      }
    });
    expect(
      await bridgeRef.current!.waitForCommandOutput({
        taskId: launch.taskId,
        sinceChunkId: launch.commandMarkerId!,
        timeoutMs: 1,
      }),
    ).toMatchObject({ completed: true, exitCode: 0 });

    let secondLaunch: ExecuteInTerminalResult = { success: false };
    await act(async () => {
      secondLaunch = await bridgeRef.current!.executeInTerminal("sleep 40", {
        chatSessionId: "chat-b",
      });
    });
    await flushPromises();
    expect(
      bridgeRef.current!.getCommandTaskStatus!(secondLaunch.taskId!)
        ?.terminalId,
    ).toBe("owned-test-3");
    expect(terminalCounter).toBe(3);
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>("[aria-label=\"Close Chat chat-b\"]")!
        .click();
    });
    await flushPromises();
    expect(
      await bridgeRef.current!.waitForCommandOutput({
        taskId: secondLaunch.taskId,
        sinceChunkId: secondLaunch.commandMarkerId!,
        timeoutMs: 1,
      }),
    ).toMatchObject({ terminalLost: true, success: false });
  });

  it("creates a fresh terminal session for the new workspace when the folder changes while open", async () => {
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });

    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("create_terminal", {
      workingDir: "/workspace/one",
    });

    sessionStorage.setItem("tauriDirectoryPath", "/workspace/two");

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/two" },
        }),
      );
    });

    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("close_terminal", {
      terminalId: "terminal:/workspace/one",
    });
    expect(mockFns.invoke).toHaveBeenCalledWith("create_terminal", {
      workingDir: "/workspace/two",
    });
    // At least 2 xterm instances: one for /workspace/one, one for /workspace/two.
    // The reconnection path may create an extra frontend-only instance.
    expect(terminalInstances.length).toBeGreaterThanOrEqual(2);
  });

  it("reuses the terminal session when toggled closed then reopened", async () => {
    // First open
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    const createCallsAfterFirstOpen = mockFns.invoke.mock.calls.filter(
      (c: unknown[]) => c[0] === "create_terminal",
    ).length;
    expect(createCallsAfterFirstOpen).toBe(1);
    expect(terminalInstances).toHaveLength(1);
    const firstTerminalInstance = terminalInstances[0];

    // Close (isOpen = false)
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: false,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    // Re-open (isOpen = true again)
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    // Keep-mounted behavior should reuse the same xterm/session.
    expect(terminalInstances).toHaveLength(1);
    expect(terminalInstances[0]).toBe(firstTerminalInstance);

    const createCallsAfterReopen = mockFns.invoke.mock.calls.filter(
      (c: unknown[]) => c[0] === "create_terminal",
    ).length;
    expect(createCallsAfterReopen).toBe(1);
  });

  it("does not leak output from another tab while the active tab is still initializing", async () => {
    const terminalRef = React.createRef<any>();
    let createTerminalCount = 0;
    let resolveSecondTerminal: (value: string) => void = () => {};
    const secondTerminalPromise = new Promise<string>((resolve) => {
      resolveSecondTerminal = resolve;
    });

    mockFns.invoke.mockImplementation((command: string) => {
      if (command === "create_terminal") {
        createTerminalCount += 1;
        if (createTerminalCount === 1) {
          return Promise.resolve("terminal-1");
        }
        return secondTerminalPromise;
      }
      if (command === "close_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "resize_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "pause_terminal_output") {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      if (command === "write_to_terminal") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          ref: terminalRef,
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    act(() => {
      terminalOutputListeners.get("terminal-output-terminal-1")?.({
        payload: "tab one output\r\n",
      });
    });

    expect(terminalRef.current.getOutput()).toMatchObject({
      output: "tab one output",
      chunkCount: 1,
    });

    const newTabButton = container.querySelector(
      '[aria-label="New terminal tab"]',
    );
    expect(newTabButton).not.toBeNull();

    await act(async () => {
      newTabButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    act(() => {
      terminalOutputListeners.get("terminal-output-terminal-1")?.({
        payload: "late tab one output\r\n",
      });
    });

    expect(terminalRef.current.getOutput()).toMatchObject({
      output: "",
      chunkCount: 0,
    });

    resolveSecondTerminal("terminal-2");
    await flushPromises();
  });

  it("reconnects a tab without duplicating a pending terminal initialization", async () => {
    let resolveFirstTerminal: (value: string) => void = () => {};
    const firstTerminalPromise = new Promise<string>((resolve) => {
      resolveFirstTerminal = resolve;
    });
    let createTerminalCount = 0;

    mockFns.invoke.mockImplementation((command: string) => {
      if (command === "create_terminal") {
        createTerminalCount += 1;
        return createTerminalCount === 1
          ? firstTerminalPromise
          : Promise.resolve("terminal-2");
      }
      if (command === "close_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "resize_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "pause_terminal_output") {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      if (command === "write_to_terminal") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });

    const pendingFirstTerminal = terminalInstances[0];
    const newTabButton = container.querySelector(
      '[aria-label="New terminal tab"]',
    );
    expect(newTabButton).not.toBeNull();

    await act(async () => {
      newTabButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    const firstTab = container.querySelector('[role="tab"]');
    expect(firstTab).not.toBeNull();

    await act(async () => {
      firstTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    resolveFirstTerminal("terminal-1");
    await flushPromises();
    await flushPromises();

    const createTerminalCalls = mockFns.invoke.mock.calls.filter(
      (call: unknown[]) => call[0] === "create_terminal",
    );
    expect(createTerminalCalls).toHaveLength(2);
    expect(mockFns.invoke).toHaveBeenCalledWith("pause_terminal_output", {
      terminalId: "terminal-1",
    });
    expect(mockFns.invoke).toHaveBeenCalledWith("resume_terminal_output", {
      terminalId: "terminal-1",
    });
    expect(pendingFirstTerminal.dispose).toHaveBeenCalled();
    expect(pendingFirstTerminal.onData).not.toHaveBeenCalled();
    expect(terminalInstances[terminalInstances.length - 1].onData).toHaveBeenCalled();
  });

  it("restores a tab's captured terminal output when switching back to it", async () => {
    let createTerminalCount = 0;

    mockFns.invoke.mockImplementation((command: string) => {
      if (command === "create_terminal") {
        createTerminalCount += 1;
        return Promise.resolve(`terminal-${createTerminalCount}`);
      }
      if (command === "close_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "resize_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "pause_terminal_output") {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      if (command === "write_to_terminal") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    act(() => {
      terminalOutputListeners.get("terminal-output-terminal-1")?.({
        payload: "tab one scrollback\r\n",
      });
    });

    const newTabButton = container.querySelector(
      '[aria-label="New terminal tab"]',
    );
    expect(newTabButton).not.toBeNull();

    await act(async () => {
      newTabButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    act(() => {
      const tabTwoListener = terminalOutputListeners.get(
        "terminal-output-terminal-2",
      );
      for (let index = 0; index < 1201; index += 1) {
        tabTwoListener?.({ payload: `tab two noisy output ${index}\r\n` });
      }
    });

    const firstTab = container.querySelector('[role="tab"]');
    expect(firstTab).not.toBeNull();

    await act(async () => {
      firstTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    const restoredTerminal = terminalInstances[terminalInstances.length - 1];
    expect(restoredTerminal.write).toHaveBeenCalledWith(
      "tab one scrollback\r\n",
    );
    expect(mockFns.invoke).not.toHaveBeenCalledWith("write_to_terminal", {
      terminalId: "terminal-1",
      data: "\f",
    });
  });

  it("keeps the latest workspace path when switch events race", async () => {
    let resolveDelayedAbsolute: (value: boolean) => void = () => {};
    const delayedAbsoluteCheck = new Promise<boolean>((resolve) => {
      resolveDelayedAbsolute = resolve;
    });

    mockFns.isAbsolute.mockImplementation((path: string) => {
      if (path === "/workspace/two") {
        return delayedAbsoluteCheck;
      }

      return Promise.resolve(true);
    });
    mockFns.exists.mockResolvedValue(true);

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/two" },
        }),
      );

      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/three" },
        }),
      );
    });

    await flushPromises();

    // Resolve the stale async validation after the latest path already won.
    resolveDelayedAbsolute(true);
    await flushPromises();

    const createTerminalCalls = mockFns.invoke.mock.calls.filter(
      (call: unknown[]) => call[0] === "create_terminal",
    );
    const workingDirs = createTerminalCalls.map(
      (call: unknown[]) =>
        (call[1] as { workingDir?: string } | undefined)?.workingDir,
    );

    expect(workingDirs).toContain("/workspace/three");
    expect(workingDirs).not.toContain("/workspace/two");
    expect(workingDirs[workingDirs.length - 1]).toBe("/workspace/three");
  });

  it("does not delete a replacement session when workspace cleanup resolves late", async () => {
    let createTerminalCount = 0;
    let resolveFirstClose: () => void = () => {};
    const delayedFirstClose = new Promise<void>((resolve) => {
      resolveFirstClose = resolve;
    });
    let closeTerminalCount = 0;

    mockFns.invoke.mockImplementation((command: string) => {
      if (command === "create_terminal") {
        createTerminalCount += 1;
        return Promise.resolve(`terminal-${createTerminalCount}`);
      }
      if (command === "close_terminal") {
        closeTerminalCount += 1;
        return closeTerminalCount === 1
          ? delayedFirstClose
          : Promise.resolve(undefined);
      }
      if (command === "resize_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "pause_terminal_output") {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      if (command === "write_to_terminal") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/two" },
        }),
      );
    });
    await flushPromises();

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/one" },
        }),
      );
    });
    await flushPromises();

    expect(createTerminalCount).toBe(3);

    resolveFirstClose();
    await flushPromises();

    const clearButton = container.querySelector('[title="Clear"]');
    expect(clearButton).not.toBeNull();
    await act(async () => {
      clearButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("write_to_terminal", {
      terminalId: "terminal-3",
      data: "\u0015\fpwd\n",
    });
  });

  it("does not assign a stale terminal ID to a reopened workspace", async () => {
    let resolveFirstTerminal: (value: string) => void = () => {};
    const delayedFirstTerminal = new Promise<string>((resolve) => {
      resolveFirstTerminal = resolve;
    });
    let resolveReplacementTerminal: (value: string) => void = () => {};
    const delayedReplacementTerminal = new Promise<string>((resolve) => {
      resolveReplacementTerminal = resolve;
    });
    let createTerminalCount = 0;

    mockFns.invoke.mockImplementation((command: string) => {
      if (command === "create_terminal") {
        createTerminalCount += 1;
        if (createTerminalCount === 1) {
          return delayedFirstTerminal;
        }
        if (createTerminalCount === 3) {
          return delayedReplacementTerminal;
        }
        return Promise.resolve(`terminal-${createTerminalCount}`);
      }
      if (
        command === "close_terminal" ||
        command === "resize_terminal" ||
        command === "pause_terminal_output" ||
        command === "write_to_terminal"
      ) {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/two" },
        }),
      );
    });
    await flushPromises();

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/one" },
        }),
      );
    });
    await flushPromises();

    expect(createTerminalCount).toBe(3);

    resolveFirstTerminal("terminal-1");
    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("close_terminal", {
      terminalId: "terminal-1",
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: false,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    expect(createTerminalCount).toBe(3);

    resolveReplacementTerminal("terminal-3");
    await flushPromises();

    const clearButton = container.querySelector('[title="Clear"]');
    expect(clearButton).not.toBeNull();
    await act(async () => {
      clearButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("write_to_terminal", {
      terminalId: "terminal-3",
      data: "\u0015\fpwd\n",
    });
  });

  it("ignores a cancelled terminal creation failure after a workspace switch", async () => {
    let rejectFirstTerminal: (reason?: unknown) => void = () => {};
    const delayedFirstTerminal = new Promise<string>((_, reject) => {
      rejectFirstTerminal = reject;
    });
    let createTerminalCount = 0;

    mockFns.invoke.mockImplementation((command: string) => {
      if (command === "create_terminal") {
        createTerminalCount += 1;
        return createTerminalCount === 1
          ? delayedFirstTerminal
          : Promise.resolve("terminal-2");
      }
      if (command === "close_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "resize_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "pause_terminal_output") {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      if (command === "write_to_terminal") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "/workspace/two" },
        }),
      );
    });
    await flushPromises();

    rejectFirstTerminal(new Error("stale create failed"));
    await flushPromises();

    const clearButton = container.querySelector('[title="Clear"]');
    expect(clearButton).not.toBeNull();
    await act(async () => {
      clearButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("write_to_terminal", {
      terminalId: "terminal-2",
      data: "\u0015\fpwd\n",
    });
  });

  it("ignores non-absolute workspaceChanged paths", async () => {
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    sessionStorage.removeItem("tauriDirectoryPath");
    sessionStorage.clear();

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", {
          detail: { path: "project" },
        }),
      );
    });
    await flushPromises();

    const createTerminalCalls = mockFns.invoke.mock.calls.filter(
      (call: unknown[]) => call[0] === "create_terminal",
    );
    const closeTerminalCalls = mockFns.invoke.mock.calls.filter(
      (call: unknown[]) => call[0] === "close_terminal",
    );

    expect(createTerminalCalls).toHaveLength(1);
    expect(createTerminalCalls[0][1]).toMatchObject({
      workingDir: "/workspace/one",
    });
    expect(closeTerminalCalls).toHaveLength(0);
  });

  it("hides the simulated terminal toggle in desktop mode", async () => {
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });

    await flushPromises();

    expect(
      container.querySelector('[title="Switch to Simulated Terminal"]'),
    ).toBeNull();
  });

  it("refreshes the live terminal prompt when clear is clicked", async () => {
    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    const clearButton = container.querySelector('[title="Clear"]');
    expect(clearButton).not.toBeNull();

    await act(async () => {
      clearButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("write_to_terminal", {
      terminalId: "terminal:/workspace/one",
      data: "\u0015\fpwd\n",
    });
  });

  it("reopens correctly when hidden before backend init finishes", async () => {
    let resolveCreateTerminal: (value: string) => void = () => {};
    const delayedCreateTerminal = new Promise<string>((resolve) => {
      resolveCreateTerminal = resolve;
    });

    mockFns.invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "create_terminal") {
        return delayedCreateTerminal;
      }
      if (command === "close_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "resize_terminal") {
        return Promise.resolve(undefined);
      }
      if (command === "pause_terminal_output") {
        return Promise.resolve(undefined);
      }
      if (command === "resume_terminal_output") {
        return Promise.resolve(0);
      }
      if (command === "write_to_terminal") {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: false,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });

    resolveCreateTerminal("terminal:/workspace/one");
    await flushPromises();

    await act(async () => {
      root.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
      );
    });
    await flushPromises();

    const createTerminalCalls = mockFns.invoke.mock.calls.filter(
      (call: unknown[]) => call[0] === "create_terminal",
    );
    expect(createTerminalCalls).toHaveLength(1);
    expect(createTerminalCalls[0][1]).toMatchObject({
      workingDir: "/workspace/one",
    });

    // Keep-mounted behavior should avoid pause/resume churn while hidden.
    const pauseCalls = mockFns.invoke.mock.calls.filter(
      (call: unknown[]) => call[0] === "pause_terminal_output",
    );
    const resumeCalls = mockFns.invoke.mock.calls.filter(
      (call: unknown[]) => call[0] === "resume_terminal_output",
    );
    expect(pauseCalls).toHaveLength(0);
    expect(resumeCalls).toHaveLength(0);
  });
});