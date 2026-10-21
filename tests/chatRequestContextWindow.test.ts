jest.mock("../src/library/tauri", () => ({ isTauri: () => false }));
jest.mock("../src/library/agentApi", () => ({
  resolveApiUrl: (url: string) => url,
  agentHeaders: () => ({}),
}));
jest.mock("../src/library/localRuntime", () => ({ getStoredApiKeys: () => ({}) }));
jest.mock("../src/components/ModelSelector", () => ({
  getModelContextWindow: jest.fn(() => "100K"),
}));

import { getModelContextWindow } from "../src/components/ModelSelector";
import { requestChatCompletion } from "../src/agent/chat/requestClient";
import { MCP_SERVERS_STORAGE_KEY } from "../src/library/mcpSettings";

describe("chat request ACP launch settings", () => {
  beforeEach(() => {
    localStorage.clear();
    (getModelContextWindow as jest.Mock).mockReturnValue("100K");
    const response = new Response(null, { headers: { "Content-Type": "application/json" } });
    jest.spyOn(response, "json").mockResolvedValue({ success: true });
    jest.spyOn(globalThis, "fetch").mockResolvedValue(response);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  const sendRequest = async () => {
    await requestChatCompletion({
      message: "Hello",
      conversationHistory: [],
      modelId: "test/model",
      filesInContext: [],
      workspaceRoot: "/tmp/project",
      workspaceStructure: null,
      abortSignal: new AbortController().signal,
    });
    return JSON.parse((globalThis.fetch as jest.Mock).mock.calls.at(-1)?.[1].body);
  };

  it("forwards the selected model's context window alongside MCP settings", async () => {
    localStorage.setItem(MCP_SERVERS_STORAGE_KEY, JSON.stringify([
      { id: "rea", name: "rea", command: "rea", args: ["mcp"], env: {}, enabled: true },
    ]));
    const body = await sendRequest();
    expect(body.contextWindow).toBe(100_000);
    expect(body.mcpServers).toEqual([expect.objectContaining({ id: "rea", args: ["mcp"] })]);
  });

  it("omits unknown context windows", async () => {
    (getModelContextWindow as jest.Mock).mockReturnValue("Unknown");
    expect(await sendRequest()).not.toHaveProperty("contextWindow");
  });

  it("caps larger model windows at the runtime maximum", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    (getModelContextWindow as jest.Mock).mockReturnValue("1.05M");
    expect((await sendRequest()).contextWindow).toBe(1_000_000);
  });

  it("leaves agent-managed context windows untouched", async () => {
    localStorage.setItem("settings.preferredAgentId", "codex");
    expect(await sendRequest()).not.toHaveProperty("contextWindow");
  });
});
