jest.mock("../src/agent/acpClient", () => ({
  AcpClient: { closeAll: jest.fn() },
}));

import { AcpClient } from "../src/agent/acpClient";
import { installAgentShutdownHandlers } from "../src/agent/acpShutdown";

describe("ACP server shutdown", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it.each(["uncaughtException", "unhandledRejection"] as const)(
    "closes ACP children before exiting after %s",
    async (event) => {
      const handlers = new Map<string, (reason: unknown) => void>();
      const exit = jest.fn();
      const server = { close: jest.fn() };
      const runtime = {
        on: jest.fn((name: string, handler: (reason: unknown) => void) => {
          handlers.set(name, handler);
        }),
        exit,
        ppid: 0,
      } as unknown as NodeJS.Process;
      let completeCleanup: (() => void) | undefined;
      (AcpClient.closeAll as jest.Mock).mockImplementation(
        () => new Promise<void>((resolve) => { completeCleanup = resolve; }),
      );
      jest.spyOn(console, "error").mockImplementation(() => undefined);
      jest.spyOn(console, "log").mockImplementation(() => undefined);

      installAgentShutdownHandlers(server, runtime);
      handlers.get(event)!(new Error("fatal"));

      expect(AcpClient.closeAll).toHaveBeenCalledTimes(1);
      expect(exit).not.toHaveBeenCalled();
      completeCleanup!();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));

      expect(server.close).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
    },
  );
});
