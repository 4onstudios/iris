/**
 * @jest-environment node
 */

import fs from "fs/promises";
import http from "http";
import net from "net";
import path from "path";
import { spawn, type ChildProcess } from "child_process";

jest.setTimeout(20000);

type RunningServer = {
  process: ChildProcess;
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
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          const parsed = raw ? JSON.parse(raw) : {};
          resolve({ status: res.statusCode || 0, body: parsed });
        });
      },
    );

    req.on("error", reject);
    req.write(body);
    req.end();
  });
};

const getFreePort = async (): Promise<number> => {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Failed to reserve test port"));
        return;
      }

      const port = address.port;
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(port);
      });
    });
  });
};

const waitForServerStart = async (child: ChildProcess, port: number): Promise<void> => {
  await new Promise<void>((resolve, reject) => {
    if (!child.stdout || !child.stderr) {
      reject(new Error("Server process streams are not available"));
      return;
    }

    const stdout = child.stdout;
    const stderr = child.stderr;
    let startupTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let readinessIntervalId: ReturnType<typeof setInterval> | null = null;
    let stdoutBuffer = "";
    let stderrBuffer = "";
    let settled = false;

    const resolveIfReady = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const rejectIfFailed = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const onStdout = (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");
      if (stdoutBuffer.includes(`Server running on port ${port}`)) {
        resolveIfReady();
      }
    };

    const onStderr = (chunk: Buffer) => {
      stderrBuffer += chunk.toString("utf8");
    };

    const onExit = (code: number | null) => {
      rejectIfFailed(new Error(
        `Server exited before startup with code ${code ?? "unknown"}. stderr: ${stderrBuffer || "(empty)"}`,
      ));
    };

    const cleanup = () => {
      stdout.off("data", onStdout);
      stderr.off("data", onStderr);
      child.off("exit", onExit);
      if (startupTimeoutId) {
        clearTimeout(startupTimeoutId);
      }
      if (readinessIntervalId) {
        clearInterval(readinessIntervalId);
      }
    };

    stdout.on("data", onStdout);
    stderr.on("data", onStderr);
    child.on("exit", onExit);

    readinessIntervalId = setInterval(() => {
      const socket = net.connect({ host: "127.0.0.1", port });

      socket.once("connect", () => {
        socket.destroy();
        resolveIfReady();
      });

      socket.once("error", () => {
        socket.destroy();
      });
    }, 100);

    startupTimeoutId = setTimeout(() => {
      rejectIfFailed(new Error(
        `Timed out waiting for server startup on port ${port}. stdout: ${stdoutBuffer || "(empty)"}. stderr: ${stderrBuffer || "(empty)"}`,
      ));
    }, 30000);
  });
};

const startServer = async (pathValue?: string): Promise<RunningServer> => {
  const port = await getFreePort();
  const child = spawn(process.execPath, ["--import=tsx", "server.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "development",
      TAURI_BUNDLED: "1",
      IRIS_DESKTOP_TOKEN: "desktop-secret",
      ...(pathValue !== undefined ? { PATH: pathValue } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await waitForServerStart(child, port);

  return {
    process: child,
    baseUrl: `http://127.0.0.1:${port}`,
  };
};

const stopServer = async (child: ChildProcess): Promise<void> => {
  if (child.exitCode !== null) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let killTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let forceKillTimeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      child.off("exit", onExit);
      if (killTimeoutId) {
        clearTimeout(killTimeoutId);
      }
      if (forceKillTimeoutId) {
        clearTimeout(forceKillTimeoutId);
      }
    };

    const finishResolve = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };

    const finishReject = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(error);
    };

    const onExit = () => {
      finishResolve();
    };

    child.on("exit", onExit);
    child.kill("SIGTERM");

    killTimeoutId = setTimeout(() => {
      if (child.exitCode !== null) {
        finishResolve();
        return;
      }

      child.kill("SIGKILL");

      forceKillTimeoutId = setTimeout(() => {
        if (child.exitCode === null) {
          finishReject(new Error("Failed to stop test server process"));
        }
      }, 1000);
    }, 2000);
  });
};

const createFakeSpecify = async (dirPath: string) => {
  const isWindows = process.platform === "win32";

  if (isWindows) {
    const cmdPath = path.join(dirPath, "specify.cmd");
    await fs.writeFile(cmdPath, "@echo off\r\necho 0.9.1\r\n", "utf8");
    return;
  }

  const scriptPath = path.join(dirPath, "specify");
  await fs.writeFile(scriptPath, "#!/bin/sh\necho 0.9.1\n", "utf8");
  await fs.chmod(scriptPath, 0o755);
};

describe("POST /api/extensions/check-installed", () => {
  let tempPathDir: string;

  beforeEach(async () => {
    // Use a workspace-local temp dir because some CI runners mount /tmp as noexec.
    tempPathDir = await fs.mkdtemp(path.join(process.cwd(), ".tmp-iris-ext-check-"));
  });

  afterEach(async () => {
    await fs.rm(tempPathDir, { recursive: true, force: true });
  });

  it("returns 403 when desktop token is missing", async () => {
    const { process: serverProcess, baseUrl } = await startServer(tempPathDir);

    try {
      const response = await postJson(
        baseUrl,
        "/api/extensions/check-installed",
        { extensionId: "spec-kit" },
      );

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ error: "Forbidden" });
    } finally {
      await stopServer(serverProcess);
    }
  }, 30000);

  it("returns 400 when extensionId is missing", async () => {
    const { process: serverProcess, baseUrl } = await startServer(tempPathDir);

    try {
      const response = await postJson(
        baseUrl,
        "/api/extensions/check-installed",
        {},
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "Missing extensionId" });
    } finally {
      await stopServer(serverProcess);
    }
  });

  it("returns 400 for unsupported extension ids", async () => {
    const { process: serverProcess, baseUrl } = await startServer(tempPathDir);

    try {
      const response = await postJson(
        baseUrl,
        "/api/extensions/check-installed",
        { extensionId: "unknown-addon" },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "Unsupported extensionId" });
    } finally {
      await stopServer(serverProcess);
    }
  });

  it("returns installed=false when 'specify version' is not available", async () => {
    const { process: serverProcess, baseUrl } = await startServer(tempPathDir);

    try {
      const response = await postJson(
        baseUrl,
        "/api/extensions/check-installed",
        { extensionId: "spec-kit" },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ extensionId: "spec-kit", installed: false });
    } finally {
      await stopServer(serverProcess);
    }
  });

  it("returns installed=true when 'specify version' succeeds", async () => {
    await createFakeSpecify(tempPathDir);

    const { process: serverProcess, baseUrl } = await startServer(tempPathDir);

    try {
      const response = await postJson(
        baseUrl,
        "/api/extensions/check-installed",
        { extensionId: "spec-kit" },
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ extensionId: "spec-kit", installed: true });
    } finally {
      await stopServer(serverProcess);
    }
  });
});
