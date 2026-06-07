import express from "express";
import http from "http";

const mockCreateCodingAgent = jest.fn();
const mockExecuteCommand = jest.fn();

jest.mock("../src/agent/index", () => ({
  createCodingAgent: (...args: unknown[]) => mockCreateCodingAgent(...args),
  buildSkillsBlock: jest.fn(async () => ""),
  getSkillsList: jest.fn(async () => []),
}));

jest.mock("../src/agent/tools/executeCommand", () => ({
  executeCommand: (...args: unknown[]) => mockExecuteCommand(...args),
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

describe("agent slash command execution", () => {
  beforeEach(() => {
    mockCreateCodingAgent.mockReset();
    mockExecuteCommand.mockReset();
  });

  it("returns command confirmation payload for /command input without invoking LLM agent", async () => {
    mockExecuteCommand.mockResolvedValue({
      status: "pending_confirmation",
      confirmationId: "confirm-123",
      command: "pwd",
    });

    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(baseUrl, "/api/agent/chat", {
        message: "/pwd",
        modelId: "gpt-4o",
        workspaceRoot: process.cwd(),
        isTauri: false,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.requiresConfirmation).toBe(true);
      expect(response.body.pendingConfirmations).toHaveLength(1);
      expect(response.body.pendingConfirmations[0]).toMatchObject({
        toolName: "runTerminalCommand",
      });
      expect(response.body.pendingConfirmations[0].toolArgs).toMatchObject({
        command: "pwd",
      });
      expect(mockExecuteCommand).toHaveBeenCalled();
      expect(mockCreateCodingAgent).not.toHaveBeenCalled();
    } finally {
      await stopServer(server);
    }
  });

  it("returns a successful slash-command response when executeCommand succeeds", async () => {
    mockExecuteCommand.mockResolvedValue({
      success: true,
      status: "completed",
      stdout: "ok-output",
      stderr: "",
    });

    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(baseUrl, "/api/agent/chat", {
        message: "/echo hi",
        modelId: "gpt-4o",
        workspaceRoot: process.cwd(),
        isTauri: false,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.response).toBe("ok-output");
      expect(response.body.error).toBeUndefined();
      expect(mockCreateCodingAgent).not.toHaveBeenCalled();
    } finally {
      await stopServer(server);
    }
  });

  it("returns success=false and error for a failed slash command", async () => {
    mockExecuteCommand.mockResolvedValue({
      success: false,
      status: "failed",
      error: "blocked for safety reasons",
      stderr: "blocked for safety reasons",
    });

    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(baseUrl, "/api/agent/chat", {
        message: "/rm -rf /",
        modelId: "gpt-4o",
        workspaceRoot: process.cwd(),
        isTauri: false,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(false);
      expect(response.body.requiresConfirmation).not.toBe(true);
      expect(typeof response.body.error).toBe("string");
      expect(response.body.error).toContain("blocked for safety reasons");
      expect(mockCreateCodingAgent).not.toHaveBeenCalled();
    } finally {
      await stopServer(server);
    }
  });

  it("fails fast when pending confirmation result misses confirmationId", async () => {
    mockExecuteCommand.mockResolvedValue({
      status: "pending_confirmation",
      command: "pwd",
    });

    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(baseUrl, "/api/agent/chat", {
        message: "/pwd",
        modelId: "gpt-4o",
        workspaceRoot: process.cwd(),
        isTauri: false,
      });

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain("confirmationId");
      expect(mockCreateCodingAgent).not.toHaveBeenCalled();
    } finally {
      await stopServer(server);
    }
  });
});
