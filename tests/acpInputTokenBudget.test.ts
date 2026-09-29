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
import { INPUT_TOKEN_LIMIT_ENV_VAR } from "../src/agent/modelInputBudget";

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

  it("caps the agent history budget below the selected model's context window", async () => {
    const env = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      modelId: "openrouter/openai/gpt-5.3-codex",
      onSessionUpdate: jest.fn(),
    });

    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBe("300000");
  });

  it("still applies a budget when no model is selected", async () => {
    const env = await spawnEnvFor({
      agentId: "iris",
      workspace: process.cwd(),
      onSessionUpdate: jest.fn(),
    });

    expect(Number(env[INPUT_TOKEN_LIMIT_ENV_VAR])).toBeGreaterThan(0);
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
