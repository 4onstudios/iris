import { exec } from "child_process";
import { promisify } from "util";
import path from "path";
import { z } from "zod";
import { executeCommand } from "./executeCommand.js";

const execAsync = promisify(exec);

/**
 * Tool for running terminal commands
 * NOTE: This now uses executeCommand internally which requires user confirmation
 * @param {Object} params - The parameters for running a command
 * @param {string} params.command - The command to execute
 * @param {string} [params.cwd] - Current working directory for the command
 * @param {number} [params.timeout=30000] - Timeout in milliseconds
 * @param {Object} [params.env] - Environment variables
 * @param {boolean} [params.skipConfirmation=false] - Skip user confirmation (used internally after approval)
 * @returns {Promise<Object>} Object containing success status and command output or error
 */
export async function runTerminalCommand({
  command,
  cwd = process.cwd(),
  timeout = 30000,
  env = {},
  skipConfirmation = false,
}) {
  // Route through executeCommand for consistent confirmation flow
  return executeCommand({
    command,
    cwd,
    timeout,
    env,
    skipConfirmation,
  });
}

/**
 * Tool metadata for agent system
 */
export const runTerminalCommandTool = {
  description:
    "Execute a terminal command and return its output. Requires user confirmation before execution.",
  parameters: z.object({
    command: z.string().describe("The command to execute"),
    cwd: z
      .string()
      .default(process.cwd())
      .describe("Current working directory for the command"),
    timeout: z.number().default(30000).describe("Timeout in milliseconds"),
    env: z.record(z.string()).optional().describe("Environment variables"),
    skipConfirmation: z
      .boolean()
      .default(false)
      .describe(
        "Skip user confirmation - only used internally after user approves the command",
      ),
  }),
  execute: runTerminalCommand,
};

export default runTerminalCommandTool;
