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
  it("clears the active terminal and closes the backend on disposal", async () => {
    const invokeMock = invoke as jest.Mock;
    const listenMock = listen as jest.Mock;
    invokeMock.mockResolvedValue("terminal-1");
    listenMock.mockResolvedValue(() => {});
    const port = new IrisTerminalPort();
    const shown: (string | undefined)[] = [];
    const subscription = port.onDidShow((terminal) => shown.push(terminal?.id));
    const terminal = await port.create("iris.document-info", { name: "shell" }, new AbortController().signal);

    terminal.show();
    terminal.dispose();
    expect(shown).toEqual(["terminal-1", undefined]);
    expect(invokeMock).toHaveBeenCalledWith("close_terminal", { terminalId: "terminal-1" });
    expect(() => terminal.show()).toThrow("Terminal is closed");

    subscription.dispose();
    port.disposeAll();
  });
});
