import { buildTerminalContextAttachment } from "../src/agent/chat/terminalContext";
import {
  commandsMatchForTerminalCompletion,
  parseCommandLineSignalFromTerminalOutput,
  shouldAcceptTerminalCompletion,
} from "../src/components/TerminalPanel";

describe("buildTerminalContextAttachment", () => {
  it("includes the terminal working directory", () => {
    const attachment = buildTerminalContextAttachment({
      workingDirectory: "/Users/example/project",
      lastCommand: "npm run typecheck",
    });

    expect(attachment?.content).toContain(
      "Terminal working directory: /Users/example/project",
    );
    expect(attachment?.content).toContain(
      "Last terminal command (already executed): npm run typecheck",
    );
    expect(attachment?.content).toContain(
      "Do not request or run this command again unless the user explicitly asks to rerun it.",
    );
  });

  it("retains the latest terminal output when output exceeds the context budget", () => {
    const output = `early output marker\n${"a".repeat(12_100)}\nerror TS2554: Expected 2 arguments.`;
    const attachment = buildTerminalContextAttachment({
      lastCommandOutput: output,
    });

    expect(attachment?.content).toContain(
      "earlier characters omitted; showing the most recent output",
    );
    expect(attachment?.content).toContain("error TS2554: Expected 2 arguments.");
    expect(attachment?.content).not.toContain("early output marker");
  });
});

describe("parseCommandLineSignalFromTerminalOutput", () => {
  it("reads shell-integration commands, including escaped characters", () => {
    const result = parseCommandLineSignalFromTerminalOutput({
      commandLineSignalBuffer: "",
      terminalOutputChunk: "\u001b]633;E;npm\\x20run\\x20test\\x3b\\x20echo\\x20\\\\done\u0007",
    });

    expect(result.command).toBe("npm run test; echo \\done");
    expect(result.commandLineSignalBuffer).toBe("");
  });

  it("retains an incomplete command signal until its terminator arrives", () => {
    const partial = parseCommandLineSignalFromTerminalOutput({
      commandLineSignalBuffer: "",
      terminalOutputChunk: "\u001b]633;E;git status",
    });
    const complete = parseCommandLineSignalFromTerminalOutput({
      commandLineSignalBuffer: partial.commandLineSignalBuffer,
      terminalOutputChunk: "\u0007",
    });

    expect(partial.command).toBeUndefined();
    expect(complete.command).toBe("git status");
  });
});

describe("terminal command completion correlation", () => {
  const countdown =
    'python3 -c "import time; [(print(i, flush=True), time.sleep(1)) for i in range(20, 0, -1)]';

  it("requires the completion event to identify the submitted command", () => {
    expect(commandsMatchForTerminalCompletion(countdown, "git status")).toBe(false);
    expect(commandsMatchForTerminalCompletion(countdown, countdown)).toBe(true);
  });

  it("rejects a stale completion before the submitted command is observed", () => {
    expect(
      shouldAcceptTerminalCompletion({
        completionObserved: true,
        requireMatchingCommand: true,
        matchingCommandObserved: false,
      }),
    ).toBe(false);
    expect(
      shouldAcceptTerminalCompletion({
        completionObserved: true,
        requireMatchingCommand: true,
        matchingCommandObserved: true,
      }),
    ).toBe(true);
  });
});
