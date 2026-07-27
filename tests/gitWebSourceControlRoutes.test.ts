/**
 * @jest-environment node
 */

import fs from "fs/promises";
import http from "http";
import net from "net";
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
  const normalizedTargetAbsolute = path.resolve(targetPath).replace(/\\/g, "/");
  const normalizedTargetRelative = path
    .relative(process.cwd(), path.resolve(targetPath))
    .replace(/\\/g, "/");

  return files.find((file) => {
    const normalizedPath = typeof file?.path === "string"
      ? path.resolve(file.path).replace(/\\/g, "/")
      : "";
    const normalizedRelativePath = typeof file?.relativePath === "string"
      ? file.relativePath.replace(/\\/g, "/")
      : "";

    return normalizedPath === normalizedTargetAbsolute
      || normalizedRelativePath === normalizedTargetRelative;
  });
};

const waitForStatusEntry = async (
  baseUrl: string,
  workspacePath: string,
  filePath: string,
  attempts = 5,
  delayMs = 120,
  options?: { statusQueryPath?: string },
) => {
  const statusQueryPath = options?.statusQueryPath ?? filePath;
  let lastFilesPreview: unknown[] = [];

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await getJson(
      baseUrl,
      `/api/git/status?path=${encodeURIComponent(statusQueryPath)}`,
    );

    if (response.status === 200 && Array.isArray(response.body.files)) {
      lastFilesPreview = response.body.files.slice(0, 10);
      const entry = findStatusEntry(response.body.files, filePath);
      if (entry) {
        return { entry, response };
      }
    }

    if (attempt < attempts - 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs);
      });
    }
  }

  const lastResponse = await getJson(
    baseUrl,
    `/api/git/status?path=${encodeURIComponent(statusQueryPath)}`,
  );

  if (lastResponse.status === 200 && Array.isArray(lastResponse.body.files)) {
    lastFilesPreview = lastResponse.body.files.slice(0, 10);
  }

  const filesCount = Array.isArray(lastResponse.body?.files)
    ? lastResponse.body.files.length
    : -1;

  // Only logs on failure path to aid debugging intermittent CI flakes.
  console.warn("waitForStatusEntry: unable to find target file", {
    workspacePath,
    statusQueryPath,
    targetPath: filePath,
    attempts,
    delayMs,
    status: lastResponse.status,
    filesCount,
    filesPreview: lastFilesPreview,
  });

  return { entry: undefined, response: lastResponse };
};

const waitForStatusResponse = async (
  baseUrl: string,
  workspacePath: string,
  attempts = 5,
  delayMs = 120,
) => {
  let lastResponse = await getJson(
    baseUrl,
    `/api/git/status?path=${encodeURIComponent(workspacePath)}`,
  );

  for (let attempt = 0; attempt < attempts - 1; attempt += 1) {
    if (lastResponse.status === 200 && Array.isArray(lastResponse.body.files)) {
      return lastResponse;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });

    lastResponse = await getJson(
      baseUrl,
      `/api/git/status?path=${encodeURIComponent(workspacePath)}`,
    );
  }

  return lastResponse;
};

describe("Web source control routes", () => {
  const repoRoot = process.cwd();
  let tempDir = "";

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(repoRoot, ".tmp-iris-test-git-web-routes-"));
  });

  afterEach(async () => {
    if (!tempDir) {
      return;
    }

    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("returns status entries for untracked files without desktop token in web mode", async () => {
    const { process: serverProcess, baseUrl } = await startServer();
    const filePath = path.join(tempDir, `status-${Date.now()}.txt`);
    await fs.writeFile(filePath, "hello\nweb", "utf8");

    try {
      const { entry, response } = await waitForStatusEntry(baseUrl, tempDir, filePath);
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.files)).toBe(true);
      expect(entry).toBeDefined();
      expect(entry.isNew).toBe(true);
    } finally {
      await stopServer(serverProcess);
    }
  });

  it("returns full repo status for directory paths in web mode", async () => {
    const { process: serverProcess, baseUrl } = await startServer();
    const nestedDir = path.join(tempDir, "nested");
    const filePath = path.join(tempDir, `root-${Date.now()}.txt`);
    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(filePath, "hello\nrepo", "utf8");

    try {
      const { entry, response } = await waitForStatusEntry(
        baseUrl,
        nestedDir,
        filePath,
        8,
        150,
        { statusQueryPath: nestedDir },
      );

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.files)).toBe(true);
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

      const { entry: stagedEntry, response: stagedStatus } = await waitForStatusEntry(baseUrl, tempDir, filePath);
      expect(stagedStatus.status).toBe(200);
      expect(Array.isArray(stagedStatus.body.files)).toBe(true);
      expect(stagedEntry).toBeDefined();
      expect(Boolean(stagedEntry?.isStaged)).toBe(true);

      const unstageResponse = await postJson(baseUrl, "/api/git/action", {
        action: "unstage_git_file",
        workspacePath: tempDir,
        filePath,
      });
      expect(unstageResponse.status).toBe(200);
      expect(unstageResponse.body).toEqual({ ok: true });

      const { entry: unstagedEntry, response: unstagedStatus } = await waitForStatusEntry(baseUrl, tempDir, filePath);
      expect(unstagedStatus.status).toBe(200);
      expect(Array.isArray(unstagedStatus.body.files)).toBe(true);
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
