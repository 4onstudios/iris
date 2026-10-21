jest.mock("sqlite", () => ({
  open: jest.fn(),
}));

jest.mock("sqlite3", () => ({
  Database: jest.fn(),
}));

jest.mock(
  "@4onstudios/iris-agent",
  () => ({
    startAcpServer: jest.fn(async () => undefined),
  }),
  { virtual: true },
);

jest.mock("../src/agent/index", () => ({
  createCodingAgent: jest.fn(async (modelId, workspacePath, options) => ({
    modelId,
    workspacePath,
    mcpServers: options?.mcpServers,
  })),
}));

jest.mock("../src/agent/acpRuntime", () => ({
  hydrateDesktopApiKeys: jest.fn(async () => undefined),
  assertAcpRuntimeIsConfigured: jest.fn(),
}));

import fs from "node:fs";
import { runIrisAcpAgent, main } from "../src/agent/acp";
import { createCodingAgent } from "../src/agent/index";
import { startAcpServer } from "@4onstudios/iris-agent";

describe("ACP Agent MCP Server Resolution", () => {
  const originalEnv = process.env;
  const originalArgv = process.argv;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    process.argv = [...originalArgv];
  });

  afterAll(() => {
    process.env = originalEnv;
    process.argv = originalArgv;
  });

  it("leaves model token budgets to iris-agent when starting the local ACP runtime", async () => {
    delete process.env.IRIS_AGENT_INPUT_TOKEN_LIMIT;

    await runIrisAcpAgent({
      modelId: "openrouter/openai/gpt-5.3-codex",
      workspacePath: "/tmp/test-workspace",
      mcpServers: [],
    });

    expect(process.env.IRIS_AGENT_INPUT_TOKEN_LIMIT).toBeUndefined();
    expect(createCodingAgent).toHaveBeenCalledWith(
      "openrouter/openai/gpt-5.3-codex",
      "/tmp/test-workspace",
      { mcpServers: [] },
    );
  });

  it("preserves an explicit token budget when starting the local ACP runtime", async () => {
    process.env.IRIS_AGENT_INPUT_TOKEN_LIMIT = "120000";

    await runIrisAcpAgent({
      modelId: "openrouter/openai/gpt-5.3-codex",
      workspacePath: "/tmp/test-workspace",
      mcpServers: [],
    });

    expect(process.env.IRIS_AGENT_INPUT_TOKEN_LIMIT).toBe("120000");
  });

  it("applies --context-window to both ACP sessions and model-aware runtime factories", async () => {
    process.argv = [
      "node", "acp.js", "--context-window", "1.05M",
      "--model", "gpt-4o", "--workspace", "/tmp/context-workspace",
      "--mcp-servers", '[{"name":"rea","command":"rea","args":["mcp"]}]',
    ];

    await main();

    expect(startAcpServer).toHaveBeenCalledWith(
      expect.any(Function),
      "/tmp/context-workspace",
      "gpt-4o",
      { contextWindowTokens: 1_000_000, useMastraObservationalMemory: true },
    );
    const factory = (startAcpServer as jest.Mock).mock.calls.at(-1)?.[0];
    await factory("gemini-3.5-flash", "/tmp/context-workspace");
    expect(createCodingAgent).toHaveBeenCalledWith(
      "gemini-3.5-flash",
      "/tmp/context-workspace",
      {
        contextWindow: 1_000_000,
        useMastraObservationalMemory: true,
        observationalMemorySettings: { model: "gemini-3.5-flash", scope: "thread" },
        mcpServers: [expect.objectContaining({ name: "rea", command: "rea", args: ["mcp"] })],
      },
    );
    await factory();
    expect(createCodingAgent).toHaveBeenLastCalledWith(
      "gpt-4o", "/tmp/context-workspace", expect.objectContaining({ contextWindow: 1_000_000 }),
    );
  });

  it.each(["--context-window=0", "--context-window"])("rejects invalid flag %s before starting ACP", async (flag) => {
    process.argv = ["node", "acp.js", flag];
    await expect(main()).rejects.toThrow("Invalid context window");
    expect(startAcpServer).not.toHaveBeenCalled();
    expect(createCodingAgent).not.toHaveBeenCalled();
  });

  it("loads MCP servers from IRIS_MCP_SERVERS env var when options.mcpServers is omitted", async () => {
    const mcpServersConfig = [
      {
        name: "test-mcp",
        command: "npx",
        args: ["-y", "test-server"],
        env: [{ name: "TEST_VAR", value: "test-val" }],
      },
    ];

    process.env.IRIS_MCP_SERVERS = JSON.stringify(mcpServersConfig);

    await runIrisAcpAgent({
      modelId: "gpt-4o",
      workspacePath: "/tmp/test-workspace",
    });

    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/test-workspace",
      {
        mcpServers: [
          {
            id: "test-mcp",
            name: "test-mcp",
            command: "npx",
            args: ["-y", "test-server"],
            env: {
              TEST_VAR: "test-val",
            },
            headers: {},
            enabled: true,
          },
        ],
      },
    );
  });

  it("prioritizes options.mcpServers over environment variables", async () => {
    process.env.IRIS_MCP_SERVERS = JSON.stringify([
      { name: "env-mcp", command: "node" },
    ]);

    const directMcpServers = [
      {
        id: "options-mcp",
        name: "options-mcp",
        command: "python",
        args: ["server.py"],
        env: {},
        headers: {},
        enabled: true,
      },
    ];

    await runIrisAcpAgent({
      modelId: "gpt-4o",
      workspacePath: "/tmp/test-workspace",
      mcpServers: directMcpServers,
    });

    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/test-workspace",
      {
        mcpServers: directMcpServers,
      },
    );
  });

  it("respects explicitly supplied empty mcpServers array instead of loading environment variables", async () => {
    process.env.IRIS_MCP_SERVERS = JSON.stringify([
      { name: "env-mcp", command: "node" },
    ]);

    await runIrisAcpAgent({
      modelId: "gpt-4o",
      workspacePath: "/tmp/test-workspace",
      mcpServers: [],
    });

    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/test-workspace",
      {
        mcpServers: [],
      },
    );
  });

  it("loads MCP servers from IRIS_MCP_SERVERS_FILE env var when options.mcpServers is omitted", async () => {
    const fileContent = JSON.stringify([
      { name: "env-file-mcp", command: "python" },
    ]);
    const spyRead = jest.spyOn(fs, "readFileSync").mockReturnValue(fileContent);

    process.env.IRIS_MCP_SERVERS_FILE = "/path/to/env-file-servers.json";

    await runIrisAcpAgent({
      modelId: "gpt-4o",
      workspacePath: "/tmp/env-file-workspace",
    });

    expect(spyRead).toHaveBeenCalledWith("/path/to/env-file-servers.json", "utf8");
    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/env-file-workspace",
      {
        mcpServers: [
          {
            id: "env-file-mcp",
            name: "env-file-mcp",
            command: "python",
            args: [],
            env: {},
            headers: {},
            enabled: true,
          },
        ],
      },
    );

    spyRead.mockRestore();
  });

  it("loads MCP servers from AIRIS_MCP_SERVERS_FILE env var when IRIS_MCP_SERVERS_FILE is absent", async () => {
    const fileContent = JSON.stringify([
      { name: "airis-file-mcp", command: "bash" },
    ]);
    const spyRead = jest.spyOn(fs, "readFileSync").mockReturnValue(fileContent);

    process.env.AIRIS_MCP_SERVERS_FILE = "/path/to/airis-env-file.json";

    await runIrisAcpAgent({
      modelId: "gpt-4o",
      workspacePath: "/tmp/airis-env-file-workspace",
    });

    expect(spyRead).toHaveBeenCalledWith("/path/to/airis-env-file.json", "utf8");
    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/airis-env-file-workspace",
      {
        mcpServers: [
          {
            id: "airis-file-mcp",
            name: "airis-file-mcp",
            command: "bash",
            args: [],
            env: {},
            headers: {},
            enabled: true,
          },
        ],
      },
    );

    spyRead.mockRestore();
  });

  it("parses --mcp-servers CLI flag in main() and passes parsed servers", async () => {
    process.argv = [
      "node",
      "acp.js",
      "--mcp-servers=[{\"name\":\"cli-mcp\",\"command\":\"python\"}]",
      "--workspace=/tmp/cli-workspace",
      "--model=gpt-4o-mini",
    ];

    await main();

    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o-mini",
      "/tmp/cli-workspace",
      {
        mcpServers: [
          {
            id: "cli-mcp",
            name: "cli-mcp",
            command: "python",
            args: [],
            env: {},
            headers: {},
            enabled: true,
          },
        ],
      },
    );
  });

  it("parses --mcp-servers-file CLI flag in main() and loads servers from file", async () => {
    const fileContent = JSON.stringify([
      { name: "file-cli-mcp", command: "ruby" },
    ]);
    const spyRead = jest.spyOn(fs, "readFileSync").mockReturnValue(fileContent);

    process.argv = [
      "node",
      "acp.js",
      "--mcp-servers-file=/path/to/servers.json",
      "--workspace=/tmp/file-workspace",
    ];

    await main();

    expect(spyRead).toHaveBeenCalledWith("/path/to/servers.json", "utf8");
    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/file-workspace",
      {
        mcpServers: [
          {
            id: "file-cli-mcp",
            name: "file-cli-mcp",
            command: "ruby",
            args: [],
            env: {},
            headers: {},
            enabled: true,
          },
        ],
      },
    );

    spyRead.mockRestore();
  });

  it("prioritizes --mcp-servers-file over environment variables", async () => {
    const fileContent = JSON.stringify([
      { name: "file-mcp", command: "ruby" },
    ]);
    const spyRead = jest.spyOn(fs, "readFileSync").mockReturnValue(fileContent);

    process.env.IRIS_MCP_SERVERS = JSON.stringify([
      { name: "env-mcp", command: "node" },
    ]);

    process.argv = [
      "node",
      "acp.js",
      "--mcp-servers-file=/path/to/servers.json",
      "--workspace=/tmp/precedence-workspace",
    ];

    await main();

    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/precedence-workspace",
      {
        mcpServers: [
          {
            id: "file-mcp",
            name: "file-mcp",
            command: "ruby",
            args: [],
            env: {},
            headers: {},
            enabled: true,
          },
        ],
      },
    );

    spyRead.mockRestore();
  });

  it("prioritizes --mcp-servers over --mcp-servers-file in CLI args", async () => {
    const fileContent = JSON.stringify([
      { name: "file-mcp", command: "ruby" },
    ]);
    const spyRead = jest.spyOn(fs, "readFileSync").mockReturnValue(fileContent);

    process.argv = [
      "node",
      "acp.js",
      "--mcp-servers=[{\"name\":\"inline-cli-mcp\",\"command\":\"go\"}]",
      "--mcp-servers-file=/path/to/servers.json",
      "--workspace=/tmp/cli-precedence-workspace",
    ];

    await main();

    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/cli-precedence-workspace",
      {
        mcpServers: [
          {
            id: "inline-cli-mcp",
            name: "inline-cli-mcp",
            command: "go",
            args: [],
            env: {},
            headers: {},
            enabled: true,
          },
        ],
      },
    );

    spyRead.mockRestore();
  });

  it("forwards remote MCP URLs and authorization headers from the environment", async () => {
    const headers = {
      Authorization: ["Bearer", "test-access-token"].join(" "),
      "X-Workspace": "team-1",
    };
    process.env.IRIS_MCP_SERVERS = JSON.stringify([
      { name: "remote-mcp", url: "https://example.com/mcp", headers },
    ]);

    await runIrisAcpAgent({
      modelId: "gpt-4o",
      workspacePath: "/tmp/test-workspace",
    });

    expect(createCodingAgent).toHaveBeenCalledWith(
      "gpt-4o",
      "/tmp/test-workspace",
      {
        mcpServers: [{
          id: "remote-mcp",
          name: "remote-mcp",
          command: "",
          url: "https://example.com/mcp",
          transport: "streamable-http",
          args: [],
          env: {},
          headers,
          enabled: true,
        }],
      },
    );
  });
});
