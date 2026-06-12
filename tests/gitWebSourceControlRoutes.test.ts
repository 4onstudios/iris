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

const getJson = async (
  baseUrl: string,
  apiPath: string,
): Promise<{ status: number; body: any }> => {
  const url = new URL(`${baseUrl}${apiPath}`);

  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: "GET",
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

const postJson = async (
  baseUrl: string,
  apiPath: string,
  body: Record<string, unknown>,
): Promise<{ status: number; body: any }> => {
  const url = new URL(`${baseUrl}${apiPath}`);

  return await new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          const responseBody = raw ? JSON.parse(raw) : {};
          resolve({ status: res.statusCode || 0, body: responseBody });
        });
      },
    );

    req.on("error", reject);
    req.write(payload);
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
    let stdoutBuffer = "";
    let stderrBuffer = "";

    const onStdout = (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");
      if (stdoutBuffer.includes(`Server running on port ${port}`)) {
        cleanup();
        resolve();
      }
    };

    const onExit = (code: number | null) => {
      cleanup();
      reject(new Error(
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
    };

    stdout.on("data", onStdout);
    stderr.on("data", onStderr);
    child.on("exit", onExit);

    startupTimeoutId = setTimeout(() => {
      cleanup();
      reject(new Error(
        `Timed out waiting for server startup on port ${port}. stdout: ${stdoutBuffer || "(empty)"}. stderr: ${stderrBuffer || "(empty)"}`,
      ));
    }, 15000);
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
      IRIS_GIT_ROOT: process.cwd(),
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

const findStatusEntry = (files: any[], targetPath: string) => {
  const normalizedTarget = targetPath.replace(/\\/g, "/");
  return files.find((file) => (typeof file?.path === "string"
    ? file.path.replace(/\\/g, "/")
    : "") === normalizedTarget);
};

describe("Web source control routes", () => {
  const repoRoot = process.cwd();
  const tempDir = path.join(repoRoot, "tests", "__tmp__", "git-web-routes");

  beforeEach(async () => {
    await fs.mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("returns status entries for untracked files without desktop token in web mode", async () => {
    const { process: serverProcess, baseUrl } = await startServer();
    const filePath = path.join(tempDir, `status-${Date.now()}.txt`);
    await fs.writeFile(filePath, "hello\nweb", "utf8");

    try {
      const response = await getJson(
        baseUrl,
        `/api/git/status?path=${encodeURIComponent(tempDir)}`,
      );

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.files)).toBe(true);
      const entry = findStatusEntry(response.body.files, filePath);
      expect(entry).toBeDefined();
      expect(entry.isNew).toBe(true);
    } finally {
      await stopServer(serverProcess);
    }
  });

  it("stages and unstages files through /api/git/action in web mode", async () => {
    const { process: serverProcess, baseUrl } = await startServer();
    const filePath = path.join(tempDir, `action-${Date.now()}.txt`);
    await fs.writeFile(filePath, "stage-me", "utf8");

    try {
      const stageResponse = await postJson(baseUrl, "/api/git/action", {
        action: "stage_git_file",
        workspacePath: tempDir,
        filePath,
      });
      expect(stageResponse.status).toBe(200);
      expect(stageResponse.body).toEqual({ ok: true });

      const stagedStatus = await getJson(
        baseUrl,
        `/api/git/status?path=${encodeURIComponent(tempDir)}`,
      );
      const stagedEntry = findStatusEntry(stagedStatus.body.files, filePath);
      expect(stagedEntry).toBeDefined();
      expect(Boolean(stagedEntry?.isStaged)).toBe(true);

      const unstageResponse = await postJson(baseUrl, "/api/git/action", {
        action: "unstage_git_file",
        workspacePath: tempDir,
        filePath,
      });
      expect(unstageResponse.status).toBe(200);
      expect(unstageResponse.body).toEqual({ ok: true });

      const unstagedStatus = await getJson(
        baseUrl,
        `/api/git/status?path=${encodeURIComponent(tempDir)}`,
      );
      const unstagedEntry = findStatusEntry(unstagedStatus.body.files, filePath);
      expect(unstagedEntry).toBeDefined();
      expect(Boolean(unstagedEntry?.isUnstaged)).toBe(true);
    } finally {
      await stopServer(serverProcess);
    }
  });

  it("returns untracked hunks from /api/git/file-diff in web mode", async () => {
    const { process: serverProcess, baseUrl } = await startServer();
    const filePath = path.join(tempDir, `diff-${Date.now()}.txt`);
    await fs.writeFile(filePath, "alpha\nbeta", "utf8");

    try {
      const response = await getJson(
        baseUrl,
        `/api/git/file-diff?path=${encodeURIComponent(filePath)}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.tracked).toBe(false);
      expect(Array.isArray(response.body.hunks)).toBe(true);
      expect(response.body.hunks[0]?.linesAdded).toBe(2);
    } finally {
      await stopServer(serverProcess);
    }
  });

  it("discards untracked files through /api/git/action in web mode", async () => {
    const { process: serverProcess, baseUrl } = await startServer();
    const filePath = path.join(tempDir, `discard-${Date.now()}.txt`);
    await fs.writeFile(filePath, "throw-away", "utf8");

    try {
      const response = await postJson(baseUrl, "/api/git/action", {
        action: "discard_git_file",
        workspacePath: tempDir,
        filePath,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });

      await expect(fs.access(filePath)).rejects.toBeDefined();
    } finally {
      await stopServer(serverProcess);
    }
  });
});
