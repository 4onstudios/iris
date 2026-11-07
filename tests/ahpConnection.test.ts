/** @jest-environment node */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import express from "express";
import { createAhpChatAuth, createAhpConnectionRouter, createAhpConnectionStore } from "../src/agent/ahpConnection";
import { testAhpConnection } from "../src/agent/ahpClient";

jest.mock("../src/agent/ahpClient", () => ({
  ...jest.requireActual("../src/agent/ahpClient"),
  testAhpConnection: jest.fn().mockResolvedValue(undefined),
}));

describe("saved AHP connection", () => {
  let directory: string;
  let filePath: string;
  let store: ReturnType<typeof createAhpConnectionStore>;
  const config = { url: "ws://127.0.0.1:8765/ahp", provider: "iris" };

  beforeEach(async () => {
    jest.clearAllMocks();
    (testAhpConnection as jest.Mock).mockResolvedValue(undefined);
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "iris-ahp-"));
    filePath = path.join(directory, "connection.json");
    store = createAhpConnectionStore(filePath, {});
  });

  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("keeps the existing flow until a connection is saved", async () => {
    await expect(store.status()).resolves.toEqual({ source: "default", config: null });
    expect(testAhpConnection).not.toHaveBeenCalled();
  });

  it("tests before persisting and restores the connection across store instances", async () => {
    await expect(store.connect(config)).resolves.toEqual({ source: "settings", config });
    expect(testAhpConnection).toHaveBeenCalledWith(config);
    await expect(createAhpConnectionStore(filePath, {}).status()).resolves.toEqual({ source: "settings", config });
    expect((await fs.stat(filePath)).mode & 0o777).toBe(0o600);
  });

  it("preserves the current connection if a replacement fails", async () => {
    await store.connect(config);
    (testAhpConnection as jest.Mock).mockRejectedValue(new Error("secret-token"));
    await expect(store.connect({ url: "wss://unavailable.example/ahp" })).rejects.toThrow("Could not complete the AHP handshake");
    await expect(store.status()).resolves.toEqual({ source: "settings", config });
  });

  it("disconnects and restores the default flow", async () => {
    await store.connect(config);
    await expect(store.disconnect()).resolves.toEqual({ source: "default", config: null });
    await expect(store.status()).resolves.toEqual({ source: "default", config: null });
  });

  it("does not report a disconnect before an earlier connect can finish saving", async () => {
    let finishHandshake!: () => void;
    (testAhpConnection as jest.Mock).mockReturnValueOnce(new Promise<void>((resolve) => { finishHandshake = resolve; }));
    const connecting = store.connect(config);
    const disconnected = jest.fn();
    const disconnecting = store.disconnect().then((status) => {
      disconnected();
      return status;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(testAhpConnection).toHaveBeenCalled();
    expect(disconnected).not.toHaveBeenCalled();
    finishHandshake();
    await expect(connecting).resolves.toEqual({ source: "settings", config });
    await expect(disconnecting).resolves.toEqual({ source: "default", config: null });
    await expect(store.status()).resolves.toEqual({ source: "default", config: null });
  });

  it("continues queued mutations after a connection failure", async () => {
    (testAhpConnection as jest.Mock).mockRejectedValueOnce(new Error("Unavailable"));
    const connecting = expect(store.connect(config)).rejects.toThrow("Could not complete the AHP handshake");
    const disconnecting = store.disconnect();
    await connecting;
    await expect(disconnecting).resolves.toEqual({ source: "default", config: null });
    await expect(store.connect(config)).resolves.toEqual({ source: "settings", config });
  });

  it("keeps environment configuration authoritative", async () => {
    const managed = createAhpConnectionStore(filePath, { IRIS_AHP_URL: config.url });
    await expect(managed.status()).resolves.toMatchObject({ source: "environment", config: { url: config.url } });
    await expect(managed.connect(config)).rejects.toThrow("managed by IRIS_AHP_URL");
    await expect(managed.disconnect()).rejects.toThrow("managed by IRIS_AHP_URL");
    expect(testAhpConnection).not.toHaveBeenCalled();
  });

  it("rejects malformed configuration without opening a connection", async () => {
    await expect(store.connect({ url: "https://example.com" })).rejects.toThrow("IRIS_AHP_URL");
    await expect(store.connect({ url: config.url, provider: 42 })).rejects.toThrow("Provider");
    expect(testAhpConnection).not.toHaveBeenCalled();
  });

  it("gates reads, writes, and disconnects before accessing the store", async () => {
    const app = express();
    app.use(express.json());
    app.use("/connection", createAhpConnectionRouter(store, (req, res, next) => {
      if (req.headers["x-desktop-token"] !== "test-token") {
        res.sendStatus(403);
        return;
      }
      next();
    }));
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    const url = `http://127.0.0.1:${address.port}/connection`;
    try {
      for (const method of ["GET", "PUT", "DELETE"]) {
        const response = await fetch(url, { method });
        expect(response.status).toBe(403);
      }
      expect(testAhpConnection).not.toHaveBeenCalled();
      const response = await fetch(url, {
        method: "PUT", headers: { "Content-Type": "application/json", "X-Desktop-Token": "test-token" },
        body: JSON.stringify(config),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      await expect(response.json()).resolves.toMatchObject({ success: true, source: "settings", config });
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("requires authentication for configured AHP turns but preserves local ACP and legacy requests", async () => {
    const app = express();
    app.use(express.json());
    let activeConfig: typeof config | null = config;
    const status = jest.fn(async () => activeConfig
      ? { source: "settings" as const, config: activeConfig }
      : { source: "default" as const, config: null });
    const dispatch = jest.fn();
    const authenticate = jest.fn((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (req.headers["x-desktop-token"] !== "test-token") {
        res.sendStatus(403);
        return;
      }
      next();
    });
    app.post("/chat", createAhpChatAuth({ status }, authenticate), (_req, res) => {
      dispatch(res.locals.ahpConfig);
      res.json({ success: true, config: res.locals.ahpConfig || null });
    });
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    const url = `http://127.0.0.1:${address.port}/chat`;
    const post = (body: Record<string, unknown>, token?: string) => fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://untrusted.example", ...(token ? { "X-Desktop-Token": token } : {}) },
      body: JSON.stringify(body),
    });
    try {
      for (const token of [undefined, "wrong-token"]) {
        const response = await post({ message: "Run a tool", approvalMode: "Default Approvals" }, token);
        expect(response.status).toBe(403);
        expect(response.headers.get("content-type")).not.toContain("text/event-stream");
      }
      expect(dispatch).not.toHaveBeenCalled();
      const authorized = await post({ message: "Hello" }, "test-token");
      expect(authorized.status).toBe(200);
      await expect(authorized.json()).resolves.toEqual({ success: true, config });
      activeConfig = null;
      authenticate.mockClear();
      const local = await post({ message: "Local ACP" });
      expect(local.status).toBe(200);
      expect(authenticate).not.toHaveBeenCalled();
      activeConfig = config;
      status.mockClear();
      for (const body of [{ useLegacyApi: true }, { useAcp: false }]) {
        expect((await post(body)).status).toBe(200);
      }
      expect(status).not.toHaveBeenCalled();
      expect(authenticate).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("authenticates and dispatches the same connection snapshot", async () => {
    const replacement = { url: "wss://replacement.example/ahp", provider: "iris" };
    let activeConfig = config;
    const status = jest.fn(async () => ({ source: "settings" as const, config: activeConfig }));
    const request = { body: { message: "Hello" } } as express.Request;
    const response = { locals: {} } as express.Response;
    const next = jest.fn();
    const middleware = createAhpChatAuth({ status }, (_req, _res, authorized) => {
      activeConfig = replacement;
      authorized();
    });
    await middleware(request, response, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledTimes(1);
    expect(response.locals.ahpConfig).toEqual(config);
  });

  it("does not continue chat after the client disconnects during status lookup", async () => {
    let finishStatus!: (value: { source: "settings"; config: typeof config }) => void;
    const status = jest.fn(() => new Promise<{ source: "settings"; config: typeof config }>((resolve) => {
      finishStatus = resolve;
    }));
    const authenticate = jest.fn();
    const response = {
      destroyed: false,
      writableEnded: false,
      locals: {},
      status: jest.fn(),
      json: jest.fn(),
    } as unknown as express.Response;
    const request = { body: { message: "run command" }, aborted: false } as express.Request;
    const next = jest.fn();
    const middleware = createAhpChatAuth({ status }, authenticate);
    const pending = middleware(request, response, next);

    (response as unknown as { destroyed: boolean }).destroyed = true;
    finishStatus({ source: "settings", config });
    await pending;

    expect(authenticate).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
});