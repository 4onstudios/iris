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
import { parseAcpContextWindow } from "../src/agent/acpAgentConfig";
import { execFileSync } from "node:child_process";

const INPUT_TOKEN_LIMIT_ENV_VAR = "IRIS_AGENT_INPUT_TOKEN_LIMIT";

const spawnEnvFor = async (
  options: Parameters<typeof AcpClient.spawn>[0],
): Promise<Record<string, string>> => {
  (IrisClient.spawn as jest.Mock).mockResolvedValue({
    client: { close: jest.fn(async () => undefined) },
    process: { pid: 4242 },
  });

  await AcpClient.spawn(options);
  return (IrisClient.spawn as jest.Mock).mock.calls.at(-1)?.[0].env;
};

describe("ACP spawn input token budget", () => {
  const originalLimit = process.env[INPUT_TOKEN_LIMIT_ENV_VAR];

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env[INPUT_TOKEN_LIMIT_ENV_VAR];
  });

  afterAll(() => {
    if (originalLimit === undefined) {
      delete process.env[INPUT_TOKEN_LIMIT_ENV_VAR];
    } else {
      process.env[INPUT_TOKEN_LIMIT_ENV_VAR] = originalLimit;
    }
  });

  it.each([
    "openrouter/openai/gpt-5.3-codex",
    "gemini-3.5-flash",
    "local/custom-model",
  ])("lets iris-agent resolve input and output budgets for %s", async (modelId) => {
    const env = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      modelId,
      onSessionUpdate: jest.fn(),
    });

    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBeUndefined();
    expect(env.IRIS_ACP_MODEL_ID).toBe(modelId);
    expect(env.AIRIS_ACP_MODEL_ID).toBe(modelId);
    expect(process.env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBeUndefined();
  });

  it("lets the runtime resolve its default model's budget when no model is selected", async () => {
    const env = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      onSessionUpdate: jest.fn(),
    });

    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBeUndefined();
  });

  it("honors an explicit environment override", async () => {
    process.env[INPUT_TOKEN_LIMIT_ENV_VAR] = "120000";

    const env = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      modelId: "openrouter/openai/gpt-5.3-codex",
      onSessionUpdate: jest.fn(),
    });

    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBe("120000");
  });

  it("does not pin a previous model's computed budget when spawning another model", async () => {
    const firstEnv = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      modelId: "openrouter/openai/gpt-5.3-codex",
      onSessionUpdate: jest.fn(),
    });
    const secondEnv = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      modelId: "openrouter/deepseek/deepseek-v4-flash",
      onSessionUpdate: jest.fn(),
    });

    expect(firstEnv[INPUT_TOKEN_LIMIT_ENV_VAR]).toBeUndefined();
    expect(secondEnv[INPUT_TOKEN_LIMIT_ENV_VAR]).toBeUndefined();
    expect(secondEnv.IRIS_ACP_MODEL_ID).toBe("openrouter/deepseek/deepseek-v4-flash");
  });

  it("leaves agent-managed runtimes untouched", async () => {
    const env = await spawnEnvFor({
      agentId: "codex",
      workspace: process.cwd(),
      modelId: "openrouter/openai/gpt-5.3-codex",
      contextWindow: 100_000,
      onSessionUpdate: jest.fn(),
    });

    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBeUndefined();
    expect((IrisClient.spawn as jest.Mock).mock.calls.at(-1)?.[0].args)
      .not.toContain("--context-window");
  });

  it("passes the selected context window as a launch flag without replacing the input cap", async () => {
    process.env[INPUT_TOKEN_LIMIT_ENV_VAR] = "80000";
    const env = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      modelId: "openrouter/openai/gpt-5.3-codex",
      contextWindow: 100_000,
      onSessionUpdate: jest.fn(),
    });

    expect((IrisClient.spawn as jest.Mock).mock.calls.at(-1)?.[0].args)
      .toEqual(expect.arrayContaining(["--context-window", "100000"]));
    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBe("80000");
  });

  it("omits the context-window flag when no window is supplied", async () => {
    await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      onSessionUpdate: jest.fn(),
    });
    expect((IrisClient.spawn as jest.Mock).mock.calls.at(-1)?.[0].args)
      .not.toContain("--context-window");
  });

  it("caps context windows before launching either the local or packaged agent CLI", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await spawnEnvFor({
        agentId: "iris",
        workspace: process.cwd(),
        contextWindow: 1_050_000,
        onSessionUpdate: jest.fn(),
      });
      expect((IrisClient.spawn as jest.Mock).mock.calls.at(-1)?.[0].args)
        .toEqual(expect.arrayContaining(["--context-window", "1000000"]));
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps MCP configuration in the Iris launch environment", async () => {
    const mcpServers = [
      { id: "rea", name: "rea", command: "rea", args: ["mcp"], env: {}, enabled: true },
      {
        id: "remote", name: "remote", url: "https://example.com/mcp",
        headers: { Authorization: "Bearer test-token" }, enabled: true,
      },
    ];
    const env = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      contextWindow: 100_000,
      mcpServers,
      onSessionUpdate: jest.fn(),
    });
    expect(JSON.parse(env.IRIS_MCP_SERVERS)).toEqual(mcpServers);
    expect(env.AIRIS_MCP_SERVERS).toBe(env.IRIS_MCP_SERVERS);
  });
});

describe("ACP context-window parsing", () => {
  beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ["100K", 100_000],
    ["8.001K", 8_001],
    ["1.001M", 1_000_000],
    ["1.05M", 1_000_000],
    ["8K", 8_000],
    ["1M", 1_000_000],
    [" 100,000 ", 100_000],
    [128_000, 128_000],
    [undefined, undefined],
  ])("parses %s", (input, expected) => {
    expect(parseAcpContextWindow(input)).toBe(expected);
  });

  it.each([0, 7_999, -1, NaN, Infinity, null, {}, "Unknown", "", "100KB", "0.1", "9007199254740992"])(
    "rejects invalid window %s",
    (input) => {
      expect(() => parseAcpContextWindow(input)).toThrow("Invalid context window");
    },
  );

  it("warns when a model window exceeds the runtime maximum", () => {
    expect(parseAcpContextWindow(1_000_001)).toBe(1_000_000);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("1M maximum"));
  });

  it("produces a window accepted by the installed runtime budget resolver", () => {
    const contextWindow = parseAcpContextWindow("1.05M");
    const budget = JSON.parse(execFileSync(process.execPath, [
      "--input-type=module", "-e",
      `
        const entry = import.meta.resolve("@4onstudios/iris-agent/api/agent");
        const { resolveModelContextBudget } = await import(new URL("./helpers/modelTokenLimits.js", entry));
        console.log(JSON.stringify(await resolveModelContextBudget("local/test", {}, Number(process.argv[1]))));
      `,
      String(contextWindow),
    ], { encoding: "utf8" }));
    expect(budget.contextWindowTokens).toBe(1_000_000);
    expect(budget.inputTokens + budget.maxOutputTokens).toBeLessThanOrEqual(1_000_000);
  });
});
