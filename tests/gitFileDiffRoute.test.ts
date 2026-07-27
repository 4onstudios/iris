/**
 * @jest-environment node
 */

import fs from "fs/promises";
import http from "http";
import net from "net";
import os from "os";
import path from "path";
import { spawn, type ChildProcess } from "child_process";

jest.setTimeout(60000);

type RunningServer = {
  process: ChildProcess;
  baseUrl: string;
};

const getJson = async (
  baseUrl: string,
  apiPath: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> => {
  const url = new URL(`${baseUrl}${apiPath}`);

  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers,
      },
      (res) => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          const body = raw ? JSON.parse(raw) : {};
          resolve({ status: res.statusCode || 0, body });
        });
      },
    );

    req.on("error", reject);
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

const waitForServerStart = async (
  child: ChildProcess,
  port: number,
): Promise<void> => {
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
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };

    const rejectIfFailed = (error: Error) => {
      if (settled) {
        return;
      }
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

    const onExit = (code: number | null) => {
      rejectIfFailed(new Error(
        `Server exited before startup with code ${code ?? "unknown"}. stderr: ${stderrBuffer || "(empty)"}`,
      ));
    };

    const onStderr = (chunk: Buffer) => {
      stderrBuffer += chunk.toString("utf8");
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

const startServer = async (): Promise<RunningServer> => {
  const port = await getFreePort();
  const child = spawn("node", ["--import=tsx", "server.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "development",
      TAURI_BUNDLED: "1",
      IRIS_DESKTOP_TOKEN: "desktop-secret",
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

      // Wait for the actual exit event after SIGKILL before failing.
      forceKillTimeoutId = setTimeout(() => {
        if (child.exitCode === null) {
          finishReject(new Error("Failed to stop test server process"));
        }
      }, 1000);
    }, 2000);
  });
};

describe("GET /api/git/file-diff", () => {
  const repoRoot = process.cwd();
  let tempDir = "";
  let sharedServer: RunningServer | null = null;

  beforeAll(async () => {
    sharedServer = await startServer();
  });

  afterAll(async () => {
    if (sharedServer) {
      await stopServer(sharedServer.process);
    }
  });

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(repoRoot, ".tmp-iris-test-git-file-diff-route-"));
  });

  afterEach(async () => {
    if (!tempDir) {
      return;
    }

    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("returns 403 when desktop token is missing", async () => {
    if (!sharedServer) {
      throw new Error("Shared server not initialized");
    }

    const response = await getJson(sharedServer.baseUrl, "/api/git/file-diff?path=/tmp/file.ts");
    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: "Forbidden" });
  });

  it("returns untracked hunks for an untracked file in the repo", async () => {
    if (!sharedServer) {
      throw new Error("Shared server not initialized");
    }

    const untrackedFile = path.join(tempDir, `sample-${Date.now()}.txt`);
    const content = "alpha\nbeta";

    await fs.writeFile(untrackedFile, content, "utf8");

    const response = await getJson(
      sharedServer.baseUrl,
      `/api/git/file-diff?path=${encodeURIComponent(untrackedFile)}`,
      { "X-Desktop-Token": "desktop-secret" },
    );

    expect(response.status).toBe(200);
    expect(response.body.tracked).toBe(false);
    expect(Array.isArray(response.body.hunks)).toBe(true);
    expect(response.body.hunks[0]?.linesAdded).toBe(2);
    expect(response.body.hunks[0]?.linesRemoved).toBe(0);
  });

  it("rejects untracked symlinks that resolve outside the repo", async () => {
    if (!sharedServer) {
      throw new Error("Shared server not initialized");
    }

    const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), "iris-symlink-escape-"));
    const externalFile = path.join(externalDir, "secret.txt");
    const symlinkPath = path.join(tempDir, `escape-${Date.now()}.txt`);

    await fs.writeFile(externalFile, "sensitive-data", "utf8");
    await fs.symlink(externalFile, symlinkPath);

    try {
      const response = await getJson(
        sharedServer.baseUrl,
        `/api/git/file-diff?path=${encodeURIComponent(symlinkPath)}`,
        { "X-Desktop-Token": "desktop-secret" },
      );

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "File path is outside the git repository" });
    } finally {
      await fs.rm(externalDir, { recursive: true, force: true });
    }
  });
});
