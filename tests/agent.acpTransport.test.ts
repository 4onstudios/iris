import * as acp from "@agentclientprotocol/sdk";
import { ReadableStream, TransformStream, WritableStream } from "node:stream/web";
import { TextDecoder, TextEncoder } from "node:util";

const mockCreateCodingAgent = jest.fn();

jest.mock("../src/agent/index", () => ({
  createCodingAgent: (...args: unknown[]) => mockCreateCodingAgent(...args),
}));

import { createIrisAcpApp } from "../src/agent/acp";

const createObjectStream = (chunks: Array<Record<string, unknown>>): ReadableStream<unknown> => {
  return new ReadableStream<unknown>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
};

const createAbortableObjectStream = (state: { cancelled: boolean }): ReadableStream<unknown> => {
  return new ReadableStream<unknown>({
    start(controller) {
      const interval = setInterval(() => {
        if (!state.cancelled) {
          return;
        }

        clearInterval(interval);
        controller.error(new Error("cancelled by test"));
      }, 5);
    },
    cancel() {
      state.cancelled = true;
    },
  });
};

const createTransportPair = () => {
  const clientToAgent = new TransformStream<Uint8Array, Uint8Array>();
  const agentToClient = new TransformStream<Uint8Array, Uint8Array>();

  return {
    agentStream: acp.ndJsonStream(agentToClient.writable, clientToAgent.readable),
    clientStream: acp.ndJsonStream(clientToAgent.writable, agentToClient.readable),
  };
};

describe("ACP transport integration", () => {
  beforeAll(() => {
    if (typeof globalThis.ReadableStream === "undefined") {
      (globalThis as typeof globalThis & { ReadableStream: typeof ReadableStream }).ReadableStream = ReadableStream;
    }

    if (typeof globalThis.TransformStream === "undefined") {
      (globalThis as typeof globalThis & { TransformStream: typeof TransformStream }).TransformStream = TransformStream;
    }

    if (typeof globalThis.WritableStream === "undefined") {
      (globalThis as typeof globalThis & { WritableStream: typeof WritableStream }).WritableStream = WritableStream;
    }

    if (typeof globalThis.TextEncoder === "undefined") {
      (globalThis as typeof globalThis & { TextEncoder: typeof TextEncoder }).TextEncoder = TextEncoder;
    }

    if (typeof globalThis.TextDecoder === "undefined") {
      (globalThis as typeof globalThis & { TextDecoder: typeof TextDecoder }).TextDecoder = TextDecoder;
    }
  });

  beforeEach(() => {
    mockCreateCodingAgent.mockReset();
  });

  it("handles initialize, prompt streaming, approval, and stop response over ndjson transport", async () => {
    const stream = jest.fn(async (messages: Array<{ role: string; content: string }>) => {
      expect(messages).toEqual([
        {
          role: "user",
          content: "Inspect src/index.ts",
        },
      ]);

      return {
        fullStream: createObjectStream([
          {
            type: "text-delta",
            textDelta: "Working ",
          },
          {
            type: "tool-call",
            toolCallId: "tool-1",
            toolName: "readFile",
            toolType: "execute",
            argsTextDelta: '{"filePath":"src/index.ts"}',
          },
        ]),
        getFullOutput: async () => ({
          runId: "run-1",
          steps: [
            {
              content: [
                {
                  type: "tool_suspended",
                  toolCallId: "tool-1",
                  toolName: "readFile",
                  args: { filePath: "src/index.ts" },
                  status: "pending_confirmation",
                },
              ],
            },
          ],
        }),
      };
    });

    const approveToolCall = jest.fn(async ({ runId, toolCallId }: { runId: string; toolCallId: string }) => {
      expect(runId).toBe("run-1");
      expect(toolCallId).toBe("tool-1");

      return {
        fullStream: createObjectStream([
          {
            type: "text-delta",
            textDelta: "approved result",
          },
        ]),
        getFullOutput: async () => ({
          text: "approved result",
          toolResults: [
            {
              toolCallId: "tool-1",
              result: {
                success: true,
                content: "file contents",
              },
            },
          ],
        }),
      };
    });

    mockCreateCodingAgent.mockResolvedValue({
      stream,
      approveToolCall,
    });

    const updates: Array<Record<string, unknown>> = [];
    const permissionRequests: Array<Record<string, unknown>> = [];
    const { agentStream, clientStream } = createTransportPair();

    createIrisAcpApp({ modelId: "gpt-4o", workspacePath: "/tmp/iris-acp-transport-approval" }).connect(
      agentStream,
    );

    const result = await acp
      .client({ name: "acp-test-client" })
      .onRequest(acp.methods.client.session.requestPermission, async (ctx) => {
        permissionRequests.push(ctx.params as unknown as Record<string, unknown>);
        return {
          outcome: {
            outcome: "selected",
            optionId: "allow",
          },
        };
      })
      .connectWith(clientStream, async (ctx) => {
        const initialized = await ctx.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: {},
        });

        return await ctx.buildSession("/tmp/iris-acp-transport-approval").withSession(async (session) => {
          const promptPromise = session.prompt("Inspect src/index.ts");

          for (;;) {
            const message = await session.nextUpdate();
            if (message.kind === "stop") {
              return {
                initialized,
                sessionId: session.sessionId,
                promptResponse: message.response,
                promptPromiseResponse: await promptPromise,
              };
            }

            updates.push(message.notification as unknown as Record<string, unknown>);
          }
        });
      });

    expect(result.initialized.protocolVersion).toBe(acp.PROTOCOL_VERSION);
    expect(result.initialized.agentCapabilities?.loadSession).toBe(false);
    expect(result.sessionId).toEqual(expect.any(String));
    expect(result.promptResponse).toMatchObject({ stopReason: "end_turn" });
    expect(result.promptPromiseResponse).toMatchObject({ stopReason: "end_turn" });

    expect(permissionRequests).toHaveLength(1);
    expect(permissionRequests[0]).toMatchObject({
      toolCall: {
        toolCallId: "tool-1",
        title: "readFile",
        kind: "execute",
      },
    });

    expect(approveToolCall).toHaveBeenCalledTimes(1);
    expect(updates.map((update) => (update.update as { sessionUpdate?: string }).sessionUpdate)).toEqual([
      "agent_message_chunk",
      "tool_call",
      "tool_call",
      "tool_call_update",
      "agent_message_chunk",
    ]);
    expect(updates[0]).toMatchObject({
      update: {
        sessionUpdate: "agent_message_chunk",
        content: {
          type: "text",
          text: "Working ",
        },
      },
    });
    expect(updates[1]).toMatchObject({
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "tool-1",
        title: "readFile",
        status: "pending",
      },
    });
    expect(updates[2]).toMatchObject({
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "tool-1",
        title: "readFile",
        status: "pending",
      },
    });
    expect(updates[3]).toMatchObject({
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId: "tool-1",
        status: "completed",
      },
    });
  });

  it("returns a cancelled stop reason after session.cancel over ndjson transport", async () => {
    const cancelState = { cancelled: false };

    mockCreateCodingAgent.mockResolvedValue({
      stream: jest.fn(async () => ({
        fullStream: createAbortableObjectStream(cancelState),
        getFullOutput: async () => {
          throw new Error("getFullOutput should not run after cancellation");
        },
      })),
    });

    const { agentStream, clientStream } = createTransportPair();
    createIrisAcpApp({ modelId: "gpt-4o", workspacePath: "/tmp/iris-acp-transport-cancel" }).connect(
      agentStream,
    );

    const result = await acp
      .client({ name: "acp-cancel-client" })
      .connectWith(clientStream, async (ctx) => {
        await ctx.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: {},
        });

        return await ctx.buildSession("/tmp/iris-acp-transport-cancel").withSession(async (session) => {
          const promptPromise = session.prompt("Cancel this turn");
          await ctx.notify(acp.methods.agent.session.cancel, {
            sessionId: session.sessionId,
          });
          cancelState.cancelled = true;
          return await promptPromise;
        });
      });

    expect(result).toMatchObject({ stopReason: "cancelled" });
  });
});