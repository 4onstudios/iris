import { buildTerminalContextAttachment } from "../src/agent/chat/terminalContext";

describe("buildTerminalContextAttachment", () => {
  it("includes the terminal working directory", () => {
    const attachment = buildTerminalContextAttachment({
      workingDirectory: "/Users/example/project",
      lastCommand: "npm run typecheck",
    });

    expect(attachment?.content).toContain(
      "Terminal working directory: /Users/example/project",
    );
    expect(attachment?.content).toContain("Last terminal command: npm run typecheck");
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
