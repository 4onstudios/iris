import express from "express";
import http from "http";
import path from "path";

const mockCoreLsp = {
  setRootPath: jest.fn(),
  openDocument: jest.fn(),
  changeDocument: jest.fn(),
  saveDocument: jest.fn(),
  closeDocument: jest.fn(),
  getDiagnosticsForFile: jest.fn(),
  getCodeActions: jest.fn(),
  renameSymbol: jest.fn(),
  formatDocument: jest.fn(),
  getWorkspaceSymbols: jest.fn(),
  getSignatureHelp: jest.fn(),
  didChangeConfiguration: jest.fn(),
  didChangeWatchedFiles: jest.fn(),
  getSemanticTokensForCode: jest.fn(),
};

jest.mock("../src/agent/index", () => ({
  createCodingAgent: jest.fn(),
  buildSkillsBlock: jest.fn(async () => ""),
  getSkillsList: jest.fn(async () => []),
}));

jest.mock("../src/library/lsp/coreLsp", () => ({
  coreLsp: mockCoreLsp,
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
  headers: Record<string, string> = {},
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
          ...headers,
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

describe("agent LSP routes", () => {
  const originalTauriBundled = process.env.TAURI_BUNDLED;
  const originalDesktopToken = process.env.IRIS_DESKTOP_TOKEN;

  beforeEach(() => {
    process.env.TAURI_BUNDLED = "1";
    process.env.IRIS_DESKTOP_TOKEN = "desktop-secret";

    Object.values(mockCoreLsp).forEach((fn) => {
      if (typeof fn === "function") {
        (fn as jest.Mock).mockReset();
      }
    });

    mockCoreLsp.openDocument.mockResolvedValue(true);
    mockCoreLsp.changeDocument.mockResolvedValue(true);
    mockCoreLsp.saveDocument.mockResolvedValue(true);
    mockCoreLsp.closeDocument.mockResolvedValue(true);
    mockCoreLsp.getDiagnosticsForFile.mockReturnValue([]);
    mockCoreLsp.getCodeActions.mockResolvedValue([]);
    mockCoreLsp.renameSymbol.mockResolvedValue({ changes: {} });
    mockCoreLsp.formatDocument.mockResolvedValue([]);
    mockCoreLsp.getWorkspaceSymbols.mockResolvedValue([]);
    mockCoreLsp.getSignatureHelp.mockResolvedValue(null);
    mockCoreLsp.didChangeConfiguration.mockResolvedValue(undefined);
    mockCoreLsp.didChangeWatchedFiles.mockResolvedValue(undefined);
    mockCoreLsp.getSemanticTokensForCode.mockResolvedValue({
      data: [],
      legend: { tokenTypes: [], tokenModifiers: [] },
      languageId: "typescript",
    });
  });

  afterAll(() => {
    if (originalTauriBundled === undefined) {
      delete process.env.TAURI_BUNDLED;
    } else {
      process.env.TAURI_BUNDLED = originalTauriBundled;
    }

    if (originalDesktopToken === undefined) {
      delete process.env.IRIS_DESKTOP_TOKEN;
    } else {
      process.env.IRIS_DESKTOP_TOKEN = originalDesktopToken;
    }
  });

  it("requires desktop auth for LSP document routes", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(baseUrl, "/api/agent/lsp/document/open", {
        filePath: "src/example.ts",
        workspaceRoot: "/workspace",
        text: "const x = 1;",
      });

      expect(response.status).toBe(403);
      expect(mockCoreLsp.openDocument).not.toHaveBeenCalled();
    } finally {
      await stopServer(server);
    }
  });

  it("opens document with resolved path and workspace root", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(
        baseUrl,
        "/api/agent/lsp/document/open",
        {
          filePath: "src/example.ts",
          workspaceRoot: "/tmp/project",
          text: "const x = 1;",
        },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(mockCoreLsp.setRootPath).toHaveBeenCalledWith("/tmp/project");
      expect(mockCoreLsp.openDocument).toHaveBeenCalledWith(
        path.join("/tmp/project", "src/example.ts"),
        "const x = 1;",
      );
    } finally {
      await stopServer(server);
    }
  });

  it("returns diagnostics for a file", async () => {
    mockCoreLsp.getDiagnosticsForFile.mockReturnValue([
      {
        message: "Type mismatch",
        severity: 1,
      },
    ]);

    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(
        baseUrl,
        "/api/agent/lsp/diagnostics",
        {
          filePath: "src/example.ts",
          workspaceRoot: "/tmp/project",
        },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.diagnostics).toHaveLength(1);
      expect(mockCoreLsp.getDiagnosticsForFile).toHaveBeenCalledWith(
        path.join("/tmp/project", "src/example.ts"),
      );
    } finally {
      await stopServer(server);
    }
  });

  it("notifies watched file changes", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(
        baseUrl,
        "/api/agent/lsp/watched-files",
        {
          workspaceRoot: "/tmp/project",
          changes: [
            { filePath: "src/a.ts", type: 2 },
            { filePath: "src/b.py", type: 1 },
          ],
        },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.count).toBe(2);
      expect(mockCoreLsp.didChangeWatchedFiles).toHaveBeenCalledWith([
        { filePath: "src/a.ts", type: 2 },
        { filePath: "src/b.py", type: 1 },
      ]);
    } finally {
      await stopServer(server);
    }
  });

  it("returns semantic tokens via coreLsp", async () => {
    mockCoreLsp.getSemanticTokensForCode.mockResolvedValue({
      data: [0, 0, 5, 12, 0],
      legend: {
        tokenTypes: ["function"],
        tokenModifiers: ["declaration"],
      },
      languageId: "typescript",
    });

    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(
        baseUrl,
        "/api/agent/semantic-tokens",
        {
          code: "function test() {}",
          language: "ts",
          filePath: "src/example.ts",
          workspaceRoot: "/tmp/project",
        },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual([0, 0, 5, 12, 0]);
      expect(mockCoreLsp.setRootPath).toHaveBeenCalledWith("/tmp/project");
      expect(mockCoreLsp.getSemanticTokensForCode).toHaveBeenCalledWith(
        path.join("/tmp/project", "src/example.ts"),
        "typescript",
        "function test() {}",
      );
    } finally {
      await stopServer(server);
    }
  });

  it("rejects unsupported semantic-token language", async () => {
    const { server, baseUrl } = await startServer();

    try {
      const response = await postJson(
        baseUrl,
        "/api/agent/semantic-tokens",
        {
          code: "SELECT * FROM users",
          language: "sql",
          filePath: "queries/users.sql",
          workspaceRoot: "/tmp/project",
        },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(typeof response.body.error).toBe("string");
      expect(mockCoreLsp.getSemanticTokensForCode).not.toHaveBeenCalled();
    } finally {
      await stopServer(server);
    }
  });
});
