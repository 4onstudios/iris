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
  classifyAcpPermissionRequest,
  formatAcpError,
  isBypassApprovalMode,
  isPathInsideWorkspace,
  getMcpServersFingerprint,
  toAcpMcpServers,
} from "../src/agent/acpClient";
import { IrisClient } from "@4onstudios/iris-agent";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { buildAcpFileChangeResults, extractAcpFileChangeToolCall } from "../src/agent/acpFileChanges";
import { hydrateDesktopApiKeys, sanitizeApiKeys } from "../src/agent/acpRuntime";
import { open } from "sqlite";
import { isFileMutationDiffPayload } from "../src/library/chatEditingModifiedDocumentEntry";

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

describe("ACP MCP server transports", () => {
  it("converts HTTP MCP config to ACP HTTP transport", () => {
    expect(toAcpMcpServers([
      {
        id: "miro",
        name: "miro-mcp",
        command: "",
        url: "https://mcp.miro.com/",
        args: [],
        env: {},
        headers: { Authorization: "Bearer token" },
        enabled: true,
      },
      {
        id: "disabled",
        name: "disabled",
        command: "",
        url: "https://example.com/mcp",
        args: [],
        env: {},
        enabled: false,
      },
    ])).toEqual([
      {
        type: "http",
        name: "miro-mcp",
        url: "https://mcp.miro.com/",
        headers: [{ name: "Authorization", value: "Bearer token" }],
      },
    ]);
  });

  it("converts legacy SSE MCP config to ACP SSE transport", () => {
    expect(toAcpMcpServers([
      {
        id: "legacy",
        name: "legacy-sse",
        command: "",
        url: "https://example.com/sse",
        transport: "sse",
        args: [],
        env: {},
        headers: { Authorization: "Bearer token" },
        enabled: true,
      },
    ])).toEqual([
      {
        type: "sse",
        name: "legacy-sse",
        url: "https://example.com/sse",
        headers: [{ name: "Authorization", value: "Bearer token" }],
      },
    ]);
  });

  it("includes the remote transport in the ACP client fingerprint", () => {
    const server = {
      id: "remote",
      name: "remote",
      command: "",
      url: "https://example.com/mcp",
      args: [],
      env: {},
      enabled: true,
    };

    expect(getMcpServersFingerprint([{ ...server, transport: "sse" }])).not.toBe(
      getMcpServersFingerprint([{ ...server, transport: "streamable-http" }]),
    );
  });
});

describe("buildEnrichedPrompt", () => {
  it("includes filesystem references alongside inline text without browser-only paths", () => {
    const prompt = buildEnrichedPrompt({
      message: "Inspect the attached files.",
      filesInContext: [
        { name: "photo.png", path: "/workspace/photo.png", content: null },
        { name: "large.csv", path: "C:\\workspace\\large.csv" },
        { name: "notes.txt", path: "/workspace/notes.txt", content: "Unsaved notes" },
        { name: "upload.png", path: "blob:browser-only" },
      ],
    });

    expect(prompt).toContain("## Attached File References");
    expect(prompt).toContain(JSON.stringify("/workspace/photo.png"));
    expect(prompt).toContain(JSON.stringify("C:\\workspace\\large.csv"));
    expect(prompt).toContain("Use your file or image tools");
    expect(prompt).toContain("Unsaved notes");
    expect(prompt).not.toContain("blob:browser-only");
    expect(prompt.match(/notes\.txt/g)).toHaveLength(1);
  });

  it("keeps empty and oversized text snapshots inline instead of referencing their paths", () => {
    const largeText = "x".repeat(1024 * 1024 + 1);
    const prompt = buildEnrichedPrompt({
      message: "Inspect the attached snapshots.",
      filesInContext: [
        { name: "empty.txt", path: "/workspace/empty.txt", content: "" },
        { name: "large.txt", path: "/workspace/large.txt", content: largeText },
      ],
    });

    expect(prompt).toContain("### File: /workspace/empty.txt");
    expect(prompt).toContain("### File: /workspace/large.txt");
    expect(prompt).toContain(largeText);
    expect(prompt).not.toContain("## Attached File References");
  });

  it.each(["compressedByKnowledgeGraph", "compressedToPreserveContextBudget"] as const)(
    "does not classify %s snapshots as filesystem references",
    (compressionFlag) => {
      const prompt = buildEnrichedPrompt({
        message: "Inspect the attached snapshots.",
        filesInContext: [
          { path: "/workspace/unsaved.txt", content: null, [compressionFlag]: true },
          { path: "/workspace/photo.png", content: null },
        ],
        contextSummary: [{ id: "snapshot", preview: "Summary of unsaved text" }],
      });

      expect(prompt).not.toContain("/workspace/unsaved.txt");
      expect(prompt).toContain(JSON.stringify("/workspace/photo.png"));
      expect(prompt).toContain("Summary of unsaved text");
    },
  );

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
    const originalInitialAgentMode = process.env.INITIAL_AGENT_MODE;
    const originalBundled = process.env.TAURI_BUNDLED;
    const originalDbPath = process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH;
    const originalAnthropicKey = process.env.ANTHROPIC_API_KEY;
    const originalGithubToken = process.env.GITHUB_TOKEN;

    beforeEach(() => {
      delete process.env.CODEX_API_KEY;
      delete process.env.OPENAI_API_KEY;
      delete process.env.DEFAULT_AUTH_REQUEST;
      delete process.env.INITIAL_AGENT_MODE;
    });

    afterEach(async () => {
      await AcpClient.closeAll();
      jest.clearAllMocks();
      for (const [name, value] of [
        ["CODEX_API_KEY", originalCodexKey],
        ["OPENAI_API_KEY", originalOpenAiKey],
        ["DEFAULT_AUTH_REQUEST", originalAuthRequest],
        ["INITIAL_AGENT_MODE", originalInitialAgentMode],
        ["TAURI_BUNDLED", originalBundled],
        ["IRIS_ACP_DESKTOP_KEYS_DB_PATH", originalDbPath],
        ["ANTHROPIC_API_KEY", originalAnthropicKey],
        ["GITHUB_TOKEN", originalGithubToken],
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

    it("selects a user-reviewed Codex mode unless approvals are bypassed", async () => {
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        approvalMode: "Default Approvals",
        onSessionUpdate: jest.fn(),
      });
      expect(IrisClient.spawn).toHaveBeenLastCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({ INITIAL_AGENT_MODE: "workspace-write" }),
        }),
      );

      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        approvalMode: "Bypass Approvals",
        onSessionUpdate: jest.fn(),
      });
      expect(IrisClient.spawn).toHaveBeenLastCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({ INITIAL_AGENT_MODE: "agent" }),
        }),
      );
    });

    it("overrides an inherited Codex agent mode with the selected approval mode", async () => {
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      process.env.INITIAL_AGENT_MODE = "agent";
      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        approvalMode: "Default Approvals",
        onSessionUpdate: jest.fn(),
      });
      expect(IrisClient.spawn).toHaveBeenLastCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({ INITIAL_AGENT_MODE: "workspace-write" }),
        }),
      );

      process.env.INITIAL_AGENT_MODE = "workspace-write";
      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        approvalMode: "Bypass Approvals",
        onSessionUpdate: jest.fn(),
      });
      expect(IrisClient.spawn).toHaveBeenLastCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({ INITIAL_AGENT_MODE: "agent" }),
        }),
      );
    });

    it("prefers the Codex key and filters malformed values", async () => {      expect(sanitizeApiKeys({ CODEX_API_KEY: "  codex-key  " })).toEqual({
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

    it("isolates Codex from unrelated provider and inherited credentials", async () => {
      process.env.ANTHROPIC_API_KEY = "private-anthropic-key";
      process.env.GITHUB_TOKEN = "private-github-token";
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      await AcpClient.spawn({
        agentId: "codex",
        workspace: process.cwd(),
        apiKeys: { OPENAI_API_KEY: "openai-key", ANTHROPIC_API_KEY: "request-anthropic-key" },
        onSessionUpdate: jest.fn(),
      });
      const env = (IrisClient.spawn as jest.Mock).mock.calls[0][0].env;
      expect(env.OPENAI_API_KEY).toBe("openai-key");
      expect(env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(env.GITHUB_TOKEN).toBeUndefined();
    });

    it("removes a revoked hydrated desktop key without discarding a genuine environment key", async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-keys-"));
      const dbPath = path.join(dir, "iris_settings.db");
      fs.writeFileSync(dbPath, "");
      process.env.TAURI_BUNDLED = "1";
      process.env.IRIS_ACP_DESKTOP_KEYS_DB_PATH = dbPath;
      (open as jest.Mock).mockResolvedValue({
        exec: jest.fn(async () => undefined),
        get: jest.fn()
          .mockResolvedValueOnce({ value: JSON.stringify({
            CODEX_API_KEY: "saved-key", ANTHROPIC_API_KEY: "private-desktop-key",
          }) })
          .mockResolvedValueOnce({ value: JSON.stringify({
            CODEX_API_KEY: "saved-key", ANTHROPIC_API_KEY: "private-desktop-key",
          }) })
          .mockResolvedValue({ value: "{}" }),
        close: jest.fn(async () => undefined),
      });
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: { close: jest.fn(async () => undefined) },
        process: { pid: 9999 },
      });

      try {
        expect(await hydrateDesktopApiKeys()).toContain("CODEX_API_KEY");
        expect(process.env.CODEX_API_KEY).toBe("saved-key");

        await AcpClient.spawn({
          agentId: "codex", workspace: process.cwd(), onSessionUpdate: jest.fn(),
        });
        expect((IrisClient.spawn as jest.Mock).mock.calls[0][0].env.CODEX_API_KEY).toBe("saved-key");
        expect((IrisClient.spawn as jest.Mock).mock.calls[0][0].env.ANTHROPIC_API_KEY).toBeUndefined();

        await AcpClient.spawn({
          agentId: "codex", workspace: process.cwd(), onSessionUpdate: jest.fn(),
        });
        expect(process.env.CODEX_API_KEY).toBeUndefined();
        expect((IrisClient.spawn as jest.Mock).mock.calls[1][0].env.CODEX_API_KEY).toBeUndefined();

        process.env.CODEX_API_KEY = "real-environment-key";
        await AcpClient.spawn({
          agentId: "codex", workspace: process.cwd(), onSessionUpdate: jest.fn(),
        });
        expect((IrisClient.spawn as jest.Mock).mock.calls[2][0].env.CODEX_API_KEY)
          .toBe("real-environment-key");
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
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

  describe("permission request classification", () => {
    it("treats requests carrying a command as terminal confirmations", () => {
      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            toolCallId: "call-1",
            title: "Run command",
            rawInput: { command: "npm test", cwd: "/tmp" },
          },
          options: [],
        }),
      ).toEqual({
        kind: "command",
        command: "npm test",
        toolName: "runTerminalCommand",
        rawInput: { command: "npm test", cwd: "/tmp" },
        paths: [],
      });
    });

    it("quotes argv-style commands without treating arguments as shell source", () => {
      const command = classifyAcpPermissionRequest({
        toolCall: { rawInput: { command: ["printf", "%s\\n", "hello world", "$(echo injected); && 'quote'"] } },
        options: [],
      }).command;
      if (process.platform === "win32") {
        expect(command).toBe("& 'printf' '%s\\n' 'hello world' '$(echo injected); && ''quote'''");
      } else {
        expect(execFileSync("sh", ["-c", command], { encoding: "utf8" })).toBe(
          "hello world\n$(echo injected); && 'quote'\n",
        );
      }
    });

    it("ignores command-summary names that are not tool identifiers", () => {
      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            name: "touch /tmp/demo.txt",
            rawInput: { command: "touch /tmp/demo.txt" },
          },
          options: [],
        }).toolName,
      ).toBe("runTerminalCommand");

      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            name: "executeCommand",
            rawInput: { command: "npm test" },
          },
          options: [],
        }).toolName,
      ).toBe("executeCommand");

      expect(
        classifyAcpPermissionRequest({
          toolCall: { name: "ls", rawInput: { command: "ls" } },
          options: [],
        }).toolName,
      ).toBe("runTerminalCommand");
      expect(
        classifyAcpPermissionRequest({
          toolCall: { name: "ls", rawInput: { command: ["ls", "-l"] } },
          options: [],
        }).toolName,
      ).toBe("runTerminalCommand");
    });

    it("recognizes Codex file change requests", () => {
      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            toolCallId: "call-2",
            title: "Editing files",
            kind: "edit",
          },
          options: [],
        }).kind,
      ).toBe("file_change");
    });

    it("classifies the Iris agent's terminal permission request unchanged", () => {
      // Shape emitted by @4onstudios/iris-agent's acpServer: title is the bare
      // tool name, kind comes from toToolKind, args arrive as rawInput.
      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            toolCallId: "iris-1",
            title: "runTerminalCommand",
            kind: "execute",
            status: "pending",
            rawInput: { command: "rm -rf build" },
          },
          options: [],
        }),
      ).toEqual({
        kind: "command",
        command: "rm -rf build",
        toolName: "runTerminalCommand",
        rawInput: { command: "rm -rf build" },
        paths: [],
      });
    });

    it("collects the absolute paths a file change would touch", () => {
      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            toolCallId: "call-4",
            title: "Editing files",
            kind: "edit",
            locations: [
              { path: "/repo/src/a.ts" },
              { path: "  " },
              null,
              { path: null },
              { path: "/repo/src/b.ts" },
            ],
          },
          options: [],
        }).paths,
      ).toEqual(["/repo/src/a.ts", "/repo/src/b.ts"]);
    });

    it("does not treat Iris edit-kind tools as Codex file changes", () => {
      // toToolKind maps any tool name containing "write"/"edit" to kind "edit",
      // so this must not fall into the auto-approved file-change branch.
      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            toolCallId: "iris-2",
            title: "writeFile",
            kind: "edit",
            rawInput: { filePath: "a.ts", content: "x" },
          },
          options: [],
        }).kind,
      ).toBe("other");
    });

    it("classifies commandless, non-edit requests as other", () => {
      expect(
        classifyAcpPermissionRequest({
          toolCall: {
            toolCallId: "call-3",
            title: "Allow additional permissions",
            kind: "execute",
            rawInput: { additionalPermissions: ["network"] },
          },
          options: [],
        }).kind,
      ).toBe("other");
    });
  });

  it("approves Codex file change requests instead of showing a terminal confirmation", async () => {
    let capturedOnRequestPermission: ((request: any) => Promise<any>) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnRequestPermission = options.onRequestPermission;
      return {
        client: {
          openSession: jest.fn(async () => "session-777"),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 },
      };
    });

    const receivedUpdates: any[] = [];
    await AcpClient.spawn({
      agentId: "codex",
      workspace: process.cwd(),
      approvalMode: "Default Approvals",
      onSessionUpdate: (notification) => {
        receivedUpdates.push(notification);
      },
    });

    const outcome = await capturedOnRequestPermission!({
      sessionId: "session-777",
      toolCall: {
        toolCallId: "codex-edit-1",
        title: "Editing files",
        kind: "edit",
        locations: [{ path: path.join(process.cwd(), "src", "demo.ts") }],
      },
      options: [
        { optionId: "approve", name: "Yes", kind: "allow_once" },
        { optionId: "deny", name: "No", kind: "reject_once" },
      ],
    });

    expect(outcome).toEqual({ outcome: "selected", optionId: "approve" });
    expect(receivedUpdates).toEqual([]);
  });

  describe("file change workspace containment", () => {
    const spawnWithPermissionCapture = async (
      workspace = process.cwd(),
      approvalMode = "Default Approvals",
    ) => {
      let capturedOnRequestPermission: ((request: any) => Promise<any>) | undefined;

      (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
        capturedOnRequestPermission = options.onRequestPermission;
        return {
          client: {
            openSession: jest.fn(async () => "session-gate"),
            prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
            close: jest.fn(async () => undefined),
          },
          process: { pid: 9999 },
        };
      });

      await AcpClient.spawn({
        agentId: "codex",
        workspace,
        approvalMode,
        onSessionUpdate: () => undefined,
      });

      return capturedOnRequestPermission!;
    };

    const requestForPaths = (paths: string[]) => ({
      sessionId: "session-gate",
      toolCall: {
        toolCallId: "codex-edit-gate",
        title: "Editing files",
        kind: "edit",
        locations: paths.map((candidate) => ({ path: candidate })),
      },
      options: [
        { optionId: "approve", name: "Yes", kind: "allow_once" },
        { optionId: "deny", name: "No", kind: "reject_once" },
      ],
    });

    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
      warnSpy.mockRestore();
    });

    it("recognizes paths inside the workspace", () => {
      expect(isPathInsideWorkspace("/repo/src/a.ts", "/repo")).toBe(true);
      expect(isPathInsideWorkspace("src/a.ts", "/repo")).toBe(true);
      expect(isPathInsideWorkspace("/repo", "/repo")).toBe(true);
      expect(isPathInsideWorkspace("/repo/nested/../src/a.ts", "/repo")).toBe(true);
    });

    it("rejects escapes, siblings, and empty inputs", () => {
      expect(isPathInsideWorkspace("/repo/../etc/passwd", "/repo")).toBe(false);
      expect(isPathInsideWorkspace("../etc/passwd", "/repo")).toBe(false);
      expect(isPathInsideWorkspace("/repo-other/src/a.ts", "/repo")).toBe(false);
      expect(isPathInsideWorkspace("", "/repo")).toBe(false);
      expect(isPathInsideWorkspace("/repo/src/a.ts", "")).toBe(false);
    });

    it("does not let a symlink escape the workspace", () => {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "iris-ws-")));
      const workspace = path.join(root, "workspace");
      const outside = path.join(root, "outside");
      fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
      fs.mkdirSync(outside, { recursive: true });
      fs.symlinkSync(outside, path.join(workspace, "link"));

      try {
        expect(isPathInsideWorkspace(path.join(workspace, "src", "a.ts"), workspace)).toBe(true);
        // Existing file reached through the link, and a not-yet-created file in
        // the linked directory — both really live outside the workspace.
        fs.writeFileSync(path.join(outside, "existing.ts"), "x");
        expect(isPathInsideWorkspace(path.join(workspace, "link", "existing.ts"), workspace)).toBe(
          false,
        );
        expect(isPathInsideWorkspace(path.join(workspace, "link", "new.ts"), workspace)).toBe(false);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });

    it("resolves symlinks before traversing parent components", () => {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "iris-ws-parent-")));
      const workspace = path.join(root, "workspace");
      const outside = path.join(root, "outside");
      fs.mkdirSync(workspace);
      fs.mkdirSync(path.join(outside, "nested"), { recursive: true });
      fs.symlinkSync(path.join(outside, "nested"), path.join(workspace, "link"));

      try {
        expect(isPathInsideWorkspace(`${workspace}/link/../secret.txt`, workspace)).toBe(false);
        expect(isPathInsideWorkspace("link/../secret.txt", workspace)).toBe(false);
        expect(isPathInsideWorkspace(`${workspace}/link/../nested/new.txt`, workspace)).toBe(false);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });

    it("denies a file-change permission through a symlink and parent component", async () => {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "iris-ws-approval-")));
      const workspace = path.join(root, "workspace");
      const outside = path.join(root, "outside");
      fs.mkdirSync(workspace);
      fs.mkdirSync(path.join(outside, "nested"), { recursive: true });
      fs.symlinkSync(path.join(outside, "nested"), path.join(workspace, "link"));

      try {
        const onRequestPermission = await spawnWithPermissionCapture(workspace);
        const outcome = await onRequestPermission(
          requestForPaths([`${workspace}/link/../secret.txt`]),
        );
        expect(outcome).toEqual({ outcome: "selected", optionId: "deny" });
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });

    it("accepts a workspace that is itself reached through a symlink", () => {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "iris-ws-link-")));
      const real = path.join(root, "real");
      const linked = path.join(root, "linked");
      fs.mkdirSync(path.join(real, "src"), { recursive: true });
      fs.symlinkSync(real, linked);

      try {
        expect(isPathInsideWorkspace(path.join(real, "src", "a.ts"), linked)).toBe(true);
        expect(isPathInsideWorkspace(path.join(linked, "src", "a.ts"), linked)).toBe(true);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });

    it("denies file changes that reach outside the workspace", async () => {
      const onRequestPermission = await spawnWithPermissionCapture();

      const outcome = await onRequestPermission(
        requestForPaths([
          path.join(process.cwd(), "src", "demo.ts"),
          path.join(os.tmpdir(), "outside.ts"),
        ]),
      );

      expect(outcome).toEqual({ outcome: "selected", optionId: "deny" });
      expect(warnSpy).toHaveBeenCalled();
    });

    it("denies out-of-workspace file changes even when approvals are bypassed", async () => {
      const onRequestPermission = await spawnWithPermissionCapture(
        process.cwd(),
        "Bypass Approvals",
      );

      expect(
        await onRequestPermission(requestForPaths([path.join(os.tmpdir(), "outside.ts")])),
      ).toEqual({ outcome: "selected", optionId: "deny" });
      expect(
        await onRequestPermission(requestForPaths([])),
      ).toEqual({ outcome: "selected", optionId: "deny" });
      expect(
        await onRequestPermission(requestForPaths([path.join(process.cwd(), "src", "demo.ts")])),
      ).toEqual({ outcome: "selected", optionId: "approve" });
    });

    it.each(["Default Approvals", "Bypass Approvals"])(
      "only grants one-shot file-change permission in %s",
      async (approvalMode) => {
        const onRequestPermission = await spawnWithPermissionCapture(process.cwd(), approvalMode);
        const pathInWorkspace = path.join(process.cwd(), "src", "demo.ts");
        const request = requestForPaths([pathInWorkspace]);

        expect(
          await onRequestPermission({
            ...request,
            options: [
              { optionId: "always", name: "Always Allow", kind: "allow_always" },
              { optionId: "once", name: "Allow Once", kind: "allow_once" },
              { optionId: "deny", name: "Deny", kind: "reject_once" },
            ],
          }),
        ).toEqual({ outcome: "selected", optionId: "once" });

        expect(
          await onRequestPermission({
            ...request,
            options: [
              { optionId: "always", name: "Always Allow", kind: "allow_always" },
              { optionId: "deny", name: "Deny", kind: "reject_once" },
            ],
          }),
        ).toEqual({ outcome: "selected", optionId: "deny" });

        expect(
          await onRequestPermission({
            ...request,
            options: [{ optionId: "always", name: "Always Allow", kind: "allow_always" }],
          }),
        ).toEqual({ outcome: "cancelled" });
      },
    );

    it("rejects dangling symlinks instead of treating them as workspace children", () => {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "iris-ws-dangling-")));
      const workspace = path.join(root, "workspace");
      fs.mkdirSync(workspace, { recursive: true });
      fs.symlinkSync(path.join(root, "missing"), path.join(workspace, "link"));

      try {
        expect(isPathInsideWorkspace(path.join(workspace, "link", "new.ts"), workspace)).toBe(false);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });

    it("denies file changes that report no paths at all", async () => {
      const onRequestPermission = await spawnWithPermissionCapture();

      const outcome = await onRequestPermission(requestForPaths([]));

      expect(outcome).toEqual({ outcome: "selected", optionId: "deny" });
      expect(warnSpy).toHaveBeenCalled();
    });
  });

  it("does not auto-approve an edit request with no title", () => {
    expect(
      classifyAcpPermissionRequest({
        toolCall: {
          kind: "edit",
          name: "writeFile",
          title: undefined,
        },
        options: [],
      }).kind,
    ).toBe("other");
  });

  it("denies commandless permission requests it cannot fulfill", async () => {
    let capturedOnRequestPermission: ((request: any) => Promise<any>) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnRequestPermission = options.onRequestPermission;
      return {
        client: {
          openSession: jest.fn(async () => "session-778"),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 },
      };
    });

    const receivedUpdates: any[] = [];
    await AcpClient.spawn({
      agentId: "codex",
      workspace: process.cwd(),
      approvalMode: "Default Approvals",
      onSessionUpdate: (notification) => {
        receivedUpdates.push(notification);
      },
    });

    const outcome = await capturedOnRequestPermission!({
      sessionId: "session-778",
      toolCall: {
        toolCallId: "codex-perms-1",
        title: "Allow additional permissions",
        kind: "execute",
        rawInput: { additionalPermissions: ["network"] },
      },
      options: [
        { optionId: "approve", name: "Yes", kind: "allow_once" },
        { optionId: "deny", name: "No", kind: "reject_once" },
      ],
    });

    expect(outcome).toEqual({ outcome: "selected", optionId: "deny" });
    expect(receivedUpdates).toEqual([]);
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

  it("cancels and rejects an ACP prompt that exceeds its fixed deadline", async () => {
    jest.useFakeTimers();
    const cancel = jest.fn(async () => undefined);
    const close = jest.fn(async () => undefined);
    const prompt = jest.fn(() => new Promise<never>(() => undefined));
    (IrisClient.spawn as jest.Mock).mockResolvedValue({
      client: {
        openSession: jest.fn(async () => "timeout-session"),
        prompt,
        cancel,
        close,
      },
      process: { pid: 9999 },
    });

    try {
      const pendingPrompt = AcpClient.prompt({
        agentId: "iris",
        workspace: process.cwd(),
        chatSessionKey: "timeout-chat-session",
        prompt: "this prompt will never settle",
        onEvent: () => undefined,
      });

      await jest.advanceTimersByTimeAsync(10 * 60 * 1_000);

      await expect(pendingPrompt).rejects.toThrow(
        "ACP prompt exceeded the 10-minute timeout.",
      );
      expect(prompt).toHaveBeenCalledTimes(1);
      expect(cancel).toHaveBeenCalledTimes(1);
      await jest.runOnlyPendingTimersAsync();
    } finally {
      jest.useRealTimers();
    }
  });

  it("aborts ACP client setup and does not reuse a late session handshake", async () => {
    const controller = new AbortController();
    const firstClose = jest.fn(async () => undefined);
    let releaseFirstHandshake: ((sessionId: string) => void) | undefined;
    let markHandshakeStarted: (() => void) | undefined;
    const handshakeStarted = new Promise<void>((resolve) => {
      markHandshakeStarted = resolve;
    });
    (IrisClient.spawn as jest.Mock)
      .mockImplementationOnce(async () => ({
        client: {
          openSession: jest.fn(() => {
            markHandshakeStarted?.();
            return new Promise<string>((resolve) => {
              releaseFirstHandshake = resolve;
            });
          }),
          close: firstClose,
        },
        process: { pid: 9999 },
      }))
      .mockImplementationOnce(async () => ({
        client: {
          openSession: jest.fn(async () => "replacement-session"),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          cancel: jest.fn(async () => undefined),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9998 },
      }));

    const request = {
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "aborted-setup-chat-session",
      prompt: "setup may hang",
      onEvent: () => undefined,
    };
    const pendingPrompt = AcpClient.prompt({
      ...request,
      abortSignal: controller.signal,
    });

    await handshakeStarted;
    controller.abort();
    await expect(pendingPrompt).rejects.toThrow("Turn cancelled");
    expect(firstClose).toHaveBeenCalledTimes(1);

    releaseFirstHandshake?.("late-session");
    await expect(AcpClient.prompt({
      ...request,
      prompt: "use a fresh client",
    })).resolves.toMatchObject({ sessionId: "replacement-session" });
    expect(IrisClient.spawn).toHaveBeenCalledTimes(2);
    expect(firstClose).toHaveBeenCalledTimes(1);
  });

  it("applies the fixed deadline while ACP session setup is pending", async () => {
    jest.useFakeTimers();
    const close = jest.fn(async () => undefined);
    let markHandshakeStarted: (() => void) | undefined;
    const handshakeStarted = new Promise<void>((resolve) => {
      markHandshakeStarted = resolve;
    });
    const openSession = jest.fn(() => {
      markHandshakeStarted?.();
      return new Promise<string>(() => undefined);
    });
    (IrisClient.spawn as jest.Mock).mockResolvedValue({
      client: {
        openSession,
        prompt: jest.fn(),
        close,
      },
      process: { pid: 9999 },
    });

    try {
      const pendingPrompt = AcpClient.prompt({
        agentId: "iris",
        workspace: process.cwd(),
        chatSessionKey: "timeout-setup-chat-session",
        prompt: "setup will never settle",
        onEvent: () => undefined,
      });
      const expectedRejection = expect(pendingPrompt).rejects.toThrow(
        "ACP prompt exceeded the 10-minute timeout.",
      );

      await handshakeStarted;
      await jest.advanceTimersByTimeAsync(10 * 60 * 1_000);
      await expectedRejection;
      expect(openSession).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("rejects a queued ACP prompt immediately when its signal aborts", async () => {
    const firstController = new AbortController();
    const queuedController = new AbortController();
    let markPromptStarted: (() => void) | undefined;
    const promptStarted = new Promise<void>((resolve) => {
      markPromptStarted = resolve;
    });
    const firstPromptCall = jest.fn(() => {
      markPromptStarted?.();
      return new Promise<never>(() => undefined);
    });
    const thirdPromptCall = jest.fn(async () => ({ stopReason: "end_turn" }));
    (IrisClient.spawn as jest.Mock)
      .mockImplementationOnce(async () => ({
        client: {
          openSession: jest.fn(async () => "locked-session"),
          prompt: firstPromptCall,
          cancel: jest.fn(async () => undefined),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9999 },
      }))
      .mockImplementationOnce(async () => ({
        client: {
          openSession: jest.fn(async () => "third-session"),
          prompt: thirdPromptCall,
          cancel: jest.fn(async () => undefined),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9998 },
      }));

    const request = {
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "queued-abort-chat-session",
      prompt: "first turn",
      onEvent: () => undefined,
    };
    const firstPrompt = AcpClient.prompt({
      ...request,
      abortSignal: firstController.signal,
    });
    await promptStarted;
    const queuedPrompt = AcpClient.prompt({
      ...request,
      prompt: "queued turn",
      abortSignal: queuedController.signal,
    });

    queuedController.abort();
    await expect(queuedPrompt).rejects.toThrow("Turn cancelled");
    const thirdPrompt = AcpClient.prompt({
      ...request,
      prompt: "third turn",
    });
    await Promise.resolve();
    expect(firstPromptCall).toHaveBeenCalledTimes(1);
    expect(thirdPromptCall).not.toHaveBeenCalled();
    expect(IrisClient.spawn).toHaveBeenCalledTimes(1);

    firstController.abort();
    await expect(firstPrompt).rejects.toThrow("Turn cancelled");
    await expect(thirdPrompt).resolves.toMatchObject({
      sessionId: "third-session",
    });
    expect(thirdPromptCall).toHaveBeenCalledTimes(1);
  });

  it("discards an ACP client when abort interrupts an unsettled prompt", async () => {
    const cancel = jest.fn(async () => undefined);
    let firstOnSessionUpdate: ((notification: any) => void) | undefined;
    let secondOnSessionUpdate: ((notification: any) => void) | undefined;
    let markPromptStarted: (() => void) | undefined;
    const promptStarted = new Promise<void>((resolve) => {
      markPromptStarted = resolve;
    });
    const firstPrompt = jest.fn(() => {
      markPromptStarted?.();
      return new Promise<never>(() => undefined);
    });
    const secondPrompt = jest.fn(async () => {
      firstOnSessionUpdate?.({
        sessionId: "aborted-session",
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "stale event" },
        },
      });
      secondOnSessionUpdate?.({
        sessionId: "replacement-session",
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "fresh event" },
        },
      });
      return { stopReason: "end_turn" };
    });
    (IrisClient.spawn as jest.Mock)
      .mockImplementationOnce(async (options: any) => {
        firstOnSessionUpdate = options.onSessionUpdate;
        return {
          client: {
            openSession: jest.fn(async () => "aborted-session"),
            prompt: firstPrompt,
            cancel,
            close: jest.fn(async () => undefined),
          },
          process: { pid: 9999 },
        };
      })
      .mockImplementationOnce(async (options: any) => {
        secondOnSessionUpdate = options.onSessionUpdate;
        return {
          client: {
            openSession: jest.fn(async () => "replacement-session"),
            prompt: secondPrompt,
            cancel: jest.fn(async () => undefined),
            close: jest.fn(async () => undefined),
          },
          process: { pid: 9998 },
        };
      });

    const controller = new AbortController();
    const request = {
      agentId: "iris",
      workspace: process.cwd(),
      chatSessionKey: "aborted-chat-session",
      prompt: "this prompt will never settle",
      onEvent: () => undefined,
    };

    const pendingPrompt = AcpClient.prompt({
      ...request,
      abortSignal: controller.signal,
    });
    await promptStarted;
    const nextPrompt = AcpClient.prompt({
      ...request,
      prompt: "a fresh turn",
    });
    await Promise.resolve();
    expect(IrisClient.spawn).toHaveBeenCalledTimes(1);
    controller.abort();

    await expect(pendingPrompt).rejects.toThrow("Turn cancelled");
    expect(cancel).toHaveBeenCalledTimes(1);

    await expect(nextPrompt).resolves.toMatchObject({
      sessionId: "replacement-session",
      response: "fresh event",
    });
    expect(IrisClient.spawn).toHaveBeenCalledTimes(2);
    expect(firstPrompt).toHaveBeenCalledTimes(1);
    expect(secondPrompt).toHaveBeenCalledTimes(1);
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
        result: {
          success: false,
          filePath: deletedPath,
          deleted: true,
          error: expect.stringContaining("complete previous contents"),
        },
      });
      expect(deleted.result).not.toHaveProperty("oldContent");
      expect(isFileMutationDiffPayload(deleted.result)).toBe(false);
      expect(isFileMutationDiffPayload(updated.result)).toBe(true);
      expect(isFileMutationDiffPayload(created.result)).toBe(true);
      expect(
        emittedEvents.filter((event) => event.type === "tool_result").map((event) => event.payload.name),
      ).toEqual(["editFile", "writeFile", "deleteFile"]);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("keeps deletes of empty files reviewable", async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-empty-"));
    const deletedPath = path.join(workspace, "empty.ts");
    let capturedOnSessionUpdate: ((notification: any) => void) | undefined;

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnSessionUpdate = options.onSessionUpdate;
      return {
        client: {
          openSession: jest.fn(async () => "codex-empty-session"),
          prompt: jest.fn(async () => {
            capturedOnSessionUpdate!({
              sessionId: "codex-empty-session",
              update: {
                sessionUpdate: "tool_call",
                toolCallId: "patch-empty",
                title: "Editing files",
                kind: "edit",
                status: "completed",
                content: [
                  {
                    type: "diff",
                    path: deletedPath,
                    oldText: "",
                    newText: "",
                    _meta: { kind: "delete" },
                  },
                ],
              },
            });

            return { stopReason: "end_turn" };
          }),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9997 },
      };
    });

    try {
      const result = await AcpClient.prompt({
        agentId: "codex",
        workspace,
        chatSessionKey: "codex-empty-session",
        prompt: "delete the empty file",
        onEvent: () => undefined,
      });

      const [deleted] = result.toolResults as any[];
      expect(deleted).toMatchObject({
        name: "deleteFile",
        result: { success: true, deleted: true, fileExisted: true, oldContent: "" },
      });
      // An empty file is still a real deletion, so it must reach Keep/Undo.
      expect(isFileMutationDiffPayload(deleted.result)).toBe(true);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("rejects a completed edit outside the workspace without reading or reporting a mutation", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-outside-"));
    const workspace = path.join(root, "workspace");
    fs.mkdirSync(workspace);
    const outside = path.join(root, "private.ts");
    fs.writeFileSync(outside, "private contents\n");
    let capturedOnSessionUpdate: ((notification: any) => void) | undefined;
    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnSessionUpdate = options.onSessionUpdate;
      return {
        client: {
          openSession: jest.fn(async () => "codex-outside-session"),
          prompt: jest.fn(async () => {
            capturedOnSessionUpdate!({
              sessionId: "codex-outside-session",
              update: {
                sessionUpdate: "tool_call",
                toolCallId: "patch-outside",
                kind: "edit",
                status: "completed",
                content: [{ type: "diff", path: outside, oldText: "previous\n", newText: "private contents\n" }],
              },
            });
            return { stopReason: "end_turn" };
          }),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9996 },
      };
    });

    try {
      const readSpy = jest.spyOn(fs, "readFileSync");
      const events: any[] = [];
      try {
        const result = await AcpClient.prompt({
          agentId: "codex",
          workspace,
          chatSessionKey: "codex-outside-session",
          prompt: "edit files",
          onEvent: (event) => events.push(event),
        });
        expect(result.toolResults).toEqual([
          expect.objectContaining({
            status: "failed",
            args: {},
            result: { success: false, error: "ACP file change is outside the workspace" },
          }),
        ]);
        expect(result.toolCalls?.[0]).toMatchObject({ args: {} });
        expect(readSpy).not.toHaveBeenCalledWith(outside, "utf8");
        expect(JSON.stringify(events)).not.toContain("private contents");
        expect(JSON.stringify(events)).not.toContain(outside);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects edits through a symlink outside the workspace before reading", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-linked-"));
    const workspace = path.join(root, "workspace");
    const outside = path.join(root, "outside");
    fs.mkdirSync(workspace);
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(workspace, "link"));
    fs.writeFileSync(path.join(outside, "private.ts"), "secret\n");
    try {
      const fileChange = extractAcpFileChangeToolCall({
        kind: "edit",
        content: [{
          type: "diff", path: "link/private.ts", oldText: "old\n", newText: "secret\n",
        }],
      });
      expect(buildAcpFileChangeResults({
        fileChange: fileChange!,
        toolCallId: "linked-edit",
        rawInput: {},
        rawOutput: {},
        workspace,
      })[0]).toMatchObject({ status: "failed", result: { success: false } });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not invent prior contents for a location-only delete", () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-unrecoverable-"));
    const deletedPath = path.join(workspace, "deleted.ts");
    try {
      const fileChange = extractAcpFileChangeToolCall({
        kind: "delete",
        locations: [{ path: deletedPath }],
      });
      expect(fileChange).not.toBeNull();
      const [deleted] = buildAcpFileChangeResults({
        fileChange: fileChange!,
        toolCallId: "delete-1",
        rawInput: {},
        rawOutput: {},
        workspace,
      });
      expect(deleted.result).toMatchObject({
        success: false,
        deleted: true,
        error: expect.stringContaining("complete previous contents"),
      });
      expect(isFileMutationDiffPayload(deleted.result)).toBe(false);
      expect(deleted.result).not.toHaveProperty("oldContent");
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("does not offer Keep/Undo for missing files with incomplete deletion hunks", () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-deleted-hunks-"));
    const deletedPath = path.join(workspace, "deleted.ts");
    try {
      for (const hunks of [
        [{ oldText: "removed line\n", newText: "" }],
        [
          { oldText: "first removed line\n", newText: "" },
          { oldText: "second removed line\n", newText: "" },
        ],
      ]) {
        const [deleted] = buildAcpFileChangeResults({
          fileChange: { toolName: "deleteFile", changes: [
            { path: deletedPath, kind: "delete", hunks },
          ] },
          toolCallId: "deleted-hunks",
          rawInput: {},
          rawOutput: {},
          workspace,
        });
        expect(deleted.result).toMatchObject({
          success: false,
          deleted: true,
          error: expect.stringContaining("complete previous contents"),
        });
        expect(deleted.result).not.toHaveProperty("oldContent");
        expect(isFileMutationDiffPayload(deleted.result)).toBe(false);
      }
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("uses the full on-disk content instead of partial deletion hunks when available", () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-delete-disk-"));
    const deletedPath = path.join(workspace, "deleted.ts");
    const fullContent = "first removed line\nunchanged content\nsecond removed line\n";
    fs.writeFileSync(deletedPath, fullContent);
    try {
      const [deleted] = buildAcpFileChangeResults({
        fileChange: { toolName: "deleteFile", changes: [{
          path: deletedPath,
          kind: "delete",
          hunks: [
            { oldText: "first removed line\n", newText: "" },
            { oldText: "second removed line\n", newText: "" },
          ],
        }] },
        toolCallId: "delete-disk",
        rawInput: {},
        rawOutput: {},
        workspace,
      });
      expect(deleted.result).toMatchObject({
        success: true,
        deleted: true,
        oldContent: fullContent,
        newContent: "",
      });
      expect(isFileMutationDiffPayload(deleted.result)).toBe(true);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("preserves an empty-file creation and an edit clearing the whole file", () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-empty-change-"));
    const added = path.join(workspace, "created.ts");
    const cleared = path.join(workspace, "cleared.ts");
    fs.writeFileSync(added, "");
    fs.writeFileSync(cleared, "");

    try {
      const fileChange = extractAcpFileChangeToolCall({
        kind: "edit",
        content: [
          { type: "diff", path: added, oldText: null, newText: "", _meta: { kind: "add" } },
          { type: "diff", path: cleared, oldText: "before\n", newText: "", _meta: { kind: "update" } },
        ],
      });
      expect(fileChange).not.toBeNull();
      const [createdResult, clearedResult] = buildAcpFileChangeResults({
        fileChange: fileChange!,
        toolCallId: "empty-1",
        rawInput: {},
        rawOutput: {},
        workspace,
      });
      expect(createdResult.result).toMatchObject({
        fileExisted: false, oldContent: "", newContent: "",
      });
      expect(clearedResult.result).toMatchObject({
        fileExisted: true, oldContent: "before\n", newContent: "",
      });
      expect(isFileMutationDiffPayload(createdResult.result)).toBe(true);
      expect(isFileMutationDiffPayload(clearedResult.result)).toBe(true);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("reports an unreconstructable deletion-only hunk instead of a successful mutation", () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "iris-codex-partial-"));
    const filePath = path.join(workspace, "partial.ts");
    fs.writeFileSync(filePath, "remaining\n");

    try {
      const fileChange = extractAcpFileChangeToolCall({
        kind: "edit",
        content: [
          { type: "diff", path: filePath, oldText: "removed\n", newText: "", _meta: { kind: "update" } },
        ],
      });
      expect(fileChange).not.toBeNull();
      const [result] = buildAcpFileChangeResults({
        fileChange: fileChange!,
        toolCallId: "partial-1",
        rawInput: {},
        rawOutput: {},
        workspace,
      });
      expect(result.result).toMatchObject({
        success: false,
        error: expect.stringContaining("Could not reconstruct"),
      });
      expect(isFileMutationDiffPayload(result.result)).toBe(false);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("maps Codex command tool calls onto the canonical terminal tool name", async () => {
    let capturedOnSessionUpdate: ((notification: any) => void) | undefined;
    const rawInput = { command: "rm -f ~/codex-approval-demo.txt", cwd: "/tmp" };

    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => {
      capturedOnSessionUpdate = options.onSessionUpdate;
      return {
        client: {
          openSession: jest.fn(async () => "codex-cmd-session"),
          prompt: jest.fn(async () => {
            // Codex labels the tool call with the command text itself.
            capturedOnSessionUpdate!({
              sessionId: "codex-cmd-session",
              update: {
                sessionUpdate: "tool_call",
                toolCallId: "exec-1",
                name: "rm -f ~/codex-approval-demo.txt",
                kind: "execute",
                status: "pending",
                rawInput,
              },
            });
            capturedOnSessionUpdate!({
              sessionId: "codex-cmd-session",
              update: {
                sessionUpdate: "tool_call_update",
                toolCallId: "exec-1",
                status: "completed",
                rawOutput: { output: "" },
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
      agentId: "codex",
      workspace: process.cwd(),
      chatSessionKey: "codex-cmd-session",
      prompt: "remove the demo file",
      onEvent: jest.fn(),
    });

    expect(result.toolCalls).toEqual([
      expect.objectContaining({ name: "runTerminalCommand", toolCallId: "exec-1", args: rawInput }),
    ]);
    expect(result.toolResults).toEqual([
      expect.objectContaining({ name: "runTerminalCommand", status: "completed" }),
    ]);
  });

  it.each([
    ["ls", { command: "ls" }],
    ["pwd", { cmd: "pwd" }],
    ["ls", { command: ["ls", "-la"] }],
  ])("maps the one-word command summary %s to the terminal tool", async (name, rawInput) => {
    (IrisClient.spawn as jest.Mock).mockImplementation(async (options: any) => ({
      client: {
        openSession: jest.fn(async () => "one-word-session"),
        prompt: jest.fn(async () => {
          options.onSessionUpdate({
            sessionId: "one-word-session",
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "one-word-command",
              name,
              kind: "execute",
              status: "pending",
              rawInput,
            },
          });
          options.onSessionUpdate({
            sessionId: "one-word-session",
            update: {
              sessionUpdate: "tool_call_update",
              toolCallId: "one-word-command",
              status: "completed",
            },
          });
          return { stopReason: "end_turn" };
        }),
        close: jest.fn(async () => undefined),
      },
      process: { pid: 9997 },
    }));

    const result = await AcpClient.prompt({
      agentId: "codex",
      workspace: process.cwd(),
      chatSessionKey: `one-word-${name}-${JSON.stringify(rawInput)}`,
      prompt: "run the command",
      onEvent: jest.fn(),
    });

    expect(result.toolCalls).toEqual([
      expect.objectContaining({ name: "runTerminalCommand", args: rawInput }),
    ]);
    expect(result.toolResults).toEqual([
      expect.objectContaining({ name: "runTerminalCommand", args: rawInput }),
    ]);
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

  describe("agent process teardown", () => {
    const makeFakeChild = (overrides: Record<string, unknown> = {}) => {
      const listeners = new Map<string, Array<(...args: any[]) => void>>();
      return {
        pid: 4242,
        exitCode: null as number | null,
        signalCode: null as string | null,
        kill: jest.fn(),
        once: jest.fn((event: string, handler: (...args: any[]) => void) => {
          listeners.set(event, [...(listeners.get(event) ?? []), handler]);
        }),
        emit: (event: string, ...args: any[]) => {
          for (const handler of listeners.get(event) ?? []) {
            handler(...args);
          }
        },
        ...overrides,
      };
    };

    const spawnWithChild = async (child: any, close: jest.Mock) => {
      (IrisClient.spawn as jest.Mock).mockImplementation(async () => ({
        client: {
          openSession: jest.fn(async () => "teardown-session"),
          prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
          close,
        },
        process: child,
      }));

      await AcpClient.getOrCreateManagedClient({
        agentId: "codex",
        workspace: process.cwd(),
        chatSessionKey: "teardown-chat",
        onSessionUpdate: () => undefined,
      });
    };

    it("kills the agent child process when closing all clients", async () => {
      const close = jest.fn(async () => undefined);
      const child = makeFakeChild();
      await spawnWithChild(child, close);

      const closeAll = AcpClient.closeAll();
      // The child acknowledges SIGTERM, so shutdown must not wait for the grace
      // period to elapse before resolving.
      await Promise.resolve();
      child.emit("exit");
      await closeAll;

      expect(close).toHaveBeenCalled();
      expect(child.kill).toHaveBeenCalledWith("SIGTERM");
    });

    it("waits for a session starting during shutdown and closes its child", async () => {
      let finishSession!: (sessionId: string) => void;
      const sessionReady = new Promise<string>((resolve) => { finishSession = resolve; });
      let sessionStarted!: () => void;
      const started = new Promise<void>((resolve) => { sessionStarted = resolve; });
      const close = jest.fn(async () => undefined);
      const child = makeFakeChild();
      child.kill.mockImplementation(() => {
        queueMicrotask(() => child.emit("exit"));
        return true;
      });
      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: {
          openSession: jest.fn(() => {
            sessionStarted();
            return sessionReady;
          }),
          close,
        },
        process: child,
      });

      const options = {
        agentId: "codex",
        workspace: process.cwd(),
        chatSessionKey: "starting-during-shutdown",
        onSessionUpdate: () => undefined,
      };
      const pending = AcpClient.getOrCreateManagedClient(options).catch((error: unknown) => error);
      await started;
      const closeAll = AcpClient.closeAll();
      let finished = false;
      void closeAll.then(() => { finished = true; });
      await Promise.resolve();
      expect(finished).toBe(false);
      await expect(AcpClient.getOrCreateManagedClient(options)).rejects.toThrow("shutting down");

      finishSession("late-session");
      expect(await pending).toEqual(expect.objectContaining({ message: "ACP clients are shutting down" }));
      await closeAll;
      expect(close).toHaveBeenCalledTimes(1);
      expect(child.kill).toHaveBeenCalledWith("SIGTERM");

      (IrisClient.spawn as jest.Mock).mockResolvedValue({
        client: {
          openSession: jest.fn(async () => "fresh-session"),
          close: jest.fn(async () => undefined),
        },
        process: { pid: 9998 },
      });
      const fresh = await AcpClient.getOrCreateManagedClient(options);
      expect(fresh.acpSessionId).toBe("fresh-session");
    });

    it("drains a pending spawn without opening a session after shutdown begins", async () => {
      let finishSpawn!: (spawned: unknown) => void;
      const spawnReady = new Promise((resolve) => { finishSpawn = resolve; });
      const close = jest.fn(async () => undefined);
      const openSession = jest.fn(async () => "too-late-session");
      const child = makeFakeChild();
      child.kill.mockImplementation(() => {
        queueMicrotask(() => child.emit("exit"));
        return true;
      });
      (IrisClient.spawn as jest.Mock).mockReturnValue(spawnReady);

      const pending = AcpClient.getOrCreateManagedClient({
        agentId: "codex",
        workspace: process.cwd(),
        chatSessionKey: "pending-spawn-shutdown",
        onSessionUpdate: () => undefined,
      }).catch((error: unknown) => error);
      await Promise.resolve();
      expect(IrisClient.spawn).toHaveBeenCalledTimes(1);
      const closeAll = AcpClient.closeAll();
      finishSpawn({ client: { openSession, close }, process: child });

      expect(await pending).toEqual(expect.objectContaining({ message: "ACP clients are shutting down" }));
      await closeAll;
      expect(openSession).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(1);
      expect(child.kill).toHaveBeenCalledWith("SIGTERM");
    });

    it("escalates to SIGKILL when the child ignores SIGTERM", async () => {
      jest.useFakeTimers();
      try {
        const close = jest.fn(async () => undefined);
        const child = makeFakeChild();
        await spawnWithChild(child, close);

        const closeAll = AcpClient.closeAll();
        await jest.advanceTimersByTimeAsync(10_000);
        await closeAll;

        expect(child.kill).toHaveBeenCalledWith("SIGTERM");
        expect(child.kill).toHaveBeenCalledWith("SIGKILL");
      } finally {
        jest.useRealTimers();
      }
    });

    it("kills the child when the session handshake fails", async () => {
      const close = jest.fn(async () => undefined);
      const child = makeFakeChild();
      (IrisClient.spawn as jest.Mock).mockImplementation(async () => ({
        client: {
          openSession: jest.fn(async () => {
            throw new Error("authentication rejected");
          }),
          prompt: jest.fn(),
          close,
        },
        process: child,
      }));

      const attempt = AcpClient.getOrCreateManagedClient({
        agentId: "codex",
        workspace: process.cwd(),
        chatSessionKey: "handshake-fail",
        onSessionUpdate: () => undefined,
      }).catch((error: Error) => error);

      // The child never reaches managedClients, so this teardown is the only
      // thing that can stop it.
      await new Promise((resolve) => setTimeout(resolve, 0));
      child.emit("exit");

      expect(await attempt).toBeInstanceOf(Error);
      expect(close).toHaveBeenCalled();
      expect(child.kill).toHaveBeenCalledWith("SIGTERM");
    });

    it("does not signal a child that has already exited", async () => {
      const close = jest.fn(async () => undefined);
      const child = makeFakeChild({ exitCode: 0 });
      await spawnWithChild(child, close);

      await AcpClient.closeAll();

      expect(close).toHaveBeenCalled();
      expect(child.kill).not.toHaveBeenCalled();
    });

    it("still kills the child when a graceful close hangs", async () => {
      jest.useFakeTimers();
      try {
        const close = jest.fn(() => new Promise<void>(() => undefined));
        const child = makeFakeChild();
        await spawnWithChild(child, close);

        const closeAll = AcpClient.closeAll();
        await jest.advanceTimersByTimeAsync(10_000);
        await closeAll;

        expect(child.kill).toHaveBeenCalledWith("SIGTERM");
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it.each(["iris", "codex"])("keys %s client reuse by its effective context-window setting", async (agentId) => {
    let spawnCount = 0;
    (IrisClient.spawn as jest.Mock).mockImplementation(async () => ({
      client: {
        openSession: jest.fn(async () => `context-session-${++spawnCount}`),
        prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
        close: jest.fn(async () => undefined),
      },
      process: { pid: 9999 },
    }));
    const options = {
      agentId,
      workspace: process.cwd(),
      chatSessionKey: `context-budget-${agentId}`,
      modelId: "gpt-4o",
      prompt: "Hello",
      onEvent: () => {},
    };

    await AcpClient.prompt({ ...options, contextWindow: 100_000 });
    await AcpClient.prompt({ ...options, contextWindow: 100_000 });
    expect(spawnCount).toBe(1);
    await AcpClient.prompt({ ...options, contextWindow: 200_000 });
    expect(spawnCount).toBe(agentId === "iris" ? 2 : 1);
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
