import express from "express";
import http from "http";

const mockCreateCodingAgent = jest.fn();

jest.mock("../src/agent/index", () => ({
  createCodingAgent: (...args: unknown[]) => mockCreateCodingAgent(...args),
  buildSkillsBlock: jest.fn(async () => ""),
  getSkillsList: jest.fn(async () => []),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const agentRouter = require("../api/agent").default;

type RunningServer = {
  server: http.Server;
  baseUrl: string;
};

type StreamingResponse = {
  status: number;
  contentType: string;
  body: string;
};

const postStreaming = async (
  baseUrl: string,
  apiPath: string,
  payload: Record<string, unknown>,
): Promise<StreamingResponse> => {
  const url = new URL(`${baseUrl}${apiPath}`);
  const body = JSON.stringify(payload);

  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body).toString(),
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => {
          text += chunk;
        });
        res.on("end", () => {
          resolve({
            status: res.statusCode || 0,
            contentType: String(res.headers["content-type"] || ""),
            body: text,
          });
        });
      },
    );

    req.on("error", reject);
    req.write(body);
    req.end();
  });
};

const startServer = async (): Promise<RunningServer> => {
  const app = express();
  app.use(express.json());
  app.use("/api/agent", agentRouter);

  const server = await new Promise<http.Server>((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to start test server");
  }

  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
};

const stopServer = async (server: http.Server): Promise<void> => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
};

const createMockFullStream = (chunks: Array<Record<string, unknown>>) => {
  let index = 0;

  return {
    getReader() {
      return {
        async read() {
          if (index >= chunks.length) {
            return { value: undefined, done: true };
          }

          const value = chunks[index];
          index += 1;
          return { value, done: false };
        },
      };
    },
  };
};

describe("agent chat streaming", () => {
  beforeEach(() => {
    mockCreateCodingAgent.mockReset();

    mockCreateCodingAgent.mockResolvedValue({
      generate: jest.fn(async () => ({ text: "fallback", steps: [], toolCalls: [] })),
      stream: jest.fn(async () => ({
        fullStream: createMockFullStream([
          {
            type: "reasoning-delta",
            payload: { text: "Plan first." },
          },
          {
            type: "text-delta",
            payload: { text: "Final answer part 1." },
          },
          {
            type: "text-delta",
            payload: { text: " Final answer part 2." },
          },
        ]),
        text: Promise.resolve("Final answer part 1. Final answer part 2."),
        toolCalls: Promise.resolve([]),
      })),
    });
  });

  it("streams thought and text deltas before done", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const response = await postStreaming(baseUrl, "/api/agent/chat", {
        message: "hello",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/stream-test",
        isTauri: false,
        stream: true,
      });

      expect(response.status).toBe(200);
      expect(response.contentType).toContain("text/event-stream");

      const thoughtIndex = response.body.indexOf("event: thought_delta");
      const textIndex = response.body.indexOf("event: text_delta");
      const doneIndex = response.body.indexOf("event: done");

      expect(thoughtIndex).toBeGreaterThanOrEqual(0);
      expect(textIndex).toBeGreaterThanOrEqual(0);
      expect(doneIndex).toBeGreaterThanOrEqual(0);
      expect(thoughtIndex).toBeLessThan(textIndex);
      expect(textIndex).toBeLessThan(doneIndex);

      expect(response.body).toContain("Plan first.");
      expect(response.body).toContain("Final answer part 1.");
      expect(response.body).toContain("Final answer part 2.");
    } finally {
      await stopServer(server);
    }
  });
});
