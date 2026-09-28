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
  formatAcpError,
  isBypassApprovalMode,
} from "../src/agent/acpClient";
import { IrisClient } from "@4onstudios/iris-agent";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sanitizeApiKeys } from "../src/agent/acpRuntime";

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

  describe("Codex ACP agent", () => {
    const originalCodexKey = process.env.CODEX_API_KEY;
    const originalOpenAiKey = process.env.OPENAI_API_KEY;
    const originalAuthRequest = process.env.DEFAULT_AUTH_REQUEST;

    beforeEach(() => {
      delete process.env.CODEX_API_KEY;
      delete process.env.OPENAI_API_KEY;
      delete process.env.DEFAULT_AUTH_REQUEST;
    });

    afterEach(async () => {
      await AcpClient.closeAll();
      jest.clearAllMocks();
      for (const [name, value] of [
        ["CODEX_API_KEY", originalCodexKey],
        ["OPENAI_API_KEY", originalOpenAiKey],
        ["DEFAULT_AUTH_REQUEST", originalAuthRequest],
      ] as const) {
        if (value === undefined) {
          delete process.env[name];
        } else {
          process.env[name] = value;
        }
      }
    });

    it("uses the saved OpenAI key for Codex ACP authentication", async () => {
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        apiKeys: { OPENAI_API_KEY: "settings-openai-key" },
        onSessionUpdate: jest.fn(),
      });

      expect(IrisClient.spawn).toHaveBeenCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({
            OPENAI_API_KEY: "settings-openai-key",
            DEFAULT_AUTH_REQUEST: JSON.stringify({ methodId: "api-key" }),
          }),
        }),
      );
    });

    it("prefers the Codex key and filters malformed values", async () => {
      expect(sanitizeApiKeys({ CODEX_API_KEY: "  codex-key  " })).toEqual({
        CODEX_API_KEY: "codex-key",
      });
      expect(sanitizeApiKeys({ CODEX_API_KEY: "bad\nkey" })).toEqual({});

      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });
      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        apiKeys: {
          OPENAI_API_KEY: "settings-openai-key",
          CODEX_API_KEY: "settings-codex-key",
        },
        onSessionUpdate: jest.fn(),
      });
      expect(IrisClient.spawn).toHaveBeenCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({
            CODEX_API_KEY: "settings-codex-key",
            OPENAI_API_KEY: "settings-openai-key",
            DEFAULT_AUTH_REQUEST: JSON.stringify({ methodId: "api-key" }),
          }),
        }),
      );
    });

    it("uses a Codex key supplied through the server environment", async () => {
      process.env.CODEX_API_KEY = "environment-codex-key";
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        onSessionUpdate: jest.fn(),
      });
      expect(IrisClient.spawn).toHaveBeenCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({
            CODEX_API_KEY: "environment-codex-key",
            DEFAULT_AUTH_REQUEST: JSON.stringify({ methodId: "api-key" }),
          }),
        }),
      );
    });

    it("does not force API-key authentication without a key or send the Codex key to Iris", async () => {
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        onSessionUpdate: jest.fn(),
      });
      const codexEnv = (IrisClient.spawn as jest.Mock).mock.calls[0][0].env;
      expect(codexEnv).not.toHaveProperty("DEFAULT_AUTH_REQUEST");

      await AcpClient.spawn({
        agentId: "iris",
        workspace: process.cwd(),
        apiKeys: { CODEX_API_KEY: "settings-codex-key" },
        onSessionUpdate: jest.fn(),
      });
      const irisEnv = (IrisClient.spawn as jest.Mock).mock.calls[1][0].env;
      expect(irisEnv).not.toHaveProperty("CODEX_API_KEY");
    });

    it("is available in the selector and starts the installed ACP adapter without an Iris model", async () => {
      expect(AcpClient.listAgents()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "codex", name: "Codex", command: "codex-acp" }),
        ]),
      );

      const openSession = jest.fn(async () => "codex-session");
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { openSession, close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      await AcpClient.getOrCreateManagedClient({
        agentId: "codex",
        workspace: process.cwd(),
        chatSessionKey: "codex-test-session",
        modelId: "openrouter/openai/gpt-5.3-codex",
        onSessionUpdate: jest.fn(),
      });

      expect(IrisClient.spawn).toHaveBeenCalledWith(
        expect.objectContaining({
          command: process.execPath,
          args: [expect.stringContaining("@agentclientprotocol/codex-acp/dist/index.js")],
          cwd: process.cwd(),
          env: expect.not.objectContaining({
            AIRIS_ACP_MODEL_ID: "openrouter/openai/gpt-5.3-codex",
          }),
        }),
      );
      expect(openSession).toHaveBeenCalledWith(
        process.cwd(),
        expect.objectContaining({ modelId: undefined }),
      );
    });

    it("closes the adapter if a Codex session cannot open", async () => {
      const close = jest.fn(async () => undefined);
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: {
          openSession: jest.fn(async () => {
            throw new Error("Codex authentication required");
          }),
          close,
        },
        process: { pid: 9999 },
      });

      await expect(
        AcpClient.getOrCreateManagedClient({
          agentId: "codex",
          workspace: process.cwd(),
          chatSessionKey: "codex-auth-error",
          onSessionUpdate: jest.fn(),
        }),
      ).rejects.toThrow("Codex authentication required");
      expect(close).toHaveBeenCalledTimes(1);
    });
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

  it("normalizes Codex file edits, creates, and deletes into Iris mutation results", async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-edit-"));
    const updatedPath = path.join(workspace, "src", "app.ts");
    const createdPath = path.join(workspace, "src", "new.ts");
    const deletedPath = path.join(workspace, "old.ts");
    fs.mkdirSync(path.dirname(updatedPath), { recursive: true });
    fs.writeFileSync(updatedPath, "const a = 1;\nconst b = 3;\nexport { a, b };\n");
    fs.writeFileSync(createdPath, "export const created = true;\n");
    let capturedOnSessionUpdate: ((notification: any) => void) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnSessionUpdate = options.onSessionUpdate;
      return {
        client: {
          openSession: jest.fn(async () => "codex-session"),
          prompt: jest.fn(async () => {
            capturedOnSessionUpdate!({
              sessionId: "codex-session",
              update: {
                sessionUpdate: "tool_call",
                toolCallId: "patch-1",
                title: "Editing files",
                kind: "edit",
                status: "in_progress",
                content: [
                  {
                    type: "diff",
                    path: updatedPath,
                    oldText: "const a = 1;\nconst b = 2;\n",
                    newText: "const a = 1;\nconst b = 3;\n",
                    _meta: { kind: "update" },
                  },
                  {
                    type: "diff",
                    path: createdPath,
                    oldText: null,
                    newText: "export const created = true;\n",
                    _meta: { kind: "add" },
                  },
                  {
                    type: "diff",
                    path: deletedPath,
                    oldText: "legacy\n",
                    newText: "",
                    _meta: { kind: "delete" },
                  },
                ],
              },
            });
            capturedOnSessionUpdate!({
              sessionId: "codex-session",
              update: {
                sessionUpdate: "tool_call_update",
                toolCallId: "patch-1",
                status: "completed",
              },
            });
            return { stopReason: "end_turn" };
          }),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9998 },
      };
    });

    const emittedEvents: any[] = [];
    try {
      const result = await AcpClient.prompt({
        agentId: "codex",
        workspace,
        chatSessionKey: "codex-edit-session",
        prompt: "edit files",
        onEvent: (event) => emittedEvents.push(event),
      });

      expect(result.toolCalls).toEqual([
        expect.objectContaining({
          name: "editFile",
          toolCallId: "patch-1",
          args: expect.objectContaining({ filePath: updatedPath }),
        }),
      ]);
      expect(result.toolResults).toHaveLength(3);
      const [updated, created, deleted] = result.toolResults as any[];
      expect(updated).toMatchObject({
        name: "editFile",
        toolCallId: "patch-1",
        status: "completed",
        args: { filePath: updatedPath },
        result: {
          success: true,
          filePath: updatedPath,
          fileExisted: true,
          oldContent: "const a = 1;\nconst b = 2;\nexport { a, b };\n",
          newContent: "const a = 1;\nconst b = 3;\nexport { a, b };\n",
          linesAdded: 1,
          linesRemoved: 1,
        },
      });
      expect(updated.result.diff).toContain("+const b = 3;");
      expect(created).toMatchObject({
        name: "writeFile",
        toolCallId: "patch-1:1",
        result: {
          success: true,
          filePath: createdPath,
          fileExisted: false,
          oldContent: "",
          newContent: "export const created = true;\n",
          linesAdded: 1,
          linesRemoved: 0,
        },
      });
      expect(deleted).toMatchObject({
        name: "deleteFile",
        toolCallId: "patch-1:2",
        args: { filePath: deletedPath },
        result: { success: true, filePath: deletedPath, deleted: true },
      });
      expect(
        emittedEvents.filter((event) => event.type === "tool_result").map((event) => event.payload.name),
      ).toEqual(["editFile", "writeFile", "deleteFile"]);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("surfaces ACP error details and starts a fresh agent session after a failed turn", async () => {
    const internalError = Object.assign(new Error("Internal error"), {
      code: -32603,
      data: { details: "stream disconnected before completion: 429 usage limit reached" },
    });
    const prompts = [
      jest.fn(async () => {
        throw internalError;
      }),
      jest.fn(async () => ({ stopReason: "end_turn" })),
    ];
    const closes = [jest.fn(async () => undefined), jest.fn(async () => undefined)];
    let spawnCount = 0;

    (IrisClient.spawn as jest.Mock).mockImplementation(async () => {
      const index = spawnCount++;
      return {
        client: {
          openSession: jest.fn(async () => `failing-session-${index}`),
          prompt: prompts[index],
          close: closes[index],
        },
        process: { pid: 9990 + index },
      };
    });
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);

    const request = {
      agentId: "codex",
      workspace: process.cwd(),
      chatSessionKey: "codex-error-session",
      prompt: "hello",
      onEvent: jest.fn(),
    };
    try {
      await expect(AcpClient.prompt(request)).rejects.toThrow(
        "Internal error: stream disconnected before completion: 429 usage limit reached",
      );
      expect(closes[0]).toHaveBeenCalled();

      await expect(AcpClient.prompt(request)).resolves.toMatchObject({
        sessionId: "failing-session-1",
        stopReason: "end_turn",
      });
      expect(spawnCount).toBe(2);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("formats JSON-RPC error data without changing errors that have no details", () => {
    expect(formatAcpError({ message: "Internal error", data: "config.toml is invalid" }).message).toBe(
      "Internal error: config.toml is invalid",
    );
    expect(
      formatAcpError({ message: "Internal error", data: { error: { message: "Unauthorized" } } }).message,
    ).toBe("Internal error: Unauthorized");
    const plain = new Error("Turn cancelled");
    expect(formatAcpError(plain)).toBe(plain);
    expect(
      formatAcpError({
        message: "Internal error",
        code: -32603,
        data: { message: "Pending response rejected since connection got disposed" },
      }).message,
    ).toMatch(/agent runtime stopped.*resend/);
  });

  it("keeps named Iris edit tools unchanged even when they carry an ACP edit kind", async () => {
    let capturedOnSessionUpdate: ((notification: any) => void) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnSessionUpdate = options.onSessionUpdate;
      return {
        client: {
          openSession: jest.fn(async () => "iris-edit-session"),
          prompt: jest.fn(async () => {
            capturedOnSessionUpdate!({
              sessionId: "iris-edit-session",
              update: {
                sessionUpdate: "tool_call",
                toolCallId: "iris-call",
                name: "writeFile",
                title: "writeFile",
                kind: "edit",
                rawInput: { filePath: "src/iris.ts" },
              },
            });
            capturedOnSessionUpdate!({
              sessionId: "iris-edit-session",
              update: {
                sessionUpdate: "tool_call_update",
                toolCallId: "iris-call",
                status: "completed",
                rawOutput: { success: true, filePath: "src/iris.ts" },
              },
            });
            return { stopReason: "end_turn" };
          }),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9997 },
      };
    });

    const result = await AcpClient.prompt({
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "iris-edit-session-key",
      prompt: "write",
      onEvent: jest.fn(),
    });

    expect(result.toolResults).toEqual([
      expect.objectContaining({
        name: "writeFile",
        args: { filePath: "src/iris.ts" },
        result: expect.objectContaining({
          value: { success: true, filePath: "src/iris.ts" },
        }),
      }),
    ]);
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
