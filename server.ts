import express from "express";
import type { Request, Response, NextFunction } from "express";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { promises as fs } from "fs";
import { exec, execFile } from "child_process";
import { promisify } from "util";
import agentRouter, { requireDesktopAuth } from "./api/agent";

type DiffSessionHunkLineType = "context" | "added" | "removed" | "meta";

type GitDiffHunkPayload = {
  id: string;
  sessionVersion: number;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  linesAdded: number;
  linesRemoved: number;
  preview: string;
  lines: Array<{ type: DiffSessionHunkLineType; content: string }>;
  originalRangeStart: number;
  originalRangeLines: number;
  modifiedRangeStart: number;
  modifiedRangeLines: number;
};

type GdScriptLintDiagnostic = {
  line: number;
  severity: "error" | "warning";
  message: string;
  ruleId: string | null;
};

type GitStatusEntry = {
  path: string;
  relativePath: string;
  status: string;
  isNew: boolean;
  isModified: boolean;
};

// Load environment variables
dotenv.config();

// IRIS_DESKTOP_TOKEN is now generated in Rust (src-tauri/src/main.rs) and
// injected into this process via the environment before the sidecar starts.
// The webview retrieves it through a Tauri invoke command, never over HTTP.

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = Number(process.env.PORT || 8080);
export const app = express();
const execFileAsync = promisify(execFile);
const execAsync = promisify(exec);
const GIT_DIFF_HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?:\s+(.*))?$/;
const GDSCRIPT_LINT_LINE = /^(.*):(\d+):\s*(Error|Warning):\s*(.+)$/;
const EXTENSION_VERIFICATION_COMMANDS: Record<string, { command: string; args: string[] }> = {
  "spec-kit": { command: "specify", args: ["version"] },
};

const toGitPath = (filePath: string) => filePath.split(path.sep).join("/");
const isPathInsideRoot = (rootPath: string, candidatePath: string) => {
  const relativePath = path.relative(rootPath, candidatePath);
  return !!relativePath && !relativePath.startsWith("..") && !path.isAbsolute(relativePath);
};

const countTextLines = (content: string) => {
  if (!content) {
    return 0;
  }

  return content.split(/\r\n|\r|\n/).length;
};

const buildPreview = (content: string, fallback: string) => {
  const trimmed = content.trim();
  return trimmed || fallback;
};

const verifyExtensionInstalled = async (
  verification: { command: string; args: string[] },
): Promise<boolean> => {
  try {
    if (process.platform === "win32") {
      // On Windows, .cmd/.bat scripts require shell execution.
      const command = [verification.command, ...verification.args].join(" ");
      await execAsync(command, {
        timeout: 3000,
        maxBuffer: 64 * 1024,
        encoding: "utf8",
      });
    } else {
      await execFileAsync(verification.command, verification.args, {
        timeout: 3000,
        maxBuffer: 64 * 1024,
        encoding: "utf8",
      });
    }
    return true;
  } catch {
    return false;
  }
};

const parseGdScriptLintOutput = (output: string): GdScriptLintDiagnostic[] => {
  if (!output.trim()) {
    return [];
  }

  return output
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(GDSCRIPT_LINT_LINE);
      if (!match) {
        return null;
      }

      const rawMessage = match[4].trim();
      const ruleMatch = rawMessage.match(/^(.*)\s\(([^()]+)\)$/);

      return {
        line: Number.parseInt(match[2] || "1", 10),
        severity: match[3].toLowerCase() === "warning" ? "warning" : "error",
        message: (ruleMatch?.[1] || rawMessage).trim(),
        ruleId: ruleMatch?.[2] || null,
      };
    })
    .filter((diagnostic): diagnostic is GdScriptLintDiagnostic => diagnostic !== null);
};

const runGdScriptLint = async (filePath: string | undefined, code: string) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "iris-gdlint-"));
  const requestedBaseName = filePath ? path.basename(filePath) : "snippet.gd";
  const tempFileName = requestedBaseName.toLowerCase().endsWith(".gd")
    ? requestedBaseName
    : `${requestedBaseName}.gd`;
  const tempFilePath = path.join(tempDir, tempFileName);
  try {
    await fs.writeFile(tempFilePath, code, "utf8");

    let stdout = "";
    let stderr = "";

    try {
      if (process.platform === "win32") {
        const result = await execAsync(`gdlint ${JSON.stringify(tempFilePath)}`, {
          timeout: 15000,
          maxBuffer: 256 * 1024,
          encoding: "utf8",
        });
        stdout = result.stdout;
        stderr = result.stderr;
      } else {
        const result = await execFileAsync("gdlint", [tempFilePath], {
          timeout: 15000,
          maxBuffer: 256 * 1024,
          encoding: "utf8",
        });
        stdout = result.stdout;
        stderr = result.stderr;
      }
    } catch (error) {
      const err = error as Error & {
        code?: string | number;
        stdout?: string;
        stderr?: string;
      };

      stdout = typeof err.stdout === "string" ? err.stdout : "";
      stderr = typeof err.stderr === "string" ? err.stderr : "";

      const combinedOutput = `${stdout}\n${stderr}`.toLowerCase();
      const commandMissing = err.code === "ENOENT"
        || (process.platform === "win32" && combinedOutput.includes("is not recognized as an internal or external command"));

      if (commandMissing) {
        return { available: false, diagnostics: [] as GdScriptLintDiagnostic[] };
      }

      if (!stdout && !stderr && typeof err.code !== "number") {
        throw error;
      }
    }

    return {
      available: true,
      diagnostics: parseGdScriptLintOutput(`${stdout}\n${stderr}`),
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
};

const buildUntrackedFileHunk = async (
  absolutePath: string,
  relativePath: string,
): Promise<GitDiffHunkPayload[]> => {
  const fileContent = await fs.readFile(absolutePath, "utf8");
  const lineCount = countTextLines(fileContent);

  return [{
    id: `${relativePath}:0:0:1`,
    sessionVersion: 1,
    header: "Untracked file",
    oldStart: 0,
    oldLines: 0,
    newStart: 1,
    newLines: lineCount,
    linesAdded: lineCount,
    linesRemoved: 0,
    preview: "New file",
    lines: fileContent.split(/\r\n|\r|\n/).map((line) => ({ type: "added" as const, content: line })),
    originalRangeStart: 0,
    originalRangeLines: 0,
    modifiedRangeStart: 1,
    modifiedRangeLines: lineCount,
  }];
};

const parseGitDiffHunks = (diffText: string, relativePath: string): GitDiffHunkPayload[] => {
  const hunks: GitDiffHunkPayload[] = [];
  const lines = diffText.split(/\r\n|\r|\n/);
  let currentHunk: GitDiffHunkPayload | null = null;

  const finalizeCurrentHunk = () => {
    if (!currentHunk) {
      return;
    }

    if (!currentHunk.preview) {
      currentHunk.preview = currentHunk.header || `Change near line ${currentHunk.newStart || currentHunk.oldStart || 1}`;
    }

    hunks.push(currentHunk);
    currentHunk = null;
  };

  lines.forEach((line) => {
    const headerMatch = line.match(GIT_DIFF_HUNK_HEADER);
    if (headerMatch) {
      finalizeCurrentHunk();

      const oldStart = Number.parseInt(headerMatch[1] || "0", 10);
      const oldLines = Number.parseInt(headerMatch[2] || "1", 10);
      const newStart = Number.parseInt(headerMatch[3] || "0", 10);
      const newLines = Number.parseInt(headerMatch[4] || "1", 10);
      const headerText = headerMatch[5]?.trim() || "";

      currentHunk = {
        id: `${relativePath}:${hunks.length}:${oldStart}:${newStart}`,
        sessionVersion: 1,
        header: headerText,
        oldStart,
        oldLines,
        newStart,
        newLines,
        linesAdded: 0,
        linesRemoved: 0,
        preview: "",
        lines: [],
        originalRangeStart: oldStart,
        originalRangeLines: oldLines,
        modifiedRangeStart: Math.max(1, newStart || oldStart || 1),
        modifiedRangeLines: newLines,
      };
      return;
    }

    if (!currentHunk) {
      return;
    }

    if (line.startsWith("+") && !line.startsWith("+++")) {
      const content = line.slice(1);
      currentHunk.lines.push({ type: "added", content });
      currentHunk.linesAdded += 1;
      if (!currentHunk.preview) {
        currentHunk.preview = buildPreview(content, `Added near line ${currentHunk.newStart || 1}`);
      }
      return;
    }

    if (line.startsWith("-") && !line.startsWith("---")) {
      const content = line.slice(1);
      currentHunk.lines.push({ type: "removed", content });
      currentHunk.linesRemoved += 1;
      if (!currentHunk.preview) {
        currentHunk.preview = buildPreview(content, `Removed near line ${currentHunk.oldStart || 1}`);
      }
      return;
    }

    if (line.startsWith(" ")) {
      currentHunk.lines.push({ type: "context", content: line.slice(1) });
      return;
    }

    if (line.startsWith("\\")) {
      currentHunk.lines.push({ type: "meta", content: line });
    }
  });

  finalizeCurrentHunk();
  return hunks;
};

const parseGitStatusEntries = (stdout: string, repoRoot: string): GitStatusEntry[] => {
  const entries = stdout.split("\0").filter(Boolean);
  const statuses: GitStatusEntry[] = [];

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.length < 3) {
      continue;
    }

    const status = entry.slice(0, 2);
    let relativePath = entry.slice(3);

    // In porcelain -z mode, rename/copy entries are followed by a second NUL-delimited path.
    if ((status[0] === "R" || status[0] === "C") && entries[index + 1]) {
      relativePath = entries[index + 1];
      index += 1;
    }

    if (!relativePath) {
      continue;
    }

    const absolutePath = path.resolve(repoRoot, relativePath);
    const compactStatus = status.replace(/\s/g, "");
    const isUntracked = status === "??";
    const isNew = isUntracked || status.includes("A");
    const isModified = !isUntracked && compactStatus.length > 0;

    statuses.push({
      path: absolutePath,
      relativePath,
      status,
      isNew,
      isModified,
    });
  }

  return statuses;
};

// Increase timeout for long-running agent operations (LSP, large codebases)
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const REQUEST_BODY_LIMIT = process.env.IRIS_REQUEST_BODY_LIMIT || "25mb";

// Origins the Tauri webview is served from (varies by platform/version).
const TAURI_ORIGINS = new Set([
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

// Enable CORS — restricted to Tauri webview origins in desktop builds.
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;

  if (process.env.TAURI_BUNDLED) {
    // Desktop: only reflect the origin back if it is a known Tauri origin.
    // Everything else (browser tabs, curl, etc.) gets no ACAO header and
    // the browser will block the response.
    if (origin && TAURI_ORIGINS.has(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
    }
  } else {
    res.header("Access-Control-Allow-Origin", "*");
  }

  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Desktop-Token",
  );

  // Handle preflight requests
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }

  next();
});

// Parse large JSON/urlencoded bodies for agent payloads (diffs, context snapshots)
app.use(express.json({ limit: REQUEST_BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: REQUEST_BODY_LIMIT }));

// API routes
app.use("/api/agent", agentRouter);

app.post("/api/extensions/check-installed", requireDesktopAuth, async (req: Request, res: Response) => {
  const extensionId =
    typeof req.body?.extensionId === "string" ? req.body.extensionId.trim() : "";

  if (!extensionId) {
    return res.status(400).json({ error: "Missing extensionId" });
  }

  const verification = EXTENSION_VERIFICATION_COMMANDS[extensionId];
  if (!verification) {
    return res.status(400).json({ error: "Unsupported extensionId" });
  }

  const installed = await verifyExtensionInstalled(verification);

  return res.json({ extensionId, installed });
});

app.post("/api/gdscript/lint", requireDesktopAuth, async (req: Request, res: Response) => {
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  const filePath = typeof req.body?.filePath === "string" ? req.body.filePath : undefined;

  if (!code) {
    return res.status(400).json({ error: "Missing code" });
  }

  try {
    const result = await runGdScriptLint(filePath, code);
    return res.json(result);
  } catch (error) {
    const err = error as Error;
    console.error("GDScript lint error:", error);
    return res.status(500).json({ error: err.message || "Failed to lint GDScript" });
  }
});

// Return JSON for oversized payloads instead of HTML error pages.
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err?.type === "entity.too.large" || err?.status === 413) {
    return res.status(413).json({
      success: false,
      error: "Request payload too large",
      code: "PAYLOAD_TOO_LARGE",
      limit: REQUEST_BODY_LIMIT,
    });
  }

  return next(err);
});

app.get("/api/git/file-diff", requireDesktopAuth, async (req: Request, res: Response) => {
  const filePath = typeof req.query.path === "string" ? req.query.path : "";

  if (!filePath) {
    return res.status(400).json({ error: "Missing file path" });
  }

  try {
    const absolutePath = path.resolve(filePath);
    const fileDir = path.dirname(absolutePath);

    const { stdout: repoRootStdout } = await execFileAsync("git", [
      "-C",
      fileDir,
      "rev-parse",
      "--show-toplevel",
    ]);
    const repoRoot = repoRootStdout.trim();

    if (!repoRoot) {
      return res.json({ hunks: [], tracked: false });
    }

    const resolvedRepoRoot = path.resolve(repoRoot);
    const relativePath = path.relative(resolvedRepoRoot, absolutePath);
    if (!isPathInsideRoot(resolvedRepoRoot, absolutePath)) {
      return res.status(400).json({ error: "File path is outside the git repository" });
    }

    await fs.access(absolutePath);
    const [realRepoRoot, realAbsolutePath] = await Promise.all([
      fs.realpath(resolvedRepoRoot),
      fs.realpath(absolutePath),
    ]);
    if (!isPathInsideRoot(realRepoRoot, realAbsolutePath)) {
      return res.status(400).json({ error: "File path is outside the git repository" });
    }

    const gitPath = toGitPath(relativePath);
    const { stdout: statusStdout } = await execFileAsync("git", [
      "-C",
      repoRoot,
      "status",
      "--porcelain=v1",
      "--untracked-files=all",
      "--",
      gitPath,
    ], {
      maxBuffer: 1024 * 1024,
      encoding: "utf8",
    });

    const statusLine = statusStdout.split(/\r\n|\r|\n/).find(Boolean) || "";
    if (statusLine.startsWith("?? ")) {
      try {
        const hunks = await buildUntrackedFileHunk(realAbsolutePath, gitPath);
        return res.json({ hunks, tracked: false, repoRoot });
      } catch {
        return res.json({ hunks: [], tracked: false, repoRoot });
      }
    }

    const { stdout: diffStdout } = await execFileAsync("git", [
      "-C",
      repoRoot,
      "diff",
      "--no-ext-diff",
      "--no-color",
      "--unified=0",
      "HEAD",
      "--",
      gitPath,
    ], {
      maxBuffer: 10 * 1024 * 1024,
      encoding: "utf8",
    });

    return res.json({
      hunks: parseGitDiffHunks(diffStdout, gitPath),
      tracked: true,
      repoRoot,
    });
  } catch {
    return res.json({ hunks: [], tracked: false });
  }
});

app.get("/api/git/status", requireDesktopAuth, async (req: Request, res: Response) => {
  const targetPath = typeof req.query.path === "string" ? req.query.path : "";

  if (!targetPath) {
    return res.status(400).json({ error: "Missing path" });
  }

  try {
    const absolutePath = path.resolve(targetPath);
    const { stdout: repoRootStdout } = await execFileAsync("git", [
      "-C",
      absolutePath,
      "rev-parse",
      "--show-toplevel",
    ]);
    const repoRoot = repoRootStdout.trim();

    if (!repoRoot) {
      return res.json({ files: [], repoRoot: "" });
    }

    const { stdout: statusStdout } = await execFileAsync("git", [
      "-C",
      repoRoot,
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
    ], {
      maxBuffer: 10 * 1024 * 1024,
      encoding: "utf8",
    });

    return res.json({
      files: parseGitStatusEntries(statusStdout, repoRoot),
      repoRoot,
    });
  } catch {
    return res.json({ files: [], repoRoot: "" });
  }
});

if (process.env.NODE_ENV === "production" && !process.env.TAURI_BUNDLED) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.header("x-forwarded-proto") !== "https") {
      res.redirect(`https://${req.header("host")}${req.url}`);
      return;
    }

    next();
  });
}

// the __dirname is the current directory from where the script is running
app.use(express.static(path.join(__dirname, "dist")));

// send the user to index html page inspite of the url
app.get("*", (_req: Request, res: Response) => {
  const index = path.join(__dirname, "dist", "index.html");
  res.sendFile(index);
});

if (process.env.NODE_ENV !== "test") {
  const server = app.listen(port, () => {
    console.log(`Server running on port ${port}`);
    console.log(`Request timeout set to ${TIMEOUT_MS / 1000} seconds`);
  });

  // Set timeout for all requests
  server.timeout = TIMEOUT_MS;
}
