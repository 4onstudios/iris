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

import {
  AcpClient,
  buildEnrichedPrompt,
  isBypassApprovalMode,
} from "../src/agent/acpClient";
import { IrisClient } from "@4onstudios/iris-agent";

describe("isBypassApprovalMode", () => {
  it("identifies known bypass/auto-approve modes", () => {
    expect(isBypassApprovalMode("Bypass Approvals")).toBe(true);
    expect(isBypassApprovalMode("Autopilot (Preview)")).toBe(true);
    expect(isBypassApprovalMode("always")).toBe(true);
    expect(isBypassApprovalMode("auto")).toBe(true);
  });

  it("returns false for safe/unknown modes", () => {
    expect(isBypassApprovalMode("Default Approvals")).toBe(false);
    expect(isBypassApprovalMode(undefined)).toBe(false);
    expect(isBypassApprovalMode("")).toBe(false);
    expect(isBypassApprovalMode("something-else")).toBe(false);
  });
});

describe("buildEnrichedPrompt", () => {
  it("tells the agent which workspace directory to use for commands", () => {
    const prompt = buildEnrichedPrompt({
      message: "Run the Django checks.",
      workspaceRoot: "/Users/example/project/web",
    });

    expect(prompt).toContain("## Command Working Directory");
    expect(prompt).toContain(
      "Run project commands from this workspace root: `/Users/example/project/web`.",
    );
  });
});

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

  it("accumulates thoughtSteps and toolCalls in AcpClient.prompt", async () => {
    let capturedOnSessionUpdate: ((notification: any) => void) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnSessionUpdate = options.onSessionUpdate;
      return {
        client: {
          openSession: jest.fn(async () => "session-456"),
          prompt: jest.fn(async () => {
            capturedOnSessionUpdate!({
              sessionId: "session-456",
              update: {
                sessionUpdate: "agent_thought_chunk",
                content: { type: "text", text: "Thinking about solution..." },
              },
            });
            capturedOnSessionUpdate!({
              sessionId: "session-456",
              update: {
                sessionUpdate: "tool_call",
                toolCallId: "call-1",
                name: "readFile",
                rawInput: { filePath: "index.ts" },
              },
            });
            capturedOnSessionUpdate!({
              sessionId: "session-456",
              update: {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: "Here is the response" },
              },
            });
            return { stopReason: "end_turn" };
          }),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 },
      };
    });

    const emittedEvents: any[] = [];
    const result = await AcpClient.prompt({
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "test-chat-session",
      prompt: "hello",
      onEvent: (event) => {
        emittedEvents.push(event);
      },
    });

    expect(result.response).toBe("Here is the response");
    expect(result.thoughtText).toBe("Thinking about solution...");
    expect(result.thoughtSteps).toEqual(["Thinking about solution..."]);
    expect(result.toolCalls?.length).toBe(1);
    expect(result.toolCalls?.[0].name).toBe("readFile");
  });

  it("spawns a new client when MCP server command, args, or env changes on the same ID", async () => {
    let spawnCount = 0;
    (IrisClient.spawn as jest.Mock).mockImplementation(async () => {
      spawnCount++;
      return {
        client: {
          openSession: jest.fn(async () => `session-${spawnCount}`),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 + spawnCount },
      };
    });

    // Spawn 1: initial MCP server config
    await AcpClient.prompt({
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "mcp-test-session",
      prompt: "first turn",
      mcpServers: [
        {
          id: "server-1",
          name: "My Server",
          command: "node",
          args: ["server.js"],
          env: { PORT: "3000" },
        },
      ],
      onEvent: () => {},
    });

    expect(spawnCount).toBe(1);

    // Spawn 2: changing command on same server ID must NOT reuse the old client
    await AcpClient.prompt({
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "mcp-test-session",
      prompt: "second turn with modified MCP command",
      mcpServers: [
        {
          id: "server-1",
          name: "My Server",
          command: "python",
          args: ["server.py"],
          env: { PORT: "3000" },
        },
      ],
      onEvent: () => {},
    });

    expect(spawnCount).toBe(2);

    // Spawn 3: changing env var on same server ID must NOT reuse the old client
    await AcpClient.prompt({
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "mcp-test-session",
      prompt: "third turn with modified MCP env",
      mcpServers: [
        {
          id: "server-1",
          name: "My Server",
          command: "python",
          args: ["server.py"],
          env: { PORT: "8080" },
        },
      ],
      onEvent: () => {},
    });

    expect(spawnCount).toBe(3);
  });

  it("spawns a new client when MCP args split differently but join to the same string", async () => {
    let spawnCount = 0;
    (IrisClient.spawn as jest.Mock).mockImplementation(async () => {
      spawnCount++;
      return {
        client: {
          openSession: jest.fn(async () => `session-${spawnCount}`),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 + spawnCount },
      };
    });

    // Spawn 1: single combined arg
    await AcpClient.prompt({
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "mcp-args-ambiguity-session",
      prompt: "first turn",
      mcpServers: [
        {
          id: "server-args",
          name: "My Server",
          command: "node",
          args: ["my server.js"],
        },
      ],
      onEvent: () => {},
    });

    expect(spawnCount).toBe(1);

    // Spawn 2: same joined string but split into two distinct args - must NOT reuse client
    await AcpClient.prompt({
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "mcp-args-ambiguity-session",
      prompt: "second turn with restructured args",
      mcpServers: [
        {
          id: "server-args",
          name: "My Server",
          command: "node",
          args: ["my", "server.js"],
        },
      ],
      onEvent: () => {},
    });

    expect(spawnCount).toBe(2);
  });
});
