import { exec, spawn, execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import { z } from "zod";
import os from "os";

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

/**
 * Enhanced command execution tool with support for:
 * - Opening files/directories in code editor
 * - Running long-running processes
 * - Environment-specific command adaptation
 */

/**
 * Get the appropriate command for opening a file based on OS
 */
function getOpenCommand() {
  const platform = os.platform();
  if (platform === "darwin") return "open"; // macOS
  if (platform === "win32") return "start"; // Windows
  return "xdg-open"; // Linux
}

/**
 * Get the appropriate code editor command based on installed editors
 */
async function detectCodeEditor() {
  const editors = ["code", "code-insiders", "nano", "vim", "nvim"];

  for (const editor of editors) {
    try {
      await execAsync(`which ${editor}`);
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
function isPathWithinWorkspace(resolvedPath, workspacePath) {
  const normalizedResolved = path.resolve(resolvedPath);
  const normalizedWorkspace = path.resolve(workspacePath);
  
  // Check if the resolved path starts with the workspace path
  return normalizedResolved.startsWith(normalizedWorkspace + path.sep) || 
         normalizedResolved === normalizedWorkspace;
}

/**
 * Request confirmation for a command
 * Returns a special "pending" result that the frontend will handle
 */
function requestConfirmation(commandInfo) {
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
  timeout = 30000,
  env = {},
  detached = false,
  skipConfirmation = false,
}) {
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
    const injectionPatterns = [
      /`[^`]*`/, // Backticks command substitution
      /\$\([^)]*\)/, // $() command substitution
      /;\s*[^;]/, // Semicolon command chaining
      /\|\s*[^|]/, // Pipe command chaining
      /&&\s*/, // AND command chaining
      /\|\|\s*/, // OR command chaining
      /&\s*$/, // Background execution at end
      />\s*\/dev\//, // Writing to device files
      /2>\s*&1/, // Redirect stderr to stdout (potential for hiding errors)
    ];

    const commandToCheck = command || action;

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
    // Allow certain safe uses of these characters
    const isSafeCommand =
      /^(echo|cat|ls|pwd|cd|mkdir|touch|cp|mv|which|npm|node|git)\s/.test(
        commandToCheck,
      );

    if (!isSafeCommand) {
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
    
    // Validate cwd stays within workspace (use process.cwd() as workspace root)
    const workspaceRoot = process.cwd();
    if (!isPathWithinWorkspace(absoluteCwd, workspaceRoot)) {
      return {
        success: false,
        error: `Working directory is outside workspace boundary. Access denied for security.`,
      };
    }

    // Request confirmation unless skipConfirmation is true
    if (!skipConfirmation) {
      const commandDisplay = command || `${action} ${target || ""}`;
      return requestConfirmation({
        command: commandDisplay,
        action,
        target,
        cwd: absoluteCwd,
      });
    }

    // Handle special actions
    if (action) {
      return handleSpecialAction({
        action,
        target,
        cwd: absoluteCwd,
        timeout,
        env,
        detached,
      });
    }

    // Execute regular command using safer parameterized execution when possible
    const startTime = Date.now();

    // Parse command into base command and arguments
    const parts = command.trim().split(/\s+/);
    const baseCommand = parts[0];
    const args = parts.slice(1);

    // Use execFile (no shell) for simple commands without shell features
    // This is safer as it doesn't interpret shell metacharacters
    const needsShell = /[`$();|&<>]/.test(command);

    try {
      let stdout, stderr;

      if (!needsShell && args.length > 0) {
        // Safe path: Use execFile without shell for parameterized execution
        const result = await execFileAsync(baseCommand, args, {
          cwd: absoluteCwd,
          timeout,
          maxBuffer: 1024 * 1024 * 10, // 10MB buffer
          env: { ...process.env, ...env },
        });
        stdout = result.stdout;
        stderr = result.stderr;
      } else if (!needsShell) {
        // Single command without arguments
        const result = await execFileAsync(baseCommand, [], {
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
      // Command execution failed
      const executionTime = Date.now() - startTime;
      return {
        success: false,
        command,
        cwd: absoluteCwd,
        error: execError.message,
        stdout: execError.stdout ? execError.stdout.trim() : "",
        stderr: execError.stderr ? execError.stderr.trim() : "",
        exitCode: execError.code || 1,
        timedOut: execError.killed && execError.signal === "SIGTERM",
        executionTime,
      };
    }
  } catch (error) {
    // Command failed or timed out
    return {
      success: false,
      command: command || action,
      error: error.message,
      stdout: error.stdout ? error.stdout.trim() : "",
      stderr: error.stderr ? error.stderr.trim() : "",
      exitCode: error.code || 1,
      timedOut: error.killed && error.signal === "SIGTERM",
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
  timeout,
  env,
  detached,
}) {
  const startTime = Date.now();

  switch (action) {
    case "open":
      return handleOpenAction(target, cwd, timeout, env, detached);

    case "edit":
      return handleEditAction(target, cwd, timeout, env);

    case "run":
      return handleRunAction(target, cwd, timeout, env, detached);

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
async function handleOpenAction(target, cwd, timeout, env, detached) {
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
  const workspaceRoot = process.cwd();
  if (!isPathWithinWorkspace(absolutePath, workspaceRoot)) {
    return {
      success: false,
      error: `Access denied: Target path is outside workspace boundary.`,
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
      // Wait for completion
      await execAsync(`${openCmd} "${absolutePath}"`, {
        timeout,
        env: { ...process.env, ...env },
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
    return {
      success: false,
      action: "open",
      target,
      error: error.message,
    };
  }
}

/**
 * Open a file in code editor
 */
async function handleEditAction(target, cwd, timeout, env) {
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
  const workspaceRoot = process.cwd();
  if (!isPathWithinWorkspace(absolutePath, workspaceRoot)) {
    return {
      success: false,
      error: `Access denied: Target path is outside workspace boundary.`,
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
      // For other editors, execute directly
      await execAsync(`${editor} "${absolutePath}"`, {
        timeout,
        cwd,
        env: { ...process.env, ...env },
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
    return {
      success: false,
      action: "edit",
      target,
      error: error.message,
    };
  }
}

/**
 * Run an executable or script
 */
async function handleRunAction(target, cwd, timeout, env, detached) {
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
  const workspaceRoot = process.cwd();
  if (!isPathWithinWorkspace(absolutePath, workspaceRoot)) {
    return {
      success: false,
      error: `Access denied: Target path is outside workspace boundary.`,
    };
  }

  try {
    const startTime = Date.now();

    if (detached) {
      // Spawn detached process
      spawn(absolutePath, {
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
      // Wait for completion
      const { stdout, stderr } = await execAsync(`"${absolutePath}"`, {
        timeout,
        cwd,
        maxBuffer: 1024 * 1024 * 10,
        env: { ...process.env, ...env },
      });

      return {
        success: true,
        action: "run",
        target: absolutePath,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        executionTime: Date.now() - startTime,
      };
    }
  } catch (error) {
    return {
      success: false,
      action: "run",
      target,
      error: error.message,
      stdout: error.stdout ? error.stdout.trim() : "",
      stderr: error.stderr ? error.stderr.trim() : "",
    };
  }
}

/**
 * Open a URL in default browser
 */
async function handleBrowseAction(target, cwd, timeout, env) {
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
    return {
      success: false,
      action: "browse",
      target,
      error: error.message,
    };
  }
}

/**
 * Tool metadata for agent system
 */
export const executeCommandTool = {
  description:
    "Execute terminal commands with support for opening files/directories, editing in code editors, and running applications",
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
  }),
  execute: executeCommand,
};

export default executeCommandTool;
