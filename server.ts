import express from "express";
import type { Request, Response, NextFunction } from "express";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import fsNative from "fs";
import { promises as fs } from "fs";
import { exec, execFile } from "child_process";
import { promisify } from "util";
import { structuredPatch } from "diff";
import git from "isomorphic-git";
import agentRouter, { requireDesktopAuth } from "@4onstudios/iris-agent/api/agent";
import { hydrateDesktopApiKeys, sanitizeApiKeys } from "./src/agent/acpRuntime";
import { AcpClient, buildEnrichedPrompt, isBypassApprovalMode } from "./src/agent/acpClient";
import { DEFAULT_ACP_AGENT_ID } from "./src/agent/acpAgentConfig";
import { sanitizeMcpServers } from "./src/library/mcpSettings";

// Node explicitly documents that a process must not resume normal operation
// after 'uncaughtException' or 'unhandledRejection' — by the time either
// fires, shared server state (open sockets, in-flight requests, timers,
// module-level singletons) can be left inconsistent. Recoverable
// provider/streaming failures must be caught at their request boundary;
// these last-resort handlers only make fatal failures visible before
// terminating for the desktop watchdog restart.
process.on("uncaughtException", (error) => {
  console.error("[server] Uncaught exception, terminating process:", error);
  process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  console.error("[server] Unhandled rejection, terminating process:", reason);
  process.exit(1);
});

/** Interval for noticing that our parent (the desktop app) went away. */
const ORPHAN_CHECK_INTERVAL_MS = 5_000;
/** Upper bound on agent cleanup before we exit anyway, so shutdown cannot hang. */
const SHUTDOWN_TIMEOUT_MS = 5_000;

/**
 * Tears down spawned ACP agents when this server stops.
 *
 * Without this, every restart leaves the agent child processes behind (Codex in
 * particular keeps a long-lived `codex app-server` alive), so process trees pile
 * up for as long as the machine is up. `tauri dev` also force-kills the app on
 * rebuild without running its exit hook, which orphans this server itself — so
 * additionally poll for re-parenting to init and shut down when it happens.
 */
const installAgentShutdownHandlers = (server: { close: (cb?: () => void) => unknown }): void => {
  let shuttingDown = false;

  const shutdown = async (reason: string, exitCode: number): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[server] Shutting down (${reason}); stopping agent processes…`);

    try {
      await Promise.race([
        AcpClient.closeAll(),
        new Promise((resolve) => setTimeout(resolve, SHUTDOWN_TIMEOUT_MS)),
      ]);
    } catch (error) {
      console.warn("[server] Failed to stop agent processes cleanly:", error);
    }

    try {
      server.close();
    } catch {
      // Already closing; the exit below is what matters.
    }
    process.exit(exitCode);
  };

  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    process.on(signal, () => {
      void shutdown(signal, 0);
    });
  }

  const initialParentPid = process.ppid;
  if (initialParentPid > 1) {
    const orphanTimer = setInterval(() => {
      if (process.ppid === initialParentPid) {
        return;
      }
      clearInterval(orphanTimer);
      void shutdown("parent process exited", 0);
    }, ORPHAN_CHECK_INTERVAL_MS);
    orphanTimer.unref?.();
  }
};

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
  isDeleted?: boolean;
  isRenamed?: boolean;
  isStaged?: boolean;
  isUnstaged?: boolean;
};

type StructuredPatchLine = {
  oldStart?: number;
  oldLines?: number;
  newStart?: number;
  newLines?: number;
  lines?: string[];
};

// Load environment variables for local/dev runs only. In bundled desktop mode
// the sidecar process receives needed env vars from Rust and dotenv may not
// exist inside the packaged app resources.
if (!process.env.TAURI_BUNDLED) {
  const DISALLOWED_DOTENV_KEYS = new Set([
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "GOOGLE_GENERATIVE_AI_API_KEY",
    "OPENROUTER_API_KEY",
    "OLLAMA_API_KEY",
    "HF_TOKEN",
  ]);

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fsNative.existsSync(envPath)) {
      const content = fsNative.readFileSync(envPath, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;

        const separator = line.indexOf("=");
        if (separator <= 0) continue;

        const key = line.slice(0, separator).trim();
        let value = line.slice(separator + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }

        // API keys must come from desktop Settings sync, not .env.
        if (DISALLOWED_DOTENV_KEYS.has(key)) {
          continue;
        }

        if (key && process.env[key] === undefined) {
          process.env[key] = value;
        }
      }
    }
  } catch {
    // Non-fatal in development; runtime env may be provided externally.
  }
}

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
const isPathInsideOrEqualRoot = (rootPath: string, candidatePath: string) => {
  const relativePath = path.relative(rootPath, candidatePath);
  return relativePath === "" || (!relativePath.startsWith("..") && !path.isAbsolute(relativePath));
};
const isPathInsideRoot = (rootPath: string, candidatePath: string) => {
  const relativePath = path.relative(rootPath, candidatePath);
  return !!relativePath && !relativePath.startsWith("..") && !path.isAbsolute(relativePath);
};

const requireDesktopAuthIfBundled = (req: Request, res: Response, next: NextFunction) => {
  if (process.env.TAURI_BUNDLED) {
    return requireDesktopAuth(req, res, next);
  }

  return next();
};

const getAllowedGitRoot = async () => {
  const configuredRoot = process.env.IRIS_GIT_ROOT;
  const baseRoot = configuredRoot && configuredRoot.trim()
    ? path.resolve(configuredRoot)
    : path.resolve(process.cwd());

  try {
    return await fs.realpath(baseRoot);
  } catch {
    return baseRoot;
  }
};

const resolveWebGitRepoRoot = async (targetPath: string) => {
  const normalizedInput = targetPath.trim();
  const allowedRoot = await getAllowedGitRoot();
  const resolvedPath = normalizedInput
    ? path.resolve(normalizedInput)
    : allowedRoot;

  let realResolvedPath = resolvedPath;
  try {
    realResolvedPath = await fs.realpath(resolvedPath);
  } catch {
    realResolvedPath = resolvedPath;
  }

  if (!isPathInsideOrEqualRoot(allowedRoot, realResolvedPath)) {
    throw new Error("Path is outside allowed workspace root");
  }

  const repoRoot = await git.findRoot({
    fs: fsNative,
    filepath: realResolvedPath,
  });

  if (!repoRoot) {
    return { repoRoot: "", targetPath: realResolvedPath };
  }

  const realRepoRoot = await fs.realpath(repoRoot).catch(() => repoRoot);
  if (!isPathInsideOrEqualRoot(allowedRoot, realRepoRoot)) {
    throw new Error("Repository is outside allowed workspace root");
  }

  return {
    repoRoot: realRepoRoot,
    targetPath: realResolvedPath,
  };
};

const resolveVirtualWorkspacePath = async (allowedRoot: string, virtualInput: string): Promise<string> => {
  const relativeSegment = virtualInput
    .replace(/^(\/workspace|virtual:\/\/)/, "")
    .replace(/^[/\\]+/, "")
    .trim();
  const safeSegment = relativeSegment ? path.normalize(relativeSegment).replace(/^(\.\.([/\\]|$))+/, "") : "default";
  const virtualRoot = path.join(allowedRoot, ".airis", "virtual-workspaces", safeSegment || "default");
  await fs.mkdir(virtualRoot, { recursive: true });
  return virtualRoot;
};

const resolveWorkspaceRootForAirisConfig = async (workspaceRoot: string) => {
  const normalizedInput = workspaceRoot.trim();
  if (!normalizedInput) {
    throw new Error("Invalid workspace root");
  }

  if (normalizedInput.startsWith("/workspace") || normalizedInput.startsWith("virtual://")) {
    const allowedRoot = await getAllowedGitRoot();
    return await resolveVirtualWorkspacePath(allowedRoot, normalizedInput);
  }

  if (!process.env.TAURI_BUNDLED) {
    try {
      const { targetPath } = await resolveWebGitRepoRoot(normalizedInput);
      return targetPath;
    } catch {
      const allowedRoot = await getAllowedGitRoot();
      return await resolveVirtualWorkspacePath(allowedRoot, normalizedInput);
    }
  }

  // In bundled desktop mode, the sidecar runs from AIRIS' app/resources
  // directory while the active project can be anywhere the user opened.
  // The desktop token protects this endpoint, so bind to the real selected
  // workspace directory instead of incorrectly constraining it to process.cwd().
  const resolvedPath = path.resolve(normalizedInput);
  const realResolvedPath = await fs.realpath(resolvedPath).catch(() => resolvedPath);
  const stat = await fs.stat(realResolvedPath).catch(() => null);

  if (!stat?.isDirectory()) {
    if (normalizedInput.startsWith("/workspace") || normalizedInput.startsWith("virtual://")) {
      const baseDir = process.cwd();
      return await resolveVirtualWorkspacePath(baseDir, normalizedInput);
    }
    throw new Error("Workspace root must be an existing directory");
  }

  return realResolvedPath;
};

const toStatusEntryFromMatrix = (repoRoot: string, row: [string, number, number, number]): GitStatusEntry => {
  const [relativePath, head, workdir, stage] = row;
  const absolutePath = path.resolve(repoRoot, relativePath);
  const isNew = head === 0 && (workdir !== 0 || stage !== 0);
  const isDeleted = workdir === 0 && head !== 0;
  const isStaged = stage !== head;
  const isUnstaged = workdir !== stage;
  const isModified = isNew || isDeleted || isStaged || isUnstaged;
  const status = isNew ? "new" : isDeleted ? "deleted" : isModified ? "modified" : "changed";

  return {
    path: absolutePath,
    relativePath,
    status,
    isNew,
    isModified,
    isDeleted,
    isRenamed: false,
    isStaged,
    isUnstaged,
  };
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

const AIRIS_DIR_NAME = ".airis";
const AIRIS_SETTINGS_FILE_NAME = "settings.json";

const getAirisPaths = (workspaceRoot: string) => {
  const airisPath = path.join(workspaceRoot, AIRIS_DIR_NAME);
  return {
    airisPath,
    settingsPath: path.join(airisPath, AIRIS_SETTINGS_FILE_NAME),
  };
};

const readWorkspaceAirisConfig = async (workspaceRoot: string): Promise<Record<string, unknown> | null> => {
  const { airisPath, settingsPath } = getAirisPaths(workspaceRoot);

  let airisStat: fsNative.Stats | null = null;
  try {
    airisStat = await fs.stat(airisPath);
  } catch (error) {
    const fsError = error as NodeJS.ErrnoException;
    if (!fsError || fsError.code !== "ENOENT") {
      throw error;
    }
  }

  let raw = "";
  if (airisStat?.isDirectory()) {
    raw = await fs.readFile(settingsPath, "utf8").catch((error) => {
      const fsError = error as NodeJS.ErrnoException;
      if (fsError && fsError.code === "ENOENT") {
        return "";
      }
      throw error;
    });
  } else if (airisStat?.isFile()) {
    // Backward compatibility: old installs used a single .airis JSON file.
    raw = await fs.readFile(airisPath, "utf8");
  } else {
    return null;
  }

  if (!raw) {
    return null;
  }

  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  return parsed;
};

const writeWorkspaceAirisConfig = async (
  workspaceRoot: string,
  config: Record<string, unknown>,
): Promise<void> => {
  const { airisPath, settingsPath } = getAirisPaths(workspaceRoot);

  let airisStat: fsNative.Stats | null = null;
  try {
    airisStat = await fs.stat(airisPath);
  } catch (error) {
    const fsError = error as NodeJS.ErrnoException;
    if (!fsError || fsError.code !== "ENOENT") {
      throw error;
    }
  }

  if (airisStat?.isFile()) {
    // Migrate legacy .airis file to .airis/settings.json and keep a backup.
    const backupPath = path.join(workspaceRoot, ".airis.legacy.json");
    await fs.rename(airisPath, backupPath).catch(async (error) => {
      const fsError = error as NodeJS.ErrnoException;
      if (fsError && fsError.code === "EEXIST") {
        await fs.unlink(backupPath);
        await fs.rename(airisPath, backupPath);
        return;
      }
      throw error;
    });
    airisStat = null;
  }

  if (!airisStat) {
    await fs.mkdir(airisPath, { recursive: true });
  }

  const serialized = `${JSON.stringify(config, null, 2)}\n`;
  await fs.writeFile(settingsPath, serialized, "utf8");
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

const buildStructuredDiffHunks = (
  relativePath: string,
  originalContent: string,
  modifiedContent: string,
): GitDiffHunkPayload[] => {
  const patch = structuredPatch(
    `a/${relativePath}`,
    `b/${relativePath}`,
    originalContent,
    modifiedContent,
    "",
    "",
    { context: 0 },
  );

  if (!Array.isArray(patch.hunks) || patch.hunks.length === 0) {
    return [];
  }

  const hunks = patch.hunks as StructuredPatchLine[];

  return hunks.map((hunk: StructuredPatchLine, index: number) => {
    const oldStart = hunk.oldStart || 0;
    const oldLines = hunk.oldLines || 0;
    const newStart = hunk.newStart || 0;
    const newLines = hunk.newLines || 0;

    let linesAdded = 0;
    let linesRemoved = 0;
    let preview = "";

    const mappedLines = (hunk.lines || []).map((line: string) => {
      if (line.startsWith("+") && !line.startsWith("+++")) {
        const content = line.slice(1);
        linesAdded += 1;
        if (!preview) {
          preview = buildPreview(content, `Added near line ${newStart || 1}`);
        }
        return { type: "added" as const, content };
      }

      if (line.startsWith("-") && !line.startsWith("---")) {
        const content = line.slice(1);
        linesRemoved += 1;
        if (!preview) {
          preview = buildPreview(content, `Removed near line ${oldStart || 1}`);
        }
        return { type: "removed" as const, content };
      }

      if (line.startsWith("\\")) {
        return { type: "meta" as const, content: line };
      }

      const content = line.startsWith(" ") ? line.slice(1) : line;
      return { type: "context" as const, content };
    });

    return {
      id: `${relativePath}:${index}:${oldStart}:${newStart}`,
      sessionVersion: 1,
      header: "",
      oldStart,
      oldLines,
      newStart,
      newLines,
      linesAdded,
      linesRemoved,
      preview: preview || `Change near line ${newStart || oldStart || 1}`,
      lines: mappedLines,
      originalRangeStart: oldStart,
      originalRangeLines: oldLines,
      modifiedRangeStart: Math.max(1, newStart || oldStart || 1),
      modifiedRangeLines: newLines,
    };
  });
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

// Dev webview origins used by Tauri during local development.
// These are only accepted for desktop-authenticated requests.
const TAURI_DEV_ORIGINS = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:1420",
  "http://127.0.0.1:1420",
]);

const isKnownTauriOrigin = (origin: string | undefined): boolean => {
  if (!origin) {
    return false;
  }

  if (TAURI_ORIGINS.has(origin)) {
    return true;
  }

  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:")
      && parsed.hostname === "tauri.localhost"
    );
  } catch {
    return false;
  }
};

const isLocalhostLikeOrigin = (origin: string | undefined): boolean => {
  if (!origin) {
    return false;
  }

  try {
    const parsed = new URL(origin);
    return parsed.hostname === "localhost"
      || parsed.hostname === "127.0.0.1"
      || parsed.hostname === "::1";
  } catch {
    return false;
  }
};

const hasDesktopAuthCorsHeaders = (req: Request): boolean => {
  const rawDesktopToken = req.headers["x-desktop-token"];
  const hasDesktopToken = Array.isArray(rawDesktopToken)
    ? rawDesktopToken.length > 0
    : typeof rawDesktopToken === "string" && rawDesktopToken.length > 0;

  const requestedHeaders = String(
    req.headers["access-control-request-headers"] || "",
  )
    .toLowerCase()
    .split(",")
    .map((header) => header.trim())
    .filter(Boolean);

  const asksForDesktopToken = requestedHeaders.includes("x-desktop-token");

  return hasDesktopToken || asksForDesktopToken;
};

// Enable CORS — restricted to Tauri webview origins in desktop builds.
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;

  if (process.env.TAURI_BUNDLED) {
    // Desktop: only reflect the origin back if it is a known Tauri origin.
    // Everything else (browser tabs, curl, etc.) gets no ACAO header and
    // the browser will block the response.
    const allowKnownTauriOrigin = isKnownTauriOrigin(origin);
    const allowDevOriginWithDesktopAuth = Boolean(
      origin
        && TAURI_DEV_ORIGINS.has(origin)
        && hasDesktopAuthCorsHeaders(req),
    );
    // In packaged desktop builds, the webview can be served from localhost-like
    // origins depending on platform/runtime. Allow these origins so requests to
    // the loopback backend do not fail at the browser CORS layer before desktop
    // token bootstrap has completed.
    const allowLocalhostOrigin = isLocalhostLikeOrigin(origin);
    const allowNullOriginWithDesktopAuth = origin === "null" && hasDesktopAuthCorsHeaders(req);

    if (
      allowKnownTauriOrigin
      || allowDevOriginWithDesktopAuth
      || allowLocalhostOrigin
      || allowNullOriginWithDesktopAuth
    ) {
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
app.get("/api/agent/acp-agents", requireDesktopAuthIfBundled, (_req: Request, res: Response) => {
  res.json({ agents: AcpClient.listAgents(), defaultAgentId: DEFAULT_ACP_AGENT_ID });
});

app.post(
  "/api/agent/chat",
  requireDesktopAuthIfBundled,
  async (req: Request, res: Response, next: NextFunction) => {
    const isLegacyRequested =
      req.body?.useLegacyApi === true ||
      req.body?.useAcp === false;

    if (isLegacyRequested) {
      return next();
    }

    const agentId =
      typeof req.body?.agentId === "string" && req.body.agentId.trim()
        ? req.body.agentId.trim()
        : DEFAULT_ACP_AGENT_ID;

    const requestedWorkspaceRoot =
      typeof req.body?.workspaceRoot === "string" && req.body.workspaceRoot.trim()
        ? req.body.workspaceRoot.trim()
        : process.cwd();
    const chatSessionKey =
      typeof req.body?.chatSessionId === "string" && req.body.chatSessionId.trim()
        ? req.body.chatSessionId.trim()
        : `transient-${Date.now()}`;
    const message =
      typeof req.body?.message === "string" ? req.body.message : "";
    const modelId =
      typeof req.body?.modelId === "string" && req.body.modelId.trim()
        ? req.body.modelId.trim()
        : undefined;
    const maxSteps =
      typeof req.body?.maxSteps === "number" && Number.isFinite(req.body.maxSteps)
        ? Math.max(1, Math.floor(req.body.maxSteps))
        : undefined;

    if (!message.trim()) {
      return res.status(400).json({ success: false, error: "Missing chat message" });
    }

    let workspaceRoot: string;
    try {
      workspaceRoot = await resolveWorkspaceRootForAirisConfig(requestedWorkspaceRoot);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return res.status(400).json({ success: false, error: message || "Invalid workspace root" });
    }

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const abortController = new AbortController();
    let closed = false;
    let turnFinished = false;

    res.on("close", () => {
      closed = true;
      if (!turnFinished) {
        abortController.abort();
      }
    });

    const writeEvent = (event: string, payload: Record<string, unknown>) => {
      if (closed || res.destroyed) {
        return;
      }
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const apiKeys = sanitizeApiKeys(
      req.body?.apiKeys && typeof req.body.apiKeys === "object"
        ? (req.body.apiKeys as Record<string, unknown>)
        : undefined,
    );

    const mcpServers = Array.isArray(req.body?.mcpServers)
      ? sanitizeMcpServers(req.body.mcpServers)
      : undefined;

    const approvalMode = (() => {
      const requested =
        typeof req.body?.approvalMode === "string" && req.body.approvalMode.trim()
          ? req.body.approvalMode.trim()
          : undefined;

      // Approval-bypass modes let the agent auto-execute terminal commands and
      // MCP tool calls without an interactive confirmation. Only trust that
      // request from callers that passed desktop authentication; in
      // non-bundled/shared-server mode (where this route is reachable
      // cross-origin without auth) always fall back to the safe default so an
      // unauthenticated caller can't force command execution.
      if (isBypassApprovalMode(requested) && !process.env.TAURI_BUNDLED) {
        return undefined;
      }
      return requested;
    })();

    const terminalAutoApproveRules = Array.isArray(req.body?.terminalAutoApproveRules)
      ? (req.body.terminalAutoApproveRules as Array<Record<string, unknown>>)
      : undefined;

    const enabledSkills = Array.isArray(req.body?.enabledSkills)
      ? req.body.enabledSkills
      : undefined;

    const enrichedPrompt = buildEnrichedPrompt({
      message,
      workspaceRoot,
      conversationHistory: Array.isArray(req.body?.conversationHistory)
        ? req.body.conversationHistory
        : undefined,
      filesInContext: Array.isArray(req.body?.filesInContext)
        ? req.body.filesInContext
        : undefined,
      contextSummary: Array.isArray(req.body?.contextSummary)
        ? req.body.contextSummary
        : undefined,
      terminalContext: req.body?.terminalContext,
      workspaceStructure:
        typeof req.body?.workspaceStructure === "string"
          ? req.body.workspaceStructure
          : undefined,
      enabledSkills,
    });

    try {
      const result = await AcpClient.prompt({
        agentId,
        workspace: workspaceRoot,
        modelId,
        apiKeys,
        mcpServers,
        approvalMode,
        terminalAutoApproveRules,
        chatSessionKey,
        prompt: enrichedPrompt,
        maxSteps,
        abortSignal: abortController.signal,
        onEvent: (event) => {
          if (event.type === "text_delta" || event.type === "thought_delta") {
            writeEvent(event.type, { text: event.text });
            return;
          }
          writeEvent(event.type, event.payload);
        },
      });

      turnFinished = true;
      writeEvent("done", {
        success: true,
        response: result.response,
        thoughtSteps: result.thoughtSteps,
        toolCalls: result.toolCalls,
        toolResults: result.toolResults,
        executedToolResults: result.toolResults,
        acp: {
          agentId,
          sessionId: result.sessionId,
          stopReason: result.stopReason,
        },
      });
    } catch (error) {
      turnFinished = true;
      const message = error instanceof Error ? error.message : String(error);
      writeEvent("done", {
        success: false,
        error: message || "ACP chat failed",
      });
    } finally {
      turnFinished = true;
      if (!res.destroyed) {
        res.end();
      }
    }
  },
);

app.use("/api/agent", agentRouter);

// API routes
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

app.get("/api/workspace/airis-config", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const workspaceRoot =
    typeof req.query.workspaceRoot === "string" ? req.query.workspaceRoot.trim() : "";

  if (!workspaceRoot) {
    return res.json({ config: null });
  }

  try {
    const resolvedWorkspaceRoot = await resolveWorkspaceRootForAirisConfig(workspaceRoot);

    const parsed = await readWorkspaceAirisConfig(resolvedWorkspaceRoot);
    if (!parsed) {
      return res.json({ config: null });
    }

    return res.json({ config: parsed });
  } catch (error) {
    const err = error as Error;
    return res.status(400).json({ error: err.message || "Failed to read AIRIS config" });
  }
});

app.put("/api/workspace/airis-config", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const workspaceRoot =
    typeof req.query.workspaceRoot === "string" ? req.query.workspaceRoot.trim() : "";

  if (!workspaceRoot) {
    return res.status(400).json({ error: "Invalid workspace root" });
  }

  const incomingConfig =
    req.body && typeof req.body === "object" && req.body.config && typeof req.body.config === "object"
      ? (req.body.config as Record<string, unknown>)
      : null;

  if (!incomingConfig) {
    return res.status(400).json({ error: "Missing config payload" });
  }

  try {
    const resolvedWorkspaceRoot = await resolveWorkspaceRootForAirisConfig(workspaceRoot);

    const existingConfig = (await readWorkspaceAirisConfig(resolvedWorkspaceRoot)) || {};

    const existingChatSessions =
      existingConfig.chatSessions && typeof existingConfig.chatSessions === "object"
        ? (existingConfig.chatSessions as Record<string, unknown>)
        : {};

    const incomingChatSessions =
      incomingConfig.chatSessions && typeof incomingConfig.chatSessions === "object"
        ? (incomingConfig.chatSessions as Record<string, unknown>)
        : null;

    const merged: Record<string, unknown> = {
      ...existingConfig,
      ...incomingConfig,
      version:
        typeof incomingConfig.version === "number"
          ? incomingConfig.version
          : typeof existingConfig.version === "number"
            ? existingConfig.version
            : 1,
      chatSessions: incomingChatSessions
        ? {
            ...existingChatSessions,
            ...incomingChatSessions,
          }
        : existingChatSessions,
    };

    await writeWorkspaceAirisConfig(resolvedWorkspaceRoot, merged);

    return res.json({ config: merged });
  } catch (error) {
    const err = error as Error;
    return res.status(400).json({ error: err.message || "Failed to write AIRIS config" });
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

app.get("/api/git/file-diff", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const filePath = typeof req.query.path === "string" ? req.query.path : "";

  if (!filePath) {
    return res.status(400).json({ error: "Missing file path" });
  }

  try {
    if (!process.env.TAURI_BUNDLED) {
      const absolutePath = path.resolve(filePath);
      const { repoRoot } = await resolveWebGitRepoRoot(absolutePath);

      if (!repoRoot) {
        return res.json({ hunks: [], tracked: false, repoRoot: "" });
      }

      const realAbsolutePath = await fs.realpath(absolutePath).catch(() => absolutePath);
      if (!isPathInsideRoot(repoRoot, realAbsolutePath)) {
        return res.status(400).json({ error: "File path is outside the git repository" });
      }

      const relativePath = toGitPath(path.relative(repoRoot, realAbsolutePath));
      const matrix = await git.statusMatrix({
        fs: fsNative,
        dir: repoRoot,
        filepaths: [relativePath],
      });
      const row = matrix[0];
      const head = row?.[1] ?? 0;
      const workdir = row?.[2] ?? 0;
      const stage = row?.[3] ?? 0;

      if (head === 0 && workdir !== 0) {
        try {
          const hunks = await buildUntrackedFileHunk(realAbsolutePath, relativePath);
          return res.json({ hunks, tracked: false, repoRoot });
        } catch {
          return res.json({ hunks: [], tracked: false, repoRoot });
        }
      }

      if (head === workdir && stage === head) {
        return res.json({ hunks: [], tracked: true, repoRoot });
      }

      let originalContent = "";
      try {
        const headOid = await git.resolveRef({
          fs: fsNative,
          dir: repoRoot,
          ref: "HEAD",
        });
        const { blob } = await git.readBlob({
          fs: fsNative,
          dir: repoRoot,
          oid: headOid,
          filepath: relativePath,
        });
        originalContent = Buffer.from(blob).toString("utf8");
      } catch {
        originalContent = "";
      }

      const modifiedContent = await fs.readFile(realAbsolutePath, "utf8").catch(() => "");
      const hunks = buildStructuredDiffHunks(relativePath, originalContent, modifiedContent);
      return res.json({ hunks, tracked: true, repoRoot });
    }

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

type GitBlameLinePayload = {
  line: number;
  commit: string;
  author: string;
  authorEmail?: string;
  timestamp: number;
  summary: string;
  isUncommitted: boolean;
};

const UNCOMMITTED_BLAME_OID = "0000000000000000000000000000000000000000";

const parseGitBlamePorcelain = (output: string): GitBlameLinePayload[] => {
  const lines: GitBlameLinePayload[] = [];
  const commitMeta = new Map<string, { author: string; authorEmail?: string; timestamp: number; summary: string }>();

  const rawLines = output.split(/\r\n|\r|\n/);
  let index = 0;
  let currentCommit = "";
  let pendingMeta: { author?: string; authorEmail?: string; timestamp?: number; summary?: string } = {};

  while (index < rawLines.length) {
    const rawLine = rawLines[index];
    const headerMatch = rawLine.match(/^([0-9a-f]{40})\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/);

    if (headerMatch) {
      currentCommit = headerMatch[1];
      const finalLineNumber = Number(headerMatch[3]);
      pendingMeta = commitMeta.has(currentCommit) ? { ...commitMeta.get(currentCommit) } : {};
      index += 1;

      while (index < rawLines.length && !rawLines[index].startsWith("\t")) {
        const metaLine = rawLines[index];
        if (metaLine.startsWith("author-mail ")) {
          pendingMeta.authorEmail = metaLine.slice("author-mail ".length).replace(/^<|>$/g, "");
        } else if (metaLine.startsWith("author-time ")) {
          pendingMeta.timestamp = Number(metaLine.slice("author-time ".length));
        } else if (metaLine.startsWith("author ")) {
          pendingMeta.author = metaLine.slice("author ".length);
        } else if (metaLine.startsWith("summary ")) {
          pendingMeta.summary = metaLine.slice("summary ".length);
        }
        index += 1;
      }

      const isUncommitted = currentCommit === UNCOMMITTED_BLAME_OID;
      const resolvedMeta = {
        author: isUncommitted ? "You" : (pendingMeta.author ?? "Unknown"),
        authorEmail: isUncommitted ? undefined : pendingMeta.authorEmail,
        timestamp: isUncommitted ? 0 : (pendingMeta.timestamp ?? 0),
        summary: isUncommitted ? "Uncommitted changes" : (pendingMeta.summary ?? ""),
      };
      commitMeta.set(currentCommit, resolvedMeta);

      // The line beginning with a tab holds the blamed source content; skip it.
      if (index < rawLines.length && rawLines[index].startsWith("\t")) {
        index += 1;
      }

      lines.push({
        line: finalLineNumber,
        commit: currentCommit,
        author: resolvedMeta.author,
        authorEmail: resolvedMeta.authorEmail,
        timestamp: resolvedMeta.timestamp,
        summary: resolvedMeta.summary,
        isUncommitted,
      });
      continue;
    }

    index += 1;
  }

  return lines.sort((a, b) => a.line - b.line);
};

app.get("/api/git/file-blame", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const filePath = typeof req.query.path === "string" ? req.query.path : "";
  const line = typeof req.query.line === "string" ? Number(req.query.line) : undefined;

  if (!filePath) {
    return res.status(400).json({ error: "Missing file path" });
  }
  if (line !== undefined && (!Number.isSafeInteger(line) || line < 1)) {
    return res.status(400).json({ error: "Invalid line number" });
  }

  try {
    const absolutePath = path.resolve(filePath);
    const { repoRoot } = await resolveWebGitRepoRoot(absolutePath);

    if (!repoRoot) {
      return res.json({ lines: [], tracked: false, repoRoot: "" });
    }

    const realAbsolutePath = await fs.realpath(absolutePath).catch(() => absolutePath);
    if (!isPathInsideRoot(repoRoot, realAbsolutePath)) {
      return res.status(400).json({ error: "File path is outside the git repository" });
    }

    const relativePath = toGitPath(path.relative(repoRoot, realAbsolutePath));

    try {
      const blameArgs = [
        "-C",
        repoRoot,
        "blame",
        "--line-porcelain",
        ...(line ? ["-L", `${line},${line}`] : []),
        "--",
        relativePath,
      ];
      const { stdout } = await execFileAsync("git", blameArgs, {
        maxBuffer: 10 * 1024 * 1024,
        encoding: "utf8",
      });

      return res.json({
        lines: parseGitBlamePorcelain(stdout),
        tracked: true,
        repoRoot,
      });
    } catch {
      return res.json({ lines: [], tracked: false, repoRoot });
    }
  } catch {
    return res.json({ lines: [], tracked: false });
  }
});

// Git commit SHAs are 7-40 hex characters. Reject anything else (including
// strings starting with "-") so `commit` can never be interpreted as a git
// CLI option when passed through to `git show`.
const isValidGitCommitSha = (value: string): boolean => /^[0-9a-fA-F]{7,40}$/.test(value);

app.get("/api/git/show-commit", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const filePath = typeof req.query.path === "string" ? req.query.path : "";
  const commit = typeof req.query.commit === "string" ? req.query.commit : "";

  if (!filePath || !commit) {
    return res.status(400).json({ error: "Missing file path or commit id" });
  }
  if (!isValidGitCommitSha(commit)) {
    return res.status(400).json({ error: "Invalid commit id" });
  }

  try {
    const absolutePath = path.resolve(filePath);
    const { repoRoot } = await resolveWebGitRepoRoot(absolutePath);

    if (!repoRoot) {
      return res.status(404).json({ error: "Not a git repository" });
    }

    const { stdout } = await execFileAsync("git", [
      "-C",
      repoRoot,
      "show",
      "--no-color",
      commit,
    ], {
      maxBuffer: 10 * 1024 * 1024,
      encoding: "utf8",
    });

    return res.json({ content: stdout });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : "Unable to run git show" });
  }
});

app.get("/api/git/branch", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const targetPath = typeof req.query.path === "string" ? req.query.path : "";

  if (!targetPath) {
    return res.status(400).json({ error: "Missing path" });
  }

  try {
    if (!process.env.TAURI_BUNDLED) {
      const { repoRoot } = await resolveWebGitRepoRoot(targetPath);
      if (!repoRoot) {
        return res.json({ branch: null });
      }
      const branch = await git.currentBranch({ fs: fsNative, dir: repoRoot });
      return res.json({ branch: branch ?? null });
    }

    const absolutePath = path.resolve(targetPath);
    const { stdout } = await execFileAsync("git", ["-C", absolutePath, "branch", "--show-current"]);
    return res.json({ branch: stdout.trim() || null });
  } catch {
    return res.json({ branch: null });
  }
});

app.get("/api/git/status", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const targetPath = typeof req.query.path === "string" ? req.query.path : "";

  if (!targetPath) {
    return res.status(400).json({ error: "Missing path" });
  }

  try {
    if (!process.env.TAURI_BUNDLED) {
      const { repoRoot, targetPath: resolvedTargetPath } = await resolveWebGitRepoRoot(targetPath);
      if (!repoRoot) {
        return res.json({ files: [], repoRoot: "" });
      }

      const relativeTargetPath = toGitPath(path.relative(repoRoot, resolvedTargetPath));
      const statusMatrixOptions: { fs: typeof fsNative; dir: string; filepaths?: string[] } = {
        fs: fsNative,
        dir: repoRoot,
      };

      // Only scope the status query when the target is a single file.
      // Directory paths (e.g. Explorer workspace folders) must see the full
      // repo status so changes outside the folder are not hidden.
      if (relativeTargetPath && relativeTargetPath !== "." && !relativeTargetPath.startsWith("..")) {
        const targetStats = await fs.stat(resolvedTargetPath).catch(() => null);
        if (targetStats?.isFile()) {
          statusMatrixOptions.filepaths = [relativeTargetPath];
        }
      }

      const matrix = await git.statusMatrix(statusMatrixOptions);

      const files = matrix
        .map((row) => toStatusEntryFromMatrix(repoRoot, row))
        .filter((entry) => entry.isModified || entry.isDeleted || entry.isNew || entry.isStaged || entry.isUnstaged);

      files.sort((a, b) => a.path.localeCompare(b.path));

      return res.json({
        files,
        repoRoot,
      });
    }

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

app.post("/api/git/action", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const action = typeof req.body?.action === "string" ? req.body.action : "";
  const workspacePath = typeof req.body?.workspacePath === "string" ? req.body.workspacePath : "";
  const filePath = typeof req.body?.filePath === "string" ? req.body.filePath : "";

  if (!action || !workspacePath || !filePath) {
    return res.status(400).json({ error: "Missing action, workspacePath, or filePath" });
  }

  if (![
    "stage_git_file",
    "unstage_git_file",
    "discard_git_file",
  ].includes(action)) {
    return res.status(400).json({ error: "Unsupported git action" });
  }

  try {
    const { repoRoot } = await resolveWebGitRepoRoot(workspacePath);
    if (!repoRoot) {
      return res.status(400).json({ error: "Unable to resolve repository root" });
    }

    const absoluteFilePath = path.resolve(filePath);
    if (!isPathInsideOrEqualRoot(repoRoot, absoluteFilePath)) {
      return res.status(400).json({ error: "File path is outside repository root" });
    }

    const relativePath = toGitPath(path.relative(repoRoot, absoluteFilePath));
    if (!relativePath || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      return res.status(400).json({ error: "Invalid repository-relative file path" });
    }

    if (action === "stage_git_file") {
      await git.add({
        fs: fsNative,
        dir: repoRoot,
        filepath: relativePath,
      });
      return res.json({ ok: true });
    }

    if (action === "unstage_git_file") {
      await git.resetIndex({
        fs: fsNative,
        dir: repoRoot,
        filepath: relativePath,
      });
      return res.json({ ok: true });
    }

    const matrix = await git.statusMatrix({
      fs: fsNative,
      dir: repoRoot,
      filepaths: [relativePath],
    });
    const row = matrix[0];
    if (!row) {
      return res.json({ ok: true });
    }

    const [, head, workdir] = row;
    if (head === 0 && workdir !== 0) {
      await fs.rm(path.join(repoRoot, relativePath), { force: true });
      return res.json({ ok: true });
    }

    await git.checkout({
      fs: fsNative,
      dir: repoRoot,
      force: true,
      filepaths: [relativePath],
    });
    return res.json({ ok: true });
  } catch (error) {
    const err = error as Error;
    return res.status(500).json({ error: err.message || "Unable to complete git action" });
  }
});

app.post("/api/git/commit", requireDesktopAuthIfBundled, async (req: Request, res: Response) => {
  const workspacePath = typeof req.body?.workspacePath === "string" ? req.body.workspacePath : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

  if (!workspacePath || !message) {
    return res.status(400).json({ error: "Missing workspacePath or commit message" });
  }

  try {
    const { repoRoot } = await resolveWebGitRepoRoot(workspacePath);
    if (!repoRoot) {
      return res.status(400).json({ error: "Unable to resolve repository root" });
    }

    if (process.env.TAURI_BUNDLED) {
      const { stdout } = await execFileAsync("git", [
        "-C",
        repoRoot,
        "commit",
        "-m",
        message,
      ], {
        maxBuffer: 5 * 1024 * 1024,
        encoding: "utf8",
      });

      return res.json({
        ok: true,
        output: stdout,
      });
    }

    const authorName = await git.getConfig({
      fs: fsNative,
      dir: repoRoot,
      path: "user.name",
    }).catch(() => undefined);
    const authorEmail = await git.getConfig({
      fs: fsNative,
      dir: repoRoot,
      path: "user.email",
    }).catch(() => undefined);

    const commitOid = await git.commit({
      fs: fsNative,
      dir: repoRoot,
      message,
      author: {
        name: authorName || "Iris User",
        email: authorEmail || "iris@example.com",
      },
    });

    return res.json({
      ok: true,
      oid: commitOid,
    });
  } catch (error) {
    const err = error as Error;
    return res.status(500).json({ error: err.message || "Unable to create commit" });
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

// Serve frontend static assets.
// In Tauri desktop builds the webview handles the frontend directly, so the
// dist/ folder won't exist alongside the bundled server.  Only register the
// static middleware when the directory is actually present.
const distDir = path.join(__dirname, "dist");
if (fsNative.existsSync(distDir)) {
  app.use(express.static(distDir));

  // SPA fallback – send index.html for any unmatched GET request
  app.get(/.*/, (_req: Request, res: Response) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

  if (process.env.NODE_ENV !== "test") {
  const startServer = async () => {
    // Log Python environment diagnostics to help troubleshoot version issues
    const checkPythonAvailability = async () => {
      const commands = [
        { name: "python", args: ["--version"] },
        { name: "python3", args: ["--version"] },
      ];

      for (const cmd of commands) {
        try {
          const result = await execFileAsync(cmd.name, cmd.args, { timeout: 1000 });
          console.log(`✓ ${cmd.name} → ${result.stdout.trim()}`);
        } catch (err) {
          const error = err as Error;
          console.warn(`✗ ${cmd.name} → ${error.message}`);
        }
      }
    };

    if (process.env.TAURI_BUNDLED) {
      await hydrateDesktopApiKeys();
    }

    await checkPythonAvailability();

    const server = app.listen(port, () => {
      console.log(`Server running on port ${port}`);
      console.log(`Request timeout set to ${TIMEOUT_MS / 1000} seconds`);
    });

    // Set timeout for all requests
    server.timeout = TIMEOUT_MS;

    installAgentShutdownHandlers(server);
  };

  void startServer();
}
