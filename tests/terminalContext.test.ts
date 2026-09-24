import { buildTerminalContextAttachment } from "../src/agent/chat/terminalContext";
import { parseCommandLineSignalFromTerminalOutput } from "../src/components/TerminalPanel";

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
      terminalOutputChunk: "\u001b]633;E;npm run test\\x3b echo \\\\done\u0007",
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
