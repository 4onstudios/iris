/** @jest-environment node */
import { once } from "node:events";
import express from "express";
import { createAgentChatHandler } from "../src/agent/chat/agentChatRoute";
import { createAhpChatAuth } from "../src/agent/ahpConnection";

const ahpConfig = { url: "wss://host.example/ahp", provider: "iris" };

describe("/api/agent/chat provider routing", () => {
  let server: ReturnType<express.Express["listen"]> | undefined;
  let activeConfig: typeof ahpConfig | null;
  let promptAcp: jest.Mock;
  let promptAhp: jest.Mock;
  let auth: jest.Mock;
  let chatUrl: string;

  beforeEach(async () => {
    activeConfig = ahpConfig;
    promptAcp = jest.fn().mockResolvedValue({
      response: "ACP response", thoughtSteps: [], toolCalls: [], toolResults: [], sessionId: "acp-session",
    });
    promptAhp = jest.fn().mockResolvedValue({
      response: "AHP response", thoughtSteps: [], toolCalls: [], toolResults: [], sessionId: "ahp-session",
    });
    auth = jest.fn((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (req.headers["x-desktop-token"] !== "test-token") {
        res.sendStatus(403);
        return;
      }
      next();
    });
    const app = express();
    app.use(express.json());
    const store = { status: async () => ({ source: activeConfig ? "settings" as const : "default" as const, config: activeConfig }) };
    app.post(
      "/api/agent/chat",
      createAhpChatAuth(store, auth),
      createAgentChatHandler({
        promptAcp,
        promptAhp,
        resolveMcpOAuthServer: async () => ({ id: "test", name: "test", command: "test", args: [], env: {}, enabled: true, headers: {} }),
        resolveWorkspaceRoot: async (workspace) => workspace,
      }),
    );
    app.post("/api/agent/chat", (_req, res) => res.status(202).json({ legacy: true }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    chatUrl = `http://127.0.0.1:${address.port}/api/agent/chat`;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
      server = undefined;
    }
    jest.clearAllMocks();
  });

  const postChat = (body: Record<string, unknown>, signal?: AbortSignal) => fetch(chatUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Desktop-Token": "test-token" },
    body: JSON.stringify(body),
    signal,
  });

  const readSseEvents = async (response: Response) => {
    const body = await response.text();
    return body.split("\n\n").filter(Boolean).map((frame) => {
      const event = frame.match(/^event: (.+)$/m)?.[1];
      const data = frame.match(/^data: (.+)$/m)?.[1];
      return { event, data: data ? JSON.parse(data) : undefined };
    });
  };

  it("routes configured AHP through the AHP provider and streams completion", async () => {
    promptAhp.mockImplementation(async (_config, options) => {
      options.onEvent({ type: "text_delta", text: "AHP chunk" });
      return { response: "AHP response", thoughtSteps: [], toolCalls: [], toolResults: [], sessionId: "ahp-session" };
    });
    const response = await postChat({ message: "hello", modelId: "openrouter/model" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const events = await readSseEvents(response);
    expect(events).toEqual(expect.arrayContaining([
      { event: "text_delta", data: { text: "AHP chunk" } },
      { event: "done", data: expect.objectContaining({ success: true, response: "AHP response", ahp: expect.any(Object) }) },
    ]));
    expect(promptAhp).toHaveBeenCalledWith(ahpConfig, expect.objectContaining({ modelId: "openrouter/model" }));
    expect(promptAcp).not.toHaveBeenCalled();
  });

  it("streams AHP provider errors as a failed completion", async () => {
    promptAhp.mockRejectedValue(new Error("AHP host unavailable"));
    const response = await postChat({ message: "hello" });
    const events = await readSseEvents(response);
    expect(response.status).toBe(200);
    expect(events.at(-1)).toEqual({ event: "done", data: { success: false, error: "AHP host unavailable" } });
    expect(promptAcp).not.toHaveBeenCalled();
  });

  it("routes an unconfigured connection through the default ACP provider", async () => {
    activeConfig = null;
    promptAcp.mockImplementation(async (options) => {
      options.onEvent({ type: "thought_delta", text: "ACP thought" });
      return { response: "ACP response", thoughtSteps: [], toolCalls: [], toolResults: [], sessionId: "acp-session" };
    });
    const response = await postChat({ message: "hello" });
    const events = await readSseEvents(response);
    expect(events).toEqual(expect.arrayContaining([
      { event: "thought_delta", data: { text: "ACP thought" } },
      { event: "done", data: expect.objectContaining({ success: true, response: "ACP response", acp: expect.any(Object) }) },
    ]));
    expect(promptAcp).toHaveBeenCalled();
    expect(promptAhp).not.toHaveBeenCalled();
    expect(auth).not.toHaveBeenCalled();
  });

  it.each([{ useLegacyApi: true }, { useAcp: false }])("passes explicit legacy requests to the legacy route: %j", async (body) => {
    const response = await postChat(body);
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ legacy: true });
    expect(promptAcp).not.toHaveBeenCalled();
    expect(promptAhp).not.toHaveBeenCalled();
    expect(auth).not.toHaveBeenCalled();
  });

  it("propagates a disconnected SSE client to the active AHP turn", async () => {
    const controller = new AbortController();
    let startPrompt!: () => void;
    let observeAbort!: () => void;
    const promptStarted = new Promise<void>((resolve) => { startPrompt = resolve; });
    const promptAborted = new Promise<void>((resolve) => { observeAbort = resolve; });
    promptAhp.mockImplementation((_config, options) => new Promise((_resolve, reject) => {
      startPrompt();
      options.abortSignal.addEventListener("abort", () => {
        observeAbort();
        reject(new Error("Turn cancelled"));
      }, { once: true });
    }));
    const responsePromise = postChat({ message: "long task" }, controller.signal);
    const response = await responsePromise;
    await promptStarted;
    controller.abort();
    await expect(response.text()).rejects.toThrow();
    await promptAborted;
    expect(promptAhp.mock.calls[0][1].abortSignal.aborted).toBe(true);
  });

  it("rejects unauthorized AHP requests before starting SSE", async () => {
    const response = await fetch(chatUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).not.toContain("text/event-stream");
    expect(promptAhp).not.toHaveBeenCalled();
  });
});