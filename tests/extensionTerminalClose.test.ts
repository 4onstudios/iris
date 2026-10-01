import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

jest.mock("@tauri-apps/api/core", () => ({ invoke: jest.fn() }));
jest.mock("@tauri-apps/api/event", () => ({ listen: jest.fn() }));
jest.mock("../src/library/tauri", () => ({ isTauri: () => true }));
jest.mock("../src/library/workspaceIdentity", () => ({
  getWorkspaceRoot: () => "/projects/iris",
}));

import { IrisTerminalPort } from "../src/extensions/terminalPort";

describe("extension terminal close", () => {
  beforeEach(() => {
    (invoke as jest.Mock).mockReset();
    (listen as jest.Mock).mockReset();
  });
  it("clears the active terminal and closes the backend on disposal", async () => {
    const invokeMock = invoke as jest.Mock;
    const listenMock = listen as jest.Mock;
    invokeMock.mockImplementation((command: string) =>
      Promise.resolve(command === "create_terminal" ? "terminal-1" : 0));
    listenMock.mockResolvedValue(() => {});
    const port = new IrisTerminalPort();
    const shown: (string | undefined)[] = [];
    const subscription = port.onDidShow((terminal) => shown.push(terminal?.id));
    const terminal = await port.create("iris.document-info", { name: "shell" }, new AbortController().signal);

    terminal.show();
    terminal.dispose();
    expect(shown).toEqual(["terminal-1", undefined]);
    expect(invokeMock).toHaveBeenCalledWith("close_terminal", { terminalId: "terminal-1" });
    expect(invokeMock).toHaveBeenCalledWith("create_terminal", {
      workingDir: "/projects/iris", startPaused: true,
    });
    expect(() => terminal.show()).toThrow("Terminal is closed");

    subscription.dispose();
    port.disposeAll();
  });

  it("resumes after listeners attach, retaining startup output and an early exit", async () => {
    const callbacks = new Map<string, (event: { payload: unknown }) => void>();
    (listen as jest.Mock).mockImplementation(async (name: string, callback: (event: { payload: unknown }) => void) => {
      callbacks.set(name, callback);
      return () => callbacks.delete(name);
    });
    (invoke as jest.Mock).mockImplementation(async (command: string) => {
      if (command === "create_terminal") return "terminal-2";
      if (command === "resume_terminal_output") {
        expect(callbacks.has("terminal-output-terminal-2")).toBe(true);
        expect(callbacks.has("terminal-exit-terminal-2")).toBe(true);
        callbacks.get("terminal-output-terminal-2")?.({ payload: "startup\n" });
        callbacks.get("terminal-exit-terminal-2")?.({ payload: { code: 0 } });
      }
      return 0;
    });
    const port = new IrisTerminalPort();
    const terminal = await port.create("iris.document-info", { name: "shell" }, new AbortController().signal);
    const output: string[] = [];
    terminal.onData((chunk) => output.push(chunk));
    await Promise.resolve();
    const exits: (number | null)[] = [];
    terminal.onExit(({ code }) => exits.push(code));
    expect(output).toEqual(["startup\n"]);
    expect(exits).toEqual([0]);
    expect(invoke).toHaveBeenCalledWith("resume_terminal_output", { terminalId: "terminal-2" });
    expect(callbacks.size).toBe(0);
  });

  it("delivers an early exit when the shell produced no output", async () => {
    const callbacks = new Map<string, (event: { payload: { code: number } }) => void>();
    (listen as jest.Mock).mockImplementation(async (name: string, callback: (event: { payload: { code: number } }) => void) => {
      callbacks.set(name, callback);
      return () => callbacks.delete(name);
    });
    (invoke as jest.Mock).mockImplementation(async (command: string) => {
      if (command === "create_terminal") return "terminal-3";
      if (command === "resume_terminal_output") {
        callbacks.get("terminal-exit-terminal-3")?.({ payload: { code: 7 } });
      }
      return 0;
    });
    const port = new IrisTerminalPort();
    const terminal = await port.create("iris.document-info", { name: "shell" }, new AbortController().signal);
    const exits: (number | null)[] = [];
    terminal.onExit(({ code }) => exits.push(code));
    await Promise.resolve();
    expect(exits).toEqual([7]);
    expect(callbacks.size).toBe(0);
  });

  it("buffers startup output when an exit listener resumes before the view subscribes", async () => {
    const callbacks = new Map<string, (event: { payload: unknown }) => void>();
    (listen as jest.Mock).mockImplementation(async (name: string, callback: (event: { payload: unknown }) => void) => {
      callbacks.set(name, callback);
      return () => callbacks.delete(name);
    });
    (invoke as jest.Mock).mockImplementation(async (command: string) => {
      if (command === "create_terminal") return "terminal-4";
      if (command === "resume_terminal_output") {
        callbacks.get("terminal-output-terminal-4")?.({ payload: "welcome\n" });
        callbacks.get("terminal-exit-terminal-4")?.({ payload: { code: 0 } });
      }
      return 0;
    });
    const port = new IrisTerminalPort();
    const terminal = await port.create("iris.document-info", { name: "shell" }, new AbortController().signal);
    const exits: number[] = [];
    terminal.onExit(({ code }) => { if (code !== null) exits.push(code); });
    await Promise.resolve();
    const output: string[] = [];
    terminal.onData((chunk) => output.push(chunk));
    expect(output).toEqual(["welcome\n"]);
    expect(exits).toEqual([0]);
  });
});
