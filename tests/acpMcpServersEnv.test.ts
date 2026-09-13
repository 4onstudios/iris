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

import { runIrisAcpAgent } from "../src/agent/acp";
import { createCodingAgent } from "../src/agent/index";

describe("ACP Agent MCP Server Resolution", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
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
});
