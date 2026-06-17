import { exec, spawn, execFile } from "child_process";
import type { ExecException } from "child_process";
import { promisify } from "util";
import path from "path";
import { z } from "zod";
import os from "os";
import fs from "fs";
import { startBackgroundTask } from "./backgroundTasks";

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

type ExecuteAction = "open" | "edit" | "run" | "browse";

type ExecuteCommandParams = {
  command?: string;
  action?: ExecuteAction;
  target?: string;
  cwd?: string;
  workspaceRoot?: string;
  timeout?: number;
  env?: NodeJS.ProcessEnv;
  detached?: boolean;
  runInBackground?: boolean;
  description?: string;
  skipConfirmation?: boolean;
};

type CommandInfo = {
  command: string;
  action?: ExecuteAction;
  target?: string;
  cwd?: string;
};

type CommandResult = Record<string, unknown> & {
  success?: boolean;
  error?: string;
  action?: ExecuteAction;
};

type CommandValidationResult = {
  valid: boolean;
  error?: string;
};

type SpawnOutput = {
  code: number | null;
  stdout: string;
  stderr: string;
};

type CommandExecutionError = ExecException & {
  stdout?: string;
  stderr?: string;
  code?: number | string;
};

/**
 * Enhanced command execution tool with support for:
 * - Opening files/directories in code editor
 * - Running long-running processes
 * - Environment-specific command adaptation
 */

/**
 * Get the appropriate command for opening a file based on OS
 */
function getOpenCommand(): string {
  const platform = os.platform();
  if (platform === "darwin") return "open"; // macOS
  if (platform === "win32") return "start"; // Windows
  return "xdg-open"; // Linux
}

/**
 * Get the appropriate code editor command based on installed editors
 */
async function detectCodeEditor(): Promise<string> {
  const editors = ["code", "code-insiders", "nano", "vim", "nvim"];

  for (const editor of editors) {
    try {
      // Use execFileAsync for security - no shell interpolation
      await execFileAsync("which", [editor]);
      return editor;
    } catch {
      // Editor not found, try next
    }
  }

  return "code"; // Default fallback
}

/**
 * Validate that a resolved path stays within workspace boundaries
 * Prevents directory traversal attacks
 * @param {string} resolvedPath - The absolute path to validate
 * @param {string} workspacePath - The workspace root path
 * @returns {boolean} - True if path is within workspace, false otherwise
 */
function isPathWithinWorkspace(resolvedPath: string, workspacePath: string) {
  const normalizedResolved = path.resolve(resolvedPath);
  const normalizedWorkspace = path.resolve(workspacePath);

  // Check if the resolved path starts with the workspace path
  return (
    normalizedResolved.startsWith(normalizedWorkspace + path.sep) ||
    normalizedResolved === normalizedWorkspace
  );
}

/**
 * Try to resolve repository/workspace root by walking upward from cwd.
 * Supports both ".git" directories and gitdir pointer files.
 */
function detectWorkspaceRootFromCwd(cwd: string): string {
  let current = path.resolve(cwd);

  while (true) {
    const gitMarker = path.join(current, ".git");
    if (fs.existsSync(gitMarker)) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  return path.resolve(cwd);
}

/**
 * Validate that a file is safe to execute
 * Checks file type, permissions, and existence
 * @param {string} filePath - The absolute path to the file
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
async function validateExecutableFile(filePath: string): Promise<CommandValidationResult> {
  // Allowed script/executable extensions
  const allowedExtensions = [
    ".sh",
    ".bash",
    ".zsh", // Shell scripts
    ".js",
    ".mjs",
    ".cjs", // JavaScript
    ".py", // Python
    ".rb", // Ruby
    ".pl", // Perl
    ".php", // PHP
    ".ts", // TypeScript (if ts-node available)
    ".jar", // Java
    ".bin",
    ".exe",
    ".app", // Binaries
    "", // No extension (Unix executables)
  ];

  const ext = path.extname(filePath).toLowerCase();

  // Check if extension is allowed
  if (!allowedExtensions.includes(ext)) {
    return {
      valid: false,
      error: `File type '${ext}' is not allowed. Allowed types: ${allowedExtensions.join(
        ", ",
      )}`,
    };
  }

  // Check if file exists
  try {
    const stats = await fs.promises.stat(filePath);

    // Check if it's a file (not a directory)
    if (!stats.isFile()) {
      return {
        valid: false,
        error: "Target is not a file",
      };
    }

    // On Unix-like systems, check execute permission
    if (os.platform() !== "win32") {
      const mode = stats.mode;
      const hasExecutePermission = !!(mode & 0o111); // Check if any execute bit is set

      if (!hasExecutePermission) {
        return {
          valid: false,
          error:
            "File does not have execute permissions. Run: chmod +x " +
            path.basename(filePath),
        };
      }
    }

    return { valid: true };
    } catch (error) {
      const err = error as Error;
    return {
      valid: false,
        error: `File validation error: ${err.message}`,
    };
  }
}

/**
 * Request confirmation for a command
 * Returns a special "pending" result that the frontend will handle
 */
function requestConfirmation(commandInfo: CommandInfo): CommandResult {
  const confirmationId = `cmd_${Date.now()}_${Math.random()
    .toString(36)
    .substr(2, 9)}`;

  return {
    status: "pending_confirmation",
    confirmationId,
    command: commandInfo.command,
    action: commandInfo.action,
    target: commandInfo.target,
  };
}

/**
 * Enhanced terminal command execution
 * @param {Object} params - The parameters for running a command
 * @param {string} params.command - The command to execute
 * @param {string} [params.action] - Special action: 'open', 'edit', 'run', etc.
 * @param {string} [params.target] - Target file/directory for special actions
 * @param {string} [params.cwd] - Current working directory for the command
 * @param {string} [params.workspaceRoot] - Workspace root path for security validation
 * @param {number} [params.timeout=30000] - Timeout in milliseconds
 * @param {Object} [params.env] - Environment variables
 * @param {boolean} [params.detached=false] - Run command detached (don't wait for completion)
 * @param {boolean} [params.skipConfirmation=false] - Skip user confirmation (used after user approves)
 * @returns {Promise<Object>} Object containing success status and command output or error
 */
export async function executeCommand({
  command,
  action,
  target,
  cwd = process.cwd(),
  workspaceRoot,
  timeout = 30000,
  env = {},
  detached = false,
  runInBackground = false,
  description,
  skipConfirmation = false,
}: ExecuteCommandParams): Promise<CommandResult> {
  try {
    // Validate input
    if (!command && !action) {
      return {
        success: false,
        error: "Either 'command' or 'action' is required",
      };
    }

    // Security: Block dangerous commands and injection patterns
    const dangerousPatterns = [
      /rm\s+-rf\s+\//, // rm -rf /
      /:\(\)\{.*;\};/, // Fork bomb
      /mkfs/, // Format filesystem
      /dd\s+if=/, // Disk operations
      />\s*\/dev\/sda/, // Writing to disk
    ];

    // Command injection patterns
    // Note: User approval required for ALL commands, so focus on truly dangerous patterns
    const injectionPatterns = [
      /`[^`]*`/, // Backticks command substitution
      /\$\([^)]*\)/, // $() command substitution
      />\s*\/dev\//, // Writing to device files
      // Note: Chaining operators (&&, ||, ;, |) are allowed since user approves each command
      // Note: 2>&1 is safe and commonly used, not blocked
    ];

    const commandToCheck = command ?? action;
    if (!commandToCheck) {
      return {
        success: false,
        error: "Either 'command' or 'action' is required",
      };
    }

    // Check dangerous patterns
    for (const pattern of dangerousPatterns) {
      if (pattern.test(commandToCheck)) {
        return {
          success: false,
          error: "Command blocked for safety reasons",
        };
      }
    }

    // Check for command injection attempts
    // Only exempt safe commands that don't contain shell operators
    const baseCommandMatch = commandToCheck.match(/^(\S+)/);
    const baseCommand = baseCommandMatch ? baseCommandMatch[1] : "";
    const isSafeBaseCommand =
      /^(echo|cat|ls|pwd|cd|mkdir|touch|cp|mv|which|npm|node|git)$/.test(
        baseCommand,
      );
    const hasShellOperators = /[`$();|&<>]/.test(commandToCheck);

    // If it's a safe command but has shell operators, still check for injection
    if (!isSafeBaseCommand || hasShellOperators) {
      for (const pattern of injectionPatterns) {
        if (pattern.test(commandToCheck)) {
          return {
            success: false,
            error:
              "Command contains potentially unsafe characters. Use simple commands without shell operators.",
          };
        }
      }
    }

    // Resolve working directory
    const absoluteCwd = path.resolve(cwd);

    // Request confirmation FIRST unless skipConfirmation is true
    // This ensures user sees the command before any validation errors
    if (!skipConfirmation) {
      const commandDisplay = command || `${action} ${target || ""}`;
      return requestConfirmation({
        command: commandDisplay,
        action,
        target,
        cwd: absoluteCwd,
      });
    }

    // Validate cwd stays within workspace (after confirmation)
    // SECURITY: workspaceRoot should be explicitly provided by agent configuration.
    // If omitted, infer repo root from cwd first to avoid false negatives when process cwd
    // points at nested folders (for example src-tauri).
    const validationRoot = workspaceRoot
      ? path.resolve(workspaceRoot)
      : detectWorkspaceRootFromCwd(absoluteCwd);

    if (!workspaceRoot) {
      console.warn(
        `⚠️  Security warning: workspaceRoot not provided, inferred workspace root for validation: ${validationRoot}`,
      );
    }

    if (!isPathWithinWorkspace(absoluteCwd, validationRoot)) {
      return {
        success: false,
        error:
          "Working directory is outside workspace boundary. Access denied for security.",
      };
    }

    // Handle special actions
    if (action) {
      return handleSpecialAction({
        action,
        target,
        cwd: absoluteCwd,
        workspaceRoot: validationRoot,
        timeout,
        env,
        detached,
      });
    }

    if (!command) {
      return {
        success: false,
        error: "Either 'command' or 'action' is required",
      };
    }

    if (runInBackground) {
      return startBackgroundTask({
        command,
        cwd: absoluteCwd,
        env,
        description,
      });
    }

    // Execute regular command using safer parameterized execution when possible
    const startTime = Date.now();

    // Parse command into base command and arguments
    const parts = command.trim().split(/\s+/);
    const execCommand = parts[0];
    const args = parts.slice(1);

    // Use execFile (no shell) for simple commands without shell features
    // This is safer as it doesn't interpret shell metacharacters
    const needsShell = /[`$();|&<>]/.test(command);

    try {
      let stdout = "";
      let stderr = "";

      if (!needsShell && args.length > 0) {
        // Safe path: Use execFile without shell for parameterized execution
        const result = await execFileAsync(execCommand, args, {
          cwd: absoluteCwd,
          timeout,
          maxBuffer: 1024 * 1024 * 10, // 10MB buffer
          env: { ...process.env, ...env },
        });
        stdout = result.stdout;
        stderr = result.stderr;
      } else if (!needsShell) {
        // Single command without arguments
        const result = await execFileAsync(execCommand, [], {
          cwd: absoluteCwd,
          timeout,
          maxBuffer: 1024 * 1024 * 10,
          env: { ...process.env, ...env },
        });
        stdout = result.stdout;
        stderr = result.stderr;
      } else {
        // Commands with shell features (after validation) - fallback to shell execution
        // Note: These have been pre-validated against injection patterns above
        const result = await execAsync(command, {
          cwd: absoluteCwd,
          timeout,
          maxBuffer: 1024 * 1024 * 10,
          env: { ...process.env, ...env },
        });
        stdout = result.stdout;
        stderr = result.stderr;
      }

      const executionTime = Date.now() - startTime;

      return {
        success: true,
        command,
        cwd: absoluteCwd,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        executionTime,
        exitCode: 0,
        executionMethod: needsShell ? "shell" : "direct",
      };
    } catch (execError) {
      const error = execError as CommandExecutionError;
      // Command execution failed
      const executionTime = Date.now() - startTime;
      return {
        success: false,
        command,
        cwd: absoluteCwd,
        error: error.message,
        stdout: error.stdout ? error.stdout.trim() : "",
        stderr: error.stderr ? error.stderr.trim() : "",
        exitCode: typeof error.code === "number" ? error.code : 1,
        timedOut: error.killed && error.signal === "SIGTERM",
        executionTime,
      };
    }
  } catch (error) {
    const err = error as CommandExecutionError;
    // Command failed or timed out
    return {
      success: false,
      command: command || action,
      error: err.message,
      stdout: err.stdout ? err.stdout.trim() : "",
      stderr: err.stderr ? err.stderr.trim() : "",
      exitCode: typeof err.code === "number" ? err.code : 1,
      timedOut: err.killed && err.signal === "SIGTERM",
    };
  }
}

/**
 * Handle special actions like opening files
 */
async function handleSpecialAction({
  action,
  target,
  cwd,
  workspaceRoot,
  timeout,
  env,
  detached,
}: Required<Pick<ExecuteCommandParams, "action" | "cwd" | "workspaceRoot" | "timeout" | "env" | "detached">> &
  Pick<ExecuteCommandParams, "target">): Promise<CommandResult> {
  switch (action) {
    case "open":
      return handleOpenAction(
        target,
        cwd,
        workspaceRoot,
        timeout,
        env,
        detached,
      );

    case "edit":
      return handleEditAction(target, cwd, workspaceRoot, timeout, env);

    case "run":
      return handleRunAction(
        target,
        cwd,
        workspaceRoot,
        timeout,
        env,
        detached,
      );

    case "browse":
      return handleBrowseAction(target, cwd, timeout, env);

    default:
      return {
        success: false,
        error: `Unknown action: ${action}. Supported actions: open, edit, run, browse`,
      };
  }
}

/**
 * Open a file or directory (using system default application)
 */
async function handleOpenAction(
  target: string | undefined,
  cwd: string,
  workspaceRoot: string,
  timeout: number,
  env: NodeJS.ProcessEnv,
  detached: boolean,
): Promise<CommandResult> {
  if (!target) {
    return {
      success: false,
      error: "Target file/directory is required for 'open' action",
    };
  }

  const absolutePath = path.isAbsolute(target)
    ? target
    : path.join(cwd, target);

  // Validate target path stays within workspace
  if (!isPathWithinWorkspace(absolutePath, workspaceRoot)) {
    return {
      success: false,
      error: "Access denied: Target path is outside workspace boundary.",
    };
  }

  const openCmd = getOpenCommand();

  try {
    const startTime = Date.now();

    if (detached) {
      // Spawn detached process (don't wait for completion)
      spawn(openCmd, [absolutePath], {
        detached: true,
        cwd,
        env: { ...process.env, ...env },
      }).unref();

      return {
        success: true,
        action: "open",
        target: absolutePath,
        message: `Opened ${target} in system default application`,
        executionTime: Date.now() - startTime,
      };
    } else {
      // Wait for completion using spawn (safer than shell execution)
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(openCmd, [absolutePath], {
          cwd,
          env: { ...process.env, ...env },
        });

        const timer = setTimeout(() => {
          proc.kill();
          reject(new Error(`Command timed out after ${timeout}ms`));
        }, timeout);

        proc.on("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });

        proc.on("close", (code) => {
          clearTimeout(timer);
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(`Command exited with code ${code}`));
          }
        });
      });

      return {
        success: true,
        action: "open",
        target: absolutePath,
        message: `Opened ${target} successfully`,
        executionTime: Date.now() - startTime,
      };
    }
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      action: "open",
      target,
      error: err.message,
    };
  }
}

/**
 * Open a file in code editor
 */
async function handleEditAction(
  target: string | undefined,
  cwd: string,
  workspaceRoot: string,
  timeout: number,
  env: NodeJS.ProcessEnv,
): Promise<CommandResult> {
  if (!target) {
    return {
      success: false,
      error: "Target file is required for 'edit' action",
    };
  }

  const absolutePath = path.isAbsolute(target)
    ? target
    : path.join(cwd, target);

  // Validate target path stays within workspace
  if (!isPathWithinWorkspace(absolutePath, workspaceRoot)) {
    return {
      success: false,
      error: "Access denied: Target path is outside workspace boundary.",
    };
  }

  try {
    const startTime = Date.now();
    const editor = await detectCodeEditor();

    // For VS Code, use 'code' to open the file
    if (editor === "code" || editor === "code-insiders") {
      spawn(editor, [absolutePath], {
        detached: true,
        cwd,
        env: { ...process.env, ...env },
      }).unref();
    } else {
      // For other editors, use spawn for security (no shell, no quote injection)
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(editor, [absolutePath], {
          detached: true,
          cwd,
          env: { ...process.env, ...env },
        });

        const timer = setTimeout(() => {
          proc.kill();
          reject(new Error(`Command timed out after ${timeout}ms`));
        }, timeout);

        proc.on("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });

        proc.on("close", () => {
          clearTimeout(timer);
          resolve(); // Don't fail on non-zero exit for detached editors
        });

        proc.unref();
      });
    }

    return {
      success: true,
      action: "edit",
      target: absolutePath,
      editor,
      message: `Opened ${target} in ${editor}`,
      executionTime: Date.now() - startTime,
    };
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      action: "edit",
      target,
      error: err.message,
    };
  }
}

/**
 * Run an executable or script
 */
async function handleRunAction(
  target: string | undefined,
  cwd: string,
  workspaceRoot: string,
  timeout: number,
  env: NodeJS.ProcessEnv,
  detached: boolean,
): Promise<CommandResult> {
  if (!target) {
    return {
      success: false,
      error: "Target executable/script is required for 'run' action",
    };
  }

  const absolutePath = path.isAbsolute(target)
    ? target
    : path.join(cwd, target);

  // Validate target path stays within workspace
  if (!isPathWithinWorkspace(absolutePath, workspaceRoot)) {
    return {
      success: false,
      error: "Access denied: Target path is outside workspace boundary.",
    };
  }

  // Validate file is safe to execute
  const validation = await validateExecutableFile(absolutePath);
  if (!validation.valid) {
    return {
      success: false,
      error: `Execution blocked: ${validation.error}`,
    };
  }

  try {
    const startTime = Date.now();

    if (detached) {
      // Spawn detached process
      spawn(absolutePath, [], {
        detached: true,
        cwd,
        env: { ...process.env, ...env },
      }).unref();

      return {
        success: true,
        action: "run",
        target: absolutePath,
        message: `Started ${target} in background`,
        executionTime: Date.now() - startTime,
      };
    } else {
      // Wait for completion using spawn for security
      const result = await new Promise<SpawnOutput>((resolve, reject) => {
        const proc = spawn(absolutePath, [], {
          cwd,
          env: { ...process.env, ...env },
        });

        let stdout = "";
        let stderr = "";

        proc.stdout?.on("data", (data) => {
          stdout += data.toString();
        });

        proc.stderr?.on("data", (data) => {
          stderr += data.toString();
        });

        const timer = setTimeout(() => {
          proc.kill();
          reject(new Error(`Command timed out after ${timeout}ms`));
        }, timeout);

        proc.on("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });

        proc.on("close", (code) => {
          clearTimeout(timer);
          resolve({ code, stdout, stderr });
        });
      });

      return {
        success: result.code === 0,
        action: "run",
        target: absolutePath,
        stdout: result.stdout.trim(),
        stderr: result.stderr.trim(),
        executionTime: Date.now() - startTime,
      };
    }
  } catch (error) {
    const err = error as CommandExecutionError;
    return {
      success: false,
      action: "run",
      target,
      error: err.message,
      stdout: err.stdout ? err.stdout.trim() : "",
      stderr: err.stderr ? err.stderr.trim() : "",
    };
  }
}

/**
 * Open a URL in default browser
 */
async function handleBrowseAction(
  target: string | undefined,
  cwd: string,
  timeout: number,
  env: NodeJS.ProcessEnv,
): Promise<CommandResult> {
  void cwd;
  void timeout;

  if (!target) {
    return {
      success: false,
      error: "URL is required for 'browse' action",
    };
  }

  try {
    const startTime = Date.now();
    const openCmd = getOpenCommand();

    // Ensure URL has protocol
    let url = target;
    if (!url.match(/^https?:\/\//)) {
      url = `http://${url}`;
    }

    spawn(openCmd, [url], {
      detached: true,
      env: { ...process.env, ...env },
    }).unref();

    return {
      success: true,
      action: "browse",
      target: url,
      message: `Opening ${url} in default browser`,
      executionTime: Date.now() - startTime,
    };
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      action: "browse",
      target,
      error: err.message,
    };
  }
}

/**
 * Tool metadata for agent system
 */
export const executeCommandTool = {
  description:
    "Execute terminal commands with support for opening files/directories, editing in code editors, and running applications. All commands require user approval before execution via confirmation dialog.",
  parameters: z.object({
    command: z.string().optional().describe("The shell command to execute"),
    action: z
      .enum(["open", "edit", "run", "browse"])
      .optional()
      .describe(
        "Special action: 'open' (open file/dir in default app), 'edit' (open in code editor), 'run' (execute file), 'browse' (open URL)",
      ),
    target: z
      .string()
      .optional()
      .describe(
        "Target file, directory, URL, or executable for special actions",
      ),
    cwd: z
      .string()
      .default(process.cwd())
      .describe("Current working directory for the command"),
    workspaceRoot: z
      .string()
      .optional()
      .describe(
        "Workspace root path for security validation - ensures paths stay within this boundary",
      ),
    timeout: z.number().default(30000).describe("Timeout in milliseconds"),
    env: z
      .record(z.string())
      .optional()
      .describe("Environment variables to pass to the command"),
    detached: z
      .boolean()
      .default(false)
      .describe(
        "Run command detached (don't wait for completion) - useful for long-running processes",
      ),
    runInBackground: z
      .boolean()
      .default(false)
      .describe(
        "Run the command as a managed background task and return a taskId for TaskList/TaskOutput/TaskStop",
      ),
    description: z
      .string()
      .optional()
      .describe("Optional short description for background task tracking"),
    skipConfirmation: z
      .boolean()
      .default(false)
      .describe(
        "Skip user confirmation - only used internally after user approves the command",
      ),
  }),
  execute: executeCommand,
};

export default executeCommandTool;
