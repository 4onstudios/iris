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

const postJson = async (
  baseUrl: string,
  apiPath: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; body: any }> => {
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
          let parsed: unknown = {};
          try {
            parsed = text ? JSON.parse(text) : {};
          } catch {
            parsed = {};
          }

          resolve({ status: res.statusCode || 0, body: parsed });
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

describe("MCP chat gating", () => {
  const originalTauriBundled = process.env.TAURI_BUNDLED;

  beforeEach(() => {
    mockCreateCodingAgent.mockReset();
    mockCreateCodingAgent.mockResolvedValue({
      generate: jest.fn(async () => ({ text: "ok", steps: [], toolCalls: [] })),
    });
  });

  afterAll(() => {
    if (originalTauriBundled === undefined) {
      delete process.env.TAURI_BUNDLED;
    } else {
      process.env.TAURI_BUNDLED = originalTauriBundled;
    }
  });

  it("does not forward mcpServers when request is not desktop", async () => {
    process.env.TAURI_BUNDLED = "1";
    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(baseUrl, "/api/agent/chat", {
        message: "hello",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/non-desktop-workspace",
        isTauri: false,
        mcpServers: [
          {
            id: "server-a",
            name: "A",
            command: "npx",
            args: ["-y", "server-a"],
            enabled: true,
          },
        ],
      });

      expect(response.status).toBe(200);
      expect(mockCreateCodingAgent).toHaveBeenCalled();
      expect(mockCreateCodingAgent.mock.calls[0][2]).toMatchObject({
        mcpServers: [],
      });
    } finally {
      await stopServer(server);
    }
  });

  it("does not forward mcpServers when desktop sidecar flag is missing", async () => {
    delete process.env.TAURI_BUNDLED;
    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(baseUrl, "/api/agent/chat", {
        message: "hello",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/desktop-no-sidecar",
        isTauri: true,
        mcpServers: [
          {
            id: "server-b",
            name: "B",
            command: "npx",
            args: ["-y", "server-b"],
            enabled: true,
          },
        ],
      });

      expect(response.status).toBe(200);
      expect(mockCreateCodingAgent).toHaveBeenCalled();
      expect(mockCreateCodingAgent.mock.calls[0][2]).toMatchObject({
        mcpServers: [],
      });
    } finally {
      await stopServer(server);
    }
  });
});
