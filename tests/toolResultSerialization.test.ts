import { serializeToolResultForContinuation } from "../src/containers/chat/toolResultSerialization";

describe("serializeToolResultForContinuation", () => {
  it("includes stderr in the output fallback chain", () => {
    const serialized = serializeToolResultForContinuation({
      tool: "runTerminalCommand",
      name: "runTerminalCommand",
      status: "completed",
      result: {
        success: false,
        exitCode: 1,
        stdout: "",
        stderr: "PackagesNotFoundError: torch not found",
        error: "Command failed",
      },
    });

    expect(serialized).toContain("PackagesNotFoundError: torch not found");
    expect(serialized).toContain("Status: failed");
  });

  it("marks status as failed when success is false", () => {
    const serialized = serializeToolResultForContinuation({
      tool: "executeCommand",
      name: "executeCommand",
      status: "completed",
      result: {
        success: false,
        exitCode: 1,
      },
    });

    expect(serialized).toContain("Status: failed");
  });

  it("marks status as failed for non-zero exitCode", () => {
    const serialized = serializeToolResultForContinuation({
      tool: "executeCommand",
      name: "executeCommand",
      status: "completed",
      result: {
        success: true,
        exitCode: 127,
      },
    });

    expect(serialized).toContain("Status: failed");
  });

  it("keeps provided status when result indicates success", () => {
    const serialized = serializeToolResultForContinuation({
      tool: "executeCommand",
      name: "executeCommand",
      status: "completed",
      result: {
        success: true,
        exitCode: 0,
        stdout: "ok",
      },
    });

    expect(serialized).toContain("Status: completed");
  });
});
