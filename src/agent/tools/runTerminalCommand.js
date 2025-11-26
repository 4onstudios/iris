import { exec } from "child_process";
import { promisify } from "util";
import path from "path";
import { z } from "zod";

const execAsync = promisify(exec);

/**
 * Tool for running terminal commands
 * @param {Object} params - The parameters for running a command
 * @param {string} params.command - The command to execute
 * @param {string} [params.cwd] - Current working directory for the command
 * @param {number} [params.timeout=30000] - Timeout in milliseconds
 * @param {Object} [params.env] - Environment variables
 * @returns {Promise<Object>} Object containing success status and command output or error
 */
export async function runTerminalCommand({
  command,
  cwd = process.cwd(),
  timeout = 30000,
  env = {},
}) {
  try {
    // Validate input
    if (!command) {
      return {
        success: false,
        error: "Command is required",
      };
    }

    // Security: Block dangerous commands
    const dangerousPatterns = [
      /rm\s+-rf\s+\//, // rm -rf /
      /:\(\)\{.*;\};/, // Fork bomb
      /mkfs/, // Format filesystem
      /dd\s+if=/, // Disk operations
    ];

    for (const pattern of dangerousPatterns) {
      if (pattern.test(command)) {
        return {
          success: false,
          error: "Command blocked for safety reasons",
        };
      }
    }

    // Resolve working directory
    const absoluteCwd = path.resolve(cwd);

    // Execute command
    const startTime = Date.now();
    const { stdout, stderr } = await execAsync(command, {
      cwd: absoluteCwd,
      timeout,
      maxBuffer: 1024 * 1024 * 10, // 10MB buffer
      env: { ...process.env, ...env },
    });
    const executionTime = Date.now() - startTime;

    return {
      success: true,
      command,
      cwd: absoluteCwd,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      executionTime,
      exitCode: 0,
    };
  } catch (error) {
    // Command failed or timed out
    return {
      success: false,
      command,
      error: error.message,
      stdout: error.stdout ? error.stdout.trim() : "",
      stderr: error.stderr ? error.stderr.trim() : "",
      exitCode: error.code || 1,
      timedOut: error.killed && error.signal === "SIGTERM",
    };
  }
}

/**
 * Tool metadata for agent system
 */
export const runTerminalCommandTool = {
  description: "Execute a terminal command and return its output",
  parameters: z.object({
    command: z.string().describe("The command to execute"),
    cwd: z
      .string()
      .default(process.cwd())
      .describe("Current working directory for the command"),
    timeout: z.number().default(30000).describe("Timeout in milliseconds"),
    env: z.record(z.string()).optional().describe("Environment variables"),
  }),
  execute: runTerminalCommand,
};

export default runTerminalCommandTool;
