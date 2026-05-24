/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockFns = {
  invoke: jest.fn(),
  listen: jest.fn(),
  isAbsolute: jest.fn(),
  exists: jest.fn(),
  fit: jest.fn(),
};

const terminalInstances: any[] = [];

jest.mock("xterm", () => ({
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

jest.mock("../src/styles/Xterm.css", () => ({}), { virtual: true });
jest.mock("../src/styles/TerminalPanel.css", () => ({}), { virtual: true });
jest.mock("../src/styles/TerminalSecurity.css", () => ({}), { virtual: true });

jest.mock("xterm-addon-fit", () => ({
  FitAddon: jest.fn().mockImplementation(() => ({ fit: mockFns.fit })),
}));

jest.mock("xterm-addon-web-links", () => ({
  WebLinksAddon: jest.fn().mockImplementation(() => ({})),
}));

jest.mock("@tauri-apps/api/tauri", () => ({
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
  Folder: "Folder",
  Warning: "Warning",
  Zap: "Zap",
  Edit: "Edit",
  Refresh: "Refresh",
  Close: "Close",
  Minimize: "Minimize",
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

import TerminalPanel from "../src/components/TerminalPanel";

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("TerminalPanel workspace changes", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);

    terminalInstances.length = 0;
    mockFns.invoke.mockReset();
    mockFns.listen.mockReset();
    mockFns.isAbsolute.mockReset();
    mockFns.exists.mockReset();
    mockFns.fit.mockReset();

    localStorage.clear();
    localStorage.setItem("tauriDirectoryPath", "/workspace/one");
    localStorage.setItem("terminalSecurityWarningDismissed", "true");

    mockFns.isAbsolute.mockResolvedValue(true);
    mockFns.exists.mockResolvedValue(true);
    mockFns.listen.mockResolvedValue(jest.fn());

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

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    localStorage.clear();
  });

  it("creates a fresh terminal session for the new workspace when the folder changes while open", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });

    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("create_terminal", {
      workingDir: "/workspace/one",
    });

    localStorage.setItem("tauriDirectoryPath", "/workspace/two");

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

  it("re-creates the terminal when toggled closed then reopened", async () => {
    // First open
    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });
    await flushPromises();

    const createCallsAfterFirstOpen = mockFns.invoke.mock.calls.filter(
      (c: unknown[]) => c[0] === "create_terminal",
    ).length;
    expect(createCallsAfterFirstOpen).toBe(1);

    // Close (isOpen = false)
    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: false,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });
    await flushPromises();

    // Re-open (isOpen = true again)
    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });
    await flushPromises();

    // Should have created a new xterm instance for the reopened terminal
    expect(terminalInstances.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the latest workspace path when switch events race", async () => {
    let resolveDelayedAbsolute: ((value: boolean) => void) | null = null;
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
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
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
    if (resolveDelayedAbsolute) {
      resolveDelayedAbsolute(true);
    }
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

  it("ignores non-absolute workspaceChanged paths", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });
    await flushPromises();

    localStorage.removeItem("tauriDirectoryPath");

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
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });

    await flushPromises();

    expect(
      container.querySelector('[title="Switch to Simulated Terminal"]'),
    ).toBeNull();
  });

  it("refreshes the live terminal prompt when clear is clicked", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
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
    let resolveCreateTerminal: ((value: string) => void) | null = null;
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
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: false,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });

    if (resolveCreateTerminal) {
      resolveCreateTerminal("terminal:/workspace/one");
    }
    await flushPromises();

    await act(async () => {
      ReactDOM.render(
        React.createElement(TerminalPanel, {
          isOpen: true,
          onClose: jest.fn(),
          onToggle: jest.fn(),
          uiZoom: 0,
        }),
        container,
      );
    });
    await flushPromises();

    expect(mockFns.invoke).toHaveBeenCalledWith("pause_terminal_output", {
      terminalId: "terminal:/workspace/one",
    });
    expect(mockFns.invoke).toHaveBeenCalledWith("resume_terminal_output", {
      terminalId: "terminal:/workspace/one",
    });
    expect(mockFns.invoke).toHaveBeenCalledWith("write_to_terminal", {
      terminalId: "terminal:/workspace/one",
      data: "\f",
    });
  });
});