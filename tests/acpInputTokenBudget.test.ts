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
      onSessionUpdate: jest.fn(),
    });

    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBeUndefined();
  });
});
