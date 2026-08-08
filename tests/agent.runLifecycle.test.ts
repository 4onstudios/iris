import express from "express";
import http from "http";
import os from "os";
import path from "path";
import fs from "fs/promises";

const mockCreateCodingAgent = jest.fn();
const mockGenerate = jest.fn();

const runStorePath = path.join(
  os.tmpdir(),
  `iris-agent-runs-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  `iris-agent-runs-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`,
);
process.env.IRIS_AGENT_RUNS_DB_PATH = runStorePath;

jest.mock("../api/core/agent/index", () => ({
  createCodingAgent: (...args: unknown[]) => mockCreateCodingAgent(...args),
  createAgentRequestContext: jest.fn((enabledSkills?: string[]) => ({ enabledSkills })),
  getSkillsList: jest.fn(async () => []),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const agentRouter = require("../api/agent").default;

type RunningServer = {
  server: http.Server;
  baseUrl: string;
};

type RequestResult = { status: number; body: any };

const requestJson = async (
  baseUrl: string,
  method: "GET" | "POST",
  apiPath: string,
  payload?: Record<string, unknown>,
): Promise<RequestResult> => {
  const url = new URL(`${baseUrl}${apiPath}`);
  const body = payload ? JSON.stringify(payload) : "";

  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        headers: payload
          ? {
              "Content-Type": "application/json",
              "Content-Length": Buffer.byteLength(body).toString(),
            }
          : undefined,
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
    if (payload) {
      req.write(body);
    }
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

describe("agent run lifecycle APIs", () => {
  beforeEach(() => {
    mockGenerate.mockReset();
    mockCreateCodingAgent.mockReset();

    mockGenerate.mockResolvedValue({
      text: "ok",
      steps: [],
      toolCalls: [],
    });

    mockCreateCodingAgent.mockResolvedValue({
      generate: mockGenerate,
    });
  });

  afterAll(async () => {
    try {
      await fs.rm(path.dirname(runStorePath), { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  });

  it("creates the configured run store parent directory", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const parentDir = path.dirname(runStorePath);
      await expect(fs.stat(parentDir)).rejects.toThrow();

      const chatResponse = await requestJson(baseUrl, "POST", "/api/agent/chat", {
        message: "initialize run store",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/run-lifecycle",
        isTauri: false,
      });

      expect(chatResponse.status).toBe(200);
      const stat = await fs.stat(parentDir);
      expect(stat.isDirectory()).toBe(true);
    } finally {
      await stopServer(server);
    }
  });

  it("returns run snapshot and replay events", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const chatResponse = await requestJson(baseUrl, "POST", "/api/agent/chat", {
        message: "check lifecycle",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/run-lifecycle",
        isTauri: false,
      });

      expect(chatResponse.status).toBe(200);
      expect(chatResponse.body.success).toBe(true);
      expect(typeof chatResponse.body.runId).toBe("string");

      const runId = String(chatResponse.body.runId);

      const snapshot = await requestJson(baseUrl, "GET", `/api/agent/runs/${runId}`);
      expect(snapshot.status).toBe(200);
      expect(snapshot.body.success).toBe(true);
      expect(snapshot.body.run).toMatchObject({
        runId,
        lifecycleState: "succeeded",
        stopReason: "completed",
      });
      expect(snapshot.body.latestCheckpoint).toBeTruthy();

      const events = await requestJson(
        baseUrl,
        "GET",
        `/api/agent/runs/${runId}/events?afterSequence=0&limit=200`,
      );
      expect(events.status).toBe(200);
      expect(events.body.success).toBe(true);
      expect(events.body.runId).toBe(runId);
      expect(Array.isArray(events.body.events)).toBe(true);
      expect(events.body.events.length).toBeGreaterThan(0);

      const eventTypes = events.body.events.map((event: { eventType: string }) => event.eventType);
      expect(eventTypes).toContain("request_received");
      expect(eventTypes).toContain("response_ready");
    } finally {
      await stopServer(server);
    }
  });

  it("rejects invalid client-provided run ids on chat requests", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const invalidRunId = "x".repeat(161);
      const response = await requestJson(baseUrl, "POST", "/api/agent/chat", {
        runId: invalidRunId,
        message: "check lifecycle",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/run-lifecycle",
        isTauri: false,
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        success: false,
        error: "Invalid run id",
      });
      expect(mockGenerate).not.toHaveBeenCalled();
    } finally {
      await stopServer(server);
    }
  });

  it("supports cancellation request and cooperative cancellation", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const runId = "run-cancel-case";

      const initial = await requestJson(baseUrl, "POST", "/api/agent/chat", {
        runId,
        message: "create run",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/run-lifecycle",
        isTauri: false,
      });
      expect(initial.status).toBe(200);
      expect(initial.body.success).toBe(true);

      const cancelResponse = await requestJson(
        baseUrl,
        "POST",
        `/api/agent/runs/${runId}/cancel`,
      );
      expect(cancelResponse.status).toBe(200);
      expect(cancelResponse.body.success).toBe(true);
      expect(cancelResponse.body.runId).toBe(runId);
      expect(cancelResponse.body.cancelRequested).toBe(true);

      mockGenerate.mockClear();

      const cancelledAttempt = await requestJson(baseUrl, "POST", "/api/agent/chat", {
        runId,
        message: "should cancel",
        modelId: "gpt-4o",
        workspaceRoot: "/tmp/run-lifecycle",
        isTauri: false,
      });

      expect(cancelledAttempt.status).toBe(409);
      expect(cancelledAttempt.body.success).toBe(false);
      expect(cancelledAttempt.body.runId).toBe(runId);
      expect(cancelledAttempt.body.lifecycleState).toBe("cancelled");
      expect(cancelledAttempt.body.stopReason).toBe("cancelled");
      expect(mockGenerate).not.toHaveBeenCalled();

      const snapshot = await requestJson(baseUrl, "GET", `/api/agent/runs/${runId}`);
      expect(snapshot.status).toBe(200);
      expect(snapshot.body.run).toMatchObject({
        runId,
        lifecycleState: "cancelled",
        stopReason: "cancelled",
        cancelRequested: true,
      });
    } finally {
      await stopServer(server);
    }
  });
});
