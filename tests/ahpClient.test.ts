/** @jest-environment node */
import { AhpErrorCodes, MessageKind } from "@microsoft/agent-host-protocol";
import { AhpClient, RpcError } from "@microsoft/agent-host-protocol/client";
import { WebSocketTransport } from "@microsoft/agent-host-protocol/ws";
import { getAhpConfig, promptAhp, testAhpConnection } from "../src/agent/ahpClient";
import { applyStreamEventToState, createInitialStreamReducerState } from "../src/containers/chat/streamReducer";

jest.mock("@microsoft/agent-host-protocol/client", () => {
  const actual = jest.requireActual("@microsoft/agent-host-protocol/client");
  return { ...actual, AhpClient: jest.fn() };
});
jest.mock("@microsoft/agent-host-protocol/ws", () => ({
  WebSocketTransport: { connect: jest.fn() },
}));

describe("optional AHP chat", () => {
  let client: {
    connect: jest.Mock;
    initialize: jest.Mock;
    request: jest.Mock;
    subscribe: jest.Mock;
    dispatch: jest.Mock;
    shutdown: jest.Mock;
  };
  let actions: Array<Record<string, unknown>>;
  let dispatchedTurnId: string;
  const options = () => ({
    agentId: "iris", workspace: "/tmp/iris workspace", chatSessionKey: "chat-1",
    modelId: "test-model", prompt: "Hello", onEvent: jest.fn(),
  });
  const config = { url: "ws://127.0.0.1:8765/ahp" };

  beforeEach(() => {
    jest.clearAllMocks();
    actions = [
      { type: "chat/responsePart", part: { kind: "markdown", id: "text", content: "Hi" } },
      { type: "chat/delta", partId: "text", content: " there" },
      { type: "chat/reasoning", partId: "thought", content: "Thinking" },
      { type: "chat/turnComplete", duration: 1 },
    ];
    const subscription = {
      async *[Symbol.asyncIterator]() {
        for (const action of actions) {
          yield { type: "action", params: { action: { ...action, turnId: dispatchedTurnId } } };
        }
      },
    };
    client = {
      connect: jest.fn(), initialize: jest.fn().mockResolvedValue({}),
      request: jest.fn().mockResolvedValue(null),
      subscribe: jest.fn().mockResolvedValue({ result: { snapshot: { state: { defaultChat: "ahp-chat:/chat-1" } } }, subscription }),
      dispatch: jest.fn((_channel, action) => { dispatchedTurnId = action.turnId; }),
      shutdown: jest.fn().mockResolvedValue(undefined),
    };
    (AhpClient as jest.Mock).mockImplementation(() => client);
    (WebSocketTransport.connect as jest.Mock).mockResolvedValue({ close: jest.fn() });
  });

  it("keeps ACP as the default without a configured URL", () => {
    expect(getAhpConfig({})).toBeUndefined();
    expect(getAhpConfig({ IRIS_AHP_URL: "  " })).toBeUndefined();
    expect(WebSocketTransport.connect).not.toHaveBeenCalled();
  });

  it.each(["https://host/ahp", "ws://remote.example/ahp", "invalid", "ws://user:pass@localhost/ahp"])(
    "rejects an invalid or insecure endpoint: %s", (url) => {
      expect(() => getAhpConfig({ IRIS_AHP_URL: url })).toThrow("IRIS_AHP_URL");
    },
  );

  it("accepts encrypted remote connections and a provider override", () => {
    expect(getAhpConfig({ IRIS_AHP_URL: "wss://host.example/ahp", IRIS_AHP_PROVIDER: " pi " }))
      .toEqual({ url: "wss://host.example/ahp", provider: "pi" });
  });

  it("tests a connection with a handshake without creating a session", async () => {
    await testAhpConnection(config);
    expect(client.initialize).toHaveBeenCalled();
    expect(client.request).not.toHaveBeenCalled();
    expect(client.shutdown).toHaveBeenCalled();
  });

  it("times out a connection test and closes a late transport", async () => {
    jest.useFakeTimers();
    try {
      let connected!: (transport: unknown) => void;
      (WebSocketTransport.connect as jest.Mock).mockReturnValue(new Promise((resolve) => { connected = resolve; }));
      const pending = testAhpConnection(config);
      const rejected = expect(pending).rejects.toThrow("10 seconds");
      jest.advanceTimersByTime(10_000);
      await rejected;
      const transport = { close: jest.fn().mockResolvedValue(undefined) };
      connected(transport);
      await Promise.resolve();
      expect(transport.close).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("streams a remote turn using the current Iris event format", async () => {
    const input = options();
    const result = await promptAhp(config, input);
    expect(result).toMatchObject({ response: "Hi there", thoughtText: "Thinking", thoughtSteps: ["Thinking"], stopReason: "end_turn" });
    expect(input.onEvent).toHaveBeenCalledWith({ type: "text_delta", text: "Hi" });
    expect(input.onEvent).toHaveBeenCalledWith({ type: "thought_delta", text: "Thinking" });
    expect(client.request).toHaveBeenCalledWith("createSession", expect.objectContaining({
      provider: "iris", workingDirectories: ["file:///tmp/iris%20workspace"],
    }));
    expect(client.dispatch).toHaveBeenCalledWith("ahp-chat:/chat-1", expect.objectContaining({
      type: "chat/turnStarted",
      message: { text: "Hello", origin: { kind: MessageKind.User }, model: { id: "test-model" } },
    }));
    expect(client.shutdown).toHaveBeenCalledTimes(1);
  });

  it("preserves host-run tool names and inputs in streaming and completed results", async () => {
    actions = [
      { type: "chat/responsePart", part: { kind: "reasoning", id: "thought", content: "Check the workspace. " } },
      { type: "chat/reasoning", partId: "thought", content: "Run pwd." },
      { type: "chat/toolCallStart", toolCallId: "tool-1", toolName: "runTerminalCommand" },
      { type: "chat/toolCallReady", toolCallId: "tool-1", toolInput: '{"command":"pwd"}', confirmed: "not-needed" },
      { type: "chat/toolCallStart", toolCallId: "tool-2", toolName: "runTerminalCommand" },
      { type: "chat/toolCallReady", toolCallId: "tool-2", toolInput: '{"command":"ls"}', confirmed: "not-needed" },
      { type: "chat/toolCallComplete", toolCallId: "tool-2", result: { success: true, pastTenseMessage: "Listed files" } },
      { type: "chat/toolCallComplete", toolCallId: "tool-1", result: { success: true, pastTenseMessage: "Read working directory" } },
      { type: "chat/turnComplete", duration: 1 },
    ];
    const input = options();
    const result = await promptAhp(config, input);
    const events = input.onEvent.mock.calls.map(([event]) => event);
    expect(events.filter((event) => event.type === "tool_call").map((event) => event.payload)).toEqual([
      { toolCallId: "tool-1", name: "runTerminalCommand", args: { command: "pwd" } },
      { toolCallId: "tool-2", name: "runTerminalCommand", args: { command: "ls" } },
    ]);
    expect(result.toolResults).toEqual([
      { toolCallId: "tool-2", name: "runTerminalCommand", args: { command: "ls" }, status: "completed", result: { success: true, pastTenseMessage: "Listed files" } },
      { toolCallId: "tool-1", name: "runTerminalCommand", args: { command: "pwd" }, status: "completed", result: { success: true, pastTenseMessage: "Read working directory" } },
    ]);
    expect(events.filter((event) => event.type === "tool_result").map((event) => event.payload)).toEqual(result.toolResults);
    const state = events.reduce(applyStreamEventToState, createInitialStreamReducerState());
    expect(state.streamedToolResults).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "runTerminalCommand", args: { command: "pwd" }, result: expect.objectContaining({ toolCallId: "tool-1", success: true }) }),
      expect.objectContaining({ name: "runTerminalCommand", args: { command: "ls" }, result: expect.objectContaining({ toolCallId: "tool-2", success: true }) }),
    ]));
    expect(result.thoughtSteps).toEqual(["Check the workspace. Run pwd."]);
    expect(JSON.parse(JSON.stringify({ thoughtSteps: result.thoughtSteps })).thoughtSteps).toEqual(["Check the workspace. Run pwd."]);
  });

  it("marks failed host tools failed in streaming and completed results", async () => {
    actions = [
      { type: "chat/toolCallStart", toolCallId: "tool-failed", toolName: "runTerminalCommand" },
      { type: "chat/toolCallReady", toolCallId: "tool-failed", toolInput: '{"command":"false"}', confirmed: "not-needed" },
      { type: "chat/toolCallComplete", toolCallId: "tool-failed", result: { success: false, pastTenseMessage: "Failed to run command", error: { message: "exit code 1" } } },
      { type: "chat/turnComplete", duration: 1 },
    ];
    const input = options();
    const result = await promptAhp(config, input);
    const resultEvent = input.onEvent.mock.calls
      .map(([event]) => event)
      .find((event) => event.type === "tool_result");
    expect(resultEvent.payload.status).toBe("failed");
    expect(result.toolResults[0].status).toBe("failed");
    const state = applyStreamEventToState(createInitialStreamReducerState(), resultEvent);
    expect(state.streamedToolResults[0].status).toBe("failed");
    expect(state.streamedToolResults[0].result.success).toBe(false);
  });

  it.each(["pwd", "null", "42", "[]"])("keeps non-object tool inputs available: %s", async (toolInput) => {
    actions = [
      { type: "chat/toolCallStart", toolCallId: "tool-1", toolName: "runTerminalCommand" },
      { type: "chat/toolCallReady", toolCallId: "tool-1", toolInput, confirmed: "not-needed" },
      { type: "chat/toolCallComplete", toolCallId: "tool-1", result: { success: true } },
      { type: "chat/turnComplete", duration: 1 },
    ];
    const result = await promptAhp(config, options());
    expect(result.toolCalls![0].args).toEqual({ input: toolInput });
    expect(result.toolResults[0].args).toEqual({ input: toolInput });
    expect(result.thoughtSteps).toEqual([]);
  });

  it("reuses the same host session for subsequent prompts", async () => {
    const first = await promptAhp(config, options());
    client.request.mockRejectedValue(new RpcError(AhpErrorCodes.SessionAlreadyExists, "exists"));
    const second = await promptAhp(config, options());
    expect(second.sessionId).toBe(first.sessionId);
  });

  it("does not hide host failures by switching to ACP", async () => {
    client.request.mockRejectedValue(new Error("Provider unavailable"));
    await expect(promptAhp(config, options())).rejects.toThrow("Provider unavailable");
    expect(client.dispatch).not.toHaveBeenCalled();
    expect(client.shutdown).toHaveBeenCalled();
  });

  it("fails safely when the host omits the session snapshot", async () => {
    client.subscribe.mockResolvedValueOnce({ result: {} });
    await expect(promptAhp(config, options())).rejects.toThrow("did not provide a default chat");
    expect(client.dispatch).not.toHaveBeenCalled();
    expect(client.shutdown).toHaveBeenCalled();
  });

  it("cancels instead of auto-approving a remote permission request", async () => {
    actions = [{ type: "chat/toolCallReady", toolCallId: "tool-1", invocationMessage: "Run command" }];
    await expect(promptAhp(config, options())).rejects.toThrow("requires approval");
    expect(client.dispatch).toHaveBeenLastCalledWith("ahp-chat:/chat-1", expect.objectContaining({ type: "chat/turnCancelled" }));
  });

  it("reports a premature disconnect as failure", async () => {
    actions = [];
    await expect(promptAhp(config, options())).rejects.toThrow("closed before the turn completed");
  });

  it("does not connect when the request is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(promptAhp(config, { ...options(), abortSignal: controller.signal })).rejects.toThrow("cancelled");
    expect(WebSocketTransport.connect).not.toHaveBeenCalled();
  });

  it("closes a connection that arrives after cancellation", async () => {
    const controller = new AbortController();
    let connected!: (transport: unknown) => void;
    (WebSocketTransport.connect as jest.Mock).mockReturnValue(new Promise((resolve) => { connected = resolve; }));
    const pending = promptAhp(config, { ...options(), abortSignal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow("cancelled");
    const transport = { close: jest.fn().mockResolvedValue(undefined) };
    connected(transport);
    await Promise.resolve();
    expect(transport.close).toHaveBeenCalled();
    expect(client.dispatch).not.toHaveBeenCalled();
  });

  it("cancels a dispatched turn when the UI stops the request", async () => {
    const controller = new AbortController();
    const input = { ...options(), abortSignal: controller.signal };
    input.onEvent.mockImplementation(() => controller.abort());
    await expect(promptAhp(config, input)).rejects.toThrow("cancelled");
    expect(client.dispatch).toHaveBeenLastCalledWith("ahp-chat:/chat-1", expect.objectContaining({ type: "chat/turnCancelled" }));
    expect(client.shutdown).toHaveBeenCalled();
    await expect(promptAhp(config, options())).resolves.toHaveProperty("response", "Hi there");
  });

  it("rejects overlapping prompts for the same session", async () => {
    const controller = new AbortController();
    (WebSocketTransport.connect as jest.Mock).mockReturnValue(new Promise(() => undefined));
    const pending = promptAhp(config, { ...options(), abortSignal: controller.signal });
    await expect(promptAhp(config, options())).rejects.toThrow("already running");
    controller.abort();
    await expect(pending).rejects.toThrow("cancelled");
  });

  it("bounds a stalled connection with a timeout", async () => {
    jest.useFakeTimers();
    try {
      (WebSocketTransport.connect as jest.Mock).mockReturnValue(new Promise(() => undefined));
      const pending = promptAhp(config, options());
      const rejected = expect(pending).rejects.toThrow("timed out");
      jest.advanceTimersByTime(10 * 60 * 1_000);
      await rejected;
    } finally {
      jest.useRealTimers();
    }
  });

  it("releases the session even when connection cleanup fails", async () => {
    client.shutdown.mockRejectedValue(new Error("Closed"));
    await expect(promptAhp(config, options())).resolves.toHaveProperty("response", "Hi there");
    await expect(promptAhp(config, options())).resolves.toHaveProperty("response", "Hi there");
  });

  it("exchanges JSON-RPC messages through the real AHP SDK", async () => {
    const sdk = jest.requireActual<typeof import("@microsoft/agent-host-protocol/client")>("@microsoft/agent-host-protocol/client");
    const [local, host] = sdk.InMemoryTransport.pair();
    (WebSocketTransport.connect as jest.Mock).mockResolvedValue(local);
    (AhpClient as jest.Mock).mockImplementation((transport) => new sdk.AhpClient(transport));
    const methods: string[] = [];
    const serve = async () => {
      while (true) {
        const frame = await host.recv();
        if (!frame || frame.kind !== "text") throw new Error("Expected a JSON-RPC text frame");
        const message = JSON.parse(frame.text);
        methods.push(message.method);
        if (message.method === "dispatchAction") {
          const { channel, action } = message.params;
          for (const [index, response] of [
            { type: "chat/responsePart", part: { kind: "markdown", id: "text", content: "Real SDK response" } },
            { type: "chat/turnComplete", duration: 1 },
          ].entries()) {
            await host.send(JSON.stringify({ jsonrpc: "2.0", method: "action", params: {
              channel, serverSeq: index + 1, action: { ...response, turnId: action.turnId },
            } }));
          }
          return;
        }
        const result = message.method === "subscribe"
          ? { snapshot: { resource: message.params.channel, state: { defaultChat: "ahp-chat:/real-chat", turns: [] }, fromSeq: 0 } }
          : message.method === "initialize"
            ? { protocolVersion: message.params.protocolVersions[0], serverSeq: 0, snapshots: [] }
            : null;
        await host.send(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
      }
    };
    try {
      const [result] = await Promise.all([promptAhp(config, options()), serve()]);
      expect(result.response).toBe("Real SDK response");
      expect(methods).toEqual(["initialize", "createSession", "subscribe", "subscribe", "dispatchAction"]);
    } finally {
      await local.close();
      await host.close();
    }
  });
});