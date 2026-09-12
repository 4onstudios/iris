jest.mock("sqlite", () => ({
  open: jest.fn(),
}));

jest.mock("sqlite3", () => ({
  Database: jest.fn(),
}));

jest.mock(
  "@4onstudios/iris-agent",
  () => ({
    IrisClient: {
      spawn: jest.fn(),
    },
  }),
  { virtual: true },
);

import { AcpClient } from "../src/agent/acpClient";
import { IrisClient } from "@4onstudios/iris-agent";

describe("AcpClient command approval permissions", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("emits pending_confirmation event in Default Approvals mode when agent requests permission", async () => {
    let capturedOnRequestPermission: ((request: any) => Promise<any>) | undefined;
    let capturedOnSessionUpdate: ((notification: any) => void) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnRequestPermission = options.onRequestPermission;
      capturedOnSessionUpdate = options.onSessionUpdate;
      return {
        client: {
          openSession: jest.fn(async () => "session-123"),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 },
      };
    });

    const receivedUpdates: any[] = [];
    await AcpClient.spawn({
      agentId: "iris",
      workspace: process.cwd(),
      approvalMode: "Default Approvals",
      onSessionUpdate: (notification) => {
        receivedUpdates.push(notification);
      },
    });

    expect(capturedOnRequestPermission).toBeDefined();

    const permissionOutcome = await capturedOnRequestPermission!({
      sessionId: "session-123",
      toolCall: {
        toolCallId: "tool-call-node-v",
        title: "runTerminalCommand",
        rawInput: { command: "node -v" },
      },
      options: [
        { optionId: "allow_once", name: "Allow", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    });

    // Should reject the active ACP turn step cleanly
    expect(permissionOutcome).toEqual({ outcome: "selected", optionId: "reject_once" });

    // Should have emitted a pending_confirmation tool_call_update for the UI confirmation card
    expect(receivedUpdates.length).toBe(1);
    expect(receivedUpdates[0]).toEqual({
      sessionId: "session-123",
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId: "tool-call-node-v",
        name: "runTerminalCommand",
        status: "pending_confirmation",
        rawInput: { command: "node -v" },
        rawOutput: {
          status: "pending_confirmation",
          command: "node -v",
          action: "run",
          target: "terminal",
          confirmationId: "tool-call-node-v",
        },
      },
    });
  });

  it("auto-approves in Bypass Approvals mode without emitting confirmation prompts", async () => {
    let capturedOnRequestPermission: ((request: any) => Promise<any>) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnRequestPermission = options.onRequestPermission;
      return {
        client: {
          openSession: jest.fn(async () => "session-123"),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 },
      };
    });

    const receivedUpdates: any[] = [];
    await AcpClient.spawn({
      agentId: "iris",
      workspace: process.cwd(),
      approvalMode: "Bypass Approvals",
      onSessionUpdate: (notification) => {
        receivedUpdates.push(notification);
      },
    });

    const permissionOutcome = await capturedOnRequestPermission!({
      sessionId: "session-123",
      toolCall: {
        toolCallId: "tool-call-node-v",
        title: "runTerminalCommand",
        rawInput: { command: "node -v" },
      },
      options: [
        { optionId: "allow_once", name: "Allow", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    });

    expect(permissionOutcome).toEqual({ outcome: "selected", optionId: "allow_once" });
    expect(receivedUpdates.length).toBe(0);
  });
});
